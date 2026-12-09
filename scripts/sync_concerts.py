#!/usr/bin/env python3
"""
Synchroniseert live cultuur- en concertdata uit heel Nederland naar concerts.json en apeldoorn.json.
Bronnen:
  1. The List Access (thelistaccess.nl/entity-map.json) — 1.000+ Nederlandse podia
  2. Bluescafe Apeldoorn (bluescafe.nl/wp-json/tribe/events/v1/events) — directe podium-API
  3. Grote Kerk Apeldoorn (vriendenvandegrotekerk.nl/wp-json/tribe/events/v1/events) — directe concert-API
  4. GIGANT Apeldoorn (gigant.nl/programma/?categorie=muziek) — directe podiumagenda
  5. Café de Flierefluiter (cafedeflierefluiter.nl/agenda/) — live agenda
  6. Puik Bieren (puikbieren.nl/agenda-nieuws/) — live agenda
  7. Podiuminfo Concert RSS (festivalinfo.nl/rss/PodiuminfoConcertRSS.xml) — actuele concertagenda
  8. Uit in Apeldoorn (uit.inapeldoorn.nl/agenda/) — alle cultuurcategorieën in Apeldoorn
"""
import os
import re
import json
import html
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONCERTS_PATH = os.path.join(BASE_DIR, "concerts.json")
APELDOORN_PATH = os.path.join(BASE_DIR, "apeldoorn.json")
PHOTO_CACHE_PATH = os.path.join(BASE_DIR, "scripts", "photo_cache.json")

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; CultuurInNederland/1.3; +https://petervroon-tech.github.io/cultuur-in-nederland/)"}

NL_MONTHS = {
    "jan": 1, "januari": 1, "feb": 2, "februari": 2, "mrt": 3, "maart": 3,
    "apr": 4, "april": 4, "mei": 5, "jun": 6, "juni": 6, "jul": 7, "juli": 7,
    "aug": 8, "augustus": 8, "sep": 9, "september": 9, "okt": 10, "oktober": 10,
    "nov": 11, "november": 11, "dec": 12, "december": 12,
}


NON_NL_CITIES = {
    "antwerpen", "brussel", "brussels", "gent", "genk", "leuven", "hasselt", "brugge",
    "oostende", "kortrijk", "luik", "liège", "liege", "namen", "namur", "charleroi",
    "mechelen", "maasmechelen", "aalst", "roeselare", "sint-niklaas", "turnhout",
    "mons", "lokeren", "tienen", "waregem", "torhout", "ieper", "knokke", "blankenberge",
    "dendermonde", "geel", "mol", "diest", "tongeren", "verviers", "arlon", "wavre",
    "luxemburg", "luxembourg", "dudelange", "esch-sur-alzette", "differdange",
    "keulen", "köln", "koln", "düsseldorf", "dusseldorf", "oberhausen", "berlijn",
    "berlin", "hamburg", "münchen", "munich", "aken", "aachen", "münster", "munster",
    "essen", "bochum", "dortmund", "gronau", "kleve", "kleef", "krefeld", "duisburg",
    "mönchengladbach", "emmerich", "bremen", "hannover", "frankfurt", "stuttgart",
}


def is_dutch_location(city: str, country: str = "") -> bool:
    if country and country.upper() != "NL":
        return False
    c = (city or "").strip().lower()
    if c in NON_NL_CITIES:
        return False
    return True


def fetch_json(url: str, timeout: int = 60):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_text(url: str, timeout: int = 30) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="replace")


def parse_nl_date(token: str, ref_year: int, ref_month: int) -> str:
    m = re.search(
        r"(\d{1,2})\s+(januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|jan|feb|mrt|apr|jun|jul|aug|sep|okt|nov|dec)(?:\s+(\d{4}))?",
        token.lower(),
    )
    if not m:
        return ""
    day = int(m.group(1))
    mon = NL_MONTHS[m.group(2)]
    yr = int(m.group(3)) if m.group(3) else ref_year + (1 if mon < ref_month - 2 else 0)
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
        vnode = nodes.get(vid, {})
        venue = (vnode.get("name") or "Onbekend podium").strip()
        country = (vnode.get("address") or {}).get("addressCountry", "")
        cid = ev_city.get(nid) or ven_city.get(vid, "")
        city = (nodes.get(cid, {}).get("name") or "").strip()
        if not is_dutch_location(city, country):
            continue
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


def load_tribe_venue(base_url: str, venue_name: str, src_key: str) -> list:
    rows = []
    page = 1
    while page <= 10:
        url = f"{base_url}/wp-json/tribe/events/v1/events?per_page=50&page={page}"
        d = fetch_json(url, timeout=20)
        events = d.get("events", [])
        if not events:
            break
        for ev in events:
            title = html.unescape((ev.get("title") or "").strip())
            date_str = (ev.get("start_date") or "")[:10]
            ev_url = ev.get("url") or base_url
            desc_raw = ev.get("excerpt") or ev.get("description") or ""
            info = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", desc_raw))).strip()[:220]
            prijs = html.unescape((ev.get("cost") or "").strip())
            img = ev["image"].get("url", "") if isinstance(ev.get("image"), dict) else ""
            if title and re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
                rows.append([title, venue_name, "Apeldoorn", date_str, ev_url, src_key, info, prijs, img])
        if page >= int(d.get("total_pages", 1)):
            break
        page += 1
    return rows


def load_gigant(categorie: str = "muziek", label_prefix: str = "GIGANT Muziek", src_key: str = "gigant") -> list:
    html_txt = fetch_text(f"https://www.gigant.nl/programma/?categorie={categorie}", timeout=30)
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
        url = link_m.group(1) if link_m else f"https://www.gigant.nl/programma/?categorie={categorie}"
        img = img_m.group(1) if img_m else ""
        prijs = html.unescape(re.sub(r"<[^>]+>", "", label_m.group(1))).strip() if label_m else ""
        rows.append([title, "GIGANT", "Apeldoorn", date_str, url, src_key, f"{label_prefix} · {moment}", prijs, img])
    return rows


def load_flierefluiter() -> list:
    html_txt = fetch_text("https://cafedeflierefluiter.nl/agenda/", timeout=30)
    blocks = html_txt.split("evo_event_schema")[1:]
    rows = []
    for blk in blocks:
        url_m = re.search(r"itemprop='url'\s+href='([^']+)'", blk)
        name_m = re.search(r"itemprop='name'\s*>([^<]+)</span>", blk)
        img_m = re.search(r"itemprop='image'\s+content='([^']+)'", blk)
        desc_m = re.search(r"itemprop='description'\s+content='([^']*)'", blk)
        dt_m = re.search(r"itemprop='startDate'\s+content='(\d{4}-\d{2}-\d{2})", blk)
        if not name_m or not dt_m:
            continue
        title = html.unescape(name_m.group(1)).strip()
        info = html.unescape(re.sub(r"\s+", " ", desc_m.group(1))).strip()[:220] if desc_m else ""
        rows.append([
            title, "Café de Flierefluiter", "Apeldoorn", dt_m.group(1),
            url_m.group(1) if url_m else "https://cafedeflierefluiter.nl/agenda/",
            "flierefluiter", info, "", img_m.group(1) if img_m else ""
        ])
    return rows


def load_puik() -> list:
    html_txt = fetch_text("https://puikbieren.nl/agenda-nieuws/", timeout=20)
    now = datetime.now(timezone.utc)
    blocks = html_txt.split('<div class="titels-wrapper">')[1:]
    rows = []
    for blk in blocks:
        dt_m = re.search(r'<small>.*?</i>\s*([^<]+)</small>', blk, re.S)
        a_m = re.search(r'<h3 class="titel"><a href="([^"]+)"[^>]*>(.*?)</a></h3>', blk, re.S)
        if not dt_m or not a_m:
            continue
        date_str = parse_nl_date(dt_m.group(1), now.year, now.month)
        title = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", a_m.group(2)))).strip()
        if title and date_str:
            rows.append([title, "Puik Bieren", "Apeldoorn", date_str, a_m.group(1), "puik", "Brouwerij & Proeflokaal Puik", "", ""])
    return rows


def load_apeldoorn_kroegen_vaste_reeksen() -> list:
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return [
        ["Live Sunday Sessions (wekelijks)", "De Babbel", "Apeldoorn", today_str, "https://babbelapeldoorn.nl/live-sunday-sessions/", "kroeg", "Elke zondagmiddag live muziek op het Caterplein.", "Gratis entree", ""],
        ["Live muziek op zondag", "Café Het Oude Huis", "Apeldoorn", today_str, "https://cafehetoudehuis.nl/live-muziek-op-zondag-rene-bishop/", "kroeg", "Zondagmiddagborrel met live muziek en artiesten.", "Gratis entree", ""],
        ["Nieuws op zondag (live optredens)", "Het Nieuws van Apeldoorn", "Apeldoorn", today_str, "https://nieuwsvanapeldoorn.nl/live-flavium/", "kroeg", "Regelmatige zondagmiddag live-optredens aan het Leienplein.", "Gratis entree", ""],
        ["Live pianomuziek (do t/m za)", "Toffer Pianobar", "Apeldoorn", today_str, "https://tofferpianobar.nl/", "kroeg", "Elke donderdag t/m zaterdag live piano en verzoekjes aan het Caterplein.", "", ""],
        ["Rembrandt Live (wijn & jazz)", "Rembrandt Wijnbar", "Apeldoorn", today_str, "https://rembrandtvanwijn.nl/", "kroeg", "Regelmatige avonden met live jazz en wijnproeverijen.", "", ""],
    ]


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
        if not is_dutch_location(city):
            continue
        yr = cur_year + (1 if int(mm) < cur_month - 1 else 0)
        rows.append([title.strip(), venue.strip(), city.strip(), f"{yr}-{mm}-{dd}", link, "podiuminfo", "", "", ""])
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
    all_uit, music_uit = [], []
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


def fetch_og_image(url: str) -> str:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
        with urllib.request.urlopen(req, timeout=4) as resp:
            h = resp.read(160000).decode("utf-8", errors="replace")
            m = re.search(r'<meta[^>]+property=["\'](?:og:image|twitter:image)["\'][^>]+content=["\']([^"\']+)["\']', h, re.I)
            if not m:
                m = re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\'](?:og:image|twitter:image)["\']', h, re.I)
            if not m:
                m = re.search(r'"image"\s*:\s*"(https://www\.festivalinfo\.nl/img/artist/[^"]+)"', h)
            img = html.unescape(m.group(1)).strip() if m else ""
            if img.startswith("//"):
                img = "https:" + img
            return img if img.startswith("http") else ""
    except Exception:
        return ""


def enrich_event_photos(rows: list, max_new: int = 5000) -> None:
    cache = {}
    if os.path.exists(PHOTO_CACHE_PATH):
        try:
            with open(PHOTO_CACHE_PATH, "r", encoding="utf-8") as f:
                cache = json.load(f)
        except Exception:
            cache = {}

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    # Prioriteer komende events in Rotterdam en daarna overige komende Nederlandse events
    need = []
    seen_urls = set()
    for r in sorted(rows, key=lambda x: (0 if x[2].lower() == "rotterdam" else 1, x[3])):
        url = r[4]
        if r[8] or r[3] < today_str or not url.startswith("http"):
            continue
        if url in cache:
            if cache[url]:
                r[8] = cache[url]
            continue
        if url not in seen_urls and len(need) < max_new:
            seen_urls.add(url)
            need.append(url)

    if need:
        with ThreadPoolExecutor(max_workers=32) as ex:
            results = list(ex.map(fetch_og_image, need))
        for u, img in zip(need, results):
            cache[u] = img
        with open(PHOTO_CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))

    for r in rows:
        if not r[8] and r[4] in cache and cache[r[4]]:
            r[8] = cache[r[4]]
    filled = sum(1 for r in rows if r[8])
    print(f"✓ Eventfoto's verrijkt: {filled} events met foto (nieuw opgehaald: {len(need)})")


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
    for label, fn in [
        ("thelistaccess", lambda: load_thelistaccess(local_cache=local_cache)),
        ("bluescafe", lambda: (load_tribe_venue("https://bluescafe.nl", "Bluescafe", "bluescafe"), "")),
        ("grotekerk", lambda: (load_tribe_venue("https://vriendenvandegrotekerk.nl", "Grote Kerk Apeldoorn", "grotekerk"), "")),
        ("gigant", lambda: (load_gigant(), "")),
        ("flierefluiter", lambda: (load_flierefluiter(), "")),
        ("puik", lambda: (load_puik(), "")),
        ("kroegen", lambda: (load_apeldoorn_kroegen_vaste_reeksen(), "")),
        ("podiuminfo", lambda: (load_podiuminfo_rss(), "")),
    ]:
        try:
            rows, obs = fn()
            all_rows.extend(rows)
            sources_info[label] = {"count": len(rows)}
            if obs:
                sources_info[label]["observedAt"] = obs
            print(f"✓ {label}: {len(rows)} events")
        except Exception as e:
            print(f"⚠ {label} fout: {e}")

    uit_all, uit_music = load_uit_in_apeldoorn()
    gig_films = []
    try:
        gig_films = load_gigant("film", "GIGANT Film", "gigantfilm")
        sources_info["gigantfilm"] = {"count": len(gig_films)}
        print(f"✓ gigantfilm: {len(gig_films)} events")
    except Exception as e:
        print(f"⚠ gigantfilm fout: {e}")

    all_rows.extend(uit_music)
    sources_info["uitinapeldoorn"] = {"count": len(uit_all)}
    print(f"✓ Uit in Apeldoorn: {len(uit_all)} events")

    deduped = dedupe_rows([r for r in all_rows if is_dutch_location(r[2])])
    enrich_event_photos(deduped, max_new=5000)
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

    ap_rows = uit_all + gig_films + [r for r in deduped if r[2].lower() == "apeldoorn"]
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
