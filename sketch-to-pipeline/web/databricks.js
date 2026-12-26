/* Turns a built pipeline into a Databricks SQL notebook, as text. */
const Databricks = (() => {
  const TYPE = { TEXT: 'STRING', INTEGER: 'BIGINT', REAL: 'DOUBLE' }, BATCH = 1000, SPACE = 'sketch_to_pipeline';
  /* $ is escaped because notebooks read ${name} as a setting, even inside text. */
  const lit = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\$/g, '\\u0024').replace(/\r?\n|\r/g, '\\n') + "'";
  const line = s => String(s).replace(/\s+/g, ' ').trim();
  const md = (...l) => ['%md', ...l].map(x => '-- MAGIC ' + x).join('\n');
  /* bronze = as received, silver = cleaned and joined, gold = the answer */
  function names(steps) {
    const out = {}, used = new Set();
    for (const s of steps) {
      const layer = !s.from.length ? 'bronze' : steps.some(m => m.from.includes(s.id)) ? 'silver' : 'gold';
      const base = `${layer}_${line(s.text).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 45).replace(/_+$/, '') || 'step'}`;
      let n = base, i = 2; while (used.has(n)) n = `${base}_${i++}`; used.add(n); out[s.id] = n;
    }
    return out;
  }
  function notebook({ steps, code, tables, madeUp }) {
    const nm = names(steps), swap = q => q.replace(/\bstep_(\w+)\b/g, (m, id) => nm[id] || m).trim().replace(/;$/, '');
    const cells = [md('# Sketch to pipeline', 'Drawn in Sketch to pipeline, then exported to run on Databricks.', '', '**Bronze** tables hold the data as it arrived, **silver** tables are cleaned and joined, and **gold** tables hold the answer.', ...(madeUp ? ['', '_Some or all of this data is made up._'] : [])),
      `CREATE SCHEMA IF NOT EXISTS ${SPACE};\nUSE SCHEMA ${SPACE};`, md('## Load the data')];
    for (const t of tables) {
      cells.push(`CREATE OR REPLACE TABLE ${t.name} (${t.cols.map((c, i) => `${c} ${TYPE[t.types[i]]}`).join(', ')});`);
      for (let i = 0; i < t.rows.length; i += BATCH) cells.push(`INSERT INTO ${t.name} VALUES\n${t.rows.slice(i, i + BATCH).map(r => `(${r.map(lit).join(', ')})`).join(',\n')};`);
    }
    for (const s of steps) cells.push(md(`## ${line(s.text)}`), `CREATE OR REPLACE TABLE ${nm[s.id]} AS\n${swap(code[s.id])};`, `SELECT assert_true(count(*) > 0, '${nm[s.id]} has no rows') AS passed FROM ${nm[s.id]};`);
    for (const s of steps) if (nm[s.id].startsWith('gold_')) cells.push(md(`## Answer: ${line(s.text)}`), `SELECT * FROM ${nm[s.id]};`);
    return '-- Databricks notebook source\n' + cells.join('\n\n-- COMMAND ----------\n\n') + '\n';
  }
  /* A zip holding one uncompressed file. Databricks imports zips, and claude.ai pages can't save a .sql file. */
  function zip(name, text) {
    const enc = new TextEncoder(), file = enc.encode(name), data = enc.encode(text); let crc = -1;
    for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = crc >>> 1 ^ (crc & 1 ? 0xEDB88320 : 0); }
    const bytes = (...parts) => new Uint8Array(parts.flatMap(([n, size]) => Array.from({ length: size }, (_, i) => n >>> 8 * i & 255)));
    const about = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5C21, 2], [~crc >>> 0, 4], [data.length, 4], [data.length, 4], [file.length, 2], [0, 2]];
    const head = bytes([0x04034B50, 4], ...about), list = bytes([0x02014B50, 4], [20, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [0, 4]), at = head.length + file.length + data.length;
    const all = [head, file, data, list, file, bytes([0x06054B50, 4], [0, 2], [0, 2], [1, 2], [1, 2], [list.length + file.length, 4], [at, 4], [0, 2])], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let i = 0; for (const p of all) { out.set(p, i); i += p.length; } return out;
  }
  return { notebook, names, zip };
})();
if (typeof module !== 'undefined') module.exports = Databricks;
