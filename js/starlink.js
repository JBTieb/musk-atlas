// Starlink constellation: propagates every satellite from its TLE (SGP4 via satellite.js)
// and returns sub-satellite points for the map.

import * as sat from 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/+esm';

let records = [];

export function loadTles(feed) {
  records = [];
  for (const [name, l1, l2] of feed.sats) {
    try {
      const rec = sat.twoline2satrec(l1, l2);
      if (rec && !rec.error) records.push({ name, rec, id: l2.slice(2, 7).trim() });
    } catch { /* skip malformed */ }
  }
  return records.length;
}

export function positions(when = new Date()) {
  const gmst = sat.gstime(when);
  const features = [];
  for (const r of records) {
    const pv = sat.propagate(r.rec, when);
    if (!pv || !pv.position || typeof pv.position === 'boolean') continue;
    const geo = sat.eciToGeodetic(pv.position, gmst);
    const alt = geo.height;
    if (!isFinite(alt) || alt < 150 || alt > 2000) continue; // decayed or bad elements
    const v = pv.velocity ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) : null;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [sat.degreesLong(geo.longitude), sat.degreesLat(geo.latitude)] },
      properties: { name: r.name, norad: r.id, alt: Math.round(alt), vel: v ? +v.toFixed(2) : null, low: alt < 400 ? 1 : 0 },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function count() { return records.length; }
