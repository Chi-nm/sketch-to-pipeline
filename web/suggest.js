/* The Adviser: instant suggestions with no AI. It looks at the real columns and
   values in the data, then says what each step could do and what is not possible. */
const Suggest = (() => {
  const LIMITS = [
    [/\b(send|notify|alert|remind)\b|^(e-?mail|message|text|whatsapp|call)\b/i, "I can't send messages. I can make the list of people to contact."],
    [/\b(predict|forecast|estimate next|next (week|month|quarter|year))\b/i, "I can't predict the future. I can show the trend so far."],
    [/\b(real[- ]?time|live (data|updates?|feed|dashboard)|automatically|schedule|every (minute|hour|morning|night))\b/i, "It runs when you press Build and run, not on a schedule."],
    [/\b(scrape|crawl)\b|\bfrom (google|instagram|facebook|the (internet|web))\b/i, "I can't fetch things from the internet. Save the data as a CSV and add it."],
    [/\b(photos?|images?|pictures?|pdfs?|audio|videos?|scans?)\b/i, "I can only read tables, not pictures, PDFs or sound."],
    [/^(pay|refund|charge|transfer|buy|reorder)\b/i, "I can't move money or place orders. I can list what needs doing."],
    [/^(delete|update|change|edit)\b.*\b(database|original|file)\b/i, "Your original data never changes. I can leave rows out of the result."],
  ];
  const MONEY = /amount|price|total|revenue|sales|cost|fee|paid|value|spend/;
  const QTY = /^(qty|quantity|cups|units|count|pieces|items_sold)$/;
  const plain = s => s.replaceAll('_', ' ');
  const one = s => s.replace(/ies$/, 'y').replace(/(ss|x|ch|sh)es$/, '$1').replace(/([^s])s$/, '$1');
  const cache = new WeakMap();

  function profile(t) {
    if (cache.has(t)) return cache.get(t);
    const p = { rows: t.rows.length, nulls: [], cats: [], nums: [], dates: [], bad: null, dups: 0 };
    p.dups = t.rows.length - new Set(t.rows.map(r => JSON.stringify(r))).size;
    t.cols.forEach((c, i) => {
      const v = t.rows.map(r => r[i]).filter(x => x != null), n = t.rows.length - v.length;
      if (n && v.length) p.nulls.push({ col: c, n });
      if (!v.length) return;
      const id = /(^|_)(id|phone|mobile|pin|pincode|zip|code|no|number)$/.test(c), uniq = new Set(v);
      if (t.types[i] === 'TEXT') {
        if (v.filter(x => /^\d{4}-\d{2}(-\d{2})?/.test(x)).length >= v.length * .8) { p.dates.push({ col: c, months: new Set(v.map(x => String(x).slice(0, 7))).size, days: uniq.size }); return; }
        if (!id && uniq.size > 1 && uniq.size <= 30 && (uniq.size <= v.length * .6)) p.cats.push(c);
        const bad = [...uniq].find(x => /^(cancell?ed|refunded|returned|failed|void)$/i.test(x));
        if (bad && !p.bad) p.bad = { col: c, value: bad };
      } else if (!id && uniq.size > 1) p.nums.push(c);
    });
    if (p.bad) p.cats = p.cats.filter(c => c !== p.bad.col).concat(p.bad.col);
    p.nums.sort((a, b) => MONEY.test(b) - MONEY.test(a));
    cache.set(t, p); return p;
  }
  const mentions = (text, t) => { const x = ' ' + text.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ', n = plain(t.name); return x.includes(` ${n} `) || x.includes(` ${one(n)} `); };
  function joinKey(a, b) {
    const same = a.cols.find(c => b.cols.includes(c) && /(^|_)(id|code|day|date|sku)$/.test(c) && c !== 'id');
    if (same) return same;
    const fk = (x, y) => y.cols.includes('id') && x.cols.find(c => c === one(y.name) + '_id');
    return fk(a, b) || fk(b, a) || null;
  }
  /* This box and every box that feeds it. */
  function lineage(node, nodes) { const seen = new Set(), go = n => { if (!n || seen.has(n)) return; seen.add(n); n.from.forEach(f => go(nodes.find(m => m.id === f))); }; go(node); return [...seen]; }
  const upstream = (node, nodes, tables) => [...new Set(lineage(node, nodes).filter(n => !n.from.length).flatMap(n => tables.filter(t => mentions(n.text, t))))];
  function limits(text, tables = []) {
    const words = new Set(tables.flatMap(t => t.cols.flatMap(c => [c, ...c.split('_')])));
    return LIMITS.flatMap(([re, say]) => { const m = text.trim().match(re); return m && !words.has(m[0].toLowerCase()) ? [say] : []; });
  }
  /* Is this box possible? Returns {ok, text}. */
  function verdict(node, nodes, tables) {
    if (!node.text.trim()) return { ok: null, text: 'Say what this step does, or tap a suggestion under the drawing.' };
    const bad = limits(node.text, tables); if (bad.length) return { ok: false, text: bad.join(' ') };
    const up = upstream(node, nodes, tables);
    if (!up.length) return { ok: false, text: tables.length ? `This step has no data yet. Connect it to a box named after a table: ${tables.map(t => plain(t.name)).join(', ')}.` : 'There is no data yet. Add some at the top.' };
    return { ok: true, text: `Looks possible. It can use ${up.map(t => plain(t.name)).join(' and ')}.` };
  }
  /* What is wrong with the drawing? Each problem names one box, or one arrow. */
  function check(nodes, tables) {
    const out = [], by = id => nodes.find(n => n.id === id), norm = s => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const box = (n, level, text) => out.push({ id: n.id, level, text }), arrow = (from, n, level, text) => out.push({ id: n.id, from, level, text });
    const tableOf = n => tables.find(t => norm(n.text) === plain(t.name)), name = n => `"${n.text.trim() || 'the empty box'}"`;
    const reaches = (a, b, skip) => by(b).from.some(f => !(b === skip?.to && f === skip.from) && (f === a || reaches(a, f, skip)));
    const words = (t, i) => new Set(t.rows.slice(0, 500).map(r => r[i]).filter(v => typeof v === 'string').map(norm));
    const sameWords = (a, b) => a.cols.some((_, i) => { const x = words(a, i); return x.size && b.cols.some((_, j) => [...words(b, j)].some(v => x.has(v))); });
    const share = (a, b) => a === b || a.cols.some(c => c !== 'id' && b.cols.includes(c)) || joinKey(a, b) || sameWords(a, b);
    nodes.forEach((n, i) => {
      const t = tableOf(n), up = f => upstream(by(f), nodes, tables);
      if (!n.text.trim()) box(n, 'error', 'This box is empty. Say what it does, or remove it.');
      else {
        const bad = limits(n.text, tables); if (bad.length) box(n, 'warn', bad.join(' '));
        if (!n.from.length && !upstream(n, nodes, tables).length) box(n, 'error', tables.length ? 'No data reaches this box. Draw an arrow into it from a step that has data.' : 'There is no data yet. Add some at the top.');
        if (t && !n.from.length && nodes.length > 1 && !nodes.some(m => m.from.includes(n.id))) box(n, 'warn', 'Nothing uses this list yet. Connect it to a step, or remove it.');
        if (nodes.slice(0, i).some(m => norm(m.text) === norm(n.text) && [...m.from].sort().join() === [...n.from].sort().join())) box(n, 'warn', 'This repeats another box. You can remove one.');
      }
      n.from.forEach((f, k) => {
        if (t) return arrow(f, n, 'error', `${name(n)} is one of your lists, so nothing should flow into it. Turn the arrow around, or remove it.`);
        if (reaches(f, n.id, { from: f, to: n.id })) return arrow(f, n, 'warn', `${name(by(f))} already reaches this step through another box, so this arrow may bring back rows you cleaned out.`);
        const mine = up(f), before = n.from.slice(0, k).flatMap(up);
        if (mine.length && before.length && !mine.some(a => before.some(b => share(a, b)))) arrow(f, n, 'warn', `I can't find anything that matches "${plain(mine[0].name)}" to "${plain(before[0].name)}", so this join may fail.`);
      });
    });
    return out;
  }
  /* What could this box do, or what could come after it? */
  function ideas(node, nodes, tables) {
    const used = new Set(nodes.map(n => n.text.trim().toLowerCase())), out = [], add = (text, needs) => { if (!used.has(text.toLowerCase()) && !out.some(o => o.text === text)) out.push({ text, needs }); };
    const names = () => tables.forEach(t => add(plain(t.name)));
    if (!node) { names(); return out.slice(0, 6); }
    const up = upstream(node, nodes, tables);
    if (!up.length) { if (!node.text.trim()) names(); return out.slice(0, 6); }
    const past = lineage(node, nodes).map(n => n.text).join(' ').toLowerCase();
    if (/^(total|average|number of|count|top|how many)\b/i.test(node.text.trim())) { add('Sort from highest to lowest'); add('Keep only the top 5'); return out; }
    for (const t of up) {
      const p = profile(t);
      if (p.dups && !/repeat|duplicate/.test(past)) add(`Remove repeated ${plain(t.name)}`);
      if (p.bad && !past.includes(p.bad.value.toLowerCase())) add(`Leave out ${p.bad.value.toLowerCase()} ${plain(t.name)}`);
    }
    for (const t of up) for (const o of tables) if (!up.includes(o)) { const k = joinKey(t, o); if (k) add(`Add ${plain(o.name)} details to ${plain(t.name)}, matched by ${plain(k)}`, o); }
    const t = up.slice().sort((a, b) => b.rows.length - a.rows.length)[0], p = profile(t);
    const cats = p.cats.filter(c => c !== p.bad?.col), other = up.filter(o => o !== t).flatMap(o => profile(o).cats), cat = cats[0] || other[0];
    const q = p.nums.find(c => QTY.test(c)), m = p.nums.find(c => MONEY.test(c)), unit = m && q && /price|rate|cost/.test(m);
    const num = unit ? `${plain(m)} times ${plain(q)}` : p.nums[0] && plain(p.nums[0]);
    if (num && cat) add(`Total ${num} by ${plain(cat)}`);
    const d = p.dates[0];
    if (d) add(`${num ? 'Total ' + num : 'Number of ' + plain(t.name)} by ${d.months > 1 ? 'month' : 'day'}`);
    if (cat) add(`Number of ${plain(t.name)} for each ${plain(cat)}`);
    if (p.nulls[0]) add(`Leave out ${plain(t.name)} with no ${plain(p.nulls[0].col)}`);
    return out.slice(0, 6);
  }
  /* Plain facts about a table, worked out by code. */
  function facts(t) {
    const p = profile(t), n = plain(t.name), out = [`${p.rows.toLocaleString()} rows in ${n}.`];
    out.push(p.dups ? `${p.dups} repeated ${p.dups === 1 ? 'row' : 'rows'}. Remove them or totals will be too high.` : 'No repeated rows.');
    if (p.bad) { const i = t.cols.indexOf(p.bad.col), k = t.rows.filter(r => r[i] === p.bad.value).length; out.push(`${k} of ${p.rows} marked "${p.bad.value}". Leave them out of sales totals.`); }
    p.nulls.slice(0, 3).forEach(x => out.push(`${plain(x.col)} is missing in ${x.n} ${x.n === 1 ? 'row' : 'rows'}.`));
    if (p.dates[0]) { const i = t.cols.indexOf(p.dates[0].col), v = t.rows.map(r => r[i]).filter(Boolean).sort(); out.push(`Covers ${v[0]} to ${v.at(-1)}.`); }
    return out;
  }
  /* The figure check: every number in a sentence must appear in the result it describes. */
  function figuresHold(sentence, res, extra = '') {
    const nums = s => (String(s).match(/\d[\d,]*(\.\d+)?/g) || []).map(x => x.replace(/,/g, ''));
    const known = [res.n, ...res.rows.flat().flatMap(v => typeof v === 'number' ? [Math.abs(v)] : nums(v ?? '').map(Number)), ...nums(extra).map(Number)];
    return nums(sentence).every(x => { const v = +x, d = (x.split('.')[1] || '').length; return v <= res.n && !d || known.some(k => Math.abs(k - v) <= .5 * 10 ** -d + 1e-9); });
  }
  return { profile, limits, verdict, check, ideas, facts, figuresHold, joinKey, mentions, plain };
})();
if (typeof module !== 'undefined') module.exports = Suggest;
