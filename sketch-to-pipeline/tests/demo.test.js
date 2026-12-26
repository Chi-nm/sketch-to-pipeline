const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const web = path.join(__dirname, '..', 'web'), S = require('../web/suggest.js'), initSqlJs = require('../web/vendor/sql-asm.js');
const { CAFE, CAFE_INSIGHTS, CAFE_REPAIR } = vm.runInNewContext(['data.js', 'demo.js'].map(f => fs.readFileSync(path.join(web, f), 'utf8')).join('\n') + '\n;({ CAFE, CAFE_INSIGHTS, CAFE_REPAIR })', { TextDecoder });
const cafe = async rename => { const db = new (await initSqlJs()).Database(); for (const t of CAFE) { db.run(`CREATE TABLE ${t.name}(${t.cols.map(c => c === 'item' && rename ? rename : c).join(', ')})`); for (const r of t.rows) db.run(`INSERT INTO ${t.name} VALUES(${[...t.cols].map(() => '?').join(',')})`, [...r]); } return db; };

test('every figure in the saved insights comes from the café data', async () => {
  const db = await cafe();
  for (const q of CAFE_INSIGHTS) { const r = db.exec(q.sql)[0]; assert.ok(S.figuresHold(`${q.headline} ${q.action}`, { n: r.values.length, rows: r.values }, q.question), q.headline); }
});
test('the saved repair gives the same rows after the column is renamed', async () => {
  const clean = "SELECT DISTINCT order_id, day, item, cups, price FROM step_a WHERE status <> 'cancelled'", a = await cafe(), b = await cafe('product');
  for (const db of [a, b]) db.run('CREATE TABLE step_a AS SELECT * FROM orders');
  assert.throws(() => b.exec(clean)); assert.deepEqual(b.exec(CAFE_REPAIR.c.sql)[0], a.exec(clean)[0]);
});
