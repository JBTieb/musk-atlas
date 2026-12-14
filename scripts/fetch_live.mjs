// Fetches the free live feeds into data/live/. Runs in GitHub Actions (hourly) or locally:
//   node scripts/fetch_live.mjs            -> refresh only feeds that are stale
//   node scripts/fetch_live.mjs --force    -> refresh everything
// Node 20+ (global fetch). No dependencies.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = join(ROOT, 'data', 'live');
const FORCE = process.argv.includes('--force');
const UA = 'musk-atlas-data-bot/1.0 (+github pages hobby tracker)';

// Minimum age (hours) before a feed is fetched again. Keeps us well inside free-tier limits.
const MAX_AGE_H = { quotes: 0.9, launches: 2.9, starlink: 5.9, superchargers: 23.5, tesla_locations: 23.5 };

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}

async function writeJson(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data), 'utf8');
}

async function get(url, as = 'json') {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': as === 'json' ? 'application/json' : '*/*' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return as === 'json' ? res.json() : res.text();
}

// ---------- quotes (Yahoo Finance chart endpoint) ----------
async function fetchQuotes() {
  const config = await readJson(join(ROOT, 'data', 'config.json'), { tickers: [] });
  const out = { fetched: new Date().toISOString(), quotes: {} };
  for (const t of config.tickers) {
    try {
      const d = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t.symbol)}?range=1y&interval=1d`);
      const r = d.chart.result[0];
      const m = r.meta;
      const closes = r.indicators.quote[0].close;
      const history = r.timestamp
        .map((ts, i) => [new Date(ts * 1000).toISOString().slice(0, 10), closes[i] == null ? null : +closes[i].toFixed(2)])
        .filter(p => p[1] != null);
      out.quotes[t.company] = {
        symbol: t.symbol,
        exchange: m.fullExchangeName,
        currency: m.currency,
        price: m.regularMarketPrice,
        previous_close: m.chartPreviousClose ?? m.previousClose ?? null,
        change_pct: m.regularMarketChangePercent ?? null,
        high_52w: m.fiftyTwoWeekHigh ?? null,
        low_52w: m.fiftyTwoWeekLow ?? null,
        market_time: new Date(m.regularMarketTime * 1000).toISOString(),
        history,
      };
    } catch (e) {
      console.warn(`quote ${t.symbol} failed: ${e.message}`);
    }
  }
  if (!Object.keys(out.quotes).length) throw new Error('no quotes fetched');
  return out;
}

// ---------- launches (The Space Devs, Launch Library 2) ----------
function slimLaunch(l) {
  return {
    id: l.id,
    name: l.name,
    net: l.net,
    net_precision: l.net_precision?.name ?? null,
    status: l.status?.abbrev ?? null,
    status_name: l.status?.name ?? null,
    rocket: l.rocket?.configuration?.full_name ?? l.rocket?.configuration?.name ?? null,
    mission: l.mission?.name ?? null,
    mission_type: l.mission?.type ?? null,
    orbit: l.mission?.orbit?.abbrev ?? null,
    description: l.mission?.description ?? null,
    pad: l.pad?.name ?? null,
    location: l.pad?.location?.name ?? null,
    lat: l.pad?.latitude != null ? +l.pad.latitude : null,
    lon: l.pad?.longitude != null ? +l.pad.longitude : null,
    image: l.image?.thumbnail_url ?? l.image?.image_url ?? null,
    webcast_live: !!l.webcast_live,
    url: l.slug ? `https://www.spacelaunchschedule.com/launch/${l.slug}/` : null,
  };
}

async function fetchLaunches() {
  const base = 'https://ll.thespacedevs.com/2.3.0/launches';
  const q = 'lsp__id=121&limit=40&mode=normal'; // 121 = SpaceX
  const up = await get(`${base}/upcoming/?${q}`);
  const prev = await get(`${base}/previous/?${q}`);
  const year = new Date().getUTCFullYear();
  // Year-to-date count from the previous endpoint's filter.
  let ytd = null;
  try {
    const y = await get(`${base}/previous/?lsp__id=121&limit=1&mode=list&net__gte=${year}-01-01T00:00:00Z`);
    ytd = y.count;
  } catch (e) { console.warn(`ytd count failed: ${e.message}`); }
  return {
    fetched: new Date().toISOString(),
    upcoming_total: up.count,
    year,
    year_to_date: ytd,
    upcoming: up.results.map(slimLaunch),
    previous: prev.results.map(slimLaunch),
  };
}

// ---------- Starlink orbital elements (CelesTrak) ----------
async function fetchStarlink() {
  // CelesTrak refuses repeat downloads of unchanged data (403); fall back to its supplemental
  // (SpaceX-provided) Starlink set. If both fail the previous file stays in place.
  let tle;
  try {
    tle = await get('https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle', 'text');
  } catch (e) {
    console.warn(`starlink primary failed (${e.message}), trying supplemental`);
    tle = await get('https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=tle', 'text');
  }
  const lines = tle.split(/\r?\n/).map(s => s.trimEnd()).filter(Boolean);
  const sats = [];
  for (let i = 0; i + 2 < lines.length + 1; i += 3) {
    if (!lines[i + 2]) break;
    sats.push([lines[i].trim(), lines[i + 1], lines[i + 2]]);
  }
  if (sats.length < 1000) throw new Error(`only ${sats.length} Starlink satellites parsed`);
  return { fetched: new Date().toISOString(), count: sats.length, sats };
}

// ---------- Superchargers (supercharge.info community database) ----------
const SC_STATUS = { OPEN: 'o', CONSTRUCTION: 'c', PERMIT: 'p', PLAN: 'p', CLOSED_TEMP: 't', CLOSED_PERM: 'x', EXPANDING: 'o', VOTING: 'p' };
async function fetchSuperchargers() {
  const all = await get('https://supercharge.info/service/supercharge/allSites');
  // Compact rows: [lon, lat, status, stalls, yearOpened, kW, name, country]
  const rows = all
    .filter(s => s.gps && s.status !== 'CLOSED_PERM')
    .map(s => [
      +s.gps.longitude.toFixed(5), +s.gps.latitude.toFixed(5),
      SC_STATUS[s.status] ?? 'p',
      s.stallCount ?? null,
      s.dateOpened ? +s.dateOpened.slice(0, 4) : null,
      s.powerKilowatt ?? null,
      s.name,
      s.address?.country ?? null,
    ]);
  const open = rows.filter(r => r[2] === 'o');
  return {
    fetched: new Date().toISOString(),
    fields: ['lon', 'lat', 'status', 'stalls', 'year', 'kw', 'name', 'country'],
    status_codes: { o: 'open', c: 'construction', p: 'permit/planned', t: 'temporarily closed' },
    totals: {
      sites_open: open.length,
      stalls_open: open.reduce((a, r) => a + (r[3] || 0), 0),
      sites_construction: rows.filter(r => r[2] === 'c').length,
      sites_planned: rows.filter(r => r[2] === 'p').length,
    },
    rows,
  };
}

// ---------- Tesla stores and service centers (AllThePlaces weekly scrape of tesla.com Find Us, CC0) ----------
async function fetchTeslaLocations() {
  const run = await get('https://data.alltheplaces.xyz/runs/latest.json');
  const gj = await get(`https://alltheplaces-data.openaddresses.io/runs/${run.run_id}/output/tesla.geojson`);
  // One row per location; a store and a service center at the same Find Us slug share a row.
  // Compact rows: [lon, lat, flags (1 store, 2 service), name, city, country, slug]
  const bySlug = new Map();
  for (const f of gj.features ?? []) {
    const p = f.properties ?? {};
    const m = String(p.ref ?? '').match(/^(.*)-(STORE|SERVICE)$/);
    if (!m || f.geometry?.type !== 'Point') continue;
    const [lon, lat] = f.geometry.coordinates;
    const row = bySlug.get(m[1]) ?? [+lon.toFixed(5), +lat.toFixed(5), 0, p.name ?? p['addr:city'] ?? 'Tesla', p['addr:city'] ?? null, p['addr:country'] ?? null, m[1]];
    row[2] |= m[2] === 'STORE' ? 1 : 2;
    bySlug.set(m[1], row);
  }
  const rows = [...bySlug.values()];
  if (rows.length < 1000) throw new Error(`only ${rows.length} Tesla locations parsed`);
  return {
    fetched: new Date().toISOString(),
    source_run: run.run_id,
    fields: ['lon', 'lat', 'flags', 'name', 'city', 'country', 'slug'],
    totals: {
      locations: rows.length,
      stores: rows.filter(r => r[2] & 1).length,
      service: rows.filter(r => r[2] & 2).length,
      countries: new Set(rows.map(r => r[5])).size,
    },
    rows,
  };
}

const FEEDS = { quotes: fetchQuotes, launches: fetchLaunches, starlink: fetchStarlink, superchargers: fetchSuperchargers, tesla_locations: fetchTeslaLocations };

const metaPath = join(LIVE, 'meta.json');
const meta = await readJson(metaPath, {});
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
let failures = 0;
for (const [name, fn] of Object.entries(FEEDS)) {
  if (only && !only.includes(name)) continue;
  const ageH = meta[name] ? (Date.now() - Date.parse(meta[name])) / 3.6e6 : Infinity;
  if (!FORCE && !only && ageH < MAX_AGE_H[name]) { console.log(`${name}: fresh (${ageH.toFixed(1)} h)`); continue; }
  try {
    const data = await fn();
    await writeJson(join(LIVE, `${name}.json`), data);
    meta[name] = data.fetched;
    console.log(`${name}: updated`);
  } catch (e) {
    failures++;
    console.error(`${name}: FAILED ${e.message}`);
  }
}
await writeJson(metaPath, meta);
if (failures === Object.keys(FEEDS).length) process.exit(1);
