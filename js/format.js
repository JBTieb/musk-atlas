// Formatting helpers shared by all panels.

export function money(v, { digits = null, sign = false } = {}) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  const s = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  const fmt = (n, d) => digits != null ? n.toFixed(digits) : n.toFixed(d).replace(/\.0+$/, '');
  if (a >= 1e12) return `${s}$${fmt(a / 1e12, a >= 1e13 ? 1 : 2)}T`;
  if (a >= 1e9) return `${s}$${fmt(a / 1e9, a >= 1e11 ? 0 : 1)}B`;
  if (a >= 1e6) return `${s}$${fmt(a / 1e6, a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${s}$${fmt(a / 1e3, 1)}K`;
  return `${s}$${fmt(a, 2)}`;
}

export function price(v, currency = 'USD') {
  if (v == null || !isFinite(v)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(v);
}

export function num(v, unit = '') {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  let out;
  if (a >= 1e9) out = (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
  else if (a >= 1e6) out = (v / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M';
  else if (a >= 1e4) out = Math.round(v).toLocaleString('en-US');
  else out = (+v.toFixed(2)).toLocaleString('en-US');
  return unit ? `${out} ${unit}` : out;
}

export function pct(v, { sign = true, digits = 1 } = {}) {
  if (v == null || !isFinite(v)) return '—';
  return `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`;
}

export function date(iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '—';
  const d = new Date(iso.length <= 7 ? iso + '-01' : iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('en-GB', opts);
}

export function dateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function ago(iso) {
  if (!iso) return '—';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 1.5) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

export function safeUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '#';
  } catch { return '#'; }
}
