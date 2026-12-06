// Starlink constellation: SGP4 (satellite.js) snapshots every STEP ms, linearly interpolated
// per frame so the satellites glide instead of jumping.

import * as sat from 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/+esm';

const STEP = 2000; // ms between exact SGP4 snapshots

let records = [];
let snapA = null, snapB = null; // { t, lon: Float32Array, lat: Float32Array, alt: Float32Array, ok: Uint8Array }
let building = false;

export function loadTles(feed) {
  records = [];
  for (const [name, l1, l2] of feed.sats) {
    try {
      const rec = sat.twoline2satrec(l1, l2);
      if (rec && !rec.error) records.push({ name, rec, id: l2.slice(2, 7).trim() });
    } catch { /* skip malformed */ }
  }
  snapA = snapB = null;
  return records.length;
}

export function count() { return records.length; }

function snapshot(t) {
  const n = records.length;
  const s = { t, lon: new Float32Array(n), lat: new Float32Array(n), alt: new Float32Array(n), ok: new Uint8Array(n) };
  const when = new Date(t);
  const gmst = sat.gstime(when);
  for (let i = 0; i < n; i++) {
    const pv = sat.propagate(records[i].rec, when);
    if (!pv || !pv.position || typeof pv.position === 'boolean') continue;
    const geo = sat.eciToGeodetic(pv.position, gmst);
    if (!isFinite(geo.height) || geo.height < 150 || geo.height > 2000) continue; // decayed / bad elements
    s.lon[i] = sat.degreesLong(geo.longitude);
    s.lat[i] = sat.degreesLat(geo.latitude);
    s.alt[i] = geo.height;
    s.ok[i] = 1;
  }
  return s;
}

/** Make sure snapshots bracket `now`; computes at most one new snapshot per call. */
function ensure(now) {
  if (!records.length) return false;
  if (!snapA || now < snapA.t || now > snapA.t + 3 * STEP) {
    snapA = snapshot(now);
    snapB = snapshot(now + STEP);
    return true;
  }
  if (now > snapB.t && !building) {
    building = true;
    snapA = snapB;
    snapB = snapshot(snapA.t + STEP);
    building = false;
  }
  return true;
}

/**
 * Interpolated sub-satellite points. `bounds` = [west, south, east, north] to keep only
 * satellites near the view (null = all).
 */
export function positions(now = Date.now(), bounds = null) {
  const features = [];
  if (!ensure(now)) return { type: 'FeatureCollection', features };
  const f = Math.min(1, Math.max(0, (now - snapA.t) / (snapB.t - snapA.t)));
  const { lon: la, lat: ta, alt: aa, ok: oa } = snapA;
  const { lon: lb, lat: tb, ok: ob } = snapB;
  for (let i = 0; i < records.length; i++) {
    if (!oa[i] || !ob[i]) continue;
    let d = lb[i] - la[i];
    if (d > 180) d -= 360; else if (d < -180) d += 360; // dateline
    let lon = la[i] + d * f;
    if (lon > 180) lon -= 360; else if (lon < -180) lon += 360;
    const lat = ta[i] + (tb[i] - ta[i]) * f;
    if (bounds && !inBounds(lon, lat, bounds)) continue;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { i, low: aa[i] < 400 ? 1 : 0 } });
  }
  return { type: 'FeatureCollection', features };
}

function inBounds(lon, lat, [w, s, e, n]) {
  if (lat < s || lat > n) return false;
  return w <= e ? lon >= w && lon <= e : lon >= w || lon <= e;
}

/** Details for a clicked satellite (exact SGP4 at click time). */
export function info(i) {
  const r = records[i];
  if (!r) return null;
  const when = new Date();
  const pv = sat.propagate(r.rec, when);
  if (!pv?.position || typeof pv.position === 'boolean') return { name: r.name, norad: r.id };
  const geo = sat.eciToGeodetic(pv.position, sat.gstime(when));
  const v = pv.velocity ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) : null;
  const inc = r.rec.inclo * 180 / Math.PI;
  const period = (2 * Math.PI) / r.rec.no; // minutes
  return { name: r.name, norad: r.id, alt: Math.round(geo.height), vel: v ? +v.toFixed(2) : null, inc: +inc.toFixed(1), period: +period.toFixed(1) };
}
