// Small dependency-free SVG charts: bars (with negatives) and a line with crosshair.
// Thin marks, 4px rounded data-ends, recessive grid, hover tooltip on every chart.

const NS = 'http://www.w3.org/2000/svg';
const tip = () => document.getElementById('tooltip');

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function showTip(evt, html) {
  const t = tip();
  t.innerHTML = html;
  t.hidden = false;
  const w = t.offsetWidth, h = t.offsetHeight;
  let x = evt.clientX + 14, y = evt.clientY - h - 10;
  if (x + w > innerWidth - 8) x = evt.clientX - w - 14;
  if (y < 8) y = evt.clientY + 16;
  t.style.left = `${x}px`;
  t.style.top = `${y}px`;
}
function hideTip() { tip().hidden = true; }

function niceTicks(min, max, count = 4) {
  if (min === max) { max = min + 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toPrecision(12));
  return ticks;
}

// Rounded-top bar path anchored to the baseline (radius only on the data end).
function barPath(x, y0, w, y1, r = 4) {
  const up = y1 < y0;
  const h = Math.abs(y1 - y0);
  r = Math.min(r, w / 2, h);
  if (up) {
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
  }
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`;
}

/**
 * data: [{label, value, note?}], opts: {color, format, height, tipLabel}
 */
export function barChart(container, data, opts = {}) {
  container.innerHTML = '';
  const rows = data.filter(d => d.value != null && isFinite(d.value));
  if (!rows.length) { container.innerHTML = '<div class="empty" style="padding:14px">No reported figures yet</div>'; return; }
  const W = container.clientWidth || 380, H = opts.height ?? 150;
  const m = { t: 8, r: 4, b: 22, l: 48 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const vmin = Math.min(0, ...rows.map(d => d.value));
  const vmax = Math.max(0, ...rows.map(d => d.value));
  const ticks = niceTicks(vmin, vmax, 4);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const y = v => m.t + ih - ((v - lo) / (hi - lo)) * ih;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': opts.aria ?? 'bar chart' }, container);
  const grid = el('g', { class: 'grid' }, svg);
  const axis = el('g', { class: 'axis' }, svg);
  for (const t of ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t) }, grid);
    const tx = el('text', { x: m.l - 6, y: y(t) + 3, 'text-anchor': 'end' }, axis);
    tx.textContent = opts.format ? opts.format(t, true) : t;
  }
  el('line', { class: 'zero', x1: m.l, x2: W - m.r, y1: y(0), y2: y(0) }, svg);
  const band = iw / rows.length;
  const bw = Math.max(3, Math.min(26, band - 2)); // ≥2px surface gap between bars
  const every = Math.ceil(rows.length / Math.max(1, Math.floor(iw / 44)));
  rows.forEach((d, i) => {
    const x = m.l + i * band + (band - bw) / 2;
    const p = el('path', { d: barPath(x, y(0), bw, y(d.value)), fill: d.color ?? opts.color ?? '#338ced', opacity: d.estimate ? 0.55 : 1 }, svg);
    const hit = el('rect', { x: m.l + i * band, y: m.t, width: band, height: ih, fill: 'transparent' }, svg);
    hit.addEventListener('mousemove', e => {
      p.setAttribute('opacity', 0.75);
      showTip(e, `<div class="tt-k">${d.label}${d.estimate ? ' · estimate' : ''}</div><div class="tt-v">${opts.format ? opts.format(d.value) : d.value}</div>${d.note ? `<div class="tt-k">${d.note}</div>` : ''}`);
    });
    hit.addEventListener('mouseleave', () => { p.setAttribute('opacity', d.estimate ? 0.55 : 1); hideTip(); });
    if (i % every === 0 || i === rows.length - 1 && rows.length < 10) {
      const t = el('text', { x: m.l + i * band + band / 2, y: H - 6, 'text-anchor': 'middle' }, axis);
      t.textContent = opts.shortLabel ? opts.shortLabel(d.label) : d.label;
    }
  });
}

/**
 * points: [[isoDate, value], ...] sorted by date. opts: {color, format, height, log}
 */
export function lineChart(container, points, opts = {}) {
  container.innerHTML = '';
  const pts = points.filter(p => p[1] != null && isFinite(p[1])).map(p => [Date.parse(p[0].length <= 7 ? p[0] + '-01' : p[0]), p[1], p[2]]);
  if (pts.length < 2) { container.innerHTML = '<div class="empty" style="padding:14px">Not enough history yet</div>'; return; }
  const W = container.clientWidth || 380, H = opts.height ?? 150;
  const m = { t: 10, r: 6, b: 22, l: 52 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const log = !!opts.log && pts.every(p => p[1] > 0);
  const f = v => log ? Math.log10(v) : v;
  const xs = pts.map(p => p[0]), vs = pts.map(p => f(p[1]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let vmin = Math.min(...vs), vmax = Math.max(...vs);
  let ticks;
  if (log) {
    ticks = [];
    for (let e = Math.floor(vmin); e <= Math.ceil(vmax); e++) ticks.push(e);
    if (ticks.length > 6) ticks = ticks.filter((_, i) => i % 2 === 0);
    vmin = Math.min(vmin, ticks[0]); vmax = Math.max(vmax, ticks[ticks.length - 1]);
  } else {
    const pad = (vmax - vmin) * 0.08 || Math.abs(vmax) * 0.05 || 1;
    ticks = niceTicks(vmin - pad, vmax + pad, 4);
    vmin = ticks[0]; vmax = ticks[ticks.length - 1];
  }
  const X = t => m.l + ((t - x0) / (x1 - x0 || 1)) * iw;
  const Y = v => m.t + ih - ((v - vmin) / (vmax - vmin || 1)) * ih;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': opts.aria ?? 'line chart' }, container);
  const grid = el('g', { class: 'grid' }, svg), axis = el('g', { class: 'axis' }, svg);
  for (const t of ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t) }, grid);
    const tx = el('text', { x: m.l - 6, y: Y(t) + 3, 'text-anchor': 'end' }, axis);
    const raw = log ? 10 ** t : t;
    tx.textContent = opts.format ? opts.format(raw, true) : raw;
  }
  // x labels: years or months depending on span
  const spanDays = (x1 - x0) / 864e5;
  const nLab = Math.max(2, Math.floor(iw / 70));
  for (let i = 0; i <= nLab; i++) {
    const t = x0 + (i / nLab) * (x1 - x0);
    const d = new Date(t);
    const tx = el('text', { x: X(t), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === nLab ? 'end' : 'middle' }, axis);
    tx.textContent = spanDays > 900 ? d.getUTCFullYear() : d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
  }
  const color = opts.color ?? '#338ced';
  const dPath = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(f(p[1])).toFixed(1)}`).join(' ');
  if (opts.area !== false) {
    const gid = 'g' + Math.random().toString(36).slice(2, 8);
    const defs = el('defs', {}, svg);
    const lg = el('linearGradient', { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.22 }, lg);
    el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }, lg);
    el('path', { d: `${dPath} L${X(x1)},${m.t + ih} L${X(x0)},${m.t + ih} Z`, fill: `url(#${gid})` }, svg);
  }
  el('path', { d: dPath, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
  if (pts.length <= 24) for (const p of pts) el('circle', { cx: X(p[0]), cy: Y(f(p[1])), r: 4, fill: color, stroke: '#0b0f14', 'stroke-width': 2 }, svg);
  const cross = el('line', { y1: m.t, y2: m.t + ih, stroke: '#4a5d75', 'stroke-dasharray': '3 3', visibility: 'hidden' }, svg);
  const dot = el('circle', { r: 5, fill: color, stroke: '#0b0f14', 'stroke-width': 2, visibility: 'hidden' }, svg);
  const hit = el('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' }, svg);
  hit.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect();
    const px = (e.clientX - r.left) * (W / r.width);
    const t = x0 + ((px - m.l) / iw) * (x1 - x0);
    let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    cross.setAttribute('x1', X(best[0])); cross.setAttribute('x2', X(best[0]));
    dot.setAttribute('cx', X(best[0])); dot.setAttribute('cy', Y(f(best[1])));
    cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    const label = new Date(best[0]).toLocaleDateString('en-GB', spanDays > 900 ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' });
    showTip(e, `<div class="tt-k">${label}</div><div class="tt-v">${opts.format ? opts.format(best[1]) : best[1]}</div>${best[2] ? `<div class="tt-k">${best[2]}</div>` : ''}`);
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); hideTip(); });
}

// Simple table view (accessibility / exact numbers) under a chart.
export function tableView(rows, cols) {
  const head = cols.map(c => `<th>${c.label}</th>`).join('');
  const body = rows.map(r => `<tr>${cols.map(c => `<td>${c.fmt ? c.fmt(r[c.key], r) : r[c.key] ?? '—'}</td>`).join('')}</tr>`).join('');
  return `<details class="table-view"><summary>Table view</summary><table class="data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></details>`;
}
