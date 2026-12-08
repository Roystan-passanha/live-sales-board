import test from 'node:test';
import assert from 'node:assert/strict';
import { mapColumns, toTime, toSales, windowRange, summarise, topWithOther, ago, parseSheetLink, demoHistory, demoTick, heatmap, targetProgress, insights } from '../js/logic.js';

const H = ['Order Date', 'Order ID', 'Category', 'Outlet', 'Units', 'Unit Price', 'Revenue (AED)'];
test('guesses the columns from their headings', () => {
  assert.deepEqual(mapColumns(H), { time: 0, revenue: 6, units: 4, price: 5, order: 1, category: 2, product: -1, outlet: 3, staff: -1 });
  const m = mapColumns(['Timestamp', 'Invoice No', 'Product', 'Store', 'Qty', 'Rate', 'Amount']);
  assert.deepEqual(m, { time: 0, revenue: 6, units: 4, price: 5, order: 1, category: -1, product: 2, outlet: 3, staff: -1 });
  const full = mapColumns(['Order Time', 'Order ID', 'Category', 'Product', 'Outlet', 'Sold By', 'Units', 'Unit Price', 'Revenue']);
  assert.deepEqual(full, { time: 0, revenue: 8, units: 6, price: 7, order: 1, category: 2, product: 3, outlet: 4, staff: 5 });
  assert.equal(mapColumns(['Date', 'Sales Person', 'Sales']).revenue, 2);
  assert.equal(mapColumns(['Date', 'Sales Person', 'Sales']).staff, 1);
  assert.equal(mapColumns(['Name', 'Notes']).time, -1);
});
test('reads Google dates, ISO text and day-first text', () => {
  assert.equal(toTime('Date(2026,11,8,14,5,0)'), new Date(2026, 11, 8, 14, 5, 0).getTime());
  assert.equal(toTime('2026-12-08 14:05'), new Date(2026, 11, 8, 14, 5).getTime());
  assert.equal(toTime('08/12/2026 09:30'), new Date(2026, 11, 8, 9, 30).getTime());
  assert.equal(toTime('hello'), null);
});
test('sale lines: works out revenue from units and price, skips bad rows', () => {
  const rows = [['Date(2026,11,8,10,0,0)', 'A1', 'Dairy', 'Deira', 2, 5, null], ['Date(2026,11,8,11,0,0)', 'A2', 'Bakery', '', '3', '', 'AED 1,200.50'], ['nonsense', 'A3', 'x', 'y', 1, 1, 1], [null, null, null, null, null, null, null]];
  const r = toSales(rows, mapColumns(H));
  assert.equal(r.sales.length, 2); assert.equal(r.skipped, 1); assert.equal(r.timed, true);
  assert.equal(r.sales[0].revenue, 10);
  assert.equal(r.sales[1].revenue, 1200.5); assert.equal(r.sales[1].outlet, 'Not set');
});
const now = new Date(2026, 11, 8, 15, 30).getTime(), HOUR = 3600e3;
const S = (hAgo, revenue, order, category = 'Dairy', outlet = 'Deira', units = 1) => ({ t: now - hAgo * HOUR, revenue, units, order, category, outlet, product: category + ' item', staff: 'Asha' });
test('24 hour window compares with the 24 hours before', () => {
  const sales = [S(30, 100, 'p1'), S(26, 50, 'p2'), S(5, 80, 'c1'), S(5, 20, 'c1', 'Bakery'), S(1, 300, 'c2', 'Dairy', 'JLT', 3)].sort((a, b) => a.t - b.t);
  const range = windowRange('24h', now), x = summarise(sales, range);
  assert.equal(range.to - range.from, 24 * HOUR);
  assert.equal(x.kpis.revenue.value, 400); assert.equal(x.kpis.revenue.before, 150);
  assert.ok(Math.abs(x.kpis.revenue.change - (250 / 150)) < 1e-9);
  assert.equal(x.kpis.orders.value, 2);        // two lines share order c1
  assert.equal(x.kpis.largest.value, 300);
  assert.equal(x.kpis.aov.value, 200);
  assert.equal(x.kpis.units.value, 5);
  assert.equal(x.kpis.perOutlet.outlets, 2);
  assert.equal(x.series.revenue.length, 24);
  assert.equal(x.series.revenue.reduce((a, b) => a + b, 0), 400);
  assert.equal(x.series.orders.reduce((a, b) => a + b, 0), 2);
  assert.equal(x.series.before.reduce((a, b) => a + b, 0), 150);
  assert.deepEqual(x.categories.map(c => [c.key, c.value]), [['Dairy', 380], ['Bakery', 20]]);
  assert.equal(x.latest[0].order, 'c2');
});
test('filters, today and all-time', () => {
  const sales = [S(40, 10, 'a'), S(20, 20, 'b'), S(2, 30, 'c', 'Bakery', 'JLT')].sort((a, b) => a.t - b.t);
  assert.equal(summarise(sales, windowRange('24h', now), { category: new Set(['Bakery']) }).kpis.revenue.value, 30);
  const today = summarise(sales, windowRange('today', now));
  assert.equal(today.kpis.revenue.value, 30); assert.equal(today.kpis.revenue.before, 0); assert.equal(today.kpis.revenue.change, null);
  const all = summarise(sales, windowRange('all', now, sales));
  assert.equal(all.kpis.revenue.value, 60); assert.equal(all.kpis.revenue.change, null); assert.equal(all.series.before, null);
});
test('helpers', () => {
  assert.equal(ago(now - 90e3, now), '2 minutes ago');
  assert.equal(ago(now - 5e3, now), '5 seconds ago');
  assert.deepEqual(parseSheetLink('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=42'), { id: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', gid: '42' });
  assert.equal(parseSheetLink('https://example.com/x'), null);
  const g = topWithOther([{ key: 'a', value: 5, count: 1, units: 1 }, { key: 'b', value: 3, count: 1, units: 1 }, { key: 'c', value: 2, count: 1, units: 1 }, { key: 'd', value: 1, count: 1, units: 1 }], 3);
  assert.deepEqual(g.map(x => x.value), [5, 3, 3]);
});
test('demo data is steady and plausible', () => {
  const a = demoHistory(now), b = demoHistory(now);
  assert.equal(a.length, b.length); assert.ok(a.length > 3000);
  assert.ok(a.every(s => s.t <= now && s.revenue > 0));
  const x = summarise(a, windowRange('24h', now));
  assert.ok(x.kpis.orders.value > 50 && x.categories.length === 8 && x.outlets.length === 6);
  assert.ok(demoTick(now - 30e3, now, 5).every(s => s.t > now - 30e3 && s.t <= now));
});

test('product falls back as the category, and staff is kept', () => {
  const r = toSales([['Date(2026,11,8,10,0,0)', 'Milk', 'Asha', 12]], { time: 0, revenue: 3, units: -1, price: -1, order: -1, category: -1, product: 1, outlet: -1, staff: 2 });
  assert.equal(r.sales[0].category, 'Milk'); assert.equal(r.sales[0].product, 'Milk'); assert.equal(r.sales[0].staff, 'Asha');
});
test('movers, heatmap, target and insights', () => {
  const sales = [S(30, 100, 'p1', 'Dairy', 'Deira'), S(28, 100, 'p2', 'Bakery', 'JLT'), S(27, 60, 'p3', 'Dairy', 'Ajman'), S(5, 150, 'c1', 'Dairy', 'Deira'), S(3, 40, 'c2', 'Bakery', 'JLT')].sort((a, b) => a.t - b.t);
  const range = windowRange('24h', now), x = summarise(sales, range);
  const jlt = x.movers.outlet.find(m => m.key === 'JLT'), ajman = x.movers.outlet.find(m => m.key === 'Ajman');
  assert.ok(Math.abs(jlt.change + 0.6) < 1e-9); assert.equal(ajman.now, 0);
  assert.equal(x.products.length, 2); assert.equal(x.staff[0].key, 'Asha');
  const h = heatmap(sales, now);
  assert.equal(Math.round(h.total), 450); assert.equal(h.grid.length, 7); assert.equal(h.byHour.length, 24);
  const tp = targetProgress(1000, '7d', 3500, now, h.byHour);
  assert.equal(tp.goal, 7000); assert.equal(tp.share, 0.5); assert.equal(tp.projected, null);
  assert.equal(targetProgress(0, '24h', 5, now, h.byHour), null);
  const flat = new Array(24).fill(10), today = targetProgress(1000, 'today', 400, now, flat);
  assert.ok(Math.abs(today.projected - 400 / (15.5 / 24)) < 1e-6); // 15:30 on an even day
  const lines = insights(x, range, { money: v => 'AED ' + Math.round(v), label: 'the last 24 hours', stampHour: () => '10:00', target: tp }).map(i => i.text).join(' | ');
  assert.match(lines, /Revenue is AED 190, down 27% on the 24 hours before/);
  assert.match(lines, /No sales from Ajman/);
  assert.match(lines, /JLT is down 60%/);
  assert.match(lines, /Deira is up 50%/);
  assert.equal(insights(summarise([], range), range, { money: String, label: 'the last 24 hours', stampHour: String })[0].tone, 'info');
});
