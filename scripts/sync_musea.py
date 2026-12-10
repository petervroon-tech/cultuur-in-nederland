#!/usr/bin/env python3
"""
Haalt alle musea in alle 12 Nederlandse provincies op via de Nederlandse Wikipedia API
(Lijst van musea in <provincie>), inclusief beschrijving, foto en artikel-link,
en schrijft het resultaat naar musea.json.
"""
import os
import re
import json
import urllib.request
import urllib.parse
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(BASE_DIR, "musea.json")
HEADERS = {"User-Agent": "CultuurInNederland/1.0 (+https://petervroon-tech.github.io/cultuur-in-nederland/)"}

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

# Woorden die zeker geen museum zijn (provincies, lijstpagina's, algemene begrippen)
SKIP_RE = re.compile(
    r"^(Lijst van|Provincie|Nederland|Drenthe|Flevoland|Friesland|Gelderland|Groningen|Limburg|Noord-Brabant|Noord-Holland|Overijssel|Utrecht|Zeeland|Zuid-Holland|Museumkaart|Museumvereniging)",
    re.I,
)


def fetch_json(url: str, timeout: int = 20):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def get_province_museums(province: str, page: str) -> list[tuple[str, str, str]]:
    """Parseert wiki-wikitext van een provinciale museumlijst voor (museum_titel, plaats, provincie)."""
    url = f"https://nl.wikipedia.org/w/api.php?action=parse&page={urllib.parse.quote(page)}&prop=wikitext&format=json"
    d = fetch_json(url)
    wt = d.get("parse", {}).get("wikitext", {}).get("*", "")
    found = []
    # Zoek lijst-regels (* [[Museumnaam]] ... of tabelrijen | [[Museumnaam]] || [[Plaats]])
    for line in wt.splitlines():
        if not (line.startswith("*") or line.startswith("|")):
            continue
        links = re.findall(r"\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]", line)
        if not links:
            continue
        # Eerste link is meestal het museum (tenzij het een plaatsnaam is gevolgd door museum)
        title = links[0][0].strip()
        if SKIP_RE.match(title) or ":" in title:
            continue
        # Zoek of het een museum/kasteel/buitenplaats/centrum/galerie/erfgoed is of in museumlijst staat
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
        "&prop=pageimages|extracts|info&piprop=thumbnail&pithumbsize=480"
        "&exintro=1&explaintext=1&exsentences=2&inprop=url"
        f"&titles={urllib.parse.quote(joined)}"
    )
    d = fetch_json(url, timeout=25)
    out = {}
    for p in d.get("query", {}).get("pages", {}).values():
        if "missing" in p:
            continue
        t = p.get("title", "")
        extract = (p.get("extract") or "").strip()
        # Filter niet-musea uit (bijv. losse plaatsnamen zonder museum in de samenvatting)
        low = (t + " " + extract).lower()
        if not any(k in low for k in ["museum", "collectie", "tentoonstelling", "expositie", "kasteel", "paleis", "bezoekerscentrum", "oudheidkamer", "galerie", "hortus", "sterrenwacht", "scheepvaart", "spoorweg"]):
            continue
        out[t] = {
            "title": t,
            "extract": extract[:260],
            "img": p.get("thumbnail", {}).get("source", ""),
            "url": p.get("fullurl", ""),
        }
    return out


def main():
    raw = []
    for prov, page in PROVINCE_PAGES:
        try:
            items = get_province_museums(prov, page)
            raw.extend(items)
            print(f"✓ {prov}: {len(items)} regels")
        except Exception as e:
            print(f"⚠ {prov} fout: {e}")

    # Dedupliceer op titel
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

    museums = []
    for t, info in enriched.items():
        meta = by_title.get(t, {})
        city = meta.get("city") or meta.get("prov") or "Nederland"
        # [naam, stad, provincie, info, foto, url]
        museums.append([t, city, meta.get("prov", ""), info["extract"], info["img"], info["url"]])

    museums.sort(key=lambda x: x[0].lower())
    out = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "count": len(museums),
        "with_photo": sum(1 for m in museums if m[4]),
        "museums": museums,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"✅ {OUT_PATH}: {len(museums)} Nederlandse musea ({out['with_photo']} met foto, {os.path.getsize(OUT_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
