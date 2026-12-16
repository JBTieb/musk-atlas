// Musk Atlas — main: data loading, globe, layers, timeline, search.

import { COMPANIES, COMPANY_ORDER, PLUGINS, addCompany, STATUSES, STATUS_ORDER, CATEGORIES, CATEGORY_SCALE, iconId, iconUrl, registerIcons } from './meta.js';
import * as fmt from './format.js';
import * as starlink from './starlink.js';
import { initPanels } from './panels.js';
import { computeFresh, freshItems, markSeen } from './fresh.js';

const NOW_YEAR = new Date().getFullYear();
const STORE_KEY = 'muskatlas.view.v1';

// ---------------------------------------------------------------- state
export const S = {
  sites: [], byId: new Map(), fin: null, quotes: null, launches: null, sc: null, changelog: { entries: [] }, meta: {},
  year: NOW_YEAR, nowYear: NOW_YEAR,
  filters: { companies: new Set(COMPANY_ORDER), statuses: new Set(['operational', 'construction', 'planned', 'paused']), categories: new Set(Object.keys(CATEGORIES)) },
  live: { starlink: true, launches: true, superchargers: false, tesla_locations: false, news: true, power: false },
  base: 'auto',
  selected: null,
};

function loadView() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY));
    if (!v) return;
    if (v.companies) S.filters.companies = new Set(v.companies.filter(c => COMPANIES[c]));
    if (v.statuses) S.filters.statuses = new Set(v.statuses);
    if (v.categories) S.filters.categories = new Set(v.categories);
    if (v.live) Object.assign(S.live, v.live);
    if (v.base) S.base = v.base;
  } catch { /* first visit */ }
}
function saveView() {
  localStorage.setItem(STORE_KEY, JSON.stringify({
    companies: [...S.filters.companies], statuses: [...S.filters.statuses], categories: [...S.filters.categories], live: S.live, base: S.base,
  }));
}

async function getJson(path, fallback = null) {
  try {
    const r = await fetch(`data/${path}`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) {
    console.warn(`load ${path} failed`, e);
    return fallback;
  }
}

// ---------------------------------------------------------------- timeline logic
function expectedYear(site) {
  const m = String(site.expected ?? '').match(/(20\d\d)/);
  return m ? +m[1] : null;
}

/** Status of a site in a given year, or null if it did not exist (yet). */
export function statusAt(site, year) {
  if (year === NOW_YEAR) return site.status;
  if (year > NOW_YEAR) {
    if (['construction', 'planned'].includes(site.status)) {
      const ey = expectedYear(site);
      return ey && ey <= year ? 'operational' : site.status;
    }
    return site.status;
  }
  if (site.opened && site.opened <= year) return site.status === 'closed' && site.closed && site.closed <= year ? 'closed' : 'operational';
  const ann = site.announced ?? null;
  if (ann && ann <= year) return ['operational', 'closed'].includes(site.status) ? 'construction' : (site.status === 'paused' ? 'planned' : site.status);
  return null;
}

function visible(site, st) {
  return st && S.filters.companies.has(site.company) && S.filters.statuses.has(st) && S.filters.categories.has(site.category);
}

// ---------------------------------------------------------------- map
const SAT_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
let map;

// OpenFreeMap "dark" vector style (vendored in js/basemap-dark.json), recoloured to the
// mission-control palette, with Esri satellite imagery slotted in under roads and labels.
async function buildStyle() {
  const style = await fetch('js/basemap-dark.json').then(r => r.json());
  style.projection = { type: 'globe' };
  style.sky = {
    'sky-color': '#05080c',
    'horizon-color': '#0f2a4a',
    'fog-color': '#0a1626',
    'sky-horizon-blend': 0.6,
    'horizon-fog-blend': 0.5,
    'fog-ground-blend': 0.4,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 8, 0],
  };
  style.sources.openmaptiles.attribution = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
  style.sources.sat = { type: 'raster', tiles: [SAT_TILES], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' };
  const recolor = {
    background: { 'background-color': '#0d151f' },
    water: { 'fill-color': '#060a10' },
    landcover_ice_shelf: { 'fill-color': '#121c27' },
    landcover_glacier: { 'fill-color': '#121c27' },
    landcover_wood: { 'fill-color': '#0f1923' },
    landuse_park: { 'fill-color': '#0f1923' },
    landuse_residential: { 'fill-color': '#111a25' },
    'boundary_country_z0-4': { 'line-color': '#2c3d52' },
    'boundary_country_z5-': { 'line-color': '#2c3d52' },
    boundary_state: { 'line-color': '#1f2c3c' },
  };
  for (const l of style.layers) {
    Object.assign(l.paint ??= {}, recolor[l.id] ?? {});
    if (l.type === 'symbol' && l.paint['text-color']) {
      l.paint['text-color'] = l.id.startsWith('place_country') ? '#8798ad' : l.id.startsWith('place') ? '#7c8a9c' : '#5d6b7d';
      l.paint['text-halo-color'] = 'rgba(5,8,12,0.85)';
    }
  }
  const at = style.layers.findIndex(l => l.id === 'waterway');
  style.layers.splice(at, 0, { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-opacity': 0, 'raster-fade-duration': 200 } });
  return style;
}

async function createMap() {
  map = new maplibregl.Map({
    container: 'map',
    center: [-35, 28],
    zoom: 1, // refined to fit the free area once the map is ready (globeFitZoom)
    maxPitch: 75,
    attributionControl: { compact: true },
    style: await buildStyle(),
  });
  // Add our layers as soon as the style is parsed; don't wait for every tile ('load').
  S.mapReady = new Promise(resolve => {
    if (map.isStyleLoaded()) return resolve();
    map.once('style.load', resolve);
    map.once('load', resolve);
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
  S.map = map;
}

function applyBase() {
  const op = S.base === 'satellite' ? 1 : S.base === 'dark' ? 0 : ['interpolate', ['linear'], ['zoom'], 4, 0, 7, 1];
  map.setPaintProperty('sat', 'raster-opacity', op);
  map.setLayoutProperty('sat', 'visibility', S.base === 'dark' ? 'none' : 'visible');
  // dark building footprints would hide the imagery
  if (map.getLayer('building')) map.setLayoutProperty('building', 'visibility', S.base === 'dark' ? 'visible' : 'none');
}

const empty = () => ({ type: 'FeatureCollection', features: [] });

function addLayers() {
  registerIcons(map);
  map.addSource('sites', { type: 'geojson', data: empty() });
  map.addSource('tunnels', { type: 'geojson', data: empty() });
  map.addSource('sc', { type: 'geojson', data: empty(), cluster: true, clusterRadius: 42, clusterMaxZoom: 10 });
  map.addSource('tl', { type: 'geojson', data: empty(), cluster: true, clusterRadius: 40, clusterMaxZoom: 9 });
  map.addSource('sats', { type: 'geojson', data: empty() });
  map.addSource('pads', { type: 'geojson', data: empty() });
  map.addSource('selected', { type: 'geojson', data: empty() });
  map.addSource('power', { type: 'geojson', data: empty() });
  map.addSource('fresh', { type: 'geojson', data: empty() });

  const companyColor = ['match', ['get', 'company'], ...COMPANY_ORDER.flatMap(c => [c, COMPANIES[c].color]), '#888'];

  // Starlink satellites (under everything else)
  map.addLayer({
    id: 'sats', type: 'circle', source: 'sats',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.1, 4, 1.8, 8, 3],
      'circle-color': ['case', ['==', ['get', 'low'], 1], '#ffffff', '#7fe0cc'],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 6, 0.85],
      'circle-pitch-alignment': 'map',
    },
  });

  // Superchargers: clusters + points
  map.addLayer({
    id: 'sc-cluster', type: 'circle', source: 'sc', filter: ['has', 'point_count'],
    paint: {
      'circle-color': '#eb6263', 'circle-opacity': 0.22, 'circle-stroke-color': '#eb6263', 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.6,
      'circle-radius': ['step', ['get', 'point_count'], 9, 25, 13, 150, 18, 600, 24],
    },
  });
  map.addLayer({
    id: 'sc-count', type: 'symbol', source: 'sc', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-allow-overlap': true },
    paint: { 'text-color': '#ffd6d6' },
  });
  map.addLayer({
    id: 'sc-point', type: 'circle', source: 'sc', filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3, 14, 7],
      'circle-color': ['match', ['get', 's'], 'o', '#eb6263', 'c', '#f0a07a', '#0b0f14'],
      'circle-stroke-color': ['match', ['get', 's'], 'o', '#0b0f14', '#eb6263'],
      'circle-stroke-width': 1.5,
    },
  });

  // Tesla stores and service centers: silver clusters, points coloured by what the location does
  map.addLayer({
    id: 'tl-cluster', type: 'circle', source: 'tl', filter: ['has', 'point_count'],
    paint: {
      'circle-color': '#c9d2dd', 'circle-opacity': 0.16, 'circle-stroke-color': '#c9d2dd', 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.55,
      'circle-radius': ['step', ['get', 'point_count'], 9, 25, 13, 120, 18, 400, 24],
    },
  });
  map.addLayer({
    id: 'tl-count', type: 'symbol', source: 'tl', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-allow-overlap': true },
    paint: { 'text-color': '#e8eef5' },
  });
  map.addLayer({
    id: 'tl-point', type: 'circle', source: 'tl', filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3, 14, 7],
      // 1 store only: white · 2 service only: hollow · 3 both: white with a red ring
      'circle-color': ['match', ['get', 'f'], 2, '#0b0f14', '#f2f5f8'],
      'circle-stroke-color': ['match', ['get', 'f'], 1, '#0b0f14', 3, '#eb6263', '#c9d2dd'],
      'circle-stroke-width': ['match', ['get', 'f'], 1, 1, 2],
    },
  });

  // Power: planned size as a faint disc, current size as a stronger disc
  const kindColor = ['match', ['get', 'kind'], 'generation', '#f2a600', 'storage', '#00b894', 'manufacturing', '#338ced', '#9887ef'];
  const powerRadius = key => ['interpolate', ['linear'], ['zoom'], 1, ['*', 0.32, ['sqrt', ['get', key]]], 6, ['*', 0.8, ['sqrt', ['get', key]]], 12, ['*', 2.2, ['sqrt', ['get', key]]]];
  map.addLayer({
    id: 'power-target', type: 'circle', source: 'power', filter: ['>', ['get', 'tgt'], 0],
    paint: { 'circle-radius': powerRadius('tgt'), 'circle-color': kindColor, 'circle-opacity': 0.1, 'circle-stroke-color': kindColor, 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.55, 'circle-pitch-alignment': 'map' },
  });
  map.addLayer({
    id: 'power-current', type: 'circle', source: 'power', filter: ['>', ['get', 'cur'], 0],
    paint: { 'circle-radius': powerRadius('cur'), 'circle-color': kindColor, 'circle-opacity': 0.32, 'circle-stroke-color': kindColor, 'circle-stroke-width': 1.5, 'circle-pitch-alignment': 'map' },
  });

  // Tunnels
  map.addLayer({
    id: 'tunnels', type: 'line', source: 'tunnels',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': companyColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 15, 6], 'line-opacity': 0.9 },
    filter: ['==', ['get', 'status'], 'operational'],
  });
  map.addLayer({
    id: 'tunnels-planned', type: 'line', source: 'tunnels',
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': companyColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 15, 5], 'line-dasharray': [1.5, 1.2], 'line-opacity': 0.75 },
    filter: ['!=', ['get', 'status'], 'operational'],
  });

  // Recent-news pulse
  map.addLayer({
    id: 'news-pulse', type: 'circle', source: 'sites', filter: ['==', ['get', 'news'], 1],
    paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.6, 'circle-pitch-alignment': 'map' },
  });

  // Glow around sites that changed since the last visit
  map.addLayer({
    id: 'fresh-glow', type: 'circle', source: 'fresh',
    paint: { 'circle-radius': 22, 'circle-color': '#ffd27a', 'circle-blur': 0.9, 'circle-opacity': 0.6, 'circle-stroke-color': '#ffd27a', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.9 },
  });

  map.addLayer({
    id: 'selected', type: 'circle', source: 'selected',
    paint: { 'circle-radius': 19, 'circle-color': 'rgba(95,180,255,0.12)', 'circle-stroke-color': '#5fb4ff', 'circle-stroke-width': 2 },
  });

  map.addLayer({
    id: 'sites', type: 'symbol', source: 'sites',
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 1, ['*', 0.62, ['get', 'size']], 5, ['*', 0.85, ['get', 'size']], 12, ['*', 1.25, ['get', 'size']]],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['get', 'size'],
      'text-field': ['step', ['zoom'], '', 6.5, ['get', 'name']],
      'text-font': ['Noto Sans Regular'],
      'text-size': 11.5,
      'text-offset': [0, 1.3],
      'text-anchor': 'top',
      'text-optional': true,
      'text-max-width': 12,
    },
    paint: { 'text-color': '#e8eef5', 'text-halo-color': '#05080c', 'text-halo-width': 1.6 },
  });

  map.addLayer({
    id: 'pads', type: 'symbol', source: 'pads',
    layout: { 'icon-image': 'ic-pad', 'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 8, 1.1], 'icon-allow-overlap': true, 'icon-offset': [16, -16] },
  });
}

// ---------------------------------------------------------------- data → map
function siteFeatures() {
  const pts = [], lines = [];
  const recent = Date.now() - 45 * 864e5;
  let shown = 0, operating = 0, undated = 0;
  for (const s of S.sites) {
    const st = statusAt(s, S.year);
    if (!st && S.year < NOW_YEAR && !s.opened && !s.announced && S.filters.companies.has(s.company) && S.filters.categories.has(s.category)) undated++;
    if (!visible(s, st)) continue;
    shown++; if (st === 'operational') operating++;
    const hasNews = S.year === NOW_YEAR && S.live.news && (s.news ?? []).some(n => Date.parse(n.date) > recent) ? 1 : 0;
    const props = { id: s.id, company: s.company, status: st, name: s.name, icon: iconId(s.company, st), size: CATEGORY_SCALE[s.category] ?? 1, news: hasNews };
    if (s.path?.length > 1) lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: s.path }, properties: props });
    if (isFinite(s.lat) && isFinite(s.lon)) pts.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: props });
  }
  return { pts, lines, shown, operating, undated };
}

function refreshSites() {
  if (!map.getSource('sites')) return;
  const { pts, lines, shown, operating, undated } = siteFeatures();
  map.getSource('sites').setData({ type: 'FeatureCollection', features: pts });
  map.getSource('tunnels').setData({ type: 'FeatureCollection', features: lines });
  refreshPower();
  document.getElementById('tl-sub').textContent = S.year > NOW_YEAR
    ? `${shown} sites · projected from announced dates`
    : `${shown} sites shown · ${operating} operating${undated ? ` · ${undated} without a known date hidden` : ''}`;
  renderFilterCounts();
}

function refreshPower() {
  if (!map.getSource('power')) return;
  const on = S.live.power;
  for (const id of ['power-target', 'power-current']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  if (!on) return;
  const feats = [];
  for (const s of S.sites) {
    const p = s.power;
    if (!p || p.kind === 'manufacturing' || !isFinite(s.lat)) continue; // GWh/yr is not MW: tab + site panel only
    const st = statusAt(s, S.year);
    if (!visible(s, st)) continue;
    // storage is MWh; draw it at half weight so a 1 GWh battery does not look like a 1 GW plant
    const w = p.kind === 'storage' ? 0.5 : 1;
    const cur = S.year >= NOW_YEAR || st === 'operational' ? (p.current_mw ?? 0) * w : 0;
    const tgt = (S.year >= NOW_YEAR ? (p.target_mw ?? 0) : 0) * w;
    if (!cur && !tgt) continue;
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { id: s.id, kind: p.kind, cur, tgt } });
  }
  map.getSource('power').setData({ type: 'FeatureCollection', features: feats });
}

function refreshSuperchargers() {
  if (!map.getSource('sc')) return;
  const on = S.live.superchargers && S.sc;
  for (const id of ['sc-cluster', 'sc-count', 'sc-point']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  if (!on) return;
  const y = S.year;
  const feats = [];
  for (const r of S.sc.rows) {
    const [lon, lat, s, stalls, yr, kw, name, country] = r;
    if (y < NOW_YEAR) { if (s !== 'o' || !yr || yr > y) continue; }
    else if (y === NOW_YEAR && s === 'p' && !S.filters.statuses.has('planned')) continue;
    else if (s === 'c' && !S.filters.statuses.has('construction')) continue;
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { s, stalls, yr, kw, name, country } });
  }
  map.getSource('sc').setData({ type: 'FeatureCollection', features: feats });
}

function refreshFresh() {
  const items = S.byId.size ? freshItems(S, PLUGINS) : [];
  const ids = new Set(items.map(i => i.site).filter(id => S.byId.has(id)));
  if (map?.getSource('fresh')) {
    const feats = S.year === NOW_YEAR ? [...ids].map(id => S.byId.get(id)).filter(s => S.filters.companies.has(s.company))
      .map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { id: s.id } })) : [];
    map.getSource('fresh').setData({ type: 'FeatureCollection', features: feats });
  }
  const badge = document.getElementById('news-count'), pill = document.getElementById('fresh-pill');
  badge.hidden = !items.length; badge.textContent = items.length > 99 ? '99+' : items.length;
  pill.hidden = !items.length || S.pillClosed;
  if (!pill.hidden) {
    pill.innerHTML = `<button id="fresh-show"><span class="glow"></span>${items.length} update${items.length > 1 ? 's' : ''} since ${fmt.date(S.fresh.since, { day: 'numeric', month: 'short' })}</button><button id="fresh-x" aria-label="Hide">✕</button>`;
    document.getElementById('fresh-show').onclick = () => { S.pillClosed = true; pill.hidden = true; panels.openTab('news'); };
    document.getElementById('fresh-x').onclick = () => { S.pillClosed = true; pill.hidden = true; };
  }
}

function refreshTeslaLocations() {
  if (!map.getSource('tl')) return;
  // Find Us has no opening dates, so the layer only shows "today"
  const on = S.live.tesla_locations && S.tl && S.year >= NOW_YEAR;
  for (const id of ['tl-cluster', 'tl-count', 'tl-point']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  if (!on || S.tlLoaded) return;
  map.getSource('tl').setData({ type: 'FeatureCollection', features: S.tl.rows.map(([lon, lat, f, name, city, country, slug]) =>
    ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { f, name, city, country, slug } })) });
  S.tlLoaded = true;
}

let satOn = false, satLast = 0, satRaf = 0;
function refreshStarlink() {
  if (!map.getLayer('sats')) return;
  satOn = S.live.starlink && starlink.count() > 0 && S.year === NOW_YEAR;
  map.setLayoutProperty('sats', 'visibility', satOn ? 'visible' : 'none');
  if (satOn && !satRaf) { satLast = 0; satRaf = requestAnimationFrame(satFrame); }
}

// Interpolated positions every frame-ish. Zoomed out the whole constellation is drawn
// (movement is sub-pixel there, so ~2.5 updates/s is enough); zoomed in only satellites near
// the view are sent, at up to ~30 updates/s, so motion stays smooth without heavy setData calls.
function satUpdate(t) {
  satLast = t;
  const z = map.getZoom();
  let bounds = null;
  if (z >= 3.5) {
    const b = map.getBounds();
    const padLon = Math.min(60, (b.getEast() - b.getWest()) * 0.25 + 2), padLat = 6;
    let w = b.getWest() - padLon, e = b.getEast() + padLon;
    if (e - w >= 360) { w = -180; e = 180; }
    const wrap = x => ((x + 540) % 360) - 180;
    bounds = [wrap(w), Math.max(-90, b.getSouth() - padLat), wrap(e), Math.min(90, b.getNorth() + padLat)];
  }
  map.getSource('sats').setData(starlink.positions(Date.now(), bounds));
}
function satFrame(t) {
  satRaf = 0;
  if (!satOn) return;
  const z = map.getZoom();
  const interval = z < 2.5 ? 400 : z < 4 ? 120 : 33;
  if (t - satLast >= interval) satUpdate(t);
  satRaf = requestAnimationFrame(satFrame);
}
// Fallback when the browser throttles animation frames (background tab, hidden pane).
setInterval(() => {
  const t = performance.now();
  if (satOn && map?.getSource('sats') && t - satLast > 1500) satUpdate(t);
}, 1000);

function refreshPads() {
  if (!map.getSource('pads')) return;
  const on = S.live.launches && S.launches && S.year === NOW_YEAR;
  map.setLayoutProperty('pads', 'visibility', on ? 'visible' : 'none');
  if (!on) return;
  const soon = Date.now() + 45 * 864e5;
  const byPad = new Map();
  for (const l of S.launches.upcoming) {
    const t = Date.parse(l.net);
    if (l.lat == null || t < Date.now() - 3 * 3600e3 || t > soon) continue;
    const k = `${l.lat},${l.lon}`;
    if (!byPad.has(k)) byPad.set(k, { pad: l.pad, location: l.location, lat: l.lat, lon: l.lon, launches: [] });
    byPad.get(k).launches.push(l);
  }
  map.getSource('pads').setData({
    type: 'FeatureCollection',
    features: [...byPad.values()].map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { key: `${p.lat},${p.lon}`, pad: p.pad, location: p.location, n: p.launches.length } })),
  });
  S.padIndex = byPad;
}

function refreshAll() {
  refreshSites();
  refreshSuperchargers();
  refreshTeslaLocations();
  refreshFresh();
  refreshStarlink();
  refreshPads();
  renderTicker();
  saveView();
}

// news pulse animation
function animatePulse(t) {
  if (map.getLayer('news-pulse')) {
    const p = (t % 2000) / 2000;
    map.setPaintProperty('news-pulse', 'circle-radius', 11 + p * 16);
    map.setPaintProperty('news-pulse', 'circle-stroke-opacity', 0.7 * (1 - p));
  }
  if (S.fresh && map.getLayer('fresh-glow')) map.setPaintProperty('fresh-glow', 'circle-opacity', 0.45 + 0.3 * Math.sin(t / 450));
  requestAnimationFrame(animatePulse);
}

// ---------------------------------------------------------------- selection
export function selectSite(id, { fly = true } = {}) {
  const s = S.byId.get(id);
  if (!s) return;
  S.selected = id;
  map.getSource('selected')?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: {} }] });
  // a link or search hit for a hidden company (e.g. a plug-in that is off) switches it on
  if (!S.filters.companies.has(s.company)) { S.filters.companies.add(s.company); renderFilters(); refreshAll(); }
  history.replaceState(null, '', `#site=${encodeURIComponent(id)}`);
  // open the panel first, so the flight uses the final padding and is not cut short by the panel easing
  panels.showSite(s);
  if (fly) flyTo(s.lon, s.lat, zoomFor(s));
}

function zoomFor(s) {
  if (s.path?.length) return 12.5;
  if (s.precision === 'city') return 10;
  return { 'launch-site': 14.5, 'landing-site': 15, factory: 14, 'data-center': 15, 'ground-station': 14.5, hq: 15.5 }[s.category] ?? 14;
}

export function flyTo(lon, lat, zoom = 13) {
  map.flyTo({ center: [lon, lat], zoom, pitch: zoom > 12 ? 45 : 0, bearing: 0, speed: 1.4, curve: 1.5, essential: true, padding: viewPadding() });
}

/** Keep the map centred in the area not covered by the floating panels. */
function viewPadding() {
  const b = document.body.classList;
  if (innerWidth <= 760) {
    // Phones: panels are sheets over the map. Only keep the globe clear of what is actually open,
    // otherwise the centre sits in the top half and the globe gets cut off at the top.
    const top = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 52) + 8;
    const tl = document.querySelector('.timeline')?.getBoundingClientRect();
    let bottom = tl ? innerHeight - tl.top + 8 : 64;
    if (!b.contains('side-collapsed')) bottom = Math.max(bottom, innerHeight - document.getElementById('side').offsetTop + 8);
    return { left: 0, right: 0, top, bottom: Math.min(bottom, innerHeight * 0.6) };
  }
  const side = b.contains('side-collapsed') ? 0 : document.getElementById('side').offsetWidth + 12;
  const layers = b.contains('layers-collapsed') ? 0 : document.getElementById('layers').offsetWidth + 12;
  return { left: layers, right: side, top: 70, bottom: 76 };
}
/** Zoom at which the whole globe fits the free area (globe radius ≈ 512·2^z / 2π px). */
function globeFitZoom(pad) {
  const free = Math.min(innerWidth - pad.left - pad.right, innerHeight - pad.top - pad.bottom);
  return Math.min(2.6, Math.log2((free * 0.42) / (512 / (2 * Math.PI))));
}
function updatePadding() {
  if (!map) return;
  const padding = viewPadding();
  // Clamped easing: the default curve could overshoot and leave the globe far off-centre on phones.
  const opts = { padding, duration: 300, easing: t => { const x = Math.min(1, Math.max(0, t)); return x * (2 - x); } };
  // On phones, while looking at the whole globe, shrink it to fit above an opened panel.
  // While showing the whole globe and the user has not zoomed by hand, keep it sized to the free area.
  if (S.autoFit && map.getZoom() < 2.8) opts.zoom = globeFitZoom(padding);
  map.easeTo(opts);
}

function clearSelection() {
  S.selected = null;
  map.getSource('selected')?.setData(empty());
  history.replaceState(null, '', location.pathname + location.search);
}

// ---------------------------------------------------------------- filters UI
function toggleRow({ id, label, checked, color, img, count, hint }) {
  return `<label class="toggle" ${color ? `style="--sw:${color}"` : ''}>
    <input type="checkbox" data-id="${id}" ${checked ? 'checked' : ''}><span class="sw"></span>
    <span class="lbl">${img ? `<img src="${img}" alt="">` : ''}<span>${label}${hint ? `<span class="hint">${hint}</span>` : ''}</span></span>
    ${count != null ? `<span class="cnt" data-count="${id}">${count}</span>` : ''}
  </label>`;
}

function fitCompany(co) {
  const pts = S.sites.filter(s => s.company === co);
  if (!pts.length) return;
  const b = new maplibregl.LngLatBounds();
  for (const s of pts) b.extend([s.lon, s.lat]);
  map.fitBounds(b, { padding: 60, maxZoom: 6, duration: 1600 });
}

function renderFilters() {
  const fc = document.getElementById('f-companies');
  const coRow = c => toggleRow({ id: c, label: COMPANIES[c].name, checked: S.filters.companies.has(c), color: COMPANIES[c].color, img: iconUrl(c, 'operational'), count: 0, hint: S.plugins?.find(p => p.company.id === c)?.company.hint });
  fc.innerHTML = COMPANY_ORDER.filter(c => !PLUGINS.has(c)).map(coRow).join('')
    + (PLUGINS.size ? `<div class="toggle-sub">Plug-ins · other companies</div>${[...PLUGINS].map(coRow).join('')}` : '');
  fc.onchange = e => {
    const id = e.target.dataset.id;
    e.target.checked ? S.filters.companies.add(id) : S.filters.companies.delete(id);
    refreshAll();
    if (e.target.checked && PLUGINS.has(id)) fitCompany(id); // show where a newly enabled overlay lives
  };

  const fs = document.getElementById('f-status');
  fs.innerHTML = STATUS_ORDER.map(s => toggleRow({ id: s, label: STATUSES[s].name, checked: S.filters.statuses.has(s), img: iconUrl('spacex', s), count: 0 })).join('');
  fs.onchange = e => { const id = e.target.dataset.id; e.target.checked ? S.filters.statuses.add(id) : S.filters.statuses.delete(id); refreshAll(); };

  renderCategoryChips();

  const fl = document.getElementById('f-live');
  const scT = S.sc?.totals;
  fl.innerHTML = [
    toggleRow({ id: 'starlink', label: 'Starlink satellites', checked: S.live.starlink, color: '#7fe0cc', hint: starlink.count() ? `${starlink.count().toLocaleString('en-US')} tracked live` : 'loading…' }),
    toggleRow({ id: 'launches', label: 'Upcoming launches', checked: S.live.launches, color: '#5fb4ff', hint: 'pads with a launch in the next 45 days' }),
    toggleRow({ id: 'superchargers', label: 'Tesla Superchargers', checked: S.live.superchargers, color: '#eb6263', hint: scT ? `${scT.sites_open.toLocaleString('en-US')} open · ${scT.stalls_open.toLocaleString('en-US')} stalls` : 'loading…' }),
    toggleRow({ id: 'tesla_locations', label: 'Tesla stores & service', checked: S.live.tesla_locations, color: '#c9d2dd', hint: S.tl ? `${S.tl.totals.stores.toLocaleString('en-US')} stores · ${S.tl.totals.service.toLocaleString('en-US')} service · ${S.tl.totals.countries} countries` : 'loading…' }),
    toggleRow({ id: 'power', label: 'Power (MW)', checked: S.live.power, color: '#f2a600', hint: `${S.sites.filter(x => x.power && x.power.kind !== 'manufacturing').length} sites sized by MW generated, drawn or stored` }),
    toggleRow({ id: 'news', label: 'Recent news pulse', checked: S.live.news, color: '#5fb4ff', hint: 'sites with news in the last 45 days' }),
  ].join('');
  fl.onchange = e => { S.live[e.target.dataset.id] = e.target.checked; refreshAll(); };

  const fb = document.getElementById('f-base');
  fb.innerHTML = [['auto', 'Auto'], ['satellite', 'Satellite'], ['dark', 'Dark']].map(([k, l]) => `<button role="radio" data-k="${k}" class="${S.base === k ? 'on' : ''}" aria-checked="${S.base === k}">${l}</button>`).join('');
  fb.onclick = e => {
    const k = e.target.dataset.k; if (!k) return;
    S.base = k; applyBase(); saveView();
    fb.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-checked', b.dataset.k === k); });
  };
  renderFilterCounts();
}

function renderCategoryChips() {
  const present = new Set(S.sites.map(s => s.category));
  const el = document.getElementById('f-categories');
  el.innerHTML = Object.entries(CATEGORIES).filter(([k]) => present.has(k))
    .map(([k, l]) => `<button class="chip ${S.filters.categories.has(k) ? 'on' : ''}" data-k="${k}" aria-pressed="${S.filters.categories.has(k)}">${l}</button>`).join('');
  el.onclick = e => {
    const k = e.target.dataset.k; if (!k) return;
    S.filters.categories.has(k) ? S.filters.categories.delete(k) : S.filters.categories.add(k);
    renderCategoryChips(); refreshAll();
  };
}
document.getElementById('cat-all').onclick = () => { S.filters.categories = new Set(Object.keys(CATEGORIES)); renderCategoryChips(); refreshAll(); };
document.getElementById('cat-none').onclick = () => { S.filters.categories.clear(); renderCategoryChips(); refreshAll(); };

function renderFilterCounts() {
  const byCo = {}, bySt = {};
  for (const s of S.sites) {
    const st = statusAt(s, S.year);
    if (!st) continue;
    if (S.filters.statuses.has(st) && S.filters.categories.has(s.category)) byCo[s.company] = (byCo[s.company] ?? 0) + 1;
    if (S.filters.companies.has(s.company) && S.filters.categories.has(s.category)) bySt[st] = (bySt[st] ?? 0) + 1;
  }
  document.querySelectorAll('#f-companies [data-count]').forEach(n => n.textContent = byCo[n.dataset.count] ?? 0);
  document.querySelectorAll('#f-status [data-count]').forEach(n => n.textContent = bySt[n.dataset.count] ?? 0);
}

function wireCollapse() {
  const b = document.body;
  const set = (cls, on) => { b.classList.toggle(cls, on); updatePadding(); };
  document.getElementById('layers-toggle').onclick = () => { set('layers-collapsed', true); document.getElementById('layers-open').hidden = false; };
  document.getElementById('layers-open').onclick = () => { set('layers-collapsed', false); document.getElementById('layers-open').hidden = true; };
  document.getElementById('side-toggle').onclick = () => { set('side-collapsed', true); document.getElementById('side-open').hidden = false; };
  document.getElementById('side-open').onclick = () => openSide();
  if (innerWidth <= 760) { set('layers-collapsed', true); document.getElementById('layers-open').hidden = false; set('side-collapsed', true); document.getElementById('side-open').hidden = false; }
}
export function openSide() {
  if (!document.body.classList.contains('side-collapsed')) return;
  document.body.classList.remove('side-collapsed');
  document.getElementById('side-open').hidden = true;
  updatePadding();
}

// ---------------------------------------------------------------- timeline UI
let playTimer = null;
function initTimeline() {
  const r = document.getElementById('tl-year');
  const max = NOW_YEAR + 8;
  r.max = max; r.value = S.year;
  r.style.setProperty('--now-pct', `${((NOW_YEAR - +r.min) / (max - +r.min)) * 100}%`);
  const ticks = document.getElementById('tl-ticks');
  const marks = [];
  for (let y = 2002; y <= max; y += 4) marks.push(y);
  if (!marks.includes(NOW_YEAR)) marks.push(NOW_YEAR);
  ticks.innerHTML = marks.filter(y => y === NOW_YEAR || Math.abs(y - NOW_YEAR) > 1)
    .map(y => `<span class="${y === NOW_YEAR ? 'now' : ''}" style="left:${((y - 2002) / (max - 2002)) * 100}%">${y === NOW_YEAR ? 'today' : y}</span>`).join('');
  r.oninput = () => setYear(+r.value);
  document.getElementById('tl-now').onclick = () => { stopPlay(); setYear(NOW_YEAR); };
  document.getElementById('tl-play').onclick = () => playTimer ? stopPlay() : startPlay();
  setYear(S.year);
}
function setYear(y) {
  S.year = y;
  document.getElementById('tl-year').value = y;
  const lab = document.getElementById('tl-label');
  lab.textContent = y === NOW_YEAR ? `${y} · now` : y;
  lab.classList.toggle('future', y > NOW_YEAR);
  refreshAll();
}
function startPlay() {
  let y = S.year >= NOW_YEAR ? 2002 : S.year;
  document.getElementById('tl-play').textContent = '❚❚';
  setYear(y);
  playTimer = setInterval(() => {
    y++;
    if (y > NOW_YEAR) { stopPlay(); return; }
    setYear(y);
  }, 650);
}
function stopPlay() { clearInterval(playTimer); playTimer = null; document.getElementById('tl-play').textContent = '▶'; }

// ---------------------------------------------------------------- search
function initSearch() {
  const input = document.getElementById('search'), box = document.getElementById('search-results');
  let results = [], active = 0;
  const render = () => {
    box.innerHTML = results.map((s, i) => `<button role="option" data-id="${s.id}" class="${i === active ? 'active' : ''}">
      <img src="${iconUrl(s.company, s.status)}" width="22" height="22" alt="">
      <span>${fmt.esc(s.name)}<small>${fmt.esc([COMPANIES[s.company].short, CATEGORIES[s.category] ?? s.category, [s.city, s.country].filter(Boolean).join(', ')].filter(Boolean).join(' · '))}</small></span></button>`).join('');
    box.hidden = !results.length;
  };
  input.oninput = () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { results = []; render(); return; }
    const words = q.split(/\s+/);
    results = S.sites.filter(s => {
      const hay = `${s.name} ${s.city ?? ''} ${s.region ?? ''} ${s.country ?? ''} ${COMPANIES[s.company].name} ${CATEGORIES[s.category] ?? ''}`.toLowerCase();
      return words.every(w => hay.includes(w));
    }).slice(0, 12);
    active = 0; render();
  };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, results.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && results[active]) { pick(results[active].id); }
    else if (e.key === 'Escape') { results = []; render(); input.blur(); }
  };
  box.onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.id); };
  const pick = id => {
    results = []; render(); input.value = '';
    const s = S.byId.get(id);
    // make sure the picked site is visible
    if (!S.filters.companies.has(s.company)) { S.filters.companies.add(s.company); renderFilters(); }
    if (!S.filters.categories.has(s.category)) { S.filters.categories.add(s.category); renderCategoryChips(); }
    if (!S.filters.statuses.has(s.status)) { S.filters.statuses.add(s.status); renderFilters(); }
    if (S.year !== NOW_YEAR) setYear(NOW_YEAR); else refreshAll();
    selectSite(id);
  };
  document.addEventListener('click', e => { if (!e.target.closest('.search')) box.hidden = true; });
}

// ---------------------------------------------------------------- ticker + freshness
export function renderTicker() {
  const items = [];
  const q = S.quotes?.quotes ?? {};
  for (const co of ['spacex', 'tesla', ...[...PLUGINS].filter(c => S.filters.companies.has(c))]) {
    const qq = q[co];
    if (qq) items.push({ k: `${qq.symbol}`, v: `${fmt.price(qq.price, qq.currency)} <span class="${qq.change_pct >= 0 ? 'up' : 'down'}">${fmt.pct(qq.change_pct)}</span>`, tab: 'markets', co });
    else {
      const c = S.fin?.companies?.find(c => c.id === co);
      if (c?.valuation?.value) items.push({ k: `${c.name} value`, v: fmt.money(c.valuation.value), tab: 'markets', co });
    }
  }
  if (S.launches) {
    const next = S.launches.upcoming.find(l => Date.parse(l.net) > Date.now() - 600e3);
    if (S.launches.year_to_date != null) items.push({ k: `Launches ${S.launches.year}`, v: S.launches.year_to_date, tab: 'launches' });
    if (next) items.push({ k: 'Next launch', v: `<span data-countdown="${next.net}">${countdown(next.net)}</span>`, tab: 'launches' });
  }
  if (starlink.count()) items.push({ k: 'Starlink sats', v: starlink.count().toLocaleString('en-US'), tab: null });
  if (S.sc?.totals) items.push({ k: 'Superchargers', v: S.sc.totals.sites_open.toLocaleString('en-US'), tab: null, live: 'superchargers' });
  items.push({ k: 'Sites tracked', v: S.sites.filter(s => !PLUGINS.has(s.company)).length, tab: null });
  const el = document.getElementById('ticker');
  el.innerHTML = items.map((it, i) => `<div class="tick"><button data-i="${i}"><div class="k">${it.k}</div><div class="v">${it.v}</div></button></div>`).join('');
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const it = items[+b.dataset.i];
    if (it.tab) panels.openTab(it.tab, it.co);
    if (it.live) { S.live[it.live] = true; renderFilters(); refreshAll(); map.flyTo({ center: [-40, 30], zoom: 1.7, pitch: 0 }); }
  };
}

export function countdown(iso) {
  let s = Math.max(0, (Date.parse(iso) - Date.now()) / 1000);
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s = Math.floor(s - m * 60);
  const p = n => String(n).padStart(2, '0');
  return d ? `T−${d}d ${p(h)}:${p(m)}` : `T−${p(h)}:${p(m)}:${p(s)}`;
}
setInterval(() => document.querySelectorAll('[data-countdown]').forEach(n => n.textContent = countdown(n.dataset.countdown)), 1000);

function renderFreshness() {
  const m = S.meta ?? {};
  const sitesUpd = S.sitesUpdated ?? '—';
  document.getElementById('freshness').textContent =
    `sites ${sitesUpd} · prices ${fmt.ago(m.quotes)} · launches ${fmt.ago(m.launches)} · starlink ${fmt.ago(m.starlink)} · chargers ${fmt.ago(m.superchargers)}`;
}

// ---------------------------------------------------------------- map interaction
function wireMap() {
  const hoverPop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, maxWidth: '260px' });
  const pin = new maplibregl.Popup({ offset: 12, maxWidth: '280px' });

  map.on('mouseenter', 'sites', e => {
    map.getCanvas().style.cursor = 'pointer';
    const p = e.features[0].properties;
    hoverPop.setLngLat(e.features[0].geometry.coordinates).setHTML(`<div class="pop-t">${fmt.esc(p.name)}</div><div class="pop-s">${COMPANIES[p.company].name} · ${STATUSES[p.status].short}</div>`).addTo(map);
  });
  map.on('mouseleave', 'sites', () => { map.getCanvas().style.cursor = ''; hoverPop.remove(); });
  map.on('click', 'sites', e => { hoverPop.remove(); selectSite(e.features[0].properties.id, { fly: false }); openSide(); });
  for (const id of ['power-current', 'power-target']) map.on('click', id, e => {
    if (map.queryRenderedFeatures(e.point, { layers: ['sites'] }).length) return;
    selectSite(e.features[0].properties.id, { fly: false }); openSide();
  });
  map.on('click', 'tunnels', e => selectSite(e.features[0].properties.id, { fly: false }));
  map.on('click', 'tunnels-planned', e => selectSite(e.features[0].properties.id, { fly: false }));

  map.on('click', 'sc-cluster', async e => {
    const f = e.features[0];
    const z = await map.getSource('sc').getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 });
  });
  map.on('click', 'sc-point', e => {
    const p = e.features[0].properties;
    const st = { o: 'Open', c: 'Under construction', p: 'Permit / planned', t: 'Temporarily closed' }[p.s];
    pin.setLngLat(e.features[0].geometry.coordinates).setHTML(`<div class="pop-t">Supercharger · ${fmt.esc(p.name)}</div><div class="pop-s">${st}${p.stalls !== 'null' && p.stalls ? ` · ${p.stalls} stalls` : ''}${p.kw && p.kw !== 'null' ? ` · ${p.kw} kW` : ''}${p.yr && p.yr !== 'null' ? ` · since ${p.yr}` : ''}</div><div class="pop-s">Source: supercharge.info</div>`).addTo(map);
  });
  map.on('click', 'tl-cluster', async e => {
    const f = e.features[0];
    const z = await map.getSource('tl').getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 });
  });
  map.on('click', 'tl-point', e => {
    const p = e.features[0].properties;
    const what = [p.f & 1 ? 'Store' : null, p.f & 2 ? 'Service center' : null].filter(Boolean).join(' + ');
    const url = `https://www.tesla.com/findus/location/${p.f & 1 ? 'store' : 'service'}/${encodeURIComponent(p.slug)}`;
    pin.setLngLat(e.features[0].geometry.coordinates).setHTML(`<div class="pop-t">Tesla · ${fmt.esc(p.name)}</div><div class="pop-s">${what}${p.city && p.city !== 'null' ? ` · ${fmt.esc(p.city)}` : ''}${p.country && p.country !== 'null' ? `, ${fmt.esc(p.country)}` : ''}</div><div class="pop-s"><a href="${url}" target="_blank" rel="noopener">Tesla Find Us ↗</a> · data: AllThePlaces</div>`).addTo(map);
  });
  map.on('click', 'sats', e => {
    const p = starlink.info(e.features[0].properties.i);
    if (!p) return;
    pin.setLngLat(e.features[0].geometry.coordinates).setHTML(`<div class="pop-t">${fmt.esc(p.name)}</div><div class="pop-s">NORAD ${p.norad}${p.alt ? ` · altitude ${p.alt} km` : ''}${p.vel ? ` · ${p.vel} km/s` : ''}</div>${p.inc ? `<div class="pop-s">Inclination ${p.inc}° · one orbit every ${p.period} min</div>` : ''}${p.alt && p.alt < 400 ? '<div class="pop-s">Low orbit: recently launched or de-orbiting</div>' : ''}`).addTo(map);
  });
  map.on('click', 'pads', e => {
    const p = e.features[0].properties;
    const pad = S.padIndex?.get(p.key);
    if (!pad) return;
    const rows = pad.launches.slice(0, 5).map(l => `<div style="margin-top:5px"><b>${fmt.esc(l.mission ?? l.name)}</b><div class="pop-s">${fmt.esc(l.rocket ?? '')} · ${fmt.dateTime(l.net)}</div></div>`).join('');
    pin.setLngLat(e.features[0].geometry.coordinates).setHTML(`<div class="pop-t">${fmt.esc(pad.pad)}</div><div class="pop-s">${fmt.esc(pad.location ?? '')}</div>${rows}`).addTo(map);
  });
  for (const id of ['sc-cluster', 'sc-point', 'tl-cluster', 'tl-point', 'sats', 'pads', 'tunnels', 'tunnels-planned', 'power-current', 'power-target']) {
    map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
    map.on('mouseleave', id, () => map.getCanvas().style.cursor = '');
  }
  map.on('click', e => {
    const hit = map.queryRenderedFeatures(e.point, { layers: ['sites', 'sc-cluster', 'sc-point', 'tl-cluster', 'tl-point', 'sats', 'pads', 'tunnels', 'tunnels-planned', 'power-current', 'power-target'].filter(l => map.getLayer(l)) });
    if (!hit.length) clearSelection();
  });
}

// ---------------------------------------------------------------- boot
let panels;
async function boot() {
  // Plugins register their company before the saved view and the map icons are read.
  const config = await getJson('config.json', { site_files: [] });
  const plugins = (await Promise.all((config.plugins ?? []).map(p => getJson(p.file)))).filter(p => p?.company?.id);
  for (const p of plugins) addCompany(p.company.id, p.company);
  S.plugins = plugins;
  const returning = !!localStorage.getItem(STORE_KEY);
  loadView();
  wireCollapse();
  await createMap();
  const [siteFiles, fin, changelog, meta, quotes, launches] = await Promise.all([
    Promise.all(config.site_files.map(f => getJson(f, { sites: [] }))),
    getJson('financials.json'),
    getJson('changelog.json', { entries: [] }),
    getJson('live/meta.json', {}),
    getJson('live/quotes.json'),
    getJson('live/launches.json'),
  ]);
  const [energy, powerPatch, schedule, workforce, events] = await Promise.all(['energy', 'power_patch', 'schedule', 'workforce', 'events'].map(f => getJson(`${f}.json`)));
  const seen = new Set();
  for (const f of [...siteFiles, ...plugins]) {
    for (const s of f?.sites ?? []) {
      if (seen.has(s.id) || !COMPANIES[s.company]) continue;
      if (!CATEGORIES[s.category]) s.category = 'other';
      if (!STATUSES[s.status]) s.status = 'planned';
      seen.add(s.id); S.sites.push(s); S.byId.set(s.id, s);
    }
    if (f?.updated && (!S.sitesUpdated || f.updated > S.sitesUpdated)) S.sitesUpdated = f.updated;
  }
  for (const [id, p] of Object.entries(powerPatch?.sites ?? {})) { const s = S.byId.get(id); if (s) s.power = p; }
  Object.assign(S, { energy, schedule, workforce, events: events?.events ?? [] });
  if (fin) for (const p of plugins) if (p.financials) fin.companies.push({ ...p.financials, id: p.company.id, plugin: true });
  Object.assign(S, { fin, changelog: changelog ?? { entries: [] }, meta: meta ?? {}, quotes, launches });

  computeFresh(S, returning);
  panels = initPanels(S, { markSeen: () => { markSeen(S); refreshFresh(); }, selectSite, flyTo, openSide, countdown, statusAt, renderTicker });
  renderFilters();
  initSearch();
  renderTicker();
  renderFreshness();

  let ready = false;
  const onReady = () => {
    if (ready) return; ready = true;
    map.setPadding(viewPadding());
    S.autoFit = true;
    map.setZoom(globeFitZoom(viewPadding()));
    map.on('zoomstart', e => { if (e.originalEvent) S.autoFit = false; }); // wheel, pinch or +/- by the user
    addEventListener('resize', updatePadding);
    addLayers();
    applyBase();
    wireMap();
    initTimeline();
    requestAnimationFrame(animatePulse);
    const m = location.hash.match(/site=([^&]+)/);
    if (m && S.byId.has(decodeURIComponent(m[1]))) setTimeout(() => selectSite(decodeURIComponent(m[1])), 600);
    else panels.openTab('markets', 'spacex', innerWidth > 760);
  };
  S.mapReady.then(onReady);

  // heavy live feeds load after first paint
  getJson('live/starlink.json').then(feed => {
    if (feed) starlink.loadTles(feed);
    renderFilters(); renderTicker(); refreshStarlink();
  });
  getJson('live/tesla_locations.json').then(tl => {
    S.tl = tl; renderFilters(); refreshTeslaLocations();
  });
  getJson('live/superchargers.json').then(sc => {
    S.sc = sc; renderFilters(); renderTicker(); refreshSuperchargers();
  });

  // keep prices and launches fresh while the page stays open (site redeploys hourly)
  setInterval(async () => {
    const [q, l, m] = await Promise.all([getJson('live/quotes.json'), getJson('live/launches.json'), getJson('live/meta.json')]);
    if (q) S.quotes = q;
    if (l) S.launches = l;
    if (m) S.meta = m;
    renderTicker(); renderFreshness(); refreshPads(); panels.refreshLive();
  }, 10 * 60e3);
}

boot();
