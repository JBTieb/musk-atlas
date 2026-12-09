// Static metadata: companies, statuses, categories, and canvas-drawn marker icons.

export const COMPANIES = {
  spacex:    { name: 'SpaceX',             short: 'SpaceX',    color: '#338ced', glyph: 'S' },
  starlink:  { name: 'Starlink',           short: 'Starlink',  color: '#00a888', glyph: '✦' },
  tesla:     { name: 'Tesla',              short: 'Tesla',     color: '#eb6263', glyph: 'T' },
  xai:       { name: 'xAI',                short: 'xAI',       color: '#9887ef', glyph: 'A' },
  x:         { name: 'X',                  short: 'X',         color: '#d28e05', glyph: 'X' },
  neuralink: { name: 'Neuralink',          short: 'Neuralink', color: '#e24d8b', glyph: 'N' },
  boring:    { name: 'The Boring Company', short: 'Boring',    color: '#e76624', glyph: 'B' },
};
export const COMPANY_ORDER = ['spacex', 'starlink', 'tesla', 'xai', 'x', 'neuralink', 'boring'];

// Plugin companies: overlays that are not Musk companies (e.g. High Tide). They join COMPANIES and
// COMPANY_ORDER at boot, start hidden, and stay out of the "Musk combined" totals.
export const PLUGINS = new Set();
export function addCompany(id, meta) {
  if (!id || COMPANIES[id]) return;
  COMPANIES[id] = { name: meta.name, short: meta.short ?? meta.name, color: meta.color ?? '#9aa4b2', glyph: meta.glyph ?? meta.name[0], plugin: true };
  COMPANY_ORDER.push(id);
  PLUGINS.add(id);
}

export const STATUSES = {
  operational:  { name: 'Built / operating',  short: 'Operating' },
  construction: { name: 'Under construction', short: 'Building' },
  planned:      { name: 'Planned / announced', short: 'Planned' },
  paused:       { name: 'Paused',             short: 'Paused' },
  closed:       { name: 'Closed',             short: 'Closed' },
};
export const STATUS_ORDER = ['operational', 'construction', 'planned', 'paused', 'closed'];

export const CATEGORIES = {
  'launch-site': 'Launch sites',
  'landing-site': 'Landing zones',
  factory: 'Factories',
  'data-center': 'Data centers',
  hq: 'Headquarters',
  'r-and-d': 'R&D',
  'test-site': 'Test sites',
  'ground-station': 'Ground stations',
  power: 'Power',
  'mine-refinery': 'Refining',
  port: 'Ports',
  tunnel: 'Tunnels',
  clinical: 'Clinical',
  office: 'Offices',
  retail: 'Retail',
  other: 'Other',
};

// Smaller markers for the many minor sites so the big ones stand out.
export const CATEGORY_SCALE = { 'ground-station': 0.62, office: 0.72, retail: 0.72, clinical: 0.78, other: 0.8, port: 0.85, 'landing-site': 0.85 };

const BG = '#0b0f14';
const GRAY = '#7d8796';

function drawIcon(company, status, px = 44) {
  const c = COMPANIES[company];
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const mid = px / 2, R = px * 0.36;
  const col = status === 'paused' || status === 'closed' ? GRAY : c.color;
  // glow
  if (status === 'operational' || status === 'construction') {
    const grd = g.createRadialGradient(mid, mid, R * 0.6, mid, mid, px / 2);
    grd.addColorStop(0, c.color + '66');
    grd.addColorStop(1, c.color + '00');
    g.fillStyle = grd;
    g.fillRect(0, 0, px, px);
  }
  g.beginPath();
  g.arc(mid, mid, R, 0, Math.PI * 2);
  if (status === 'operational') {
    g.fillStyle = col; g.fill();
    g.lineWidth = px * 0.05; g.strokeStyle = BG; g.stroke();
  } else if (status === 'construction') {
    g.fillStyle = col + 'aa'; g.fill();
    g.setLineDash([px * 0.08, px * 0.06]);
    g.lineWidth = px * 0.07; g.strokeStyle = col;
    g.beginPath(); g.arc(mid, mid, R + px * 0.07, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
  } else {
    g.fillStyle = BG + 'dd'; g.fill();
    if (status === 'paused') g.setLineDash([px * 0.07, px * 0.06]);
    g.lineWidth = px * 0.07; g.strokeStyle = col; g.stroke();
    g.setLineDash([]);
  }
  // glyph
  const filled = status === 'operational' || status === 'construction';
  g.fillStyle = filled ? BG : col;
  g.font = `700 ${Math.round(px * (c.glyph.length > 1 ? 0.26 : 0.38))}px Inter, system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(c.glyph, mid, mid + px * 0.02);
  if (status === 'closed') {
    g.strokeStyle = GRAY; g.lineWidth = px * 0.06;
    g.beginPath(); g.moveTo(mid - R * 0.8, mid + R * 0.8); g.lineTo(mid + R * 0.8, mid - R * 0.8); g.stroke();
  }
  return cv;
}

export function iconId(company, status) { return `ic-${company}-${status}`; }

const urlCache = new Map();
export function iconUrl(company, status) {
  const k = iconId(company, status);
  if (!urlCache.has(k)) urlCache.set(k, drawIcon(company, status, 64).toDataURL());
  return urlCache.get(k);
}

export function registerIcons(map) {
  for (const co of COMPANY_ORDER) for (const st of STATUS_ORDER) {
    const cv = drawIcon(co, st, 48);
    const img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
    map.addImage(iconId(co, st), img, { pixelRatio: 2 });
  }
  // Launch pad marker: white diamond with glow.
  const px = 48, cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(24, 24, 4, 24, 24, 24);
  grd.addColorStop(0, '#ffffff88'); grd.addColorStop(1, '#ffffff00');
  g.fillStyle = grd; g.fillRect(0, 0, px, px);
  g.beginPath(); g.moveTo(24, 9); g.lineTo(37, 24); g.lineTo(24, 39); g.lineTo(11, 24); g.closePath();
  g.fillStyle = '#ffffff'; g.fill(); g.lineWidth = 3; g.strokeStyle = BG; g.stroke();
  g.fillStyle = BG; g.font = '700 14px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('▲', 24, 25);
  map.addImage('ic-pad', g.getImageData(0, 0, px, px), { pixelRatio: 2 });
}
