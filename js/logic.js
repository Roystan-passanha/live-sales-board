// Rules for the live sales board: which column is which, what counts as "the last 24 hours",
// and how the headline numbers and chart series are worked out. No browser code, so it is all testable.

export const FIELDS = [
  ['time', 'Order date or time', /\b(date|time|timestamp|ordered|created)\b/i, true],
  ['revenue', 'Revenue (sale amount)', /\b(revenue|sales?|amount|total|net|value)\b/i, false],
  ['units', 'Units sold', /\b(units?|qty|quantity|pieces|pcs|items? sold)\b/i, false],
  ['price', 'Unit price', /\b(price|rate|mrp|unit cost)\b/i, false],
  ['order', 'Order ID', /\b(order|invoice|bill|receipt|transaction)\b.*\b(id|no|number|#)\b|\b(order|invoice)\b$/i, false],
  ['category', 'Category', /\b(category|department|group|section)\b/i, false],
  ['product', 'Product or item', /\b(product|item|sku|description)\b/i, false],
  ['outlet', 'Outlet, store or branch', /\b(outlet|store|branch|shop|location|city|site)\b/i, false],
  ['staff', 'Sold by (staff)', /\b(staff|cashier|sold by|sales ?(person|rep|man|woman|agent)|employee|served by|agent)\b/i, false]
];

/** Guess which sheet column feeds each field. Returns { time: 0, revenue: 4, ... } with -1 for "none". */
export function mapColumns(headers) {
  const used = new Set(), map = {};
  for (const [key, , pattern] of FIELDS) {
    let hit = headers.findIndex((h, i) => !used.has(i) && pattern.test(String(h || '').replace(/[_\-()]+/g, ' ')));
    // "Unit Price" must not be taken as Units, and "Order Date" must not be taken as Order ID
    if (key === 'units' && hit >= 0 && /price|rate|cost/i.test(headers[hit])) hit = headers.findIndex((h, i) => !used.has(i) && pattern.test(String(h)) && !/price|rate|cost/i.test(h));
    if (key === 'revenue' && hit >= 0 && /unit|price|rate|person|staff|rep\b|agent|\bby\b/i.test(headers[hit])) hit = headers.findIndex((h, i) => !used.has(i) && pattern.test(String(h)) && !/unit|price|rate|person|staff|rep\b|agent|\bby\b/i.test(h));
    if (key === 'units' && hit >= 0 && /\bby\b/i.test(headers[hit])) hit = -1;
    if (key === 'product' && hit >= 0 && /sold|qty|quantity/i.test(headers[hit])) hit = headers.findIndex((h, i) => !used.has(i) && pattern.test(String(h)) && !/sold|qty|quantity/i.test(h));
    if (key === 'order' && hit >= 0 && /date|time/i.test(headers[hit])) hit = headers.findIndex((h, i) => !used.has(i) && pattern.test(String(h)) && !/date|time/i.test(h));
    map[key] = hit;
    if (hit >= 0) used.add(hit);
  }
  return map;
}

const num = v => { if (typeof v === 'number') return Number.isFinite(v) ? v : null; if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(/[^\d.\-]/g, '')); return Number.isFinite(n) && /\d/.test(String(v)) ? n : null; };
/** A date cell from Google ("Date(2026,11,8,14,5,0)"), a Date, a number of milliseconds, or text such as 2026-12-08 14:05. */
export function toTime(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return v > 1e11 ? v : null;
  if (typeof v !== 'string') return null;
  const g = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?/.exec(v);
  if (g) return new Date(+g[1], +g[2], +g[3], +(g[4] || 0), +(g[5] || 0), +(g[6] || 0)).getTime();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(v.trim());
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3], +(iso[4] || 0), +(iso[5] || 0), +(iso[6] || 0)).getTime();
  const dmy = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(v.trim()); // read as day first
  if (dmy) return new Date(+dmy[3], +dmy[2] - 1, +dmy[1], +(dmy[4] || 0), +(dmy[5] || 0), +(dmy[6] || 0)).getTime();
  return null;
}

/** Turn sheet rows into sale lines. Rows with no usable date or no amount are counted and left out. */
export function toSales(rows, map) {
  const sales = [];
  let skipped = 0, timed = false;
  const at = (r, k) => (map[k] >= 0 ? r[map[k]] : null);
  rows.forEach((r, i) => {
    const t = toTime(at(r, 'time'));
    const units = num(at(r, 'units')), price = num(at(r, 'price'));
    let revenue = num(at(r, 'revenue'));
    if (revenue === null && units !== null && price !== null) revenue = units * price;
    if (t === null || revenue === null) { if (r.some(c => c !== null && c !== '')) skipped++; return; }
    const d = new Date(t);
    if (d.getHours() || d.getMinutes()) timed = true;
    const text = k => { const v = at(r, k); return v === null || v === undefined || String(v).trim() === '' ? '' : String(v).trim(); };
    sales.push({ t, revenue, units: units === null ? 1 : units, order: text('order') || `row-${i}`, category: text('category') || text('product') || 'Not set', product: text('product'), outlet: text('outlet') || 'Not set', staff: text('staff') });
  });
  sales.sort((a, b) => a.t - b.t);
  return { sales, skipped, timed };
}

const HOUR = 3600e3, DAY = 24 * HOUR;
export const WINDOWS = [['today', 'Today'], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['all', 'All time']];
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const startOfHour = t => { const d = new Date(t); d.setMinutes(0, 0, 0); return d.getTime(); };

/** The period on screen, the equal period before it for comparison, and the size of one point on the trend. */
export function windowRange(key, now, sales = []) {
  if (key === 'today') { const from = startOfDay(now); return { from, to: now, prevFrom: from - DAY, prevTo: now - DAY, step: HOUR, label: 'yesterday, same time' }; }
  if (key === '24h') { const to = startOfHour(now) + HOUR; return { from: to - DAY, to, prevFrom: to - 2 * DAY, prevTo: to - DAY, step: HOUR, label: 'the 24 hours before' }; }
  if (key === '7d' || key === '30d') { const n = key === '7d' ? 7 : 30, to = startOfDay(now) + DAY; return { from: to - n * DAY, to, prevFrom: to - 2 * n * DAY, prevTo: to - n * DAY, step: DAY, label: `the ${n} days before` }; }
  const first = sales.length ? startOfDay(sales[0].t) : startOfDay(now), to = startOfDay(now) + DAY, days = Math.max(1, Math.round((to - first) / DAY));
  return { from: first, to, prevFrom: null, prevTo: null, step: days > 400 ? 30 * DAY : days > 90 ? 7 * DAY : DAY, label: '' };
}

function totals(list) {
  let revenue = 0, units = 0;
  const orders = new Map(), outlets = new Set();
  for (const s of list) { revenue += s.revenue; units += s.units; orders.set(s.order, (orders.get(s.order) || 0) + s.revenue); outlets.add(s.outlet); }
  let largest = 0; for (const v of orders.values()) if (v > largest) largest = v;
  const n = orders.size;
  return { revenue, units, orders: n, aov: n ? revenue / n : 0, unitPrice: units ? revenue / units : 0, largest, outlets: outlets.size, perOutlet: outlets.size ? revenue / outlets.size : 0 };
}
const change = (now, before) => (before ? (now - before) / Math.abs(before) : null);

/**
 * Everything the page shows for one period.
 * filters: { category: Set or null, outlet: Set or null }. A null filter means "all".
 */
export function summarise(sales, range, filters = {}) {
  const pass = s => (!filters.category || filters.category.has(s.category)) && (!filters.outlet || filters.outlet.has(s.outlet));
  const cur = [], prev = [];
  for (const s of sales) {
    if (!pass(s)) continue;
    if (s.t >= range.from && s.t < range.to) cur.push(s);
    else if (range.prevFrom !== null && s.t >= range.prevFrom && s.t < range.prevTo) prev.push(s);
  }
  const a = totals(cur), b = range.prevFrom === null ? null : totals(prev);
  const hours = Math.max(1 / 60, (range.to - range.from) / HOUR);
  a.perHour = a.orders / hours; if (b) b.perHour = b.orders / hours;
  const keys = ['revenue', 'orders', 'units', 'aov', 'unitPrice', 'perHour', 'largest', 'perOutlet'];
  const kpis = Object.fromEntries(keys.map(k => [k, { value: a[k], before: b ? b[k] : null, change: b ? change(a[k], b[k]) : null }]));
  kpis.perOutlet.outlets = a.outlets;

  // trend: one point per step, with the earlier period laid over the same points
  const n = Math.max(1, Math.ceil((range.to - range.from) / range.step));
  const series = { starts: Array.from({ length: n }, (_, i) => range.from + i * range.step), revenue: new Array(n).fill(0), orders: new Array(n).fill(0), before: b ? new Array(n).fill(0) : null };
  const seen = Array.from({ length: n }, () => new Set());
  for (const s of cur) { const i = Math.min(n - 1, Math.floor((s.t - range.from) / range.step)); series.revenue[i] += s.revenue; if (!seen[i].has(s.order)) { seen[i].add(s.order); series.orders[i]++; } }
  if (b) for (const s of prev) { const i = Math.min(n - 1, Math.floor((s.t - range.prevFrom) / range.step)); series.before[i] += s.revenue; }

  const group = key => { const m = new Map(); for (const s of cur) { const g = m.get(s[key]) || { key: s[key], value: 0, count: 0, units: 0 }; g.value += s.revenue; g.count++; g.units += s.units; m.set(s[key], g); } return [...m.values()].sort((x, y) => y.value - x.value); };
  const latest = [...cur].sort((x, y) => y.t - x.t).slice(0, 12);
  // how each group moved against the earlier period, largest swing first
  const movers = key => { if (!b) return []; const was = new Map(); for (const s of prev) was.set(s[key], (was.get(s[key]) || 0) + s.revenue); const nowBy = new Map(group(key).map(g => [g.key, g.value])); const floor = b.revenue * 0.04;
    return [...new Set([...was.keys(), ...nowBy.keys()])].map(k => ({ key: k, now: nowBy.get(k) || 0, before: was.get(k) || 0 })).filter(m => m.before >= floor && m.before > 0).map(m => ({ ...m, change: (m.now - m.before) / m.before })).sort((x, y) => Math.abs(y.change) - Math.abs(x.change)); };
  const busiest = series.revenue.reduce((best, v, i) => (v > series.revenue[best] ? i : best), 0);
  return { kpis, series, categories: group('category'), outlets: group('outlet'), products: group('product').filter(g => g.key), staff: group('staff').filter(g => g.key), movers: { outlet: movers('outlet'), category: movers('category') },
    busiest: series.revenue[busiest] > 0 ? series.starts[busiest] : null, latest, lines: cur.length, lastSale: sales.length ? sales[sales.length - 1].t : null };
}

/** Revenue by weekday and hour over the 28 days before `now`. rows[0] is Monday. */
export function heatmap(sales, now, filters = {}) {
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
  let max = 0, total = 0;
  for (const s of sales) {
    if (s.t < now - 28 * DAY || s.t > now) continue;
    if ((filters.category && !filters.category.has(s.category)) || (filters.outlet && !filters.outlet.has(s.outlet))) continue;
    const d = new Date(s.t), row = (d.getDay() + 6) % 7;
    grid[row][d.getHours()] += s.revenue; total += s.revenue;
  }
  for (const r of grid) for (const v of r) if (v > max) max = v;
  const byHour = Array.from({ length: 24 }, (_, h) => grid.reduce((a, r) => a + r[h], 0));
  return { grid, max, total, byHour };
}

/**
 * Progress against a revenue target. `daily` is the target for one day; the period's target is that times its days.
 * For "today" it also estimates the day's finish from how much of a normal day's sales have usually happened by this hour.
 */
export function targetProgress(daily, key, revenue, now, byHour) {
  if (!(daily > 0) || key === 'all') return null;
  const days = key === '7d' ? 7 : key === '30d' ? 30 : 1, goal = daily * days;
  const out = { goal, revenue, share: revenue / goal, left: Math.max(0, goal - revenue), projected: null };
  if (key === 'today') {
    const d = new Date(now), dayTotal = byHour.reduce((a, b) => a + b, 0);
    const usual = dayTotal > 0 ? (byHour.slice(0, d.getHours()).reduce((a, b) => a + b, 0) + byHour[d.getHours()] * (d.getMinutes() / 60)) / dayTotal : (d.getHours() * 60 + d.getMinutes()) / 1440;
    if (usual >= 0.08) out.projected = revenue / usual; // too early in the day to say anything useful
  }
  return out;
}

/** Plain sentences about the period: what moved, what leads, what needs a look. tone is good, bad or info. */
export function insights(x, range, { money, label, stampHour, target = null }) {
  const out = [], k = x.kpis, pct = v => `${Math.abs(v * 100).toFixed(0)}%`;
  if (!x.lines) return [{ tone: 'info', text: `No sales in ${label} for these filters.` }];
  if (k.revenue.change !== null) out.push({ tone: k.revenue.change >= 0 ? 'good' : 'bad', text: `Revenue is ${money(k.revenue.value)}, ${k.revenue.change >= 0 ? 'up' : 'down'} ${pct(k.revenue.change)} on ${range.label}.` });
  else out.push({ tone: 'info', text: `Revenue is ${money(k.revenue.value)} from ${k.orders.value.toLocaleString('en-US')} orders.` });
  if (target) out.push(target.share >= 1 ? { tone: 'good', text: `The target of ${money(target.goal)} is met, with ${money(target.revenue - target.goal)} over.` }
    : target.projected !== null ? { tone: target.projected >= target.goal ? 'good' : 'bad', text: `At the usual pace for this time of day, today would finish near ${money(target.projected)} against a target of ${money(target.goal)}.` }
    : { tone: 'info', text: `${money(target.left)} to go to reach the target of ${money(target.goal)}.` });
  if (k.aov.change !== null && Math.abs(k.aov.change) >= 0.05) out.push({ tone: k.aov.change > 0 ? 'good' : 'bad', text: `The average order is ${money(k.aov.value)}, ${k.aov.change > 0 ? 'up' : 'down'} ${pct(k.aov.change)}. ${k.orders.change !== null && Math.sign(k.orders.change) !== Math.sign(k.aov.change) ? (k.aov.change > 0 ? 'Fewer orders, but each is worth more.' : 'More orders, but each is worth less.') : ''}`.trim() });
  const top = x.categories[0];
  if (top && x.categories.length > 1) out.push({ tone: 'info', text: `${top.key} is the largest category with ${pct(top.value / (k.revenue.value || 1))} of revenue.` });
  if (x.outlets.length > 1) { const a = x.outlets[0], z = x.outlets[x.outlets.length - 1]; out.push({ tone: 'info', text: `${a.key} leads the outlets with ${money(a.value)}. ${z.key} is lowest with ${money(z.value)}.` }); }
  for (const [kind, list] of [['outlet', x.movers.outlet], ['category', x.movers.category]]) {
    const quiet = list.filter(m => m.now === 0).slice(0, 2);
    for (const m of quiet) out.push({ tone: 'bad', text: `No sales from ${m.key} in this period. It took ${money(m.before)} in ${range.label}.` });
    const drop = list.find(m => m.now > 0 && m.change <= -0.2), rise = list.find(m => m.change >= 0.2);
    if (drop) out.push({ tone: 'bad', text: `${drop.key} is down ${pct(drop.change)} (${money(drop.before)} to ${money(drop.now)}). Worth a look.` });
    if (rise) out.push({ tone: 'good', text: `${rise.key} is up ${pct(rise.change)} (${money(rise.before)} to ${money(rise.now)}).` });
    if (kind === 'outlet' && out.length >= 8) break;
  }
  if (x.busiest !== null && x.series.starts.length > 2) out.push({ tone: 'info', text: `The busiest ${range.step < DAY ? 'hour' : 'day'} was ${stampHour(x.busiest)} with ${money(x.series.revenue[x.series.starts.indexOf(x.busiest)])}.` });
  return out.slice(0, 8);
}

/** Keep the largest n groups and fold the rest into "Other". */
export function topWithOther(groups, n) {
  if (groups.length <= n) return groups;
  const rest = groups.slice(n - 1);
  return [...groups.slice(0, n - 1), { key: `Other (${rest.length})`, value: rest.reduce((a, g) => a + g.value, 0), count: rest.reduce((a, g) => a + g.count, 0), units: rest.reduce((a, g) => a + g.units, 0), other: true }];
}

/** "3 minutes ago", "2 hours ago", "4 days ago". */
export function ago(t, now) {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'} ago`;
  const m = Math.round(s / 60); if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60); if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24); return `${d} days ago`;
}

/** Pull the sheet id and tab id out of a Google Sheets link. Returns null when the link is not a sheet. */
export function parseSheetLink(text) {
  const m = /docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(String(text || ''));
  if (!m) return null;
  const gid = /[#&?]gid=(\d+)/.exec(text);
  return { id: m[1], gid: gid ? gid[1] : '0' };
}

// ---------- demo data: a made-up grocery chain, so the page shows something before a sheet is connected ----------
const CATS = [['Fruits and Vegetables', 9, 1.6, ['Bananas 1kg', 'Tomatoes 1kg', 'Apples 1kg', 'Onions 2kg']], ['Dairy', 14, 1.3, ['Fresh Milk 2L', 'Laban 1L', 'Cheddar 400g', 'Yoghurt 1kg']], ['Bakery', 8, 1.2, ['Arabic Bread', 'Croissant 4 pack', 'Sliced Loaf']],
  ['Snacks', 12, 1.5, ['Potato Chips', 'Mixed Nuts 250g', 'Chocolate Bar', 'Biscuits']], ['Beverages', 11, 1.1, ['Water 6 x 1.5L', 'Orange Juice 1L', 'Cola 6 pack', 'Karak Tea Mix']], ['Frozen Foods', 22, 0.8, ['Chicken Nuggets 1kg', 'Frozen Paratha', 'Ice Cream 1L']],
  ['Household', 26, 0.7, ['Laundry Liquid 3L', 'Dish Soap', 'Kitchen Roll 6 pack']], ['Personal Care', 31, 0.5, ['Shampoo 400ml', 'Toothpaste', 'Body Lotion']]];
const OUTLETS = [['Deira', 1.3], ['Karama', 1.1], ['Al Nahda', 1.0], ['JLT', 0.9], ['Sharjah', 0.8], ['Ajman', 0.5]];
const STAFF = { Deira: ['Asha', 'Imran', 'Noor'], Karama: ['Ravi', 'Lina'], 'Al Nahda': ['Sami', 'Priya'], JLT: ['Omar', 'Mei'], Sharjah: ['Hadi', 'Tara'], Ajman: ['Yusuf'] };
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
const pick = (r, list, w = 1) => { const at = x => x[w === 1 ? x.length - 1 : w]; const total = list.reduce((a, x) => a + at(x), 0); let v = r() * total; for (const x of list) { v -= at(x); if (v <= 0) return x; } return list[0]; };
// shops are quiet overnight, busy at lunch and busiest in the evening
const busy = h => [0.05, 0.03, 0.02, 0.02, 0.03, 0.08, 0.2, 0.45, 0.7, 0.85, 0.95, 1.1, 1.25, 1.1, 0.9, 0.85, 0.95, 1.15, 1.4, 1.5, 1.3, 0.9, 0.5, 0.2][h];
let demoCount = 0;
function demoOrder(r, t) {
  const lines = 1 + Math.floor(r() * 3), out = pick(r, OUTLETS)[0], id = `D-${100000 + demoCount++}`, list = [], crew = STAFF[out], staff = crew[Math.floor(r() * r() * crew.length)];
  for (let i = 0; i < lines; i++) { const c = pick(r, CATS, 2), units = 1 + Math.floor(r() * 4), price = Math.round(c[1] * (0.6 + r() * 0.9) * 100) / 100; list.push({ t, revenue: Math.round(units * price * 100) / 100, units, order: id, category: c[0], product: c[3][Math.floor(r() * c[3].length)], outlet: out, staff }); }
  return list;
}
/** Thirty days of made-up history ending at `now`. */
export function demoHistory(now, days = 30, seed = 20261208) {
  const r = rng(seed), sales = [];
  demoCount = 0;
  for (let t = now - days * DAY; t < now; t += 20 * 60e3) {
    const d = new Date(t), week = d.getDay() === 5 || d.getDay() === 6 ? 1.25 : 1, growth = 0.8 + 0.4 * (1 - (now - t) / (days * DAY));
    const expect = busy(d.getHours()) * week * growth * 2.2;
    for (let k = 0; k < 6; k++) if (r() < expect / 6) sales.push(...demoOrder(r, t + Math.floor(r() * 20 * 60e3)));
  }
  return sales.filter(s => s.t <= now).sort((a, b) => a.t - b.t);
}
/** A few made-up orders for the seconds since the last tick. */
export function demoTick(from, now, seed) {
  const r = rng(seed), out = [], mins = (now - from) / 60e3, d = new Date(now);
  const expect = (0.35 + 0.6 * busy(d.getHours())) * mins * 12; // about one order every 5 to 10 seconds, so a demo screen visibly moves even at night
  let n = Math.floor(expect); if (r() < expect - n) n++;
  for (let i = 0; i < n; i++) out.push(...demoOrder(r, from + Math.floor(r() * (now - from))));
  return out.sort((a, b) => a.t - b.t);
}
