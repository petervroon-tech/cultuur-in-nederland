#!/usr/bin/env python3
"""
Haalt lokale, regionale en jaarlijks terugkerende Nederlandse evenementen en tradities op
via de Nederlandse Wikipedia API (categorieën Evenement, Festival, Immaterieel Erfgoed,
Bloemencorso en de lijstpagina's), inclusief beschrijving, echte foto en link -> regio.json.
"""
import os
import re
import json
import time
import urllib.request
import urllib.parse
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(BASE_DIR, "regio.json")
HEADERS = {"User-Agent": "CultuurInNederland/1.2 (+https://petervroon-tech.github.io/cultuur-in-nederland/)"}

CATEGORIES = [
    "Categorie:Evenement_in_Nederland",
    "Categorie:Festival_in_Nederland",
    "Categorie:Immaterieel_cultureel_erfgoed_in_Nederland",
    "Categorie:Bloemencorso_in_Nederland",
]
LIST_PAGES = [
    "Lijst_van_landelijke_evenementen_in_Nederland",
    "Inventaris_Immaterieel_Cultureel_Erfgoed_Nederland",
]
SKIP_RE = re.compile(
    r"^(Lijst van|Inventaris|Categorie:|Nederland|Nederlandse|UNESCO|Immaterieel|Wikipedia:|Portaal:)",
    re.I,
)
SKIP_IMG_RE = re.compile(r"(commons-logo|flag_of|locator|map|wappen|coat_of_arms|icon|symbol|pictogram)", re.I)


def fetch_json(url: str, timeout: int = 20):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def get_cat_members(cat: str) -> list[str]:
    u = (
        "https://nl.wikipedia.org/w/api.php?action=query&list=categorymembers"
        f"&cmnamespace=0&cmlimit=150&format=json&cmtitle={urllib.parse.quote(cat)}"
    )
    d = fetch_json(u)
    return [x["title"] for x in d.get("query", {}).get("categorymembers", []) if not SKIP_RE.match(x["title"])]


def get_list_links(page: str) -> list[str]:
    u = f"https://nl.wikipedia.org/w/api.php?action=parse&page={urllib.parse.quote(page)}&prop=wikitext&format=json"
    d = fetch_json(u)
    wt = d.get("parse", {}).get("wikitext", {}).get("*", "")
    titles = []
    for line in wt.splitlines():
        if not (line.startswith("*") or line.startswith("|")):
            continue
        links = re.findall(r"\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]", line)
        if links:
            t = links[0][0].strip()
            if not SKIP_RE.match(t) and ":" not in t:
                titles.append(t)
    return titles


def enrich_batch(titles: list[str]) -> list[dict]:
    u = (
        "https://nl.wikipedia.org/w/api.php?action=query&format=json"
        "&prop=pageimages|extracts|info|extlinks&piprop=thumbnail&pithumbsize=540"
        "&exintro=1&explaintext=1&exsentences=2&inprop=url&ellimit=8"
        f"&titles={urllib.parse.quote('|'.join(titles))}"
    )
    d = fetch_json(u, timeout=25)
    out = []
    for p in d.get("query", {}).get("pages", {}).values():
        if "missing" in p:
            continue
        t = p.get("title", "")
        img = p.get("thumbnail", {}).get("source", "")
        if not img or SKIP_IMG_RE.search(img):
            continue
        extract = (p.get("extract") or "").strip()
        if not extract:
            continue
        low = (t + " " + extract).lower()
        if any(bad in low for bad in ["belgië", "belgisch", "vlaanderen", "duitsland", "duitse"]) and "nederland" not in low:
            continue
        site_url = ""
        for el in p.get("extlinks", []):
            eu = el.get("*", "")
            if eu.startswith("http") and ".nl" in eu and "wikipedia" not in eu and "wikimedia" not in eu:
                site_url = eu
                break
        # Probeer regio/plaats uit tekst te halen
        m_city = re.search(r"\bin\s+([A-Z][a-zA-Zéëïöü\-' ]{2,22})", extract)
        regio = m_city.group(1).strip() if m_city else "Nederland"
        out.append({
            "title": t,
            "regio": regio,
            "extract": extract[:240],
            "img": img,
            "url": site_url or p.get("fullurl", ""),
        })
    return out


def main():
    all_titles = []
    for c in CATEGORIES:
        try:
            items = get_cat_members(c)
            all_titles.extend(items)
            print(f"✓ {c}: {len(items)}")
        except Exception as e:
            print(f"⚠ {c}: {e}")
        time.sleep(0.25)

    for lp in LIST_PAGES:
        try:
            items = get_list_links(lp)
            all_titles.extend(items)
            print(f"✓ {lp}: {len(items)}")
        except Exception as e:
            print(f"⚠ {lp}: {e}")
        time.sleep(0.25)

    unique = list(dict.fromkeys(all_titles))
    enriched = []
    for i in range(0, len(unique), 40):
        batch = unique[i:i + 40]
        try:
            enriched.extend(enrich_batch(batch))
        except Exception as e:
            print(f"⚠ batch {i}: {e}")
        time.sleep(0.2)

    cur_year = datetime.now(timezone.utc).year
    rows = []
    for it in enriched:
        # [titel, locatie/organisatie, regio, start, eind, omschrijving, foto, credit, url]
        rows.append([
            it["title"],
            it["regio"],
            it["regio"],
            f"{cur_year}-01-01",
            f"{cur_year + 1}-12-31",
            it["extract"],
            it["img"],
            "Wikimedia Commons / Wikipedia",
            it["url"],
        ])

    rows.sort(key=lambda x: x[0].lower())
    seen_titles = {r[0].lower()[:35] for r in rows}

    # Voeg ook eenmalige festivals & gebeurtenissen toe uit concerts.json en apeldoorn.json (met echte foto)
    ev_pat = re.compile(
        r"\b(festival|festijn|editie|open air|weekender|koningsdag|bevrijdings|jubileum|anniversary|gala|nacht van|lichtjes|markt|fair|corso|carnaval|vierdaagse|pride|sail|herdenking|jaarwisseling|oudejaars|nieuwjaars|kerst)\b",
        re.I,
    )
    for fname in ("concerts.json", "apeldoorn.json"):
        fpath = os.path.join(BASE_DIR, fname)
        if not os.path.exists(fpath):
            continue
        try:
            evs = json.load(open(fpath, encoding="utf-8")).get("events", [])
            for r in evs:
                # [titel, podium, stad, datum, url, bron, info, prijs, foto]
                titel, podium, stad, datum, url, bron, info, prijs, foto = r
                if not foto or not (ev_pat.search(titel) or ev_pat.search(podium)):
                    continue
                k = titel.lower()[:35]
                if k in seen_titles:
                    continue
                seen_titles.add(k)
                rows.append([
                    titel,
                    podium,
                    stad or "Nederland",
                    datum,
                    datum,
                    info or f"Eenmalig festival of evenement bij {podium} ({stad}).",
                    foto,
                    bron,
                    url,
                ])
        except Exception as e:
            print(f"⚠ {fname} fout: {e}")

    out = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "count": len(rows),
        "events": rows,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"✅ {OUT_PATH}: {len(rows)} lokale, eenmalige & jaarlijkse evenementen (100% met echte foto, {os.path.getsize(OUT_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
