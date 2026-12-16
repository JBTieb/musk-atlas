"""Validate the curated data files against docs/DATA_SCHEMA.md.

Usage: python scripts/validate_data.py      (exit code 1 on errors; warnings are printed only)
Run this after every data edit, and always before committing.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

COMPANIES = {"spacex", "starlink", "tesla", "xai", "x", "neuralink", "boring"}
CATEGORIES = {"launch-site", "landing-site", "factory", "hq", "office", "r-and-d", "test-site", "data-center",
              "ground-station", "power", "mine-refinery", "port", "tunnel", "clinical", "retail", "other"}
STATUSES = {"operational", "construction", "planned", "paused", "closed"}
PRECISION = {"exact", "approx", "city"}
DATE_RE = re.compile(r"^\d{4}(-\d{2}(-\d{2})?)?$")

errors, warnings = [], []
SITE_IDS = {}


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def load(path):
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        err(f"{path.name}: has a UTF-8 BOM")
        raw = raw[3:]
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception as e:  # noqa: BLE001
        err(f"{path.name}: invalid JSON ({e})")
        return None


def plugin_docs():
    """(rel path, doc) for every plugin listed in config.json; registers plugin company ids."""
    out = []
    for p in (load(DATA / "config.json") or {}).get("plugins", []):
        path = DATA / p.get("file", "")
        if not path.is_file():
            err(f"config lists missing plugin file {p.get('file')}")
            continue
        doc = load(path)
        if not doc:
            continue
        co = doc.get("company") or {}
        if not co.get("id") or not co.get("name") or not re.match(r"^#[0-9a-fA-F]{6}$", str(co.get("color", ""))):
            err(f"{p['file']}: company needs id, name and a #rrggbb color")
            continue
        if co["id"] in COMPANIES and co["id"] not in PLUGIN_IDS:
            err(f"{p['file']}: plugin id {co['id']!r} clashes with a built-in company")
        COMPANIES.add(co["id"])
        PLUGIN_IDS.add(co["id"])
        out.append((p["file"], doc))
    return out


PLUGIN_IDS = set()
PLUGINS = plugin_docs()


def check_sites():
    config = load(DATA / "config.json") or {}
    ids = SITE_IDS
    for rel in config.get("site_files", []) + [rel for rel, _ in PLUGINS]:
        path = DATA / rel
        if not path.exists():
            err(f"config lists missing file {rel}")
            continue
        doc = load(path)
        if not doc:
            continue
        for i, s in enumerate(doc.get("sites", [])):
            where = f"{rel}[{i}] {s.get('id', '?')}"
            for f in ("id", "name", "company", "category", "status", "lat", "lon", "precision"):
                if s.get(f) in (None, ""):
                    err(f"{where}: missing {f}")
            if s.get("id") in ids:
                err(f"{where}: duplicate id (also in {ids[s['id']]})")
            ids[s.get("id")] = rel
            if s.get("company") not in COMPANIES:
                err(f"{where}: bad company {s.get('company')!r}")
            if s.get("category") not in CATEGORIES:
                err(f"{where}: bad category {s.get('category')!r}")
            if s.get("status") not in STATUSES:
                err(f"{where}: bad status {s.get('status')!r}")
            if s.get("precision") not in PRECISION:
                err(f"{where}: bad precision {s.get('precision')!r}")
            lat, lon = s.get("lat"), s.get("lon")
            if not isinstance(lat, (int, float)) or not -90 <= lat <= 90:
                err(f"{where}: bad lat {lat!r}")
            if not isinstance(lon, (int, float)) or not -180 <= lon <= 180:
                err(f"{where}: bad lon {lon!r}")
            if lat == 0 and lon == 0:
                err(f"{where}: coordinates are 0,0")
            if not s.get("sources"):
                err(f"{where}: no sources")
            for y in ("announced", "opened"):
                v = s.get(y)
                if v is not None and not (isinstance(v, int) and 1990 <= v <= 2040):
                    err(f"{where}: bad {y} {v!r}")
            if s.get("status") == "operational" and not s.get("opened") and s.get("category") not in ("ground-station", "retail"):
                warn(f"{where}: operational without 'opened' year (timeline will only show it today)")
            if s.get("opened") and s.get("announced") and s["announced"] > s["opened"]:
                warn(f"{where}: announced after opened")
            for n in s.get("news", []):
                if not DATE_RE.match(str(n.get("date", ""))) or not str(n.get("url", "")).startswith("http"):
                    err(f"{where}: bad news item {n}")
            if "path" in s:
                p = s["path"]
                if not isinstance(p, list) or len(p) < 2 or not all(isinstance(c, list) and len(c) == 2 for c in p):
                    err(f"{where}: bad path")
            if s.get("parent") and s["parent"] not in ids and s["parent"] not in {x.get("id") for x in doc["sites"]}:
                warn(f"{where}: parent {s['parent']} not found (yet)")
    return len(ids)


def check_financials():
    path = DATA / "financials.json"
    if not path.exists():
        warn("financials.json missing")
        return 0
    doc = load(path)
    if not doc:
        return 0
    companies = list(doc.get("companies", []))
    for rel, pdoc in PLUGINS:
        if pdoc.get("financials"):
            companies.append({**pdoc["financials"], "id": pdoc["company"]["id"]})
    for c in companies:
        cid = c.get("id")
        if cid not in COMPANIES:
            err(f"financials: bad company id {cid!r}")
        for q in c.get("quarterly", []):
            if not re.match(r"^\d{4}-Q[1-4]$", str(q.get("period", ""))):
                err(f"financials {cid}: bad quarter period {q.get('period')!r}")
        for key in ("annual", "quarterly"):
            for row in c.get(key, []):
                for k, v in row.items():
                    if k in ("revenue", "net_income", "free_cash_flow", "operating_cash_flow", "capex", "cash") and v is not None and not isinstance(v, (int, float)):
                        err(f"financials {cid} {key}: {k} not a number ({v!r})")
                    if k in ("revenue",) and isinstance(v, (int, float)) and 0 < abs(v) < 1e5:
                        warn(f"financials {cid} {key}: {k}={v} looks like millions, expected plain USD")
        v = c.get("valuation") or {}
        if v.get("value") is not None and v["value"] < 1e6:
            warn(f"financials {cid}: valuation {v['value']} looks too small (plain USD expected)")
    return len(companies)


def check_changelog():
    path = DATA / "changelog.json"
    doc = load(path) if path.exists() else None
    if doc is None:
        warn("changelog.json missing")
        return
    for e in doc.get("entries", []):
        if not DATE_RE.match(str(e.get("date", ""))) or not e.get("text"):
            err(f"changelog: bad entry {e}")


def check_energy(site_ids):
    pp = DATA / "power_patch.json"
    if pp.exists():
        doc = load(pp) or {}
        for sid, p in (doc.get("sites") or {}).items():
            if sid not in site_ids:
                err(f"power_patch: unknown site id {sid}")
            if p.get("kind") not in ("generation", "consumption", "storage", "manufacturing"):
                err(f"power_patch {sid}: bad kind {p.get('kind')!r}")
            for k in ("current_mw", "target_mw", "manufacturing_gwh_per_year", "manufacturing_target_gwh_per_year"):
                v = p.get(k)
                if v is not None and not isinstance(v, (int, float)):
                    err(f"power_patch {sid}: {k} not a number ({v!r})")
                if isinstance(v, (int, float)) and v > 200000:
                    warn(f"power_patch {sid}: {k}={v} looks too large for MW")
            if not p.get("sources"):
                err(f"power_patch {sid}: no sources")
    en = DATA / "energy.json"
    if en.exists():
        doc = load(en) or {}
        for t in doc.get("totals", []):
            if not t.get("label") or not t.get("sources"):
                err(f"energy totals: incomplete entry {t.get('id')}")
        for g in doc.get("goals", []):
            if not g.get("goal") or not g.get("sources"):
                err(f"energy goals: incomplete entry {g}")


def check_projects(site_ids):
    """schedule.json, workforce.json and events.json (Projects tab)."""
    month = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
    for sid, e in ((load(DATA / "schedule.json") or {}).get("sites") or {}).items():
        if sid not in site_ids:
            err(f"schedule: unknown site id {sid}")
        if not e.get("milestone") or not e.get("original"):
            err(f"schedule {sid}: needs milestone and original")
        for key, d in [("original", e.get("original")), ("current", e.get("current")), ("actual", e.get("actual"))] + [("revision", r) for r in e.get("revisions", [])]:
            if d and (not d.get("text") or not month.match(str(d.get("by", ""))) or not str(d.get("url", "")).startswith("http")):
                err(f"schedule {sid}: bad {key} {d}")
        if e.get("current") and e.get("actual"):
            err(f"schedule {sid}: current and actual are both set")
    for sid, w in ((load(DATA / "workforce.json") or {}).get("sites") or {}).items():
        if sid not in site_ids:
            err(f"workforce: unknown site id {sid}")
        if not isinstance(w.get("count"), int) or w.get("basis") not in ("official", "reported", "estimate") or not w.get("sources"):
            err(f"workforce {sid}: needs an integer count, a basis and sources")
    for e in (load(DATA / "events.json") or {}).get("events", []):
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(e.get("by", ""))) or not e.get("title") or not e.get("text") or not e.get("url"):
            err(f"events: incomplete {e}")
        if e.get("company") not in COMPANIES or e.get("type") not in ("results", "project"):
            err(f"events: bad company or type {e.get('title')!r}")
        if e.get("site") and e["site"] not in site_ids:
            err(f"events: unknown site {e['site']}")


n_sites = check_sites()
n_fin = check_financials()
check_changelog()
check_energy(SITE_IDS)
check_projects(SITE_IDS)
for w in warnings:
    print("WARN ", w)
for e in errors:
    print("ERROR", e)
print(f"{n_sites} sites, {n_fin} companies, {len(errors)} errors, {len(warnings)} warnings")
sys.exit(1 if errors else 0)
