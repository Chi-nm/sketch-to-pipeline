const test = require('node:test'), assert = require('node:assert');
const C = require('../web/charts.js');
const R = (cols, rows) => ({ cols, rows }), marks = svg => (svg.match(/class="mark"/g) || []).length;

test('each result only offers graphs that suit it', () => {
  assert.deepEqual(C.kinds(R(['item', 'earned'], [['Chai', 5], ['Coffee', 3]])), ['bars', 'columns', 'pie', 'table']);
  assert.deepEqual(C.kinds(R(['month', 'earned'], [['2026-01', 5], ['2026-02', 3], ['2026-03', 4]])), ['line', 'bars', 'columns', 'table']);
  assert.ok(!C.kinds(R(['item', 'avg_price'], [['Chai', 5], ['Coffee', 3]])).includes('pie'), 'averages are not parts of a whole');
  assert.ok(!C.kinds(R(['item', 'profit'], [['Chai', 5], ['Coffee', -3]])).includes('pie'));
  assert.ok(C.kinds(R(['item', 'price', 'sold'], [1, 2, 3, 4, 5].map(i => ['i' + i, i, i * 2]))).includes('dots'));
  assert.deepEqual(C.kinds(R(['name'], [['Asha'], ['Ravi']])), ['table']);
  assert.deepEqual(C.kinds(R(['total'], [[12]])), ['table']);
});
test('an id column names the rows and is never measured', () => {
  const d = C.read(R(['class_id', 'earned'], [[1, 1000], [2, 1400]])); assert.deepEqual(d.cats, ['1', '2']); assert.equal(d.m, 1);
});
test('a second label with few values becomes the colours', () => {
  const r = R(['item', 'weather', 'cups'], [['Chai', 'Dry', 11.7], ['Chai', 'Rainy', 22.2], ['Coffee', 'Dry', 9], ['Coffee', 'Rainy', 17]]), d = C.read(r);
  assert.deepEqual([d.cats, d.series, d.get('Chai', 'Rainy')], [['Chai', 'Coffee'], ['Dry', 'Rainy'], 22.2]);
});
test('dates are put in order and a missing value stays a gap', () => {
  const r = R(['month', 'earned'], [['2026-03', 4], ['2026-01', 5], ['2026-02', null], ['2026-04', 6]]); assert.deepEqual(C.read(r).cats, ['2026-01', '2026-02', '2026-03', '2026-04']); assert.equal(marks(C.draw(r, { kind: 'line' })), 3);
});
test('every graph draws clean numbers at any width', () => {
  const sets = [R(['item', 'n'], [['A', 5], ['B', -3], ['C', 0]]), R(['item', 'n'], [['A', 0], ['B', 0]]), R(['item', 'a', 'b'], [1, 2, 3, 4, 5].map(i => ['x' + i, 7, i * 1e5])), R(['day', 'n'], [['2026-01-01', 1], ['2026-01-02', 1], ['2026-01-03', 1]]), R(['item', 'n'], [['A', 5], ['B', 4]])];
  for (const r of sets) for (const kind of C.kinds(r).slice(0, -1)) for (const width of [260, 700]) { const s = C.draw(r, { kind, width, title: 'A long title to wrap over lines' }); assert.ok(!/NaN|undefined|Infinity/.test(s), kind); assert.ok(marks(s) > 0, kind); }
});
test('words from the data cannot become markup or formulas', () => {
  const r = R(['item', 'n'], [['<img src=x onerror=alert(1)>', 5], ['=HYPERLINK("x")', 3]]);
  for (const s of [C.draw(r, { kind: 'bars', title: '<b>' }), C.report([{ ...r, headline: '<script>', kind: 'bars' }], 'today')]) assert.ok(!/<img|<script|<b>/.test(s));
  assert.match(C.csv(r), /"'=HYPERLINK\(""x""\)",3/);
});
