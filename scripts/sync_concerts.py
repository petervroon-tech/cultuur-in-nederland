#!/usr/bin/env python3
"""
Synchroniseert live cultuur- en concertdata uit heel Nederland naar concerts.json en apeldoorn.json.
Bronnen:
  1. The List Access (thelistaccess.nl/entity-map.json) — 1.000+ Nederlandse podia
  2. Bluescafe Apeldoorn (bluescafe.nl/wp-json/tribe/events/v1/events) — directe podium-API
  3. GIGANT Apeldoorn (gigant.nl/programma/?categorie=muziek) — directe podiumagenda (incl. foto & label)
  4. Podiuminfo Concert RSS (festivalinfo.nl/rss/PodiuminfoConcertRSS.xml) — actuele concertagenda
  5. Uit in Apeldoorn (uit.inapeldoorn.nl/agenda/) — alle cultuurcategorieën in Apeldoorn (incl. foto)
"""
import os
import re
import json
import html
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONCERTS_PATH = os.path.join(BASE_DIR, "concerts.json")
APELDOORN_PATH = os.path.join(BASE_DIR, "apeldoorn.json")

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; CultuurInNederland/1.2; +https://petervroon-tech.github.io/cultuur-in-nederland/)"}

NL_MONTHS = {
    "jan": 1, "feb": 2, "mrt": 3, "apr": 4, "mei": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "okt": 10, "nov": 11, "dec": 12,
}


def fetch_json(url: str, timeout: int = 60):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_text(url: str, timeout: int = 30) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="replace")


def parse_nl_date(token: str, ref_year: int, ref_month: int) -> str:
    m = re.search(r"(\d{1,2})\s+(jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)", token.lower())
    if not m:
        return ""
    day = int(m.group(1))
    mon = NL_MONTHS[m.group(2)]
    yr = ref_year + (1 if mon < ref_month - 2 else 0)
    return f"{yr:04d}-{mon:02d}-{day:02d}"


def load_thelistaccess(local_cache: str = "") -> tuple[list, str]:
    if local_cache and os.path.exists(local_cache):
        with open(local_cache, "r", encoding="utf-8") as f:
            data = json.load(f)
    else:
        data = fetch_json("https://thelistaccess.nl/entity-map.json", timeout=90)

    nodes = {n["id"]: n for n in data.get("nodes", [])}
    ev_venue, ev_city, ven_city, ev_ticket = {}, {}, {}, {}
    for e in data.get("edges", []):
        rel, fr, to = e.get("relation"), e.get("from"), e.get("to")
        if rel == "atVenue" and fr not in ev_venue:
            ev_venue[fr] = to
        elif rel == "inCity" and fr not in ev_city:
            ev_city[fr] = to
        elif rel == "locatedIn" and fr not in ven_city:
            ven_city[fr] = to
        elif rel == "forEvent" and to not in ev_ticket:
            ev_ticket[to] = nodes.get(fr, {})

    rows = []
    for nid, n in nodes.items():
        if n.get("type") != "Event":
            continue
        date_str = (n.get("date") or "")[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            continue
        title = (n.get("name") or "").strip()
        if not title:
            continue
        vid = ev_venue.get(nid, "")
        venue = (nodes.get(vid, {}).get("name") or "Onbekend podium").strip()
        cid = ev_city.get(nid) or ven_city.get(vid, "")
        city = (nodes.get(cid, {}).get("name") or "").strip()
        url = n.get("sourceUrl") or n.get("url") or ""
        lineup = n.get("lineup") or []
        info = ("Line-up: " + ", ".join(lineup[:6])) if lineup else ""
        st = n.get("status") or ""
        to = ev_ticket.get(nid, {})
        prijs = ""
        if st == "sold-out":
            prijs = "Uitverkocht"
        elif st == "cancelled":
            prijs = "Geannuleerd"
        elif to.get("name"):
            prijs = to["name"][:45]
        elif st == "tickets":
            prijs = "Tickets beschikbaar"
        rows.append([title, venue, city, date_str, url, "thelist", info, prijs, ""])

    return rows, data.get("observedAt", "")


def load_bluescafe() -> list:
    rows = []
    page = 1
    while page <= 10:
        url = f"https://bluescafe.nl/wp-json/tribe/events/v1/events?per_page=50&page={page}"
        d = fetch_json(url, timeout=20)
        events = d.get("events", [])
        if not events:
            break
        for ev in events:
            title = html.unescape((ev.get("title") or "").strip())
            date_str = (ev.get("start_date") or "")[:10]
            ev_url = ev.get("url") or "https://bluescafe.nl/agenda/"
            desc_raw = ev.get("excerpt") or ev.get("description") or ""
            info = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", desc_raw))).strip()[:220]
            prijs = (ev.get("cost") or "").strip()
            img = ev["image"].get("url", "") if isinstance(ev.get("image"), dict) else ""
            if title and re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
                rows.append([title, "Bluescafe", "Apeldoorn", date_str, ev_url, "bluescafe", info, prijs, img])
        if page >= int(d.get("total_pages", 1)):
            break
        page += 1
    return rows


def load_gigant() -> list:
    html_txt = fetch_text("https://www.gigant.nl/programma/?categorie=muziek", timeout=30)
    now = datetime.now(timezone.utc)
    ref_y, ref_m = now.year, now.month
    blocks = html_txt.split('class="post-item post-event')[1:]
    rows = []
    for blk in blocks:
        link_m = re.search(r'href="(https://www\.gigant\.nl/[^"]+)"', blk)
        img_m = re.search(r'<img[^>]+src="([^"]+)"', blk)
        title_m = re.search(r'<h3[^>]*>(.*?)</h3>', blk, re.S)
        moment_m = re.search(r'<div class="event-moment">(.*?)</div>', blk, re.S)
        label_m = re.search(r'<span class="label[^"]*">(.*?)</span>', blk, re.S)
        if not title_m or not moment_m:
            continue
        title = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", title_m.group(1)))).strip()
        moment = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", moment_m.group(1)))).strip()
        date_str = parse_nl_date(moment, ref_y, ref_m)
        if not title or not date_str:
            continue
        url = link_m.group(1) if link_m else "https://www.gigant.nl/programma/?categorie=muziek"
        img = img_m.group(1) if img_m else ""
        prijs = html.unescape(re.sub(r"<[^>]+>", "", label_m.group(1))).strip() if label_m else ""
        info = f"GIGANT Muziek · {moment}"
        rows.append([title, "GIGANT", "Apeldoorn", date_str, url, "gigant", info, prijs, img])
    return rows


def load_podiuminfo_rss() -> list:
    rows = []
    xml_txt = fetch_text("https://www.festivalinfo.nl/rss/PodiuminfoConcertRSS.xml", timeout=20)
    root = ET.fromstring(xml_txt)
    cur_year = datetime.now(timezone.utc).year
    cur_month = datetime.now(timezone.utc).month
    for item in root.findall("./channel/item"):
        raw_title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        m = re.match(r"^(\d{2})/(\d{2})\s*:\s*(.+?)\s*-\s*([^,-]+?),\s*([^,]+)$", raw_title)
        if not m:
            continue
        dd, mm, title, venue, city = m.groups()
        yr = cur_year + (1 if int(mm) < cur_month - 1 else 0)
        date_str = f"{yr}-{mm}-{dd}"
        rows.append([title.strip(), venue.strip(), city.strip(), date_str, link, "podiuminfo", "", "", ""])
    return rows


def parse_uit_page(html_txt: str, cat_label: str, ref_y: int, ref_m: int, fallback_date: str) -> list:
    items = re.findall(r'<a href="([^"]+)" class="calendar-list-item[^"]*">(.*?)</a>', html_txt, re.S)
    rows = []
    for url, body in items:
        img_m = re.search(r'<img[^>]+src="([^"]+)"', body)
        meta_m = re.search(r'<div class="list__meta">(.*?)</div>', body, re.S)
        title_m = re.search(r'<div class="calendar-list-item__title">(.*?)</div>', body, re.S)
        title_raw = re.sub(r"<span class=\"heading-label\">.*?</span>", "", title_m.group(1), flags=re.S) if title_m else ""
        title = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", title_raw))).strip()
        meta = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", meta_m.group(1)))).strip() if meta_m else ""
        parts = [p.strip() for p in meta.split(",")]
        venue = parts[-1] if len(parts) > 1 and parts[-1] else "Apeldoorn"
        date_str = parse_nl_date(meta, ref_y, ref_m) or fallback_date
        img = img_m.group(1) if img_m else ""
        info = f"{cat_label} · {meta}" if cat_label else meta
        if title:
            rows.append([title, venue, "Apeldoorn", date_str, url, "uitinapeldoorn", info, "", img])
    return rows


def load_uit_in_apeldoorn() -> tuple[list, list]:
    now = datetime.now(timezone.utc)
    ref_y, ref_m = now.year, now.month
    fallback = f"{ref_y:04d}-{ref_m:02d}-{now.day:02d}"
    pages = [
        ("", "Uitagenda"),
        ("?category=muziek-film", "Muziek & Film"),
        ("?category=theater-dans-cabaret", "Theater, dans & cabaret"),
        ("?category=exposities-workshops", "Exposities & Workshops"),
        ("?category=uitgaan", "Uitgaan"),
        ("?category=evenementen", "Evenementen"),
    ]
    all_uit = []
    music_uit = []
    for qs, label in pages:
        try:
            html_txt = fetch_text(f"https://uit.inapeldoorn.nl/agenda/{qs}", timeout=30)
            parsed = parse_uit_page(html_txt, label, ref_y, ref_m, fallback)
            all_uit.extend(parsed)
            if "muziek-film" in qs or "uitgaan" in qs:
                music_uit.extend(parsed)
        except Exception as e:
            print(f"⚠ Uit in Apeldoorn ({qs}) fout: {e}")
    return all_uit, music_uit


def dedupe_rows(rows: list) -> list:
    seen = set()
    out = []
    for r in rows:
        key = (r[0].lower()[:40], r[3], r[1].lower()[:20])
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
    return out


def main():
    all_rows = []
    sources_info = {}

    local_cache = "/tmp/entity-map.json" if os.path.exists("/tmp/entity-map.json") else ""
    try:
        tl_rows, obs = load_thelistaccess(local_cache=local_cache)
        all_rows.extend(tl_rows)
        sources_info["thelistaccess"] = {"count": len(tl_rows), "observedAt": obs}
        print(f"✓ The List Access: {len(tl_rows)} events")
    except Exception as e:
        print(f"⚠ The List Access fout: {e}")

    try:
        bc_rows = load_bluescafe()
        all_rows.extend(bc_rows)
        sources_info["bluescafe"] = {"count": len(bc_rows)}
        print(f"✓ Bluescafe Apeldoorn: {len(bc_rows)} events")
    except Exception as e:
        print(f"⚠ Bluescafe fout: {e}")

    try:
        gig_rows = load_gigant()
        all_rows.extend(gig_rows)
        sources_info["gigant"] = {"count": len(gig_rows)}
        print(f"✓ GIGANT Apeldoorn: {len(gig_rows)} muziek-events")
    except Exception as e:
        print(f"⚠ GIGANT fout: {e}")

    try:
        pi_rows = load_podiuminfo_rss()
        all_rows.extend(pi_rows)
        sources_info["podiuminfo"] = {"count": len(pi_rows)}
        print(f"✓ Podiuminfo RSS: {len(pi_rows)} events")
    except Exception as e:
        print(f"⚠ Podiuminfo fout: {e}")

    uit_all, uit_music = load_uit_in_apeldoorn()
    all_rows.extend(uit_music)
    sources_info["uitinapeldoorn"] = {"count": len(uit_all)}
    print(f"✓ Uit in Apeldoorn (alle categorieën): {len(uit_all)} events")

    deduped = dedupe_rows(all_rows)
    deduped.sort(key=lambda r: (r[3], r[2], r[1], r[0]))
    venues = {r[1] for r in deduped if r[1]}
    cities = {r[2] for r in deduped if r[2]}

    now_iso = datetime.now(timezone.utc).isoformat()
    out = {
        "updated_at": now_iso,
        "events_count": len(deduped),
        "venues_count": len(venues),
        "cities_count": len(cities),
        "sources": sources_info,
        "events": deduped,
    }
    with open(CONCERTS_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"✅ {CONCERTS_PATH}: {len(deduped)} events ({os.path.getsize(CONCERTS_PATH)/1024:.1f} KB)")

    ap_rows = uit_all + [r for r in deduped if r[2].lower() == "apeldoorn"]
    ap_deduped = dedupe_rows(ap_rows)
    ap_deduped.sort(key=lambda r: (r[3], r[1], r[0]))

    ap_out = {
        "updated_at": now_iso,
        "events_count": len(ap_deduped),
        "venues_count": len({r[1] for r in ap_deduped if r[1]}),
        "events": ap_deduped,
    }
    with open(APELDOORN_PATH, "w", encoding="utf-8") as f:
        json.dump(ap_out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"✅ {APELDOORN_PATH}: {len(ap_deduped)} events ({os.path.getsize(APELDOORN_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
