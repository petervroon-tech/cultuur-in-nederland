#!/usr/bin/env python3
"""
Haalt alle musea in alle 12 Nederlandse provincies op via de Nederlandse Wikipedia API
(Lijst van musea in <provincie>), inclusief beschrijving, echte foto en artikel-link,
en schrijft het resultaat naar musea.json.
"""
import os
import re
import json
import html
import time
import urllib.request
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(BASE_DIR, "musea.json")
HEADERS = {"User-Agent": "CultuurInNederland/1.1 (+https://petervroon-tech.github.io/cultuur-in-nederland/)"}

PROVINCE_PAGES = [
    ("Drenthe", "Lijst_van_musea_in_Drenthe"),
    ("Flevoland", "Lijst_van_musea_in_Flevoland"),
    ("Friesland", "Lijst_van_musea_in_Friesland"),
    ("Gelderland", "Lijst_van_musea_in_Gelderland"),
    ("Groningen", "Lijst_van_musea_in_Groningen"),
    ("Limburg", "Lijst_van_musea_in_Limburg_(Nederland)"),
    ("Noord-Brabant", "Lijst_van_musea_in_Noord-Brabant"),
    ("Noord-Holland", "Lijst_van_musea_in_Noord-Holland"),
    ("Overijssel", "Lijst_van_musea_in_Overijssel"),
    ("Utrecht", "Lijst_van_musea_in_Utrecht_(provincie)"),
    ("Zeeland", "Lijst_van_musea_in_Zeeland"),
    ("Zuid-Holland", "Lijst_van_musea_in_Zuid-Holland"),
]

SKIP_RE = re.compile(
    r"^(Lijst van|Provincie|Nederland|Drenthe|Flevoland|Friesland|Gelderland|Groningen|Limburg|Noord-Brabant|Noord-Holland|Overijssel|Utrecht|Zeeland|Zuid-Holland|Museumkaart|Museumvereniging)",
    re.I,
)
SKIP_IMG_RE = re.compile(r"(commons-logo|flag_of|locator|map|wappen|coat_of_arms|icon|symbol|pictogram)", re.I)


def fetch_json(url: str, timeout: int = 20):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_og_image(url: str) -> str:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            h = resp.read(120000).decode("utf-8", errors="replace")
            m = re.search(r'<meta[^>]+property=["\'](?:og:image|twitter:image)["\'][^>]+content=["\']([^"\']+)["\']', h, re.I)
            if not m:
                m = re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\'](?:og:image|twitter:image)["\']', h, re.I)
            img = html.unescape(m.group(1)).strip() if m else ""
            if img.startswith("//"):
                img = "https:" + img
            return img if img.startswith("http") else ""
    except Exception:
        return ""


def get_province_museums(province: str, page: str) -> list[tuple[str, str, str]]:
    url = f"https://nl.wikipedia.org/w/api.php?action=parse&page={urllib.parse.quote(page)}&prop=wikitext&format=json"
    d = fetch_json(url)
    wt = d.get("parse", {}).get("wikitext", {}).get("*", "")
    found = []
    for line in wt.splitlines():
        if not (line.startswith("*") or line.startswith("|")):
            continue
        links = re.findall(r"\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]", line)
        if not links:
            continue
        title = links[0][0].strip()
        if SKIP_RE.match(title) or ":" in title:
            continue
        city = ""
        if len(links) >= 2:
            c_cand = (links[1][1] or links[1][0]).strip()
            if not any(w in c_cand.lower() for w in ["museum", "collectie", "stichting"]):
                city = c_cand
        found.append((title, city, province))
    return found


def enrich_batch(titles: list[str]) -> dict:
    joined = "|".join(titles)
    url = (
        "https://nl.wikipedia.org/w/api.php?action=query&format=json"
        "&prop=pageimages|extracts|info|images|extlinks&piprop=thumbnail&pithumbsize=480"
        "&exintro=1&explaintext=1&exsentences=2&inprop=url&imlimit=10&ellimit=10"
        f"&titles={urllib.parse.quote(joined)}"
    )
    d = fetch_json(url, timeout=25)
    out = {}
    for p in d.get("query", {}).get("pages", {}).values():
        if "missing" in p:
            continue
        t = p.get("title", "")
        extract = (p.get("extract") or "").strip()
        low = (t + " " + extract).lower()
        if not any(k in low for k in ["museum", "collectie", "tentoonstelling", "expositie", "kasteel", "paleis", "bezoekerscentrum", "oudheidkamer", "galerie", "hortus", "sterrenwacht", "scheepvaart", "spoorweg"]):
            continue
        cand_file = ""
        for im in p.get("images", []):
            fn = im.get("title", "")
            if fn.lower().endswith((".jpg", ".jpeg")) and not SKIP_IMG_RE.search(fn):
                cand_file = fn
                break
        site_url = ""
        for el in p.get("extlinks", []):
            u = el.get("*", "")
            if u.startswith("http") and ".nl" in u and "wikipedia" not in u and "wikimedia" not in u:
                site_url = u
                break
        out[t] = {
            "title": t,
            "extract": extract[:260],
            "img": p.get("thumbnail", {}).get("source", ""),
            "cand_file": cand_file,
            "site_url": site_url,
            "url": p.get("fullurl", ""),
        }
    return out


def resolve_file_thumbs(file_titles: list[str]) -> dict:
    res = {}
    for i in range(0, len(file_titles), 40):
        batch = file_titles[i:i + 40]
        url = (
            "https://nl.wikipedia.org/w/api.php?action=query&format=json"
            "&prop=imageinfo&iiprop=url&iiurlwidth=480"
            f"&titles={urllib.parse.quote('|'.join(batch))}"
        )
        try:
            d = fetch_json(url, timeout=20)
            for p in d.get("query", {}).get("pages", {}).values():
                tu = p.get("imageinfo", [{}])[0].get("thumburl", "")
                if tu:
                    res[p.get("title", "")] = tu
        except Exception:
            pass
        time.sleep(0.2)
    return res


def main():
    raw = []
    for prov, page in PROVINCE_PAGES:
        try:
            items = get_province_museums(prov, page)
            raw.extend(items)
            print(f"✓ {prov}: {len(items)} regels")
        except Exception as e:
            print(f"⚠ {prov} fout: {e}")

    by_title = {}
    for title, city, prov in raw:
        if title not in by_title:
            by_title[title] = {"city": city, "prov": prov}

    titles = list(by_title.keys())
    enriched = {}
    for i in range(0, len(titles), 40):
        batch = titles[i:i + 40]
        try:
            enriched.update(enrich_batch(batch))
        except Exception as e:
            print(f"⚠ batch {i} fout: {e}")
        time.sleep(0.15)

    # 1. Los ontbrekende foto's op via Wikipedia-artikelafbeeldingen (in batches!)
    need_files = list({v["cand_file"] for v in enriched.values() if not v["img"] and v["cand_file"]})
    if need_files:
        file_thumbs = resolve_file_thumbs(need_files)
        for v in enriched.values():
            if not v["img"] and v["cand_file"] in file_thumbs:
                v["img"] = file_thumbs[v["cand_file"]]

    # 2. Los resterende ontbrekende foto's op via officiële museumwebsite og:image
    need_sites = [v for v in enriched.values() if not v["img"] and v["site_url"]]
    if need_sites:
        with ThreadPoolExecutor(max_workers=16) as ex:
            og_imgs = list(ex.map(fetch_og_image, [v["site_url"] for v in need_sites]))
        for v, img in zip(need_sites, og_imgs):
            if img:
                v["img"] = img

    museums = []
    for t, info in enriched.items():
        if not info["img"]:
            continue  # Alleen musea met een echte foto opnemen
        meta = by_title.get(t, {})
        city = meta.get("city") or meta.get("prov") or "Nederland"
        museums.append([t, city, meta.get("prov", ""), info["extract"], info["img"], info["site_url"] or info["url"]])

    museums.sort(key=lambda x: x[0].lower())
    out = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "count": len(museums),
        "with_photo": len(museums),
        "museums": museums,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"✅ {OUT_PATH}: {len(museums)} Nederlandse musea (100% met echte foto, {os.path.getsize(OUT_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
