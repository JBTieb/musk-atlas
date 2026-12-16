// Side panel tabs: Site, Markets, Launches, Portfolio, What's new.

import { COMPANIES, COMPANY_ORDER, PLUGINS, STATUSES, CATEGORIES, iconUrl } from './meta.js';
import * as fmt from './format.js';
import { barChart, lineChart, tableView } from './charts.js';
import { initProjects, scheduleBlock, peopleText } from './projects.js';
import { freshItems } from './fresh.js';

const PF_KEY = 'muskatlas.portfolio.v1';
const $ = id => document.getElementById(id);
const esc = fmt.esc;

export function initPanels(S, api) {
  let current = 'site';
  let marketCo = 'spacex';
  let newsCo = 'all';
  const projects = initProjects(S, api);

  // ------------------------------------------------------------ tabs
  const tabs = document.querySelectorAll('.tabs [role=tab]');
  tabs.forEach(t => t.onclick = () => openTab(t.dataset.tab));
  function openTab(name, co, open = true) {
    current = name;
    if (co) marketCo = co;
    tabs.forEach(t => { t.classList.toggle('on', t.dataset.tab === name); t.setAttribute('aria-selected', t.dataset.tab === name); });
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === name));
    if (open) api.openSide();
    if (name === 'markets') renderMarkets();
    if (name === 'energy') renderEnergy();
    if (name === 'launches') renderLaunches();
    if (name === 'projects') projects.render();
    if (name === 'portfolio') renderPortfolio();
    if (name === 'news') renderNews();
    if (name === 'site' && !S.selected) renderSiteEmpty();
    document.querySelector('.side-body').scrollTop = 0;
    // scroll only the tab strip: scrollIntoView would also shift the page while the panel slides in
    const strip = document.querySelector('.tabs'), on = strip.querySelector('[role=tab].on');
    if (on) strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2;
  }

  // ------------------------------------------------------------ site
  function renderSiteEmpty() {
    const byCo = {};
    for (const s of S.sites) { byCo[s.company] ??= { total: 0, op: 0, build: 0, plan: 0 }; const b = byCo[s.company]; b.total++; if (s.status === 'operational') b.op++; else if (s.status === 'construction') b.build++; else if (s.status === 'planned') b.plan++; }
    $('pane-site').innerHTML = `<div class="empty">Click a marker on the globe, or search for a site, to see what is built there, what is coming, and the latest news.</div>
      <table class="data"><thead><tr><th>Company</th><th>Operating</th><th>Building</th><th>Planned</th></tr></thead><tbody>
      ${COMPANY_ORDER.filter(c => byCo[c]).map(c => `<tr><td><span class="badge"><span class="dot" style="background:${COMPANIES[c].color}"></span>${COMPANIES[c].name}</span></td><td>${byCo[c].op}</td><td>${byCo[c].build}</td><td>${byCo[c].plan}</td></tr>`).join('')}
      </tbody></table>`;
  }

  function distKm(a, b) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function showSite(s) {
    const c = COMPANIES[s.company];
    const place = [s.city, s.region, s.country].filter(Boolean).join(', ');
    const dates = [];
    if (s.announced) dates.push({ k: 'Announced', v: s.announced });
    if (s.opened) dates.push({ k: 'Operating since', v: s.opened });
    if (s.expected && s.status !== 'operational') dates.push({ k: 'Expected', v: s.expected });
    const crew = S.workforce?.sites?.[s.id], plan = S.schedule?.sites?.[s.id];
    if (crew) dates.push({ k: `Employees${crew.as_of ? ` (${crew.as_of.slice(0, 4)}${crew.basis === 'estimate' ? ', estimate' : ''})` : ''}`, v: peopleText(crew) });
    const stats = [...dates, ...(s.stats ?? []).map(x => ({ k: x.label, v: x.value }))];
    const precision = { exact: 'Exact location', approx: 'Approximate location', city: 'City-level location' }[s.precision] ?? '';
    const children = S.sites.filter(x => x.parent === s.id);
    const parent = s.parent ? S.byId.get(s.parent) : null;
    const nearby = S.sites.filter(x => x.id !== s.id && x.parent !== s.id && x.id !== s.parent && isFinite(x.lat))
      .map(x => ({ x, d: distKm(s, x) })).filter(o => o.d < 60).sort((a, b) => a.d - b.d).slice(0, 8);
    const gmaps = `https://www.google.com/maps/@${s.lat},${s.lon},${s.precision === 'city' ? 12 : 16}z/data=!3m1!1e3`;
    const siteList = arr => `<ul class="news-list">${arr.map(o => { const x = o.x ?? o; return `<li><button class="site-link" data-site="${x.id}">${esc(x.name)}</button><div class="d">${COMPANIES[x.company].short} · ${STATUSES[x.status].short}${o.d != null ? ` · ${o.d.toFixed(o.d < 10 ? 1 : 0)} km` : ''}</div></li>`; }).join('')}</ul>`;

    $('pane-site').innerHTML = `
      <div class="site-head">
        <img src="${iconUrl(s.company, s.status)}" alt="">
        <div><div class="site-title">${esc(s.name)}</div><div class="site-meta">${c.name} · ${esc(CATEGORIES[s.category] ?? s.category)}${place ? ` · ${esc(place)}` : ''}</div></div>
      </div>
      <div class="badges">
        <span class="badge"><img src="${iconUrl(s.company, s.status)}" width="14" height="14" alt="">${STATUSES[s.status].name}</span>
        ${precision ? `<span class="badge">${precision}</span>` : ''}
        ${parent ? `<button class="badge site-link" data-site="${parent.id}">Part of ${esc(parent.name)}</button>` : ''}
      </div>
      ${s.summary ? `<p class="summary">${esc(s.summary)}</p>` : ''}
      ${stats.length ? `<div class="kv-grid">${stats.map(x => `<div class="kv"><div class="k">${esc(x.k)}</div><div class="v">${esc(x.v)}</div></div>`).join('')}</div>` : ''}
      ${plan ? `<div class="sec-title" style="margin-top:4px">Planned vs. actual</div>${scheduleBlock(plan)}` : ''}
      ${powerBlock(s.power)}
      <div class="actions">
        <button class="btn" id="fly-here">Fly here</button>
        <a class="btn-ghost" style="display:inline-flex;align-items:center" href="${gmaps}" target="_blank" rel="noopener">Google Maps ↗</a>
        <button class="btn-ghost" id="copy-link">Copy link</button>
      </div>
      ${s.news?.length ? `<div class="sec-title">Latest news</div><ul class="news-list">${s.news.slice(0, 5).map(n => `<li><div class="d">${fmt.date(n.date)} · ${esc(fmt.host(n.url))}</div><a href="${fmt.safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a></li>`).join('')}</ul>` : ''}
      ${children.length ? `<div class="sec-title">Inside this site</div>${siteList(children)}` : ''}
      ${nearby.length ? `<div class="sec-title">Nearby</div>${siteList(nearby)}` : ''}
      ${s.sources?.length ? `<div class="sec-title">Sources</div><div class="sources">${s.sources.map(u => `<a href="${fmt.safeUrl(u)}" target="_blank" rel="noopener">${esc(fmt.host(u))}</a>`).join(' · ')}</div>` : ''}
    `;
    $('fly-here').onclick = () => api.selectSite(s.id);
    $('copy-link').onclick = e => { navigator.clipboard?.writeText(location.href); e.target.textContent = 'Copied'; };
    openTab('site');
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-site]');
    if (b && S.byId.has(b.dataset.site)) api.selectSite(b.dataset.site);
  });

  // ------------------------------------------------------------ markets
  const companies = () => (S.fin?.companies ?? []).filter(c => c && c.id);
  const quoteFor = id => S.quotes?.quotes?.[id] ?? null;

  /** Live market cap for listed companies, scaled from the last known cap by price movement. */
  function liveValue(c) {
    const q = quoteFor(c.id);
    if (q && c.shares_outstanding) return { value: q.price * c.shares_outstanding, basis: 'Market cap (live price × shares)', live: true };
    if (q && c.valuation?.value && /market cap/i.test(c.valuation.basis ?? '') && c.valuation.date) {
      const ref = [...q.history].reverse().find(p => p[0] <= c.valuation.date);
      if (ref) return { value: c.valuation.value * (q.price / ref[1]), basis: 'Market cap (scaled by live price)', live: true };
    }
    if (c.valuation?.value) return { value: c.valuation.value, basis: `${c.valuation.basis ?? 'Valuation'} · ${fmt.date(c.valuation.date)}`, live: false };
    return null;
  }

  function ttm(c, key) {
    const qs = (c.quarterly ?? []).filter(q => q[key] != null).sort((a, b) => a.period.localeCompare(b.period));
    const qIndex = p => { const [y, q] = p.split('-Q'); return +y * 4 + (+q - 1); };
    if (qs.length >= 4) {
      const last4 = qs.slice(-4);
      if (qIndex(last4[3].period) - qIndex(last4[0].period) === 3) {
        return { value: last4.reduce((a, q) => a + q[key], 0), label: `TTM to ${last4[3].period}` };
      }
    }
    const an = (c.annual ?? []).filter(a => a[key] != null).sort((a, b) => a.year - b.year).pop();
    if (an) return { value: an[key], label: `FY ${an.year}`, estimate: an.estimate };
    return null;
  }

  function renderMarkets() {
    const list = companies();
    const el = $('pane-markets');
    if (!list.length) { el.innerHTML = '<div class="empty">Financial data is loading or not available yet.</div>'; return; }
    if (marketCo !== 'compare' && !list.find(c => c.id === marketCo)) marketCo = list[0].id;
    const chip = c => `<button class="co-chip ${c.id === marketCo ? 'on' : ''}" data-co="${c.id}"><span class="dot" style="background:${COMPANIES[c.id]?.color ?? '#888'}"></span>${esc(c.name)}</button>`;
    const musk = list.filter(c => !c.plugin), extra = list.filter(c => c.plugin);
    const chips = musk.map(chip).join('')
      + `<button class="co-chip ${marketCo === 'compare' ? 'on' : ''}" data-co="compare">Compare all</button>`
      + (extra.length ? `<span class="chip-sep" title="Plug-ins: other companies"></span>${extra.map(chip).join('')}` : '');
    el.innerHTML = `<div class="co-chips">${chips}</div><div id="mk-body"></div>
      <p class="sources" style="margin-top:18px">Figures come from public filings, company statements and press reports; estimates are marked. Updated ${esc(S.fin?.updated ?? '—')}. This is an information tool, not investment advice.</p>`;
    el.querySelector('.co-chips').onclick = e => { const b = e.target.closest('[data-co]'); if (b) { marketCo = b.dataset.co; renderMarkets(); } };
    marketCo === 'compare' ? renderCompare() : renderCompany(list.find(c => c.id === marketCo));
  }

  function renderCompare() {
    const rows = companies().filter(c => !c.plugin).map(c => ({ c, v: liveValue(c) })).filter(r => r.v).sort((a, b) => b.v.value - a.v.value);
    const max = Math.max(...rows.map(r => r.v.value));
    const body = $('mk-body');
    body.innerHTML = `<div class="chart-title">Market cap / latest valuation</div>
      ${rows.map(r => `<div class="cmp-row" data-co="${r.c.id}" title="${esc(r.v.basis)}"><span>${esc(r.c.name)}</span><div class="bar" style="width:${Math.max(1, r.v.value / max * 100)}%;background:${COMPANIES[r.c.id]?.color}"></div><span class="val">${fmt.money(r.v.value)}</span></div>`).join('')}
      <div class="sources" style="margin-top:6px">Combined: <b style="color:var(--text-primary)">${fmt.money(rows.reduce((a, r) => a + r.v.value, 0))}</b>. Private companies use their latest funding or tender valuation.</div>
      <div class="chart-title">Revenue (latest 12 months or fiscal year)</div>
      <table class="data"><thead><tr><th>Company</th><th>Revenue</th><th>Net income</th><th>Free cash flow</th></tr></thead><tbody>
      ${companies().filter(c => !c.plugin).map(c => { const r = ttm(c, 'revenue'), n = ttm(c, 'net_income'), f = ttm(c, 'free_cash_flow'); return `<tr><td>${esc(c.name)}</td><td>${r ? fmt.money(r.value) + (r.estimate ? '<span class="est">est</span>' : '') : '—'}</td><td>${n ? fmt.money(n.value) : '—'}</td><td>${f ? fmt.money(f.value) : '—'}</td></tr>`; }).join('')}
      </tbody></table>`;
    body.onclick = e => { const b = e.target.closest('.cmp-row'); if (b) { marketCo = b.dataset.co; renderMarkets(); } };
  }

  function renderCompany(c) {
    const color = COMPANIES[c.id]?.color ?? '#338ced';
    const q = quoteFor(c.id);
    const v = liveValue(c);
    const rev = ttm(c, 'revenue'), ni = ttm(c, 'net_income'), fcf = ttm(c, 'free_cash_flow');
    const lastQ = (c.quarterly ?? []).slice().sort((a, b) => a.period.localeCompare(b.period)).pop();
    const cash = lastQ?.cash ?? (c.annual ?? []).slice().sort((a, b) => a.year - b.year).pop()?.cash ?? null;
    const kv = (k, val, sub, est) => `<div class="kv"><div class="k">${k}</div><div class="v">${val}${est ? '<span class="est">est</span>' : ''}</div>${sub ? `<div class="k" style="text-transform:none;letter-spacing:0;margin-top:2px">${sub}</div>` : ''}</div>`;
    const prodMetrics = [...new Set((c.production ?? []).map(p => p.metric))];
    const body = $('mk-body');
    body.innerHTML = `
      ${c.status_note ? `<div class="note">${esc(c.status_note)}</div>` : ''}
      <div class="hero"><span class="big">${v ? fmt.money(v.value) : '—'}</span>
        ${q ? `<span class="delta ${q.change_pct >= 0 ? 'up' : 'down'}">${fmt.pct(q.change_pct)} today</span>` : ''}</div>
      <div class="hero-sub">${v ? esc(v.basis) : 'No valuation available'}${q ? ` · ${esc(q.symbol)} ${fmt.price(q.price, q.currency)} · ${esc(q.exchange ?? '')} · ${fmt.dateTime(q.market_time)}` : ''}</div>
      <div class="kv-grid">
        ${kv('Revenue', rev ? fmt.money(rev.value) : '—', rev?.label, rev?.estimate)}
        ${kv('Net income', ni ? fmt.money(ni.value) : '—', ni?.label, ni?.estimate)}
        ${kv('Free cash flow', fcf ? fmt.money(fcf.value) : '—', fcf?.label, fcf?.estimate)}
        ${kv('Cash & investments', fmt.money(cash), lastQ?.cash != null ? lastQ.period : '')}
        ${q ? kv('52-week range', `${fmt.price(q.low_52w)} – ${fmt.price(q.high_52w)}`) : ''}
        ${lastQ?.gross_margin != null ? kv('Gross margin', `${(lastQ.gross_margin * (lastQ.gross_margin < 1 ? 100 : 1)).toFixed(1)}%`, lastQ.period) : ''}
      </div>
      ${q ? `<div class="chart-title">${esc(q.symbol)} share price, 1 year</div><div class="chart" id="ch-price"></div>` : ''}
      <div id="ch-fin"></div>
      ${prodMetrics.length ? `<div class="chart-title"><span>Production & operations</span><select id="prod-metric">${prodMetrics.map(m => `<option>${esc(m)}</option>`).join('')}</select></div><div class="chart" id="ch-prod"></div><div id="tv-prod"></div>` : ''}
      ${(c.valuation_history ?? []).length > 1 ? `<div class="chart-title">Valuation history (log scale)</div><div class="chart" id="ch-val"></div>` : ''}
      ${(c.kpis ?? []).length ? `<div class="sec-title">Key figures</div><div class="kv-grid">${c.kpis.map(k => kv(esc(k.label), typeof k.value === 'number' ? fmt.num(k.value, k.unit ?? '') : esc(k.value), `${fmt.date(k.date, { month: 'short', year: 'numeric' })}${k.source ? ` · <a href="${fmt.safeUrl(k.source)}" target="_blank" rel="noopener">${esc(fmt.host(k.source))}</a>` : ''}`, k.estimate)).join('')}</div>` : ''}
      ${(c.news ?? []).length ? `<div class="sec-title">Latest news</div><ul class="news-list">${c.news.slice(0, 6).map(n => `<li><div class="d">${fmt.date(n.date)} · ${esc(fmt.host(n.url))}</div><a href="${fmt.safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a></li>`).join('')}</ul>` : ''}
    `;
    if (q) lineChart($('ch-price'), q.history, { color, format: (x, axis) => axis ? `$${Math.round(x)}` : fmt.price(x, q.currency), aria: `${q.symbol} price` });

    // financial bars: quarterly if available, else annual
    const quarters = (c.quarterly ?? []).slice().sort((a, b) => a.period.localeCompare(b.period)).slice(-12);
    const annual = (c.annual ?? []).slice().sort((a, b) => a.year - b.year);
    const fin = $('ch-fin');
    const series = [['revenue', 'Revenue'], ['net_income', 'Net income'], ['free_cash_flow', 'Free cash flow']];
    const useQ = quarters.some(x => x.revenue != null);
    const rows = useQ ? quarters.map(x => ({ ...x, label: x.period })) : annual.map(x => ({ ...x, label: String(x.year) }));
    const moneyAxis = x => fmt.money(x);
    for (const [key, title] of series) {
      const data = rows.map(r => ({ label: r.label, value: r[key], estimate: r.estimate, note: r.estimate ? 'press / analyst estimate' : null }));
      if (!data.some(d => d.value != null)) continue;
      const box = document.createElement('div');
      box.innerHTML = `<div class="chart-title">${title} · ${useQ ? 'quarterly' : 'annual'}</div><div class="chart"></div>`;
      fin.appendChild(box);
      barChart(box.querySelector('.chart'), data, { color, format: moneyAxis, shortLabel: l => useQ ? l.replace(/^20(\d\d)-/, "'$1 ") : l, aria: title });
    }
    if (rows.length) fin.insertAdjacentHTML('beforeend', tableView(rows.slice().reverse(), [
      { key: 'label', label: useQ ? 'Quarter' : 'Year' },
      { key: 'revenue', label: 'Revenue', fmt: v => fmt.money(v) },
      { key: 'net_income', label: 'Net income', fmt: v => fmt.money(v) },
      { key: 'free_cash_flow', label: 'FCF', fmt: v => fmt.money(v) },
    ]));

    if (prodMetrics.length) {
      const sel = $('prod-metric');
      const draw = () => {
        const pr = c.production.filter(p => p.metric === sel.value).sort((a, b) => String(a.period).localeCompare(String(b.period)));
        barChart($('ch-prod'), pr.map(p => ({ label: String(p.period), value: p.value, note: p.note })), { color, format: (x, axis) => fmt.num(x), shortLabel: l => l.replace(/^20(\d\d)-/, "'$1 "), aria: sel.value });
        $('tv-prod').innerHTML = tableView(pr.slice().reverse(), [{ key: 'period', label: 'Period' }, { key: 'value', label: sel.value, fmt: v => fmt.num(v) }]);
      };
      sel.onchange = draw; draw();
    }
    if ((c.valuation_history ?? []).length > 1) {
      const vh = c.valuation_history.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
      lineChart($('ch-val'), vh.map(x => [String(x.date), x.value, x.basis]), { color, log: true, area: false, format: x => fmt.money(x), aria: 'valuation history' });
    }
  }

  // ------------------------------------------------------------ launches
  function renderLaunches() {
    const el = $('pane-launches');
    const L = S.launches;
    if (!L) { el.innerHTML = '<div class="empty">Launch data is not available yet.</div>'; return; }
    const now = Date.now();
    const up = L.upcoming.filter(l => Date.parse(l.net) > now - 15 * 60e3);
    const next = up[0];
    const prev = [...L.previous, ...L.upcoming.filter(l => Date.parse(l.net) <= now - 15 * 60e3 && ['Success', 'Failure', 'Partial Failure'].includes(l.status))]
      .sort((a, b) => Date.parse(b.net) - Date.parse(a.net));
    const uniq = [...new Map(prev.map(l => [l.id, l])).values()];
    const stCls = s => s === 'Success' ? 'ok' : /Fail/.test(s ?? '') ? 'fail' : 'go';
    const row = l => `<div class="launch" data-lon="${l.lon}" data-lat="${l.lat}">
        <div class="n">${esc(l.mission ?? l.name)}<span class="st ${stCls(l.status)}">${esc(l.status ?? '')}</span></div>
        <div class="t">${fmt.dateTime(l.net)}${l.net_precision && !/Minute|Second/.test(l.net_precision) ? ` <span title="date precision">(${esc(l.net_precision)})</span>` : ''}</div>
        <div class="p">${esc(l.rocket ?? '')} · ${esc(l.pad ?? '')}${l.orbit ? ` · ${esc(l.orbit)}` : ''}</div></div>`;
    const spacex = S.fin?.companies?.find(c => c.id === 'spacex');
    const perYear = (spacex?.production ?? []).filter(p => /^Launches/i.test(p.metric) && /^\d{4}$/.test(String(p.period)))
      .map(p => (+p.period === L.year && L.year_to_date != null ? { ...p, value: L.year_to_date, note: 'year to date (live)' } : p));
    el.innerHTML = `
      ${next ? `<div class="countdown launch" data-lon="${next.lon}" data-lat="${next.lat}" style="display:block">
        <div class="k">Next SpaceX launch</div>
        <div class="name">${esc(next.mission ?? next.name)}</div>
        <div class="clock" data-countdown="${next.net}">${api.countdown(next.net)}</div>
        <div class="where">${esc(next.rocket ?? '')} · ${esc(next.pad ?? '')}, ${esc(next.location ?? '')} · ${fmt.dateTime(next.net)}</div>
        ${next.description ? `<div class="where" style="margin-top:6px;line-height:1.5">${esc(next.description)}</div>` : ''}
      </div>` : ''}
      <div class="kv-grid">
        <div class="kv"><div class="k">Launches in ${L.year}</div><div class="v">${L.year_to_date ?? '—'}</div></div>
        <div class="kv"><div class="k">Scheduled ahead</div><div class="v">${L.upcoming_total ?? up.length}</div></div>
      </div>
      ${perYear.length > 1 ? `<div class="chart-title">Launches per year</div><div class="chart" id="ch-launch-year"></div>` : ''}
      <div class="sec-title">Upcoming</div>
      ${up.slice(0, 20).map(row).join('') || '<div class="empty">No upcoming launches listed</div>'}
      <div class="sec-title">Recent</div>
      ${uniq.slice(0, 20).map(row).join('')}
      <p class="sources" style="margin-top:14px">Source: The Space Devs Launch Library 2 · updated ${fmt.ago(S.meta?.launches)}. Click a launch to fly to its pad.</p>`;
    if (perYear.length > 1) barChart($('ch-launch-year'), perYear.sort((a, b) => a.period - b.period).map(p => ({ label: String(p.period), value: p.value, note: p.note })), { color: COMPANIES.spacex.color, format: x => fmt.num(x) });
    el.onclick = e => {
      const r = e.target.closest('.launch');
      if (r && r.dataset.lat !== 'null') api.flyTo(+r.dataset.lon, +r.dataset.lat, 14);
    };
  }

  // ------------------------------------------------------------ portfolio (local only)
  const loadPf = () => { try { return JSON.parse(localStorage.getItem(PF_KEY)) ?? []; } catch { return []; } };
  const savePf = rows => localStorage.setItem(PF_KEY, JSON.stringify(rows));

  function renderPortfolio() {
    const el = $('pane-portfolio');
    const rows = loadPf();
    const priced = rows.map(r => {
      const q = quoteFor(r.company);
      const px = q?.price ?? (r.manual_price || null);
      const value = px != null ? px * r.shares : null;
      const cost = r.cost * r.shares;
      return { ...r, px, live: !!q, value, costTotal: cost, pl: value != null ? value - cost : null };
    });
    const tot = priced.reduce((a, r) => ({ value: a.value + (r.value ?? r.costTotal), cost: a.cost + r.costTotal }), { value: 0, cost: 0 });
    const opts = COMPANY_ORDER.filter(c => c !== 'starlink').map(c => `<option value="${c}">${COMPANIES[c].name}${quoteFor(c) ? ` (${quoteFor(c).symbol})` : ''}</option>`).join('');
    el.innerHTML = `
      <div class="note">Your holdings are stored only in this browser (localStorage). They are never uploaded and never appear on the public site.</div>
      ${priced.length ? `
      <div class="hero"><span class="big">${fmt.price(tot.value)}</span><span class="delta ${tot.value >= tot.cost ? 'up' : 'down'}">${fmt.money(tot.value - tot.cost, { sign: true })} (${fmt.pct(tot.cost ? (tot.value / tot.cost - 1) * 100 : 0)})</span></div>
      <div class="hero-sub">Total value · cost basis ${fmt.price(tot.cost)}</div>
      <table class="pf-table"><thead><tr><th>Holding</th><th>Shares</th><th>Price</th><th>Value</th><th>P/L</th><th></th></tr></thead><tbody>
      ${priced.map((r, i) => `<tr>
        <td><span class="badge"><span class="dot" style="background:${COMPANIES[r.company]?.color}"></span>${COMPANIES[r.company]?.short ?? r.company}</span></td>
        <td>${fmt.num(r.shares)}</td>
        <td title="${r.live ? 'live price' : 'your manual price'}">${r.px != null ? fmt.price(r.px) : '—'}${r.live ? '' : '<span class="est">manual</span>'}</td>
        <td>${r.value != null ? fmt.money(r.value) : '—'}<div style="font-size:10.5px;color:var(--text-tertiary)">${tot.value ? ((r.value ?? r.costTotal) / tot.value * 100).toFixed(0) : 0}%</div></td>
        <td class="${(r.pl ?? 0) >= 0 ? 'up' : 'down'}">${r.pl != null ? fmt.money(r.pl, { sign: true }) : '—'}<div style="font-size:10.5px">${r.pl != null && r.costTotal ? fmt.pct((r.value / r.costTotal - 1) * 100) : ''}</div></td>
        <td><button class="del-btn" data-del="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}
      </tbody></table>` : '<div class="empty" style="padding:16px">No holdings yet. Add your first position below.</div>'}
      <div class="sec-title">Add a position</div>
      <form class="pf-form" id="pf-form">
        <label class="full">Company<select name="company">${opts}</select></label>
        <label>Shares<input name="shares" type="number" step="any" min="0" required></label>
        <label>Avg cost / share (USD)<input name="cost" type="number" step="any" min="0" required></label>
        <label class="full" id="pf-manual">Current price / share (USD), for holdings without a live quote<input name="manual_price" type="number" step="any" min="0"></label>
        <button class="btn full" type="submit">Add position</button>
      </form>
      <p class="sources">Live prices refresh hourly. Private holdings use the price you enter. This page shows your own numbers only and gives no investment advice.</p>`;
    const form = $('pf-form');
    const syncManual = () => { $('pf-manual').style.display = quoteFor(form.company.value) ? 'none' : ''; };
    form.company.onchange = syncManual; syncManual();
    form.onsubmit = e => {
      e.preventDefault();
      const r = { company: form.company.value, shares: +form.shares.value, cost: +form.cost.value, manual_price: form.manual_price.value ? +form.manual_price.value : null, added: new Date().toISOString().slice(0, 10) };
      if (!(r.shares > 0)) return;
      const all = loadPf(); all.push(r); savePf(all); renderPortfolio();
    };
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const all = loadPf(); all.splice(+b.dataset.del, 1); savePf(all); renderPortfolio(); });
  }

  // ------------------------------------------------------------ what's new
  function renderNews() {
    const el = $('pane-news');
    const items = [];
    for (const s of S.sites) for (const n of s.news ?? []) items.push({ ...n, company: s.company, site: s.id, siteName: s.name });
    for (const c of companies()) for (const n of c.news ?? []) items.push({ ...n, company: c.id });
    const seen = new Set();
    const all = items.filter(n => n.url && !seen.has(n.url) && seen.add(n.url)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const shown = all.filter(n => newsCo === 'all' || n.company === newsCo || (newsCo === 'spacex' && n.company === 'starlink')).slice(0, 80);
    const fresh = freshItems(S, PLUGINS);
    const log = (S.changelog?.entries ?? []).filter(x => !fresh.includes(x)).slice(0, 12);
    const present = COMPANY_ORDER.filter(c => c !== 'starlink' && all.some(n => n.company === c || (c === 'spacex' && n.company === 'starlink')));
    el.innerHTML = `
      ${fresh.length ? `<div class="sec-title" style="margin-top:0">New since ${fmt.date(S.fresh.since)}<button class="btn-ghost" id="fresh-ok">Mark as seen</button></div><ul class="news-list fresh-list">${fresh.slice(0, 40).map(x => `<li><div class="d">${x.date ? fmt.date(x.date) : 'Changed'}${x.site && S.byId.has(x.site) ? ` · <button class="site-link" data-site="${x.site}">show on map</button>` : ''}</div>${esc(x.text)}</li>`).join('')}</ul>${fresh.length > 40 ? `<p class="sources">and ${fresh.length - 40} more</p>` : ''}` : ''}
      ${log.length ? `<div class="sec-title">Map updates</div><ul class="news-list">${log.map(x => `<li><div class="d">${fmt.date(x.date)}${x.site && S.byId.has(x.site) ? ` · <button class="site-link" data-site="${x.site}">show on map</button>` : ''}</div>${esc(x.text)}</li>`).join('')}</ul>` : ''}
      <div class="sec-title">News</div>
      <div class="co-chips"><button class="co-chip ${newsCo === 'all' ? 'on' : ''}" data-nco="all">All</button>${present.map(c => `<button class="co-chip ${newsCo === c ? 'on' : ''}" data-nco="${c}"><span class="dot" style="background:${COMPANIES[c].color}"></span>${COMPANIES[c].short}</button>`).join('')}</div>
      <ul class="news-list">${shown.map(n => `<li><div class="d"><span class="dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${COMPANIES[n.company]?.color}"></span>${fmt.date(n.date)} · ${esc(fmt.host(n.url))}${n.site ? ` · <button class="site-link" data-site="${n.site}">${esc(n.siteName)}</button>` : ''}</div><a href="${fmt.safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a></li>`).join('') || '<div class="empty">No news yet</div>'}</ul>`;
    if ($('fresh-ok')) $('fresh-ok').onclick = () => { api.markSeen(); renderNews(); };
    el.querySelectorAll('[data-nco]').forEach(b => b.onclick = () => { newsCo = b.dataset.nco; renderNews(); });
  }

  // ------------------------------------------------------------ energy
  const KIND = {
    generation: { label: 'Power generation', color: '#f2a600' },
    consumption: { label: 'Power demand', color: '#9887ef' },
    storage: { label: 'Battery storage', color: '#00b894' },
    manufacturing: { label: 'Manufacturing capacity', color: '#338ced' },
  };
  const mw = v => v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 2).replace(/\.?0+$/, '')} GW` : `${Math.round(v)} MW`;
  const mwh = v => v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(2).replace(/\.?0+$/, '')} GWh` : `${Math.round(v)} MWh`;
  const powerVal = (p, v) => p.kind === 'storage' ? mwh(v) : mw(v);

  function progressBar(cur, target, color) {
    if (cur == null || !target) return '';
    const pctv = Math.max(0, Math.min(100, cur / target * 100));
    return `<div class="prog" title="${pctv.toFixed(0)}% of target"><div style="width:${pctv}%;background:${color}"></div></div>`;
  }

  function powerBlock(p) {
    if (!p) return '';
    const k = KIND[p.kind] ?? KIND.consumption;
    const rows = [];
    if (p.current_mw != null) rows.push(['Now', powerVal(p, p.current_mw)]);
    if (p.target_mw != null) rows.push([`Target${p.target_date ? ` (${esc(p.target_date)})` : ''}`, powerVal(p, p.target_mw)]);
    if (p.manufacturing_gwh_per_year != null) rows.push(['Output capacity', `${p.manufacturing_gwh_per_year} GWh/yr`]);
    if (p.manufacturing_target_gwh_per_year != null) rows.push(['Output target', `${p.manufacturing_target_gwh_per_year} GWh/yr`]);
    if (p.source_type) rows.push(['Source', esc(p.source_type)]);
    return `<div class="sec-title" style="margin-top:4px">Energy<span class="badge"><span class="dot" style="background:${k.color}"></span>${k.label}${p.estimate ? ' · estimate' : ''}</span></div>
      <div class="kv-grid">${rows.map(([a, b]) => `<div class="kv"><div class="k">${a}</div><div class="v">${b}</div></div>`).join('')}</div>
      ${progressBar(p.current_mw, p.target_mw, k.color)}
      ${p.note ? `<p class="summary" style="font-size:12.5px;margin-top:8px">${esc(p.note)}</p>` : ''}
      ${p.sources?.length ? `<div class="sources" style="margin:-6px 0 14px">${p.sources.map(u => `<a href="${fmt.safeUrl(u)}" target="_blank" rel="noopener">${esc(fmt.host(u))}</a>`).join(' · ')}</div>` : ''}`;
  }

  function renderEnergy() {
    const el = $('pane-energy');
    const E = S.energy;
    const powered = S.sites.filter(x => x.power);
    if (!E && !powered.length) { el.innerHTML = '<div class="empty">Energy data is not available yet.</div>'; return; }
    // Sums over mapped sites, per kind
    const sum = (kind, key) => powered.filter(x => x.power.kind === kind && x.power[key] != null).reduce((a, x) => a + x.power[key], 0);
    const mapped = ['consumption', 'generation', 'storage'].map(kind => ({
      kind, cur: sum(kind, 'current_mw'),
      tgt: powered.filter(x => x.power.kind === kind).reduce((a, x) => a + (x.power.target_mw ?? x.power.current_mw ?? 0), 0),
      n: powered.filter(x => x.power.kind === kind).length,
    })).filter(m => m.n);
    const unitFmt = (v, u) => v == null ? '—' : `${(+v).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${esc(u ?? '')}`;
    const totals = E?.totals ?? [], goals = E?.goals ?? [], hist = E?.history ?? [];
    const histMetrics = [...new Set(hist.map(h => h.metric))];
    const top = powered.slice().sort((a, b) => (b.power.target_mw ?? b.power.current_mw ?? 0) - (a.power.target_mw ?? a.power.current_mw ?? 0)).slice(0, 25);

    el.innerHTML = `
      <div class="note">How much power the companies generate, use and store at their own sites, and what they have said they will reach. Data-centre figures are power demand; storage is in MWh/GWh.</div>
      ${mapped.length ? `<div class="sec-title" style="margin-top:0">Mapped sites, added up</div>
      <div class="kv-grid">${mapped.map(m => `<div class="kv"><div class="k">${KIND[m.kind].label}</div><div class="v">${m.kind === 'storage' ? mwh(m.cur) : mw(m.cur)}</div>
        <div class="k" style="text-transform:none;letter-spacing:0;margin-top:2px">${m.n} sites · planned ${m.kind === 'storage' ? mwh(m.tgt) : mw(m.tgt)}</div>${progressBar(m.cur, m.tgt, KIND[m.kind].color)}</div>`).join('')}</div>` : ''}
      ${totals.length ? `<div class="sec-title">Totals and targets</div>
      ${totals.map(t => `<div class="goal">
        <div class="goal-top"><span>${esc(t.label)}${t.estimate ? '<span class="est">est</span>' : ''}</span><span class="goal-num">${unitFmt(t.current, t.unit)}${t.target != null ? ` <span class="muted">→ ${unitFmt(t.target, t.unit)}${t.target_date ? ` by ${esc(t.target_date)}` : ''}</span>` : ''}</span></div>
        ${progressBar(t.current, t.target, '#5fb4ff')}
        ${t.note ? `<div class="goal-note">${esc(t.note)}${t.current_date ? ` · as of ${esc(t.current_date)}` : ''}</div>` : ''}
        ${t.sources?.length ? `<div class="sources">${t.sources.slice(0, 3).map(u => `<a href="${fmt.safeUrl(u)}" target="_blank" rel="noopener">${esc(fmt.host(u))}</a>`).join(' · ')}</div>` : ''}
      </div>`).join('')}` : ''}
      ${histMetrics.length ? `<div class="chart-title"><span>History</span><select id="en-hist">${histMetrics.map(m => `<option>${esc(m)}</option>`).join('')}</select></div><div class="chart" id="ch-energy"></div><div id="tv-energy"></div>` : ''}
      ${goals.length ? `<div class="sec-title">Stated goals</div>
      <ul class="news-list">${goals.slice().sort((a, b) => String(a.target_year ?? 9999).localeCompare(String(b.target_year ?? 9999))).map(g => `<li>
        <div class="d"><span class="dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${COMPANIES[g.company]?.color ?? '#888'}"></span>${esc(COMPANIES[g.company]?.short ?? g.company ?? '')} · said ${fmt.date(g.date_said)}${g.who ? ` · ${esc(g.who)}` : ''}</div>
        <div><b>${g.target != null ? `${(+g.target).toLocaleString('en-US')} ${esc(g.metric ?? '')}` : ''}${g.target_year ? ` by ${esc(g.target_year)}` : ''}</b> — ${esc(g.goal)}</div>
        ${g.progress ? `<div class="goal-note">Status: ${esc(g.progress)}</div>` : ''}
        ${g.sources?.length ? `<div class="sources">${g.sources.slice(0, 3).map(u => `<a href="${fmt.safeUrl(u)}" target="_blank" rel="noopener">${esc(fmt.host(u))}</a>`).join(' · ')}</div>` : ''}
      </li>`).join('')}</ul>` : ''}
      ${top.length ? `<div class="sec-title">Largest sites by power</div>
      <table class="data"><thead><tr><th>Site</th><th>Now</th><th>Target</th></tr></thead><tbody>
      ${top.map(x => `<tr><td><button class="site-link" data-site="${x.id}" style="border:0;background:none;padding:0;color:var(--accent);text-align:left"><span class="dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${KIND[x.power.kind]?.color}"></span> ${esc(x.name)}</button></td><td>${powerVal(x.power, x.power.current_mw)}</td><td>${powerVal(x.power, x.power.target_mw)}</td></tr>`).join('')}
      </tbody></table>` : ''}
      <p class="sources" style="margin-top:14px">Updated ${esc(E?.updated ?? '—')}. Company and press figures; estimates and Musk claims are marked. Turn on the "Power" layer to see these sites sized by MW on the globe.</p>`;
    if (histMetrics.length) {
      const sel = $('en-hist');
      const draw = () => {
        const rows = hist.filter(h => h.metric === sel.value).sort((a, b) => String(a.period).localeCompare(String(b.period)));
        const unit = rows[0]?.unit ?? '';
        barChart($('ch-energy'), rows.map(r => ({ label: String(r.period), value: r.value, note: r.note })), { color: '#00b894', format: v => `${fmt.num(v)} ${unit}`, shortLabel: l => l.replace(/^20(\d\d)-/, "'$1 ") });
        $('tv-energy').innerHTML = tableView(rows.slice().reverse(), [{ key: 'period', label: 'Period' }, { key: 'value', label: `${sel.value} (${unit})`, fmt: v => fmt.num(v) }]);
      };
      sel.onchange = draw; draw();
    }
  }

  function refreshLive() {
    if (current === 'markets') renderMarkets();
    if (current === 'launches') renderLaunches();
    if (current === 'portfolio') renderPortfolio();
  }

  renderSiteEmpty();
  return { openTab, showSite, refreshLive };
}
