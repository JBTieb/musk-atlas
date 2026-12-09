"""Merge a Canna Cabana store-locator export into data/plugins/hightide.json.

Input: a text file with one store per line, pipe-separated:
    handle|name|street|city|province|lat|lon
(the weekly update extracts this from cannacabana.com/pages/store-locator, see docs/WEEKLY_UPDATE.md).

New handles are added as operational stores; stores that vanished from the locator are marked
closed (never deleted, so the timeline keeps them). Known bad locator coordinates are corrected
in FIXES. Run:  python scripts/hightide_stores.py path/to/stores.txt
"""
import json
import math
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGIN = ROOT / "data" / "plugins" / "hightide.json"
LOCATOR = "https://cannacabana.com/pages/store-locator"

# The locator itself has a few wrong pins. Corrections: (lat, lon, precision, note).
FIXES = {
    # locator pin uses Tisdale's latitude; 5700 Mavis Rd is at Mavis Rd & Britannia Rd W
    "mavis": (43.6150, -79.6960, "approx", "locator pin was wrong; placed at Mavis Rd & Britannia Rd W"),
    # locator pin is a copy of the Huntsville store; using Lucan's town centre
    "lucan": (43.1847, -81.4004, "city", "locator pin was wrong; placed at Lucan town centre"),
    # locator pin duplicates the 584 Pembina Hwy store; 2589 Pembina Hwy is ~7 km further south
    "pembina-south": (49.8040, -97.1560, "approx", "locator pin was wrong; placed along 2589 Pembina Hwy"),
}

CANADA = (41.5, 70.0, -141.1, -52.5)  # lat min/max, lon min/max


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def slug(handle):
    return "hightide-store-" + "".join(ch if ch.isalnum() else "-" for ch in handle.lower()).strip("-")


def read_export(path):
    rows = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        parts = [p.strip() for p in line.split("|")]
        if len(parts) != 7 or parts[0] in ("BEGIN", "END"):
            continue
        handle, name, street, city, prov, lat, lon = parts
        rows.append({"handle": handle, "name": name, "street": street, "city": city, "region": prov, "lat": float(lat), "lon": float(lon)})
    return rows


def main():
    rows = read_export(sys.argv[1])
    if len(rows) < 100:
        sys.exit(f"only {len(rows)} stores parsed; refusing to merge a partial export")
    plugin = json.loads(PLUGIN.read_text(encoding="utf-8"))
    sites = plugin["sites"]
    by_id = {s["id"]: s for s in sites}
    today = date.today().isoformat()
    seen, added, warnings = set(), [], []
    first_import = not any(s.get("category") == "retail" for s in sites)

    for r in rows:
        sid = slug(r["handle"])
        seen.add(sid)
        lat, lon, precision, note = r["lat"], r["lon"], "exact", None
        if r["handle"] in FIXES:
            lat, lon, precision, note = FIXES[r["handle"]]
        if not (CANADA[0] <= lat <= CANADA[1] and CANADA[2] <= lon <= CANADA[3]):
            warnings.append(f"{sid}: outside Canada ({lat}, {lon})")
        name = r["name"].replace(" (META)", "")
        meta = "(META)" in r["name"]
        site = by_id.get(sid)
        fresh = {
            "id": sid,
            "name": f"{'Meta Cannabis' if meta else 'Canna Cabana'} — {name}",
            "company": "hightide",
            "category": "retail",
            "status": "operational",
            "lat": round(lat, 5), "lon": round(lon, 5), "precision": precision,
            "city": r["city"], "region": r["region"], "country": "Canada",
            "summary": f"{'Meta Cannabis Supply Co.' if meta else 'Canna Cabana'} cannabis store at {r['street']}, {r['city']}."
                       + (" Meta stores are run with First Nations partners." if meta else "")
                       + (f" Note: {note}." if note else ""),
            "sources": [f"https://cannacabana.com/pages/store/{r['handle']}", LOCATOR],
        }
        if site:
            for k in ("name", "lat", "lon", "precision", "city", "region", "summary"):
                site[k] = fresh[k]
            if site.get("status") == "closed":
                site["status"] = "operational"
        else:
            # on later runs a new handle means a new store: first seen in the locator this year
            fresh.update({"announced": None, "opened": None if first_import else date.today().year, "expected": None, "stats": [], "news": []})
            if not first_import:
                added.append(sid)
            sites.append(fresh)
            by_id[sid] = fresh

    closed = []
    for s in sites:
        if s["category"] == "retail" and s["id"].startswith("hightide-store-") and s["id"] not in seen and s["status"] != "closed":
            s["status"] = "closed"
            closed.append(s["id"])

    # same-city outliers usually mean a bad pin
    stores = [s for s in sites if s["id"].startswith("hightide-store-") and s["status"] != "closed"]
    for s in stores:
        same = [o for o in stores if o is not s and o["city"].lower() == s["city"].lower()]
        if same and min(km((s["lat"], s["lon"]), (o["lat"], o["lon"])) for o in same) > 60:
            warnings.append(f"{s['id']}: >60 km from every other {s['city']} store")
        dup = [o for o in stores if o is not s and km((s["lat"], s["lon"]), (o["lat"], o["lon"])) < 0.01]
        if dup:
            warnings.append(f"{s['id']}: same pin as {dup[0]['id']}")

    sites.sort(key=lambda s: (not s["id"].startswith("hightide-store-"), s["id"]))
    plugin["updated"] = today
    PLUGIN.write_text(json.dumps(plugin, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(rows)} stores in export · {len(added)} new · {len(closed)} marked closed")
    for a in added:
        print("  new:", a)
    for c in closed:
        print("  closed:", c)
    for w in warnings:
        print("  WARN", w)


if __name__ == "__main__":
    main()
