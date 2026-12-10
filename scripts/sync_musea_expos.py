#!/usr/bin/env python3
"""
Probeert voor alle musea in musea.json echte actuele tentoonstellingen op te halen
van de officiële museumwebsites (Tribe Events API, JSON-LD Event/ExhibitionEvent,
of HTML-kaarten op /tentoonstellingen, /exposities, /te-zien, /agenda).
"""
import os
import re
import json
import html
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MUSEA_PATH = os.path.join(BASE_DIR, "musea.json")
OUT_PATH = os.path.join(BASE_DIR, "musea_expos.json")

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; CultuurInNederland/1.0)", "Accept": "text/html,application/json"}
PATHS = [
    "/nl/tentoonstellingen",
    "/tentoonstellingen",
    "/nl/zien-en-doen/tentoonstellingen",
    "/zien-en-doen/tentoonstellingen",
    "/te-zien",
    "/nl/te-zien",
    "/exposities",
    "/nl/exposities",
    "/agenda",
    "/nl/agenda",
]
SKIP_TITLE_RE = re.compile(
    r"^(home|agenda|tentoonstellingen|exposities|bezoek|tickets|contact|nieuws|over ons|collectie|meer informatie|lees meer|bekijk|menu|zoeken|cookie|privacy|inloggen|winkelwagen|toon alles|zien & doen|kijk terug|schoolprogramma'?s?|ga naar .*|.*archief.*)$",
    re.I,
)


def fetch_url(url: str, timeout: int = 5) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(220000).decode("utf-8", errors="replace")


def extract_from_html(page_url: str, h: str) -> list:
    found = []
    seen = set()

    # 1. JSON-LD Events
    for ld in re.findall(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', h, re.S | re.I):
        try:
            obj = json.loads(ld)
            items = obj if isinstance(obj, list) else obj.get("@graph", [obj])
            for it in items:
                if "Event" in str(it.get("@type", "")) and it.get("name"):
                    t = html.unescape(str(it["name"])).strip()
                    if t and t.lower() not in seen and not SKIP_TITLE_RE.match(t):
                        seen.add(t.lower())
                        img = it.get("image")
                        if isinstance(img, dict):
                            img = img.get("url", "")
                        elif isinstance(img, list):
                            img = img[0] if img else ""
                        found.append([
                            t[:110],
                            (it.get("startDate") or "")[:10],
                            (it.get("endDate") or "")[:10],
                            html.unescape(str(it.get("description") or ""))[:180],
                            it.get("url") or page_url,
                            img if isinstance(img, str) and img.startswith("http") else "",
                        ])
        except Exception:
            pass
    if found:
        return found[:8]

    # 2. Links met /tentoonstelling/ of /expositie/ of /agenda/ + titel in tekst/heading
    pattern = re.compile(
        r'<a[^>]+href=["\']([^"\']*(?:tentoonstelling|expositie|exhibition|te-zien|agenda|programma)[^"\']+)["\'][^>]*>(.*?)</a>',
        re.S | re.I,
    )
    for href, inner in pattern.findall(h):
        if href.rstrip("/").endswith(("/tentoonstellingen", "/exposities", "/te-zien", "/agenda", "/programma")):
            continue
        if any(bad in href.lower() for bad in ["#", "mailto:", "tel:", "facebook", "instagram", "twitter", "linkedin", "youtube", "login", "ticket", "architectenweb.nl", "archief"]):
            continue
        img_m = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', inner, re.I)
        # Zoek titel in h2/h3/h4 of linktekst
        h_m = re.search(r'<h[2-4][^>]*>(.*?)</h[2-4]>', inner, re.S | re.I)
        raw_t = h_m.group(1) if h_m else inner
        t = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw_t))).strip()
        if len(t) < 4 or len(t) > 95 or SKIP_TITLE_RE.match(t) or t.lower() in seen:
            continue
        seen.add(t.lower())
        full_href = href if href.startswith("http") else urllib.parse.urljoin(page_url, href)
        img_url = ""
        if img_m:
            iv = img_m.group(1)
            img_url = iv if iv.startswith("http") else urllib.parse.urljoin(page_url, iv)
        found.append([t, "", "", "", full_href, img_url])
        if len(found) >= 6:
            break

    return found


import urllib.parse


def process_museum(row: list) -> tuple[str, list]:
    name, base = row[0], row[5].rstrip("/")
    if not base.startswith("http") or "wikipedia.org" in base:
        return name, []

    # Probeer Tribe Events API eerst (snel)
    try:
        txt = fetch_url(f"{base}/wp-json/tribe/events/v1/events?per_page=8", timeout=4)
        d = json.loads(txt)
        evs = d.get("events", [])
        if evs:
            out = []
            for ev in evs[:8]:
                t = html.unescape((ev.get("title") or "").strip())
                if not t:
                    continue
                img = ev["image"].get("url", "") if isinstance(ev.get("image"), dict) else ""
                desc = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", ev.get("excerpt") or ev.get("description") or ""))).strip()[:180]
                out.append([t, (ev.get("start_date") or "")[:10], (ev.get("end_date") or "")[:10], desc, ev.get("url") or base, img])
            if out:
                return name, out
    except Exception:
        pass

    # Probeer HTML-tentoonstellingspaden
    for p in PATHS[:6]:
        u = base + p
        try:
            h = fetch_url(u, timeout=4)
            evs = extract_from_html(u, h)
            if evs:
                return name, evs
        except Exception:
            continue
    return name, []


def main():
    m = json.load(open(MUSEA_PATH, encoding="utf-8"))["museums"]
    targets = [r for r in m if r[5].startswith("http") and "wikipedia.org" not in r[5]]
    print(f"Scannen van {len(targets)} officiële museumwebsites...")
    expos_map = {}
    with ThreadPoolExecutor(max_workers=20) as ex:
        for name, evs in ex.map(process_museum, targets):
            if evs:
                expos_map[name] = evs

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(expos_map, f, ensure_ascii=False, separators=(",", ":"))
    total_ex = sum(len(v) for v in expos_map.values())
    print(f"✅ {OUT_PATH}: {len(expos_map)} musea met {total_ex} tentoonstellingen ({os.path.getsize(OUT_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
