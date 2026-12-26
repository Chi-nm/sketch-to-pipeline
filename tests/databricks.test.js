const test = require('node:test'), assert = require('node:assert');
const D = require('../web/databricks.js');
const steps = [{ id: 'a', text: 'Sales', from: [] }, { id: 'n1', text: 'Remove repeated sales', from: ['a'] }, { id: 'n10', text: 'Total by city', from: ['n1'] }];
const code = { a: 'SELECT * FROM sales', n1: 'SELECT DISTINCT * FROM step_a', n10: 'SELECT city, SUM(amount) AS total FROM step_n1 GROUP BY city' };
const tables = [{ name: 'sales', cols: ['city', 'amount'], types: ['TEXT', 'REAL'], rows: [["O'Hara\\n\n-- COMMAND ----------", 1.5], ['${secret}', null]] }];
const book = D.notebook({ steps, code, tables, madeUp: true });

test('it is a notebook Databricks can import', () => assert.ok(book.startsWith('-- Databricks notebook source\n')));
test('layers follow the drawing', () => assert.deepEqual(D.names(steps), { a: 'bronze_sales', n1: 'silver_remove_repeated_sales', n10: 'gold_total_by_city' }));
test('step names are replaced everywhere', () => { assert.ok(!/step_/.test(book)); assert.match(book, /FROM silver_remove_repeated_sales GROUP BY/); });
test('awkward text cannot break out of its cell', () => { assert.equal(book.split('\n').filter(l => l === '-- COMMAND ----------').length, book.split('\n\n-- COMMAND ----------\n\n').length - 1); assert.ok(!book.includes('${')); assert.ok(book.includes("O\\'Hara\\\\n\\n-- COMMAND")); });
test('made-up data is labelled', () => { assert.match(book, /made up/); assert.doesNotMatch(D.notebook({ steps, code, tables }), /made up/); });
test('the zip opens with the notebook inside', () => {
  const zlib = require('node:zlib'), z = Buffer.from(D.zip('book.sql', book)), size = Buffer.byteLength(book), start = 30 + 'book.sql'.length;
  assert.equal(z.readUInt32LE(0), 0x04034B50);
  assert.equal(z.subarray(start, start + size).toString(), book);
  assert.equal(z.readUInt32LE(14), zlib.crc32(book));
  assert.equal(z.readUInt32LE(z.length - 22), 0x06054B50);
  assert.equal(z.readUInt32LE(z.readUInt32LE(z.length - 6)), 0x02014B50);
});
