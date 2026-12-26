const test = require('node:test'), assert = require('node:assert');
const S = require('../web/suggest.js');
const sales = { name: 'sales', cols: ['sale_id', 'customer_id', 'day', 'category', 'price', 'quantity', 'status', 'note'], types: ['INTEGER', 'INTEGER', 'TEXT', 'TEXT', 'REAL', 'INTEGER', 'TEXT', 'TEXT'],
  rows: [[1, 1, '2026-01-02', 'Shirt', 500, 1, 'paid', null], [1, 1, '2026-01-02', 'Shirt', 500, 1, 'paid', null], [2, 2, '2026-02-03', 'Saree', 2500, 2, 'cancelled', 'x'], [3, 1, '2026-02-05', 'Saree', 2400, 1, 'paid', 'y'], [4, 2, '2026-03-05', 'Shirt', 450, 3, 'paid', 'z']] };
const customers = { name: 'customers', cols: ['id', 'city'], types: ['INTEGER', 'TEXT'], rows: [[1, 'Mysuru'], [2, 'Hubli']] };
const T = [sales, customers], src = { id: 'a', text: 'Sales', from: [] };
const texts = (n, nodes) => S.ideas(n, nodes, T).map(i => i.text);

test('suggestions come from the real columns', () => {
  const got = texts(src, [src]);
  assert.deepEqual(got.slice(0, 3), ['Remove repeated sales', 'Leave out cancelled sales', 'Add customers details to sales, matched by customer id']);
  assert.ok(got.includes('Total price times quantity by category')); assert.ok(got.some(x => x.endsWith('by month')));
});
test('a step already drawn is not suggested again', () => assert.ok(!texts(src, [src, { id: 'b', text: 'Remove repeated sales', from: ['a'] }]).includes('Remove repeated sales')));
test('cleaning already done upstream is not suggested', () => {
  const clean = { id: 'b', text: 'Remove cancelled and repeated sales', from: ['a'] }, total = { id: 'c', text: 'Total price by city', from: ['b'] };
  assert.ok(!texts(clean, [src, clean]).some(x => /repeated|cancelled/.test(x)));
  assert.deepEqual(texts(total, [src, clean, total]), ['Sort from highest to lowest', 'Keep only the top 5']);
});
test('an empty box offers the tables', () => assert.deepEqual(texts({ id: 'x', text: '', from: [] }, []), ['sales', 'customers']));
test('impossible steps are explained', () => {
  for (const t of ['Send a WhatsApp to each customer', 'Email customers who left', 'Predict sales next month', 'Update every morning', 'Get reviews from Instagram', 'Read the PDF bills']) assert.equal(S.verdict({ id: 'b', text: t, from: ['a'] }, [src], T).ok, false, t);
});
test('ordinary steps are not flagged', () => {
  for (const t of ['Average sales for each day', 'Count orders by status', 'Customers with no email', 'Top 5 cities by total price', 'Keep customers who live in Mysuru', 'Total refunds by month']) assert.deepEqual(S.limits(t, T), [], t);
  assert.equal(S.verdict({ id: 'b', text: 'Total price by city', from: ['a'] }, [src], T).ok, true);
});
test('a step with no data says so', () => assert.match(S.verdict({ id: 'q', text: 'Total by city', from: [] }, [], T).text, /no data yet/));
test('facts are counted correctly', () => { const f = S.facts(sales).join(' '); assert.match(f, /^5 rows/); assert.match(f, /1 repeated row\./); assert.match(f, /1 of 5 marked "cancelled"/); assert.match(f, /2026-01-02 to 2026-03-05/); });
test('invented figures are caught', () => {
  const r = { n: 2, rows: [['Saree', 4900.5], ['Shirt', 1950]] };
  assert.ok(S.figuresHold('Sarees earn 4,900.5 and shirts 1,950', r)); assert.ok(!S.figuresHold('Sarees earn 60 percent more', r));
});
test('wrong boxes and arrows are pointed out', () => {
  const pets = { name: 'pets', cols: ['id', 'breed'], types: ['INTEGER', 'TEXT'], rows: [[1, 'Pug']] }, all = [...T, pets], find = nodes => S.check(nodes, all).map(p => [p.from ? p.from + '>' + p.id : p.id, p.level, p.text]);
  const clean = { id: 'b', text: 'Remove repeated sales', from: ['a'] }, cust = { id: 'c', text: 'Customers', from: [] }, pet = { id: 'p', text: 'Pets', from: [] };
  assert.deepEqual(find([src, clean]), []);
  assert.deepEqual(find([src, clean, cust, { id: 'd', text: 'Join them', from: ['b', 'c'] }]), []);
  const expect = (nodes, where, level, words) => assert.ok(find(nodes).some(([w, l, t]) => w === where && l === level && words.test(t)), JSON.stringify(find(nodes)));
  expect([src, clean, { id: 'x', text: '', from: ['b'] }], 'x', 'error', /empty/);
  expect([src, clean, { id: 'x', text: 'Total by city', from: [] }], 'x', 'error', /No data/);
  expect([{ ...src, from: ['b'] }, { ...clean, from: ['c'] }, cust], 'b>a', 'error', /nothing should flow/);
  expect([src, clean, pet, { id: 'd', text: 'Join them', from: ['b', 'p'] }], 'p>d', 'warn', /can't find anything that matches/);
  expect([src, clean, { id: 'd', text: 'Total price', from: ['b', 'a'] }], 'a>d', 'warn', /bring back rows/);
  expect([src, clean, { ...clean, id: 'z' }], 'z', 'warn', /repeats/);
  expect([src, clean, cust], 'c', 'warn', /Nothing uses/);
});
test('classes and class_id are matched', () => {
  assert.equal(S.joinKey({ name: 'payments', cols: ['class_id'] }, { name: 'classes', cols: ['id'] }), 'class_id');
});
