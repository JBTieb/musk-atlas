// Projects tab: agenda of coming milestones, planned vs. actual dates, and employees per site.

import { COMPANIES, PLUGINS } from './meta.js';
import * as fmt from './format.js';
import { endOf, slip, span, thisMonth } from './when.js';

const esc = fmt.esc;
const src = u => u ? `<a href="${fmt.safeUrl(u)}" target="_blank" rel="noopener">${esc(fmt.host(u))}</a>` : '';
const dot = c => `<span class="dot" style="background:${COMPANIES[c]?.color ?? '#888'}"></span>`;
const visible = (S, c) => !PLUGINS.has(c) || S.filters.companies.has(c);
const VIEWS = [['agenda', 'Agenda'], ['schedule', 'Planned vs. actual'], ['people', 'Employees']];
const KINDS = [['all', 'All'], ['results', 'Results'], ['project', 'Projects'], ['launch', 'Launches']];

function agendaItems(S) {
  const now = thisMonth();
  const out = [];
  for (const e of S.events ?? []) if (visible(S, e.company) && e.by.slice(0, 7) >= now) out.push({ kind: e.type, by: e.by, when: e.text, title: e.title, company: e.company, site: e.site, note: e.note, url: e.url, tag: e.confirmed ? null : 'not confirmed' });
  for (const s of S.sites) {
    if (!['construction', 'planned', 'paused'].includes(s.status) || !visible(S, s.company)) continue;
    const by = endOf(s.expected);
    if (by) out.push({ kind: 'project', by, when: s.expected, title: s.name, company: s.company, site: s.id, late: by < now });
  }
  const t = Date.now();
  const L = (S.launches?.upcoming ?? []).filter(l => Date.parse(l.net) > t).slice(0, 8);
  for (const l of L) out.push({ kind: 'launch', by: l.net, when: ['Minute', 'Hour', 'Second'].includes(l.net_precision) ? fmt.dateTime(l.net) : `${fmt.date(l.net)} (approx.)`, title: l.mission ?? l.name, company: 'spacex', lat: l.lat, lon: l.lon, note: [l.rocket, l.pad].filter(Boolean).join(' · ') });
  // a whole period sorts after exact days inside it
  return out.sort((a, b) => (a.by.length < 10 ? a.by + '-99' : a.by).localeCompare(b.by.length < 10 ? b.by + '-99' : b.by));
}

function agenda(S, kind) {
  const all = agendaItems(S);
  const items = all.filter(i => kind === 'all' || i.kind === kind);
  const now = thisMonth();
  const d = new Date(); d.setMonth(d.getMonth() + 3, 1);
  const soon = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const groups = new Map();
  for (const i of items) {
    const m = i.by.slice(0, 7);
    const g = i.late ? 'Target date passed, not confirmed' : m === now ? 'This month' : m <= soon ? 'Next three months' : m.slice(0, 4) === now.slice(0, 4) ? 'Later this year' : m.slice(0, 4);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(i);
  }
  const row = i => `<li><div class="d">${dot(i.company)}<span>${esc(i.when)}</span>${i.tag ? `<span class="est">${i.tag}</span>` : ''}</div>
    ${i.site ? `<button class="row-link" data-site="${i.site}">${esc(i.title)}</button>` : i.lat != null ? `<button class="row-link" data-pad="${+i.lon},${+i.lat}">${esc(i.title)}</button>` : `<span>${esc(i.title)}</span>`}
    ${i.note || i.url ? `<div class="sub">${esc(i.note ?? '')} ${src(i.url)}</div>` : ''}</li>`;
  return `<div class="co-chips">${KINDS.map(([k, n]) => `<button class="co-chip ${k === kind ? 'on' : ''}" data-kind="${k}">${n}</button>`).join('')}</div>
    ${[...groups].map(([g, list]) => `<div class="sec-title">${g}<span>${list.length}</span></div><ul class="news-list">${list.map(row).join('')}</ul>`).join('') || '<div class="empty">Nothing scheduled</div>'}
    <p class="sources" style="margin-top:14px">A period such as "H1 2027" is listed at its end. Launches: the next eight from Launch Library 2.</p>`;
}

/** Track from the first promised date to the latest one, used in the list and in the site panel. */
export function scheduleBlock(e, { title = '' } = {}) {
  const r = slip(e);
  const end = e.actual ?? e.current;
  const step = (label, d) => d ? `<div class="sch-step"><span>${label}</span><b>${esc(d.text)}</b><small>${d.said ? `said ${fmt.date(d.said, d.said.length > 4 ? { month: 'short', year: 'numeric' } : { year: 'numeric' })} · ` : ''}${src(d.url)}</small></div>` : '';
  return `<div class="sch">
    <div class="sch-top"><div>${title}<div class="sub">${esc(e.milestone)}</div></div><span class="sch-tag ${r.tone}">${r.label}</span></div>
    <div class="sch-line"><span>${esc(e.original.text)}</span><i class="${r.tone}"></i><span>${end ? esc(end.text) : 'no date'}</span></div>
    <details><summary>Dates and sources</summary>
      ${step('First date', e.original)}${(e.revisions ?? []).map(x => step('Moved to', x)).join('')}${step(e.actual ? 'Happened' : 'Now', end)}
      ${e.note ? `<div class="sub">${esc(e.note)}</div>` : ''}
    </details></div>`;
}

function schedule(S) {
  const rows = Object.entries(S.schedule?.sites ?? {}).map(([id, e]) => ({ s: S.byId.get(id), e, r: slip(e) })).filter(x => x.s && visible(S, x.s.company));
  if (!rows.length) return '<div class="empty">No schedule data yet</div>';
  const late = rows.filter(x => x.r.months > 0 && ['done', 'open'].includes(x.r.state));
  const good = rows.filter(x => x.r.tone === 'good').length;
  const med = late.map(x => x.r.months).sort((a, b) => a - b);
  const mid = med.length ? (med[(med.length - 1) >> 1] + med[med.length >> 1]) / 2 : null;
  const order = { nodate: 1e6, overdue: 1e5 };
  rows.sort((a, b) => (order[b.r.state] ?? b.r.months) - (order[a.r.state] ?? a.r.months));
  return `<div class="kv-grid">
      <div class="kv"><div class="k">Later than first planned</div><div class="v">${late.length} of ${rows.length}</div></div>
      <div class="kv"><div class="k">On time so far</div><div class="v">${good} of ${rows.length}</div></div>
      <div class="kv"><div class="k">Typical delay (median)</div><div class="v">${mid != null ? span(Math.round(mid)) : '—'}</div></div>
      <div class="kv"><div class="k">No date or unconfirmed</div><div class="v">${rows.filter(x => order[x.r.state]).length}</div></div>
    </div>
    <div class="note">Only projects whose first date has a source, so this is not a score for everything on the map. ${esc(S.schedule.method ?? '')}</div>
    ${rows.map(({ s, e }) => scheduleBlock(e, { title: `<button class="row-link" data-site="${s.id}">${dot(s.company)}${esc(s.name)}</button>` })).join('')}`;
}

export function peopleText(w) { return w.display ?? `${w.basis === 'official' ? '' : '~'}${w.count.toLocaleString('en-US')}`; }

function people(S) {
  const rows = Object.entries(S.workforce?.sites ?? {}).map(([id, w]) => ({ s: S.byId.get(id), w })).filter(x => x.s && visible(S, x.s.company)).sort((a, b) => b.w.count - a.w.count);
  if (!rows.length) return '<div class="empty">No staff numbers yet</div>';
  const max = rows[0].w.count;
  return `<div class="note">Only sites with a published number. The years differ, so do not add them up. "Estimate" means there is no official figure.</div>
    ${rows.map(({ s, w }) => `<div class="ppl"><div class="ppl-top"><button class="row-link" data-site="${s.id}">${esc(s.name)}</button><b>${esc(peopleText(w))}</b></div>
      <div class="prog"><div style="width:${Math.max(1, w.count / max * 100)}%;background:${COMPANIES[s.company].color}"></div></div>
      <div class="sub">${w.as_of ? fmt.date(w.as_of, w.as_of.length > 4 ? { month: 'short', year: 'numeric' } : { year: 'numeric' }) : 'date unknown'} · ${w.basis}${w.note ? ` · ${esc(w.note)}` : ''} · ${src(w.sources[0])}</div></div>`).join('')}`;
}

export function initProjects(S, api) {
  let view = 'agenda', kind = 'all';
  const el = document.getElementById('pane-projects');
  function render() {
    el.innerHTML = `<div class="segmented" style="margin-bottom:14px">${VIEWS.map(([k, n]) => `<button class="${k === view ? 'on' : ''}" data-view="${k}">${n}</button>`).join('')}</div>
      ${view === 'agenda' ? agenda(S, kind) : view === 'schedule' ? schedule(S) : people(S)}`;
  }
  el.onclick = e => {
    const b = e.target.closest('[data-view],[data-kind],[data-pad]');
    if (!b) return;
    if (b.dataset.pad) { const [lon, lat] = b.dataset.pad.split(',').map(Number); api.flyTo(lon, lat, 14); return; }
    if (b.dataset.view) view = b.dataset.view;
    if (b.dataset.kind) kind = b.dataset.kind;
    render();
  };
  return { render };
}
