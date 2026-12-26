/* Two engines with the same functions. The page uses the Python server when it is
   there, and otherwise runs everything in the browser with SQLite and Claude. */
const fill = (t, v) => t.replace(/\$(\w+)/g, (m, k) => k in v ? v[k] : m);
const oneSelect = q => { q = String(q).trim().replace(/;\s*$/, ''); if (!/^(select|with)\b/i.test(q) || q.includes(';') || /\brecursive\b/i.test(q)) throw Error('only a single SELECT is allowed'); return q; };
const pause = ms => new Promise(r => setTimeout(r, ms));

function BrowserEngine(prompts) {
  const lib = new Promise((ok, no) => { const go = () => ok(initSqlJs()), el = document.getElementById('sqljs'); if (self.initSqlJs) go(); else { el.onload = go; el.onerror = () => no(Error('The database could not load. Reload the page.')); } });
  const asked = self.claude?.use ? Promise.resolve(self.claude.use('sample')).catch(() => null) : Promise.resolve(null);
  async function ai(name, v) { const s = await Promise.race([asked, pause(9000).then(() => null)]); if (!s) throw { code: 'not_granted' }; return s.json(fill(prompts[name], { rules: prompts.rules.sqlite, ...v })); }
  const cols = (db, t) => db.exec(`PRAGMA table_info(${t})`)[0]?.values.map(v => v[1]) || [];
  const cell = v => typeof v === 'string' ? v.slice(0, 60) : v;
  const given = ts => ts.map(t => `${t.name}(${t.cols.join(', ')}) sample rows: ${JSON.stringify(t.rows.slice(0, 3).map(r => r.map(cell)))}`).join('\n');
  const schema = (db, ts) => ts.map(t => `${t}(${cols(db, t).join(', ')}) sample rows: ${JSON.stringify((db.exec(`SELECT * FROM ${t} LIMIT 3`)[0]?.values || []).map(r => r.map(cell)))}`).join('\n');
  async function open(tables) {
    const db = new (await lib).Database(); db.run('BEGIN');
    for (const t of tables) { db.run(`CREATE TABLE ${t.name}(${t.cols.map((c, i) => c + ' ' + t.types[i]).join(', ')})`); const q = db.prepare(`INSERT INTO ${t.name} VALUES(${t.cols.map(() => '?').join(',')})`); for (const r of t.rows) q.run(r); q.free(); }
    db.run('COMMIT'); return db;
  }
  const emptyCols = ts => new Set(ts.flatMap(t => t.cols.filter((_, i) => t.rows.every(r => r[i] == null))));
  function step(db, id, sql, empty) {
    db.run(`DROP TABLE IF EXISTS step_${id}`); db.run(`CREATE TABLE step_${id} AS ${oneSelect(sql)}`);
    const n = db.exec(`SELECT COUNT(*) FROM step_${id}`)[0].values[0][0], c = cols(db, 'step_' + id); if (!n) throw Error('the step ran but returned no rows');
    for (const x of c) if (!empty.has(x) && !db.exec(`SELECT COUNT("${x.replaceAll('"', '""')}") FROM step_${id}`)[0].values[0][0]) throw Error(`the column ${x} came out completely empty`);
    return { n, cols: c, rows: db.exec(`SELECT * FROM step_${id} LIMIT 12`)[0].values };
  }
  function query(db, sql) { const r = db.exec(`SELECT * FROM (${oneSelect(sql)}) LIMIT 60`)[0]; if (!r) throw Error('the query returned no rows'); return { n: r.values.length, cols: r.columns, rows: r.values }; }
  async function answer(tables, qs) {
    const db = await open(tables), good = [];
    try {
      for (const q of qs) for (let sql = q.sql, k = 0; k < 2; k++) {
        try { good.push({ question: q.question, sql, ...query(db, sql) }); break; }
        catch (e) { if (k) break; const f = await ai('fix', { words: q.question, sql, error: e.message, schema: given(tables), later: '(none)' }).catch(() => null); if (typeof f?.sql !== 'string') break; sql = f.sql; }
      }
    } finally { db.close(); }
    if (!good.length) throw Error('None of the questions could be answered from this data.');
    const v = await ai('explain', { results: good.map(g => JSON.stringify({ question: g.question, columns: g.cols, rows: g.rows })).join('\n') });
    return good.map((g, i) => { const x = v?.insights?.[i] || {}, ok = typeof x.headline === 'string' && Suggest.figuresHold(x.headline + ' ' + (x.action || ''), g, g.question); return { ...g, checked: ok, headline: ok ? x.headline : g.question, action: ok ? String(x.action || '') : '' }; });
  }
  return {
    name: 'SQLite in this browser', writer: 'Claude', ai: !!self.claude?.use,
    /* Runs questions saved in the page, for when there is no AI. The figures in each headline are still checked. */
    async saved(tables, list) { const db = await open(tables); try { return list.map(q => { const g = { ...q, ...query(db, q.sql) }, ok = Suggest.figuresHold(q.headline + ' ' + q.action, g, q.question); return { ...g, checked: ok, headline: ok ? q.headline : q.question, action: ok ? q.action : '' }; }); } finally { db.close(); } },
    invent: words => ai('invent', { words }),
    plan: (words, tables) => tables ? ai('plan_mine', { words: words || '(nothing said)', schema: given(tables) }) : ai('plan_new', { words }),
    async build(steps, tables) { const v = await ai('write', { schema: given(tables), steps: JSON.stringify(steps.map(n => ({ id: n.id, table: 'step_' + n.id, reads: n.from.map(f => 'step_' + f), words: n.text }))) }); return v?.steps || []; },
    async *run(steps, code, tables, canFix, fixes) {
      const db = await open(tables), empty = emptyCols(tables);
      try {
        for (const s of steps) for (let sql = code[s.id], tries = 0; ; tries++) {
          yield { type: 'running', id: s.id };
          try { yield { type: 'done', id: s.id, ...step(db, s.id, sql, empty) }; break; }
          catch (e) {
            yield { type: 'failed', id: s.id, error: e.message };
            if (fixes?.[s.id] && !tries) { yield { type: 'fixing', id: s.id }; sql = fixes[s.id].sql; yield { type: 'fixed', id: s.id, sql, why: fixes[s.id].why }; continue; }
            if (!canFix) { yield { type: 'gave_up', id: s.id, reason: 'no_ai' }; return; }
            if (tries >= 2) { yield { type: 'gave_up', id: s.id, reason: 'tries' }; return; }
            yield { type: 'fixing', id: s.id };
            const f = await ai('fix', { words: s.text, sql, error: e.message, schema: schema(db, s.from.length ? s.from.map(x => 'step_' + x) : tables.map(t => t.name)), later: steps.filter(m => m.from.includes(s.id)).map(m => code[m.id]).join('\n---\n') || '(none)' });
            if (typeof f?.sql !== 'string') throw Error('The Fixer gave no code. Try again.');
            sql = f.sql; yield { type: 'fixed', id: s.id, sql, why: String(f.why || 'Wrote a repair') };
          }
        }
      } finally { db.close(); }
    },
    async insights(tables, business) { const v = await ai('questions', { business: business || '(nothing said)', schema: given(tables) }); return answer(tables, (v?.questions || []).filter(q => typeof q?.sql === 'string').slice(0, 4)); },
    async ask(tables, question) { const v = await ai('question', { question, schema: given(tables) }); if (!v?.can || typeof v.sql !== 'string') return { cannot: String(v?.why || 'This data cannot answer that.') }; return (await answer(tables, [{ question, sql: v.sql }]))[0]; },
    async port(steps, code) { const v = await ai('port', { queries: JSON.stringify(steps.map(s => ({ id: s.id, sql: code[s.id] }))) }); return Object.fromEntries((v?.queries || []).map(q => [q.id, q.sql])); },
    pitch: (business, steps, findings) => ai('pitch', { business: business || '(nothing said)', steps: steps.map(s => '- ' + s).join('\n'), findings: findings.map(s => '- ' + s).join('\n') || '(none yet)' }),
    readSqlite: async (bytes, fn) => { const db = new (await lib).Database(bytes); try { return fn(db); } finally { db.close(); } },
  };
}

function ServerEngine(cfg, browser) {
  const post = async (path, body) => { const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) { const d = (await r.json().catch(() => ({}))).detail; throw d?.code ? d : Error(typeof d === 'string' ? d : 'The server had a problem.'); } return r; };
  const json = (p, b) => post(p, b).then(r => r.json()), st = s => s.map(({ id, text, from }) => ({ id, text, from })), tb = t => t.map(({ name, cols, types, rows }) => ({ name, cols, types, rows }));
  return {
    name: 'DuckDB on the Python server', writer: cfg.model || 'The model', server: true, ai: !!cfg.model, saved: browser.saved,
    invent: words => json('invent', { words }),
    plan: (words, tables) => json('plan', { words, tables: tables && tb(tables) }),
    build: (steps, tables) => json('build', { steps: st(steps), tables: tb(tables) }).then(v => v.steps),
    async *run(steps, code, tables, canFix) {
      const rd = (await post('run', { steps: st(steps), code, tables: tb(tables), can_fix: canFix })).body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
      for (;;) { const { value, done } = await rd.read(); buf += value || ''; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) if (l) { const e = JSON.parse(l); if (e.type === 'error') throw e.code ? e : Error(e.message); yield e; } if (done) return; }
    },
    insights: (tables, business) => json('insights', { tables: tb(tables), business }).then(v => v.insights),
    ask: (tables, question) => json('ask', { tables: tb(tables), question }),
    port: (steps, code) => json('port', { code }).then(v => v.code),
    pitch: (business, steps, findings) => json('pitch', { business, steps, findings }),
    readSqlite: browser.readSqlite,
  };
}
