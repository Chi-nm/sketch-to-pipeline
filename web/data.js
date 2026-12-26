/* Sample data, and reading people's own files into plain tables. */
const MAXR = 20000, MAXT = 12;
const CAFE = (() => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, orders = [], weather = []; let id = 1000;
  const items = ['Filter coffee', 'Masala chai', 'Cold coffee'];
  for (let d = 1; d <= 30; d++) {
    const day = '2026-06-' + String(d).padStart(2, '0'), rain = rnd() < .45 ? Math.round(rnd() * 60 + 3) : 0; weather.push([day, rain]);
    items.forEach((it, k) => { const n = 4 + Math.floor(rnd() * 4) + (rain ? [4, 5, -3][k] : [0, 0, 2][k]);
      for (let j = 0; j < Math.max(1, n); j++) { const off = j > 0 && rnd() < .08, o = [++id, day, it, 1 + Math.floor(rnd() * 3), [40, 30, 120][k], off ? 'cancelled' : 'paid']; orders.push(o); if (rnd() < .05) orders.push(o); } });
  }
  return [{ name: 'orders', cafe: true, cols: ['order_id', 'day', 'item', 'cups', 'price', 'status'], types: ['INTEGER', 'TEXT', 'TEXT', 'INTEGER', 'INTEGER', 'TEXT'], rows: orders }, { name: 'weather', cafe: true, cols: ['day', 'rain_mm'], types: ['TEXT', 'INTEGER'], rows: weather }];
})();
const RESERVED = new Set('add all alter always analyze and any array as asc asof attach at autoincrement before begin between both by call case cast check collate column commit conflict constraint create cross current current_date current_time current_timestamp database default deferrable delete desc describe detach distinct do drop each else end escape except exclude execute exists explain export extract fail false fetch filter first following for foreign from full function generated glob grant group having if ignore immediate import in index indexed initially inner insert install instead intersect into is isnull join key last lateral leading left like limit load local macro match materialized natural no not nothing notnull null of off offset on only or order others outer over overlaps partition pivot plan positional pragma preceding primary qualify query raise range recursive references regexp reindex release rename replace returning right rollback row rows sample savepoint select semi set show some summarize table temp temporary then ties to trailing transaction trigger true unbounded union unique unpivot update user using vacuum values variadic view virtual when where window with without'.split(' '));
const cleanName = (v, d) => { let x = String(v ?? '').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || d; if (/^\d/.test(x)) x = 'c_' + x; if (RESERVED.has(x) || /^(step|sqlite)_/.test(x)) x = 'my_' + x; return x; };
const freeName = (n, list) => { let x = n, i = 2; while (list.some(y => y.name === x)) x = n + '_' + i++; return x; };
function makeTable(name, heads, rows) {
  const cs = []; heads.forEach((c, i) => { const b = cleanName(c, 'column_' + (i + 1)); let x = b, k = 2; while (cs.includes(x)) x = b + '_' + k++; cs.push(x); });
  const cut = rows.length > MAXR;
  rows = rows.slice(0, MAXR).map(r => cs.map((_, i) => { const v = r[i]; return v == null || v === '' ? null : v instanceof Uint8Array ? '(binary)' : typeof v === 'boolean' ? +v : typeof v === 'object' ? JSON.stringify(v) : v; }));
  cs.forEach((_, i) => { if (rows.every(r => r[i] == null || /^-?(0|[1-9][\d,]*)(\.\d+)?$/.test(String(r[i]).trim()))) for (const r of rows) if (typeof r[i] === 'string' && /^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(r[i].trim())) r[i] = r[i].replaceAll(',', ''); });
  const types = cs.map((_, i) => { let any = false, int = true; for (const r of rows) { const v = r[i]; if (v == null) continue; any = true; if (typeof v === 'number') { if (!Number.isInteger(v)) int = false; } else if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v.trim())) { if (v.includes('.')) int = false; } else return 'TEXT'; } return !any ? 'TEXT' : int ? 'INTEGER' : 'REAL'; });
  for (const r of rows) types.forEach((ty, i) => { if (r[i] != null) r[i] = ty === 'TEXT' ? String(r[i]) : Number(r[i]); });
  return { name: cleanName(name, 'my_table'), cols: cs, types, rows, cut };
}
function parseCsv(x) {
  x = x.replace(/^\ufeff/, ''); const first = x.split(/\r?\n/, 1)[0], d = [',', ';', '\t', '|'].map(c => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const out = []; let row = [], f = '', q = false; const end = () => { row.push(f); f = ''; if (row.some(v => v !== '')) out.push(row); row = []; };
  for (let i = 0; i < x.length; i++) { const c = x[i]; if (q) { if (c === '"') { if (x[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"' && !f) q = true; else if (c === d) { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && x[i + 1] === '\n') i++; end(); if (out.length > MAXR + 1) return out; } else f += c; }
  end(); return out;
}
async function readFile(f, engine) {
  if (f.size > 25e6) throw Error('That file is over 25 MB, which is too big for this version.');
  const b = new Uint8Array(await f.arrayBuffer()), name = f.name.replace(/\.[^.]+$/, '');
  if (new TextDecoder().decode(b.slice(0, 15)) === 'SQLite format 3') return engine.readSqlite(b, db => (db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")[0]?.values || []).map(([n]) => { const x = db.exec(`SELECT * FROM "${n.replaceAll('"', '""')}" LIMIT ${MAXR + 1}`)[0]; return makeTable(n, x?.columns || [], x?.values || []); }));
  if (b.slice(0, 4000).includes(0)) throw Error('I can read CSV and SQLite files. For Excel, save the sheet as CSV first.');
  const x = parseCsv(new TextDecoder().decode(b)); return x.length ? [makeTable(name, x[0], x.slice(1))] : [];
}
