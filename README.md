# Musk Atlas

Independent world map of the infrastructure behind SpaceX, Starlink, Tesla, xAI, X, Neuralink and
The Boring Company — what is built, under construction and planned — with live launches, the Starlink
constellation, Tesla Superchargers, financials and a private local portfolio tracker.
Plug-in layers add other companies on top (currently High Tide / Canna Cabana), switched off by default.

Not affiliated with any of these companies. Not investment advice.

## How it stays current

| What | Source | How often |
|---|---|---|
| Share prices | Yahoo Finance chart endpoint | hourly (GitHub Actions) |
| SpaceX launches | The Space Devs — Launch Library 2 | every 3 h |
| Starlink satellites | CelesTrak GP elements (SGP4 in the browser) | every 6 h |
| Superchargers | supercharge.info | daily |
| Tesla stores & service centers | AllThePlaces weekly scrape of tesla.com Find Us (CC0) | daily check |
| Sites, financials, news | Claude weekly research pass (`docs/WEEKLY_UPDATE.md`) | weekly |

Live feeds are fetched at deploy time and are **not** committed (`data/live/` is git-ignored), so the
repository stays small. The workflow `.github/workflows/live-data.yml` deploys to GitHub Pages hourly.

## Run locally

```
python -m http.server 8765
node scripts/fetch_live.mjs --force   # refresh data/live
python scripts/validate_data.py       # check curated data
```

## Layout

- `index.html`, `css/`, `js/` — static site (MapLibre GL 5 globe, satellite.js)
- `js/basemap-dark.json` — OpenFreeMap dark style, recoloured at runtime
- `data/sites/*.json` — curated sites (schema: `docs/DATA_SCHEMA.md`)
- `data/plugins/*.json` — plug-in companies (sites + financials); `scripts/hightide_stores.py` merges the Canna Cabana store list
- `data/financials.json`, `data/changelog.json`, `data/config.json`
- `scripts/fetch_live.mjs` — live feed fetcher; `scripts/validate_data.py` — schema checks

Map data © OpenStreetMap contributors, OpenFreeMap, OpenMapTiles. Imagery © Esri, Maxar, Earthstar Geographics.
