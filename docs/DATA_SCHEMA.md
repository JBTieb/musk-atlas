# Musk Atlas — data schema

All data lives in `data/` as plain UTF-8 JSON (no BOM, no comments). Every file must parse with `python -c "import json;json.load(open(p,encoding='utf-8'))"`.

## Sites — `data/sites/<company-group>.json`

```json
{
  "updated": "2026-12-06",
  "sites": [ Site, ... ]
}
```

### Site

| field | type | notes |
|---|---|---|
| `id` | string | unique, kebab-case, prefixed by company: `spacex-starbase-launch-site` |
| `name` | string | common name, e.g. "Starbase — Orbital Launch Pad A" |
| `company` | enum | `spacex`, `starlink`, `tesla`, `xai`, `x`, `neuralink`, `boring`, or a plug-in id |
| `category` | enum | `launch-site`, `landing-site`, `factory`, `hq`, `office`, `r-and-d`, `test-site`, `data-center`, `ground-station`, `power`, `mine-refinery`, `port`, `tunnel`, `clinical`, `retail`, `other` |
| `status` | enum | `operational`, `construction`, `planned`, `paused`, `closed` |
| `lat`, `lon` | number | WGS84 decimal degrees, at least 4 decimals where known |
| `precision` | enum | `exact` (on the building/pad), `approx` (within ~1 km), `city` (city centre only) |
| `city`, `region`, `country` | string | region = state/province; country = ISO name in English |
| `announced` | int or null | year first announced |
| `opened` | int or null | year it started operating (null if not yet) |
| `expected` | string or null | expected operating date for construction/planned, e.g. "2027" or "H2 2026" |
| `summary` | string | 1–3 plain English sentences: what happens here and why it matters |
| `stats` | array | `[{"label": "Capacity", "value": "500k vehicles/yr"}]` — only known, sourced figures |
| `news` | array | `[{"date": "2026-11-20", "title": "...", "url": "https://..."}]` newest first, max 5 |
| `sources` | array | URLs backing location and facts |
| `path` | array, optional | for tunnels/lines only: `[[lon, lat], ...]` |
| `parent` | string, optional | id of the larger site this belongs to (e.g. a pad inside a launch complex) |

Rules: never invent coordinates. If only the city is known, use the city centre and `"precision": "city"`. Every site needs at least one source URL. Facts must be true as of the `updated` date.

## Plug-ins — `data/plugins/<id>.json`

Overlays for companies that are not Musk companies (e.g. High Tide). Listed in `config.json` under
`plugins: [{"id": "hightide", "file": "plugins/hightide.json"}]`. Plug-in layers start switched off,
appear under "Plug-ins" in the layers panel and Markets, and stay out of the Musk combined totals.

```json
{
  "updated": "2026-12-09",
  "company": {"id": "hightide", "name": "High Tide", "short": "High Tide", "color": "#a3d65c", "glyph": "H", "hint": "short layer subtitle"},
  "sites": [ Site, ... ],
  "financials": { same shape as one entry of financials.json companies, or null }
}
```

Site `company` must equal the plug-in's `company.id`. Pick a colour that stays distinct from the seven
company colours under colour-blindness simulation. A listed plug-in adds its ticker to `config.json` `tickers`.

## Financials — `data/financials.json`

```json
{
  "updated": "2026-12-06",
  "companies": [
    {
      "id": "spacex",
      "name": "SpaceX",
      "public": true,
      "ticker": "XXXX or null",
      "exchange": "NASDAQ or null",
      "shares_outstanding": 13581063709,
      "shares_outstanding_date": "2026-10-15",
      "status_note": "one sentence on ownership/listing status (e.g. merged with xAI on ..., IPO on ...)",
      "valuation": {"value": 1.5e12, "currency": "USD", "date": "2026-11-30", "basis": "market cap | tender offer | funding round", "source": "url"},
      "valuation_history": [{"date": "2024-12", "value": 3.5e11, "basis": "tender offer", "source": "url"}],
      "annual": [{"year": 2025, "revenue": 1.55e10, "net_income": null, "free_cash_flow": null, "operating_cash_flow": null, "capex": null, "cash": null, "estimate": true, "source": "url"}],
      "quarterly": [{"period": "2026-Q3", "revenue": 0, "net_income": 0, "free_cash_flow": 0, "operating_cash_flow": 0, "capex": 0, "cash": 0, "gross_margin": 0.0, "source": "url"}],
      "kpis": [{"label": "Starlink subscribers", "value": 8000000, "unit": "", "date": "2026-11", "source": "url"}],
      "production": [{"period": "2026-Q3", "metric": "Vehicle deliveries", "value": 0, "source": "url"}],
      "news": [{"date": "2026-11-20", "title": "...", "url": "..."}]
    }
  ]
}
```

Money is in plain USD numbers (not millions). Use `null` for unknown, never 0. `estimate: true` when the figure is a press/analyst estimate rather than reported.

## Energy — `data/power_patch.json` and `data/energy.json`

`power_patch.json` adds power facts to existing sites (merged in the browser as `site.power`):

```json
{"updated": "2026-12-06", "sites": {"xai-colossus-2": {
  "kind": "generation | consumption | storage | manufacturing",
  "source_type": "gas turbines | grid | solar | battery | mixed | null",
  "current_mw": 300, "target_mw": 1200, "target_date": "2027",
  "manufacturing_gwh_per_year": null, "manufacturing_target_gwh_per_year": null,
  "note": "what the number means", "estimate": false, "sources": ["url"]}}}
```

`current_mw`/`target_mw` are MW generated (generation), drawn (consumption) or MWh (storage).

`energy.json` holds `totals` (label, unit, current, current_date, target, target_date, note, estimate, sources),
`goals` (company, date_said, who, goal, metric, target, target_year, progress, sources) and
`history` (metric, unit, period, value, source).

## Generated by GitHub Actions (do not edit by hand)

- `data/live/quotes.json` — share prices and market caps
- `data/live/launches.json` — upcoming and recent SpaceX launches (Launch Library 2)
- `data/live/starlink.json` — Starlink orbital elements (CelesTrak)
- `data/live/superchargers.json` — Supercharger sites (supercharge.info)
- `data/live/tesla_locations.json` — Tesla stores and service centers worldwide (AllThePlaces `tesla` spider; flags 1 = store, 2 = service, 3 = both)

## Change log — `data/changelog.json`

`{"entries": [{"date": "2026-12-06", "text": "Added ...", "site": "optional-site-id"}]}` newest first. The weekly update appends here.

## Projects tab

- `data/schedule.json`: `sites[<id>] = {milestone, original, revisions[], current | actual, paused?, note?}`. Each date is
  `{text, by, said?, url}`; `by` is the last month of the stated period (`"2026"` → `2026-12`, `"H1 2027"` → `2027-06`).
- `data/workforce.json`: `sites[<id>] = {count, display?, as_of?, basis, note?, sources[]}`; basis is `official`,
  `reported` or `estimate`.
- `data/events.json`: `events[] = {by: YYYY-MM-DD, text, title, company, type: results|project, confirmed, site?, note?, url}`.
  The agenda also lists every unfinished site with a readable `expected` date and the next launches.

"New since your last visit" needs no data file: the browser keeps a snapshot (`muskatlas.seen.v1`) and compares it
with the changelog and with each site's status and expected date.
