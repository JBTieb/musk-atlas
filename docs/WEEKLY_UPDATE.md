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
   - Large Megapack projects at customer sites (≥ 100 MWh; Tesla as supplier or EPC), added as Tesla
     `power` sites with the owner named in the summary, plus a `storage` entry in `power_patch.json`.
   - Energy: new power figures per site (turbines, grid connections, data-centre MW, Megapack/cell
     factory output), storage deployments, compute-power totals, and new or revised goals.
4. Edit only `data/sites/*.json`, `data/plugins/*.json`, `data/financials.json`, `data/power_patch.json`, `data/energy.json`, `data/changelog.json`, `data/schedule.json`, `data/workforce.json`, `data/events.json` (and `data/config.json`
   to add a ticker when a company lists). Never invent coordinates or figures; every new site and every
   number needs a source URL. Unknown = `null`.
4b. Plug-ins (`data/plugins/*.json`, not Musk companies; currently High Tide). Once a month, or when
   High Tide announces openings/closures: open https://cannacabana.com/pages/store-locator in Chrome
   (the site blocks scripts), read the embedded store JSON (objects with `latitude`, `longitude`,
   `handle`, `title`, `street1`, `city`, `province`), write it as `handle|name|street|city|province|lat|lon`
   lines to a temp file and run `python scripts/hightide_stores.py <file>`. It adds new stores, marks
   vanished ones closed and prints WARN lines for suspicious pins — check each and add a fix to `FIXES`.
   Also update `financials` inside `data/plugins/hightide.json` when High Tide reports (fiscal year ends
   Oct 31; reports in CAD — store USD converted at the quarter's average Bank of Canada rate and keep
   the CAD figure in `revenue_cad` etc.). Changelog entries for plug-ins start with "High Tide:".
5. Add one changelog entry per meaningful change, newest first, e.g.
   `{"date": "2026-12-14", "text": "Tesla Giga Mexico construction resumed", "site": "tesla-giga-mexico"}`.
   If nothing changed, add no entry.
5b. Projects tab files:
   - `data/schedule.json`: when a project's date moves, push the old `current` onto `revisions` and set the new
     `current`; when it happens, replace `current` with `actual`. Never change `original`. Add a project only
     if the first public date has a source. Also update `expected` on the site itself.
   - `data/events.json`: results dates and other milestones that are not a site's `expected` date. Set
     `confirmed: true` once the company announces the date, add the next quarter, drop past events.
   - `data/workforce.json`: update a count only with a source; set `as_of` and `basis`.
6. Run `python scripts/validate_data.py` — fix every ERROR.
7. Commit (`data: weekly update <date>`) and `git push`. The push redeploys the site.
8. Report in Dutch in 3–6 lines: what changed, what you were unsure about.

## Cost guard

Keep the pass focused: at most ~25 searches. Skip a company if nothing happened.
