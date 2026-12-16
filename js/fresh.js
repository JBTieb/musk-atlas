// "New since your last visit": compares the data with a small snapshot kept in this browser only.

const KEY = 'muskatlas.seen.v1';
const today = () => new Date().toISOString().slice(0, 10);
const entryKey = e => `${e.date}|${e.text}`;
const STATUS = { operational: 'operating', construction: 'under construction', planned: 'planned', paused: 'paused', closed: 'closed' };

function read() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }

export function markSeen(S) {
  const snap = { date: today(), log: (S.changelog.entries ?? []).map(entryKey), sites: {} };
  for (const s of S.sites) snap.sites[s.id] = [s.status, s.expected ?? ''];
  try { localStorage.setItem(KEY, JSON.stringify(snap)); } catch { /* storage full or blocked */ }
  S.fresh = null;
}

/**
 * Sets S.fresh = { since, items: [{ text, date, site, company }] } or null.
 * Stays pending until markSeen(), so a reload does not lose it.
 * returning: someone who used the map before this feature existed gets the last two weeks.
 */
export function computeFresh(S, returning) {
  const old = read();
  const entries = S.changelog.entries ?? [];
  const items = [];
  let since = old?.date;
  if (!old) {
    if (!returning) { markSeen(S); return; }
    since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
    for (const e of entries) if (e.date >= since) items.push(e);
  } else {
    const seen = new Set(old.log);
    for (const e of entries) if (!seen.has(entryKey(e))) items.push(e);
    const told = new Set(items.map(e => e.site).filter(Boolean));
    for (const s of S.sites) {
      if (told.has(s.id)) continue; // the changelog already explains it
      const was = old.sites?.[s.id];
      if (!was) items.push({ date: null, site: s.id, text: `New on the map: ${s.name}` });
      else if (was[0] !== s.status) items.push({ date: null, site: s.id, text: `${s.name}: ${STATUS[was[0]] ?? was[0]} → ${STATUS[s.status] ?? s.status}` });
      else if (was[1] !== (s.expected ?? '') && s.expected) items.push({ date: null, site: s.id, text: `${s.name}: now expected ${s.expected}${was[1] ? ` (was ${was[1]})` : ''}` });
    }
  }
  for (const i of items) i.company = S.byId.get(i.site)?.company ?? (/^High Tide/.test(i.text) ? 'hightide' : null);
  S.fresh = items.length ? { since, items } : null;
}

/** Pending items, leaving out plug-in companies that are switched off. */
export function freshItems(S, plugins) {
  return (S.fresh?.items ?? []).filter(i => !plugins.has(i.company) || S.filters.companies.has(i.company));
}
