# Weekly data update (run by Claude)

The live feeds (prices, launches, Starlink, Superchargers) update themselves via GitHub Actions.
This weekly pass covers what no free API provides: new or changed sites, new financial figures, and news.

## Steps

1. `cd` into the repo, `git pull --rebase` first.
2. Read `data/changelog.json` — the newest entry date is the "since" date. Read `docs/DATA_SCHEMA.md`.
3. Research everything since that date for SpaceX/Starlink, Tesla, xAI, X, Neuralink and The Boring Company
   (WebSearch "standard"; "extended" only for thin or very recent results):
   - New sites announced; construction started; sites opened, paused, cancelled or closed; launch pads or
     Gigafactory phases coming online; new Starlink gateways; new data centers; new Loop segments.
   - New quarterly results (Tesla reports ~3 weeks after quarter end; SpaceX if listed), production and
     delivery reports, Starlink subscriber milestones, valuation events (tender offers, funding rounds,
     market-cap changes for listed companies), corporate events (mergers, listings).
   - Major news per site (max 5 per site, newest first) and per company (max 6).
   - Energy: new power figures per site (turbines, grid connections, data-centre MW, Megapack/cell
     factory output), storage deployments, compute-power totals, and new or revised goals.
4. Edit only `data/sites/*.json`, `data/financials.json`, `data/power_patch.json`, `data/energy.json`, `data/changelog.json` (and `data/config.json`
   to add a ticker when a company lists). Never invent coordinates or figures; every new site and every
   number needs a source URL. Unknown = `null`.
5. Add one changelog entry per meaningful change, newest first, e.g.
   `{"date": "2026-12-14", "text": "Tesla Giga Mexico construction resumed", "site": "tesla-giga-mexico"}`.
   If nothing changed, add no entry.
6. Run `python scripts/validate_data.py` — fix every ERROR.
7. Commit (`data: weekly update <date>`) and `git push`. The push redeploys the site.
8. Report in Dutch in 3–6 lines: what changed, what you were unsure about.

## Cost guard

Keep the pass focused: at most ~25 searches. Skip a company if nothing happened.
