// Loose project dates ("H1 2027", "Late 2026", "May 2027 (target)") → something sortable.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = n => String(n).padStart(2, '0');

/** Last month of the stated period as "YYYY-MM", or null when the text has no usable date. */
export function endOf(text) {
  const t = String(text ?? '').toLowerCase();
  const y = t.match(/\b(20\d\d)\b/)?.[1];
  if (!y) return null;
  const q = t.match(/\bq([1-4])\b/), h = t.match(/\bh([12])\b/);
  if (q) return `${y}-${pad(q[1] * 3)}`;
  if (h) return `${y}-${pad(h[1] * 6)}`;
  const m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  if (m) return `${y}-${pad(MONTHS.indexOf(m[1]) + 1)}`;
  if (/\bearly\b/.test(t)) return `${y}-04`;
  if (/\bmid\b/.test(t)) return `${y}-07`;
  return `${y}-12`;
}

/** True when the text only names a year, so its end is an upper bound. */
export const yearOnly = text => /^\s*20\d\d\s*$/.test(String(text ?? ''));

export const monthsBetween = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
export const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

export function span(months) {
  const n = Math.abs(months);
  return n < 24 ? `${n} mo` : `${(n / 12).toFixed(1).replace(/\.0$/, '')} yr`;
}

/**
 * Planned vs. actual for one schedule entry.
 * state: done (late/early/on time) · open (moved/on schedule) · overdue (date passed, unconfirmed) · nodate (paused)
 */
export function slip(e, now = thisMonth()) {
  const end = e.actual ?? e.current;
  const last = e.actual ?? e.current ?? e.revisions?.at(-1) ?? e.original;
  if (!e.actual && e.paused) return { state: 'nodate', months: null, label: 'No new date', tone: 'bad' };
  if (!e.actual && last.by < now) return { state: 'overdue', months: monthsBetween(e.original.by, now), label: 'Past target, unconfirmed', tone: 'warn' };
  const months = monthsBetween(e.original.by, (end ?? last).by);
  const upTo = !e.actual && yearOnly(last.text) ? 'up to ' : '';
  if (e.actual) return { state: 'done', months, label: months > 0 ? `${span(months)} late` : 'On time', tone: months > 0 ? 'bad' : 'good' };
  return { state: 'open', months, label: months > 0 ? `${upTo}${span(months)} later` : 'On schedule', tone: months > 0 ? 'warn' : 'good' };
}
