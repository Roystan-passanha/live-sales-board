import { FIELDS, mapColumns, toSales, WINDOWS, windowRange, summarise, topWithOther, ago, parseSheetLink, demoHistory, demoTick, heatmap, targetProgress, insights } from './logic.js';
import { readSheet } from './source.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k of kids) if (k !== null && k !== undefined && k !== false) n.append(k); return n; };
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const KEY = 'live-sales-board:v1';

// ---------- settings that are remembered on this device ----------
const settings = { name: 'Live Sales Board', currency: 'AED', window: '24h', every: 30, sheet: null, map: null, heads: '', target: null };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* defaults */ }
const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* still works for this visit */ } };
// a board can be opened on another screen from its address: ...#sheet=<id>&gid=<tab>
{
  const h = new URLSearchParams(location.hash.slice(1));
  if (/^[A-Za-z0-9_-]{20,}$/.test(h.get('sheet') || '')) { const next = { id: h.get('sheet'), gid: /^\d+$/.test(h.get('gid') || '') ? h.get('gid') : '0' }; if (!settings.sheet || settings.sheet.id !== next.id || settings.sheet.gid !== next.gid) { settings.sheet = next; settings.map = null; settings.heads = ''; } }
}

const state = { sales: [], timed: true, skipped: 0, demo: !settings.sheet, filters: { category: null, outlet: null }, lastRead: 0, failed: '', fresh: new Set(), seenLast: 0 };

// ---------- numbers and dates as text ----------
const money = v => `${settings.currency ? settings.currency + ' ' : ''}${Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const short = v => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : a >= 1e4 ? Math.round(v / 1e3) + 'K' : a >= 1e3 ? (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(Math.round(v)); };
const whole = v => Math.round(v).toLocaleString('en-US');
const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const stamp = (t, step) => { const d = new Date(t); return step < 24 * 3600e3 ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const when = t => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return (today ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ') + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };

// ---------- charts ----------
const charts = {};
function chart(id) { if (!charts[id]) charts[id] = window.echarts.init($(id), null, { renderer: 'svg' }); return charts[id]; }
function drawCharts(x, range) {
  const t = { text: css('--text'), text2: css('--text-2'), grid: css('--grid'), line: css('--line'), surface: css('--surface'), raised: css('--raised'), muted: css('--muted-fill') };
  const S = [1, 2, 3, 4, 5, 6, 7].map(n => css('--s' + n));
  const labels = x.series.starts.map(s => stamp(s, range.step));
  const tip = { backgroundColor: t.raised, borderColor: t.line, textStyle: { color: t.text, fontSize: 12.5 }, confine: true };
  const axisX = { type: 'category', data: labels, boundaryGap: false, axisLabel: { color: t.text2, hideOverlap: true }, axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false } };
  const axisY = f => ({ type: 'value', axisLabel: { color: t.text2, formatter: f }, splitLine: { lineStyle: { color: t.grid } }, minInterval: 1 });
  const base = { backgroundColor: 'transparent', textStyle: { fontFamily: 'inherit' }, animationDuration: 300, animationDurationUpdate: 300 };

  chart('chart-revenue').setOption({ ...base, grid: { left: 6, right: 14, top: 12, bottom: 4, containLabel: true },
    tooltip: { ...tip, trigger: 'axis', valueFormatter: v => money(v || 0) }, xAxis: axisX, yAxis: axisY(short),
    series: [
      ...(x.series.before ? [{ name: 'Period before', type: 'line', data: x.series.before, smooth: 0.3, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: t.text2 }, itemStyle: { color: t.text2 } }] : []),
      { name: 'Revenue', type: 'line', data: x.series.revenue, smooth: 0.3, showSymbol: labels.length <= 31, symbolSize: 5, lineStyle: { width: 2.5, color: S[0] }, itemStyle: { color: S[0] }, areaStyle: { color: S[0], opacity: 0.16 } }
    ] }, true);
  chart('chart-orders').setOption({ ...base, grid: { left: 6, right: 14, top: 8, bottom: 4, containLabel: true },
    tooltip: { ...tip, trigger: 'axis', axisPointer: { type: 'shadow' } }, xAxis: { ...axisX, boundaryGap: true }, yAxis: axisY(short),
    series: [{ name: 'Orders', type: 'bar', data: x.series.orders, barMaxWidth: 18, itemStyle: { color: t.text, opacity: 0.85, borderRadius: [3, 3, 0, 0] } }] }, true);

  const total = x.kpis.revenue.value;
  const cats = topWithOther(x.categories, 7).map((g, i) => ({ name: g.key, value: Math.round(g.value * 100) / 100, itemStyle: { color: g.other ? t.muted : S[i % S.length] } }));
  chart('chart-share').setOption({ ...base,
    tooltip: { ...tip, trigger: 'item', valueFormatter: v => money(v) },
    title: { text: short(total), subtext: 'total revenue', left: 'center', top: '40%', textStyle: { color: t.text, fontSize: 22, fontWeight: 800 }, subtextStyle: { color: t.text2, fontSize: 12 }, itemGap: 4 },
    series: [{ type: 'pie', radius: ['50%', '72%'], center: ['50%', '50%'], data: cats, itemStyle: { borderColor: t.surface, borderWidth: 2 }, minShowLabelAngle: 6,
      label: { color: t.text2, fontSize: 12, formatter: p => `${p.name.length > 14 ? p.name.slice(0, 13) + '…' : p.name}\n${p.percent}%` }, labelLine: { length: 8, length2: 6, lineStyle: { color: t.line } } }] }, true);

  const outs = topWithOther(x.outlets, 8).slice().reverse();
  chart('chart-outlets').setOption({ ...base, grid: { left: 6, right: 56, top: 6, bottom: 4, containLabel: true },
    tooltip: { ...tip, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => money(v) },
    xAxis: { type: 'value', axisLabel: { color: t.text2, formatter: short }, splitLine: { lineStyle: { color: t.grid } } },
    yAxis: { type: 'category', data: outs.map(o => (o.key.length > 18 ? o.key.slice(0, 17) + '…' : o.key)), axisLabel: { color: t.text2 }, axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false } },
    series: [{ type: 'bar', data: outs.map(o => ({ value: Math.round(o.value), itemStyle: { color: o.other ? t.muted : S[0] } })), barMaxWidth: 20, itemStyle: { borderRadius: [0, 4, 4, 0] }, label: { show: true, position: 'right', color: t.text, formatter: p => short(p.value) } }] }, true);
}
function drawHeat(hm) {
  const t = { text: css('--text'), text2: css('--text-2'), line: css('--line'), raised: css('--raised'), page: css('--page') };
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], data = [];
  hm.grid.forEach((row, d) => row.forEach((v, h) => data.push([h, 6 - d, Math.round(v)])));
  chart('chart-heat').setOption({ backgroundColor: 'transparent', textStyle: { fontFamily: 'inherit' }, animation: false,
    grid: { left: 6, right: 10, top: 6, bottom: 4, containLabel: true },
    tooltip: { backgroundColor: t.raised, borderColor: t.line, textStyle: { color: t.text, fontSize: 12.5 }, confine: true, formatter: p => `${days[6 - p.value[1]]} ${String(p.value[0]).padStart(2, '0')}:00<br><b>${money(p.value[2])}</b> over 4 weeks` },
    xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')), axisLabel: { color: t.text2, interval: window.innerWidth < 700 ? 2 : 0 }, axisLine: { show: false }, axisTick: { show: false }, splitArea: { show: false } },
    yAxis: { type: 'category', data: [...days].reverse(), axisLabel: { color: t.text2 }, axisLine: { show: false }, axisTick: { show: false } },
    visualMap: { show: false, min: 0, max: Math.max(1, hm.max), inRange: { color: ['#161616', '#3d4700', '#8fa600', '#DCFF00'] } },
    series: [{ type: 'heatmap', data, itemStyle: { borderColor: css('--surface'), borderWidth: 2, borderRadius: 3 }, emphasis: { itemStyle: { borderColor: '#fff', borderWidth: 1 } } }] }, true);
}
window.addEventListener('resize', () => { for (const c of Object.values(charts)) c.resize(); });

// ---------- the page ----------
const TILES = [['revenue', 'Revenue', money, '--s1'], ['orders', 'Orders', whole, '--s7'], ['units', 'Units sold', whole, '--s1'], ['aov', 'Average order value', money, '--s7'],
  ['unitPrice', 'Average unit price', money, '--s1'], ['perHour', 'Orders per hour', v => v.toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 2 : 0 }), '--s7'], ['largest', 'Largest order', money, '--s1'], ['perOutlet', 'Revenue per outlet', money, '--s7']];

function chips(host, key, groups) {
  const on = state.filters[key];
  const all = el('button', { className: 'chip chip--all' + (on ? '' : ' is-on'), textContent: 'All' });
  all.setAttribute('aria-pressed', !on);
  all.addEventListener('click', () => { state.filters[key] = null; render(); });
  host.replaceChildren(all, ...groups.map(g => {
    const b = el('button', { className: 'chip' + (on && on.has(g) ? ' is-on' : ''), textContent: g, title: g });
    b.setAttribute('aria-pressed', Boolean(on && on.has(g)));
    b.addEventListener('click', () => { const s = new Set(on || []); if (s.has(g)) s.delete(g); else s.add(g); state.filters[key] = s.size && s.size < groups.length ? s : null; render(); });
    return b;
  }));
}
const distinct = key => { const m = new Map(); for (const s of state.sales) m.set(s[key], (m.get(s[key]) || 0) + s.revenue); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]); };

function render() {
  const now = Date.now();
  const range = windowRange(settings.window, now, state.sales), x = summarise(state.sales, range, state.filters);
  const label = WINDOWS.find(w => w[0] === settings.window)[1];
  if (document.activeElement !== $('name')) $('name').textContent = settings.name;
  document.title = `${settings.name} · Live`;

  $('banner').hidden = !state.demo;
  if (state.demo && !$('banner').firstChild) { const b = el('button', { className: 'btn btn--small btn--primary', textContent: 'Connect a Google Sheet' }); b.addEventListener('click', openConnect); $('banner').replaceChildren('Demo data: a made-up grocery chain, with made-up sales arriving every few seconds. ', b); }
  $('error').hidden = !state.failed; $('error').textContent = state.failed;
  $('source-note').textContent = state.demo ? 'Showing demo data.' : `Reading your Google Sheet. ${state.sales.length.toLocaleString('en-US')} sale lines` + (state.skipped ? `, ${state.skipped} rows left out because the date or amount could not be read` : '') + '. To put this board on another screen, copy this page\'s address.';
  $('btn-source').textContent = state.demo ? 'Connect a Google Sheet' : 'Change the sheet or columns';

  $('kf-note').textContent = range.label ? `change against ${range.label}` : '';
  $('tiles').replaceChildren(...TILES.map(([k, name, f, tone]) => {
    const kp = x.kpis[k], ch = kp.change;
    const tile = el('div', { className: 'tile' }, el('span', { className: 'tile__label', textContent: name }), el('span', { className: 'tile__value', textContent: f(kp.value) }),
      el('span', { className: 'tile__foot' },
        ch === null ? el('span', { textContent: kp.before === 0 && kp.value ? 'nothing before' : '' }) : el('span', { className: ch >= 0 ? 'up' : 'down', textContent: `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch * 100).toFixed(1)}%` }),
        k === 'perOutlet' ? el('span', { textContent: `${kp.outlets} outlet${kp.outlets === 1 ? '' : 's'} active` }) : kp.before !== null ? el('span', { textContent: `before ${f(kp.before)}` }) : null));
    tile.style.setProperty('--tone', `var(${tone})`);
    return tile;
  }));

  $('trend-note').textContent = range.step < 24 * 3600e3 ? 'per hour' : range.step === 24 * 3600e3 ? 'per day' : range.step === 7 * 24 * 3600e3 ? 'per week' : 'per 30 days';
  $('trend-legend').replaceChildren(el('span', {}, el('i'), 'Revenue'), ...(x.series.before ? [el('span', {}, el('i', { className: 'dash' }), `Revenue, ${range.label}`)] : []));
  $('share-note').textContent = x.categories.length > 7 ? `largest 6 of ${x.categories.length}` : '';
  $('outlet-note').textContent = x.outlets.length > 8 ? `largest 7 of ${x.outlets.length}` : '';
  drawCharts(x, range);

  // ----- target, plain-language notes, busiest hours
  const hm = heatmap(state.sales, now, state.filters);
  const daily = settings.target === null ? (state.demo ? 12000 : 0) : settings.target;
  const tp = targetProgress(daily, settings.window, x.kpis.revenue.value, now, hm.byHour);
  $('target').hidden = !tp;
  if (tp) {
    $('target-title').textContent = `Target for ${settings.window === 'today' ? 'today' : label.toLowerCase()}: ${money(tp.goal)}`;
    $('target-pct').textContent = `${Math.round(tp.share * 100)}%`;
    $('target-fill').style.width = `${Math.min(100, tp.share * 100)}%`;
    $('target-bar').setAttribute('aria-label', `${Math.round(tp.share * 100)}% of target`);
    const mark = tp.projected !== null && tp.projected < tp.goal * 1.5;
    $('target-mark').hidden = !mark; if (mark) $('target-mark').style.left = `${Math.min(100, (tp.projected / tp.goal) * 100)}%`;
    $('target-note').textContent = tp.share >= 1 ? `Met, with ${money(tp.revenue - tp.goal)} over.` : `${money(tp.revenue)} so far, ${money(tp.left)} to go.` + (tp.projected !== null ? ` The white line is where today is heading at the usual pace: about ${money(tp.projected)}.` : '');
  }
  if (document.activeElement !== $('target-input')) $('target-input').value = daily || '';
  $('insights').replaceChildren(...insights(x, range, { money, label: label.toLowerCase(), stampHour: t => (range.step < 24 * 3600e3 ? stamp(t, range.step) : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })), target: tp }).map(i => el('li', { className: i.tone, textContent: i.text })));
  drawHeat(hm);

  const total = x.kpis.revenue.value || 1;
  $('table-products').replaceChildren(...(x.products.length ? [el('thead', {}, el('tr', {}, el('th', { textContent: 'Product' }), el('th', { className: 'num', textContent: 'Revenue' }), el('th', { className: 'num', textContent: 'Units' }))),
    el('tbody', {}, ...x.products.slice(0, 12).map(g => el('tr', {}, el('td', { textContent: g.key }), el('td', { className: 'num', textContent: money(g.value) }), el('td', { className: 'num', textContent: whole(g.units) }))))]
    : [el('tbody', {}, el('tr', {}, el('td', { className: 'empty', textContent: state.sales.some(s => s.product) ? 'No product sales in this period.' : 'Add a "Product" column to the sheet to see the best sellers here.' })))]));
  const topStaff = x.staff.slice(0, 8), best = topStaff.length ? topStaff[0].value : 1;
  $('rank-staff').replaceChildren(...(topStaff.length ? topStaff.map(g => { const bar = el('i'); bar.style.width = `${Math.max(1, (g.value / best) * 100)}%`; return el('div', { className: 'rank__row' }, el('span', { className: 'rank__name', textContent: g.key, title: g.key }), el('span', { className: 'rank__value', textContent: money(g.value) }), el('div', { className: 'rank__bar' }, bar)); })
    : [el('p', { className: 'empty', textContent: state.sales.some(s => s.staff) ? 'No staff sales in this period.' : 'Add a "Sold By" column to the sheet to rank staff here.' })]));
  state.view = { x, range, label, tp };
  $('table-cats').replaceChildren(el('thead', {}, el('tr', {}, el('th', { textContent: 'Category' }), el('th', { className: 'num', textContent: 'Revenue' }), el('th', { className: 'num', textContent: 'Share' }), el('th', { className: 'num', textContent: 'Units' }))),
    el('tbody', {}, ...(x.categories.length ? x.categories.slice(0, 30).map(g => el('tr', {}, el('td', { textContent: g.key }), el('td', { className: 'num', textContent: money(g.value) }), el('td', { className: 'num', textContent: (g.value / total * 100).toFixed(1) + '%' }), el('td', { className: 'num', textContent: whole(g.units) })))
      : [el('tr', {}, el('td', { colSpan: 4, className: 'empty', textContent: `No sales in ${label.toLowerCase()} for these filters.` }))])));
  $('feed').replaceChildren(...(x.latest.length ? x.latest.map(s => el('li', { className: state.fresh.has(s) ? 'is-new' : '' }, el('span', { className: 'feed__what', textContent: `${s.category} × ${whole(s.units)}`, title: s.category }), el('span', { className: 'feed__amount', textContent: money(s.revenue) }),
    el('span', { className: 'feed__meta', textContent: `${s.outlet} · ${state.timed ? when(s.t) : new Date(s.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${s.order.startsWith('row-') ? '' : ' · ' + s.order}` })))
    : [el('li', { className: 'empty', textContent: 'No sales to list for this period.' })]));
  state.fresh = new Set();

  chips($('f-category'), 'category', distinct('category'));
  chips($('f-outlet'), 'outlet', distinct('outlet'));
  drawStatus();
}

/** The clock line and the live pill, redrawn every second without touching the charts. */
function drawStatus() {
  const now = Date.now(), last = state.sales.length ? state.sales[state.sales.length - 1].t : null;
  const label = WINDOWS.find(w => w[0] === settings.window)[1];
  $('subtitle').textContent = `Retail sales · ${label.toLowerCase()} · ${state.lastRead ? 'read at ' + clock(state.lastRead) : 'reading'} · checks every ${settings.every < 60 ? settings.every + ' seconds' : settings.every / 60 + ' min'}`;
  const pill = $('live'), stale = last !== null && now - last > 24 * 3600e3;
  pill.className = 'live' + (state.failed ? ' is-off' : stale || last === null ? ' is-stale' : '');
  $('live-text').textContent = state.failed ? `Not updating · last read ${state.lastRead ? clock(state.lastRead) : 'never'}`
    : last === null ? 'Connected · no sales yet'
    : `${stale ? 'Connected' : 'Live'} · last sale ${state.timed ? ago(last, now) : new Date(last).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

// ---------- reading data ----------
let reading = false;
async function refresh() {
  if (reading) return;
  reading = true;
  try {
    if (state.demo) {
      const now = Date.now();
      if (!state.sales.length) state.sales = demoHistory(now);
      else { const add = demoTick(state.lastRead || now - 5000, now, now & 0xffff); state.sales.push(...add); state.fresh = new Set(add); }
      state.timed = true; state.skipped = 0; state.failed = ''; state.lastRead = now;
    } else {
      const { headers, rows } = await readSheet(settings.sheet);
      const sig = headers.join('|');
      if (!settings.map || settings.heads !== sig) { settings.map = mapColumns(headers); settings.heads = sig; remember(); }
      if (settings.map.time < 0 || (settings.map.revenue < 0 && (settings.map.units < 0 || settings.map.price < 0))) throw new Error('The sheet was read, but it has no date column or no amount column that could be recognised. Press "Change the sheet or columns" and choose them.');
      const r = toSales(rows, settings.map);
      state.fresh = new Set(state.seenLast ? r.sales.filter(s => s.t > state.seenLast) : []);
      state.seenLast = r.sales.length ? r.sales[r.sales.length - 1].t : 0;
      Object.assign(state, { sales: r.sales, timed: r.timed, skipped: r.skipped, failed: '', lastRead: Date.now() });
    }
  } catch (e) { state.failed = e.message || 'The data could not be read.'; }
  reading = false;
  render();
}
let timer = 0;
function schedule() { clearInterval(timer); timer = setInterval(() => { if (!document.hidden) refresh(); }, (state.demo ? Math.min(5, settings.every) : settings.every) * 1000); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - state.lastRead > settings.every * 1000) refresh(); });
setInterval(drawStatus, 1000);

// ---------- controls ----------
$('window').replaceChildren(...WINDOWS.map(([v, t]) => el('option', { value: v, textContent: t })));
$('window').value = settings.window;
$('window').addEventListener('change', () => { settings.window = $('window').value; remember(); render(); });
$('every').value = String(settings.every);
$('every').addEventListener('change', () => { settings.every = Number($('every').value); remember(); schedule(); drawStatus(); });
$('name').addEventListener('blur', () => { settings.name = $('name').textContent.trim() || 'Live Sales Board'; remember(); render(); });
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('name').blur(); } });
$('target-input').addEventListener('change', () => { const v = Number($('target-input').value); settings.target = Number.isFinite(v) && v > 0 ? v : 0; remember(); render(); });
$('btn-print').addEventListener('click', () => window.print());
$('btn-csv').addEventListener('click', () => {
  const v = state.view; if (!v) return;
  const q = t => { const s = String(t); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }, r2 = n => Math.round(n * 100) / 100;
  const rows = [[settings.name], ['Period', v.label], ['Made at', new Date().toLocaleString('en-GB')], ['Currency', settings.currency], [], ['Figure', 'This period', 'Period before', 'Change %']];
  for (const [k, name] of TILES) { const kp = v.x.kpis[k]; rows.push([name, r2(kp.value), kp.before === null ? '' : r2(kp.before), kp.change === null ? '' : r2(kp.change * 100)]); }
  if (v.tp) rows.push([], ['Target', r2(v.tp.goal)], ['Reached %', r2(v.tp.share * 100)]);
  for (const [title, list] of [['Category', v.x.categories], ['Outlet', v.x.outlets], ['Product', v.x.products], ['Sold by', v.x.staff]]) if (list.length) rows.push([], [title, 'Revenue', 'Units', 'Sale lines'], ...list.map(g => [g.key, r2(g.value), g.units, g.count]));
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: `sales-summary-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('btn-side').addEventListener('click', () => { $('side').classList.toggle('is-open'); for (const c of Object.values(charts)) c.resize(); });
$('btn-full').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); });
document.addEventListener('fullscreenchange', () => { $('btn-full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; setTimeout(() => { for (const c of Object.values(charts)) c.resize(); }, 60); });

// ---------- connecting a sheet ----------
const dlg = $('dlg');
let draft = null; // { sheet, headers, rows, map }
const dlgFail = text => { $('dlg-error').textContent = text; $('dlg-error').hidden = !text; };
function drawMapping() {
  $('mapping').hidden = !draft;
  if (!draft) { $('btn-use').disabled = true; return; }
  const check = () => {
    const m = draft.map, r = toSales(draft.rows, m);
    const ok = m.time >= 0 && (m.revenue >= 0 || (m.units >= 0 && m.price >= 0)) && r.sales.length > 0;
    $('btn-use').disabled = !ok;
    $('map-note').textContent = `Read ${draft.rows.length.toLocaleString('en-US')} rows and ${draft.headers.length} columns. ` + (ok ? `${r.sales.length.toLocaleString('en-US')} rows can be used as sales` + (r.skipped ? `, ${r.skipped} have a date or amount that could not be read.` : '.') + ' Check that each box below points at the right column.'
      : m.time < 0 ? 'Choose the column that holds the date or time of each sale.' : m.revenue < 0 && (m.units < 0 || m.price < 0) ? 'Choose the amount column, or both units and unit price.' : 'No row has both a readable date and an amount. Check the columns below.');
  };
  $('map-fields').replaceChildren(...FIELDS.map(([key, text, , needed]) => {
    const s = el('select', {}, el('option', { value: -1, textContent: needed ? 'Choose a column' : 'None' }), ...draft.headers.map((h, i) => el('option', { value: i, textContent: h })));
    s.value = String(draft.map[key]);
    s.addEventListener('change', () => { draft.map[key] = Number(s.value); check(); });
    return el('label', { className: 'field' }, text, s);
  }));
  check();
}
function openConnect() {
  draft = null; dlgFail('');
  $('sheet-link').value = settings.sheet ? `https://docs.google.com/spreadsheets/d/${settings.sheet.id}/edit#gid=${settings.sheet.gid}` : '';
  $('currency').value = settings.currency;
  drawMapping();
  dlg.showModal();
  if (settings.sheet) readDraft();
}
async function readDraft() {
  const sheet = parseSheetLink($('sheet-link').value);
  if (!sheet) return dlgFail('Paste the full link of a Google Sheet. It starts with https://docs.google.com/spreadsheets/');
  dlgFail(''); $('btn-read').disabled = true; $('btn-read').textContent = 'Reading';
  try {
    const { headers, rows } = await readSheet(sheet);
    if (!rows.length) throw new Error('That tab of the sheet is empty. Check the link was copied while the right tab was open.');
    const same = settings.sheet && settings.sheet.id === sheet.id && settings.sheet.gid === sheet.gid && settings.heads === headers.join('|') && settings.map;
    draft = { sheet, headers, rows, map: same ? { ...settings.map } : mapColumns(headers) };
  } catch (e) { draft = null; dlgFail(e.message); }
  $('btn-read').disabled = false; $('btn-read').textContent = 'Read the sheet';
  drawMapping();
}
$('btn-source').addEventListener('click', openConnect);
$('btn-read').addEventListener('click', readDraft);
$('sheet-link').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); readDraft(); } });
$('sheet-link').addEventListener('input', () => { draft = null; drawMapping(); });
$('dlg-x').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
$('dlg-form').addEventListener('submit', e => e.preventDefault());
$('btn-use').addEventListener('click', () => {
  if (!draft) return;
  Object.assign(settings, { sheet: draft.sheet, map: draft.map, heads: draft.headers.join('|'), currency: $('currency').value.trim().slice(0, 6) });
  remember();
  history.replaceState(null, '', `${location.pathname}#sheet=${draft.sheet.id}&gid=${draft.sheet.gid}`);
  Object.assign(state, { demo: false, sales: [], filters: { category: null, outlet: null }, seenLast: 0, failed: '', lastRead: 0 });
  dlg.close(); schedule(); refresh();
});
$('btn-demo').addEventListener('click', () => {
  settings.sheet = null; settings.map = null; settings.heads = ''; settings.currency = $('currency').value.trim().slice(0, 6) || 'AED'; remember();
  history.replaceState(null, '', location.pathname);
  Object.assign(state, { demo: true, sales: [], filters: { category: null, outlet: null }, seenLast: 0, failed: '', lastRead: 0 });
  dlg.close(); schedule(); refresh();
});

schedule();
refresh();
