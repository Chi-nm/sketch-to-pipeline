/* The page: drawing, panels and views. All data work goes through the engine. */
{
const $ = i => document.getElementById(i), NS = 'http://www.w3.org/2000/svg', cv = $('cv');
const h = (t, p = {}, ...k) => { const e = document.createElement(t); for (const a in p) a in e ? e[a] = p[a] : e.setAttribute(a, p[a]); e.append(...k.filter(x => x != null)); return e; };
const s = (t, p = {}, ...k) => { const e = document.createElementNS(NS, t); for (const a in p) e.setAttribute(a, p[a]); e.append(...k); return e; };
const W = 142, H = 78, plain = Suggest.plain, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOOL_TIP = 'Draw a box to add a step. Draw a line between two boxes to connect them. Click anything to select or remove it.';

/* ---------- state ---------- */
const EX = [['a', 'Orders', []], ['b', 'Weather', []], ['c', 'Remove cancelled and repeated orders', ['a']], ['d', 'Add whether it rained that day', ['c', 'b']], ['e', 'Average cups per day of each drink, rainy against dry', ['d']]];
const SAVED = { a: ['Read every order as it is.', 'SELECT * FROM orders'], b: ['Read the rain for each day.', 'SELECT * FROM weather'],
  c: ['Drop cancelled orders and keep one copy of each repeated order.', "SELECT DISTINCT order_id, day, item, cups, price\nFROM step_a\nWHERE status <> 'cancelled'"],
  d: ["Match each order to that day's weather. Any rain at all counts as rainy.", "SELECT o.*, CASE WHEN w.rain_mm > 0 THEN 'Rainy' ELSE 'Dry' END AS weather\nFROM step_c o\nJOIN step_b w ON w.day = o.day"],
  e: ['Add up the cups, then divide by the number of days of each kind.', 'SELECT item, weather,\n  ROUND(SUM(cups) * 1.0 / COUNT(DISTINCT day), 1) AS cups_per_day\nFROM step_d\nGROUP BY item, weather\nORDER BY item, weather'] };
const ENOUGH = 12;
let E, nodes = [], tables = CAFE, openT = null, sel = null, tool = 'draw', hist = [], code = null, before = null, broken = null, busy = false, st = {}, res = {}, src = '', nid = 1, agents = {}, desc = '', cards = [], pitch = null, linking = null;
let filled = {}, arrowSel = null, ghost = null, issues = [], touring = false, hurry = false, held = false;
const by = id => nodes.find(n => n.id === id), copyEx = () => EX.map(([id, text, from]) => ({ id, text, from: [...from], x: 0, y: 0 }));
const store = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { try { localStorage.removeItem(k); } catch {} return false; } };
const snap = () => JSON.stringify(nodes), keep = (n = snap()) => { hist.push({ n, t: tables }); if (hist.length > 50) hist.shift(); };
const save = () => store('sketch1', snap()), saveData = () => store('sketch1-data', JSON.stringify(tables.map(x => x.cafe ? { cafe: x.name } : x)));
const hasCafe = () => CAFE.every(c => tables.includes(c));
const isEx = () => hasCafe() && nodes.length === 5 && EX.every(([id, t, f]) => { const n = by(id); return n && n.text === t && [...f].sort().join() === [...n.from].sort().join(); });
const withBreak = () => tables.map(t => broken?.t === t.name ? { ...t, cols: t.cols.map(c => c === broken.c ? broken.to : c) } : t);
const say = (id, t) => { $(id).textContent = t; $(id).hidden = !t; }, hint = t => $('hint').textContent = t, dsay = t => say('dmsg', t);
function reset() { filled = {}; code = before = broken = null; st = {}; res = {}; src = ''; agents = {}; $('brk').textContent = 'Break the data'; }
function changed() { reset(); if (arrowSel && !by(arrowSel.to)?.from.includes(arrowSel.from)) arrowSel = null; save(); draw(); panel(); }
const AI_OFF = () => E.server ? 'no AI model is set up on this server' : 'AI is off in this public demo';
const trouble = e => e?.code === 'rate_limited' ? 'The AI is busy or your limit is reached. Try again in a while.' : e?.code === 'not_granted' ? (E?.ai === false ? `This needs AI, and ${AI_OFF()}. Press Café example on the Draw page to see everything working.` : 'This needs the AI, which is not available here.') : 'That did not work. ' + (e?.message || 'Please try again.');
async function work(f, fail) { if (busy) return; busy = true; draw(); panel(); view(); try { await f(); } catch (e) { for (const k in agents) agents[k][1] = false; for (const k in st) if (st[k] === 'run') delete st[k]; fail(trouble(e)); } busy = false; draw(); panel(); view(); }

/* ---------- layout ---------- */
const width = () => cv.clientWidth || 900, height = () => parseFloat(cv.style.height) || 440;
function clamp() { const w = width(), ht = height(); for (const n of nodes) { n.x = Math.min(w - W / 2 - 6, Math.max(W / 2 + 6, n.x)); n.y = Math.min(ht - H / 2 - 6, Math.max(H / 2 + 22, n.y)); } }
function arrange(list = nodes) {
  const w = width(), deep = {}, depth = n => deep[n.id] ??= n.from.length ? 1 + Math.max(...n.from.map(f => depth(list.find(m => m.id === f)))) : 0, L = [];
  list.forEach(depth);
  for (const n of list) if (!n.from.length) { const to = list.filter(m => m.from.includes(n.id)).map(m => deep[m.id]); if (to.length) deep[n.id] = Math.min(...to) - 1; } /* sit just before the step that uses it */
  list.forEach(n => (L[deep[n.id]] ??= []).push(n));
  if (w >= 640 && L.length * (W + 24) <= w) { const ht = Math.max(400, Math.max(...L.map(l => l.length)) * 116 + 50); cv.style.height = ht + 'px'; L.forEach((l, i) => l.forEach((n, j) => { n.x = (i + .5) * w / L.length; n.y = (j + .5) * ht / l.length + 8; })); }
  else { const per = Math.max(1, Math.floor(w / (W + 12))); let y = 76; L.forEach(l => { for (let i = 0; i < l.length; i += per) { const r = l.slice(i, i + per); r.forEach((n, j) => { n.x = (j + .5) * w / r.length; n.y = y; }); y += 118; } }); cv.style.height = Math.max(400, y - 20) + 'px'; }
  return list;
}

/* ---------- drawing ---------- */
const boxPath = n => { const l = n.x - W / 2, t = n.y - H / 2, r = 14; return `M${l + r} ${t}h${W - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${H - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - W}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - H}a${r} ${r} 0 0 1 ${r} ${-r}z`; };
/* A pipe leaves the side of one box and enters the facing side of the next. */
/* If another box sits on the straight way, the pipe bows around it. */
function pipe(a, b) {
  const at = t => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t], hits = m => [.2, .3, .4, .5, .6, .7, .8].some(t => { const [x, y] = at(t); return Math.abs(x - m.x) < W / 2 && Math.abs(y - m.y) < H / 2; });
  if (nodes.some(m => m !== a && m !== b && hits(m))) {
    const flat = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y), end = flat ? cv.clientHeight : cv.clientWidth, half = (flat ? H : W) / 2 + 4, tries = [];
    for (const k of [70, 110, 150, 190, 230]) for (const side of [-1, 1]) {
      const p = flat ? [a.x, a.y + side * half] : [a.x + side * half, a.y], q = flat ? [b.x, b.y + side * half] : [b.x + side * half, b.y], c = flat ? [p[0], p[1] + side * k] : [p[0] + side * k, p[1]], d = flat ? [q[0], q[1] + side * k] : [q[0] + side * k, q[1]];
      const on = u => [0, 1].map(i => (1 - u) ** 3 * p[i] + 3 * (1 - u) ** 2 * u * c[i] + 3 * (1 - u) * u * u * d[i] + u ** 3 * q[i]), dots = Array.from({ length: 19 }, (_, i) => on((i + 1) / 20));
      const cost = dots.filter(([x, y]) => (flat ? y : x) < 6 || (flat ? y : x) > end - 6 || nodes.some(m => Math.abs(x - m.x) < W / 2 + 4 && Math.abs(y - m.y) < H / 2 + 4)).length;
      tries.push({ cost, p, q, mid: on(.5), d: `M${p.join(' ')}C${c.join(' ')} ${d.join(' ')} ${q.join(' ')}` });
    }
    return tries.reduce((x, y) => y.cost < x.cost ? y : x);
  }
  const dx = b.x - a.x, dy = b.y - a.y, w = W / 2 + 4, v = H / 2 + 4;
  if (Math.abs(dx) > W + 34) { const g = Math.sign(dx), p = [a.x + g * w, a.y], q = [b.x - g * w, b.y], m = (p[0] + q[0]) / 2; return { p, q, mid: [m, (p[1] + q[1]) / 2], d: `M${p.join(' ')}C${m} ${p[1]} ${m} ${q[1]} ${q.join(' ')}` }; }
  const g = Math.sign(dy) || 1, p = [a.x, a.y + g * v], q = [b.x, b.y - g * v], m = (p[1] + q[1]) / 2; return { p, q, mid: [(p[0] + q[0]) / 2, m], d: `M${p.join(' ')}C${p[0]} ${m} ${q[0]} ${m} ${q.join(' ')}` };
}
const problem = (id, from) => issues.find(p => p.id === id && p.from === from);
const cross = (x, y, what) => s('g', { class: 'x', 'data-x': '1', transform: `translate(${x} ${y})`, role: 'button', tabindex: 0, 'aria-label': what }, s('circle', { r: 22, class: 'hit' }), s('circle', { r: 13 }), s('path', { d: 'M-4.5 -4.5L4.5 4.5M4.5 -4.5L-4.5 4.5' }));
const bang = (x, y) => s('g', { class: 'bang', transform: `translate(${x} ${y})` }, s('circle', { r: 11 }), s('path', { d: 'M0 -5.5V1M0 5V5.2' }));
function wire(f, n) {
  const { d, mid } = pipe(by(f), n), lit = st[f] === 'done' && st[n.id], p = problem(n.id, f), on = arrowSel?.from === f && arrowSel.to === n.id, dur = lit ? 1.5 : 4.5;
  const g = s('g', { class: `e${lit ? ' lit' : ''}${p ? ' ' + p.level : ''}${on ? ' on' : ''}`, 'data-from': f, 'data-to': n.id, 'data-key': `${f}>${n.id}`, tabindex: 0, role: 'button', 'aria-label': `Arrow from ${by(f).text || 'empty box'} to ${n.text || 'empty box'}${p ? '. ' + p.text : ''}` }, s('path', { class: 'hit', d }), s('path', { class: 'glow', d }), s('path', { class: 'line', d, 'marker-end': `url(#${p ? 'aw' : on ? 'ao' : lit ? 'ac' : 'ah'})` }));
  if (!calm && !p) for (let i = 0; i < (lit ? 3 : 1); i++) g.append(s('circle', { class: 'bead', r: lit ? 3.5 : 2.5 }, s('animateMotion', { path: d, dur: dur + 's', begin: `-${i * dur / 3}s`, repeatCount: 'indefinite' })));
  if (on && (!busy || touring)) g.append(cross(...mid, 'Remove this arrow')); else if (p) g.append(bang(...mid));
  return g;
}
function draw() {
  const key = document.activeElement?.closest?.('[data-key]')?.dataset.key; issues = touring ? [] : Suggest.check(nodes, tables);
  $('es').replaceChildren(...nodes.flatMap(n => n.from.map(f => wire(f, n))));
  if (ghost && by(ghost.a) && by(ghost.b)) $('es').append(s('path', { class: 'ghost', d: pipe(by(ghost.a), by(ghost.b)).d, 'marker-end': 'url(#aw)' }));
  $('ns').replaceChildren(...nodes.map(n => {
    const p = problem(n.id), state = st[n.id] || '', r = res[n.id], end = state === 'done' && !nodes.some(m => m.from.includes(n.id)), l = n.x - W / 2, t = n.y - H / 2;
    const f = s('foreignObject', { x: l, y: t, width: W, height: H }); f.append(h('div', {}, n.text || (touring ? '' : 'Say what this does')));
    const note = state === 'done' && r ? r.n.toLocaleString() + (r.n === 1 ? ' row' : ' rows') : state === 'run' ? 'Running' : state === 'bad' ? 'Failed' : p ? (p.level === 'error' ? 'Fix this' : 'Check this') : '';
    const g = s('g', { class: `n ${state}${end ? ' end' : ''}${sel === n.id ? ' sel' : ''}${p && !state ? ' ' + p.level : ''}${linking && linking !== n.id && reaches(n.id, linking) ? ' no' : ''}`, 'data-key': n.id, tabindex: 0, role: 'button', 'aria-label': (n.text || 'Empty box') + (note ? ', ' + note : '') + (p ? '. ' + p.text : '') },
      s('path', { class: 'shell', d: boxPath(n) }), state === 'run' ? s('path', { class: 'chase', d: boxPath(n), pathLength: 100 }) : '', f, s('text', { x: l + 3, y: t - 9 }, note));
    if (state === 'done') { const e = s('path', { class: 'flash', d: boxPath(n) }); e.style.animationDelay = `-${Math.min(9, (performance.now() - (filled[n.id] ??= performance.now())) / 1000)}s`; g.append(e); }
    if (sel === n.id && !busy) g.append(cross(l + W, t, 'Remove this box')); else if (p && !state) g.append(bang(l + W - 2, t + 2));
    return g;
  }));
  if (key) document.querySelector(`#cv [data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  $('undo').disabled = busy || !hist.length; for (const i of ['add', 'clear', 'ex', 'run', 'tidy', 'planNew', 'planMine', 'again', 'watch', 'gdemo']) $(i).disabled = busy; document.querySelectorAll('#picks button').forEach(b => b.disabled = busy);
  $('del').disabled = busy || !(arrowSel || by(sel));
  if (!nodes.length) $('run').disabled = $('tidy').disabled = true; if (!tables.length) $('planMine').disabled = true;
  const allDone = code && nodes.length && nodes.every(n => st[n.id] === 'done'); $('brk').disabled = busy || !code || !(broken || allDone); $('dbx').disabled = busy || !allDone || !!broken; $('tourbar').hidden = !touring;
  $('issues').replaceChildren(...(issues.length && !busy ? [h('b', {}, issues.length === 1 ? '1 thing to look at' : `${issues.length} things to look at`), ...issues.slice(0, 4).map(p => h('button', { className: p.level, onclick: () => p.from ? pickArrow(p.from, p.id) : pick(p.id) }, p.from ? `Arrow into ${by(p.id).text || 'empty box'}` : by(p.id).text || 'Empty box'))] : []));
}
/* Removing works the same from the cross, the toolbar, the panel and the Delete key. */
function pickArrow(from, to) { arrowSel = { from, to }; sel = null; draw(); panel(); hint(problem(to, from)?.text || 'Arrow selected. Press Remove, or the Delete key, to take it out.'); }
function removeSelected() {
  if (busy) return; const n = by(sel);
  if (arrowSel) { const { from, to } = arrowSel; keep(); by(to).from = by(to).from.filter(f => f !== from); arrowSel = null; changed(); hint('Arrow removed. Undo brings it back.'); }
  else if (n) { keep(); nodes = nodes.filter(m => m !== n); for (const m of nodes) m.from = m.from.filter(f => f !== n.id); sel = null; changed(); hint('Box removed, with its arrows. Undo brings it back.'); }
}
function pick(id, focus) { sel = id; arrowSel = null; draw(); panel(); const p = id && !focus && !st[id] && problem(id); if (p) hint(p.text); else if (id && !focus && !st[id]) hint('Box selected. Press Remove, or the Delete key, to take it out.'); if (focus) $('words')?.focus({ preventScroll: true }); }
const hit = (x, y, p = 0) => nodes.findLast(n => Math.abs(x - n.x) <= W / 2 + p && Math.abs(y - n.y) <= H / 2 + p);
const reaches = (a, b) => a === b || by(b).from.some(f => reaches(a, f)); /* does a feed b? */
function addBox(x, y, text = '', from = []) { if (nodes.length >= 12) { hint('This version stops at 12 boxes.'); return null; } let id; do id = 'n' + nid++; while (by(id)); nodes.push({ id, text, from, x, y }); clamp(); return id; }
function newBox(x, y) { keep(); const id = addBox(x, y); if (!id) return hist.pop(); changed(); pick(id, true); hint($('ideas').childElementCount ? 'Tap a suggestion, or write what this step does in your own words below.' : 'Draw a line from another box to this one to see what it could do.'); }
function spot(near) { const w = width(), clear = (x, y) => !nodes.some(n => Math.abs(n.x - x) < W + 8 && Math.abs(n.y - y) < H + 26), opts = near ? [[near.x + W + 50, near.y], [near.x, near.y + 118], [near.x + W + 50, near.y + 118], [near.x + W + 50, near.y - 118]] : []; for (let y = 76; y < 1400; y += 118) for (let x = W / 2 + 12; x <= w - W / 2 - 6; x += W + 28) opts.push([x, y]); const p = opts.find(([x, y]) => x >= W / 2 + 6 && x <= w - W / 2 - 6 && y >= H / 2 + 22 && clear(x, y)) || [w / 2, height() / 2]; if (p[1] + H / 2 + 20 > height()) cv.style.height = p[1] + H / 2 + 24 + 'px'; return p; }
function link(a, b) {
  if (by(b).from.includes(a)) return pickArrow(a, b);
  if (reaches(b, a)) { ghost = { a, b }; draw(); hint('That arrow would make a loop, so the steps would never finish. I left it out.'); setTimeout(() => { ghost = null; draw(); }, 1800); return; }
  keep(); by(b).from.push(a); changed(); const p = problem(b, a); hint(p ? 'Added, but check it: ' + p.text : 'Connected.');
}
/* A tapped suggestion fills an empty box, or adds the next step after a full one. */
function useIdea(i) {
  keep(); let n = by(sel);
  if (!n || n.text.trim()) { const id = addBox(...spot(n), '', n ? [n.id] : []); if (!id) return hist.pop(); n = by(id); }
  n.text = i.text;
  if (i.needs) { let o = nodes.find(m => m !== n && !m.from.length && Suggest.mentions(m.text, i.needs)); if (!o) { const id = addBox(...spot(null), plain(i.needs.name)); o = id && by(id); } if (o && !n.from.includes(o.id) && !reaches(n.id, o.id)) n.from.push(o.id); }
  sel = n.id; changed(); hint('Added. Tap another suggestion to keep going, or press Build and run.');
}
let pts = null, grab = null;
const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, off = () => { pts = grab = linking = null; $('ink').removeAttribute('d'); };
cv.addEventListener('pointerdown', e => { if (busy || e.button) return; const p = at(e); cv.setPointerCapture(e.pointerId); pts = [p]; const n = hit(...p); if (tool === 'move' && n) grab = { n, dx: n.x - p[0], dy: n.y - p[1], was: snap() }; });
cv.addEventListener('pointermove', e => { if (!pts) return; const p = at(e); pts.push(p); if (grab) { grab.n.x = p[0] + grab.dx; grab.n.y = p[1] + grab.dy; clamp(); draw(); } else if (tool === 'draw') { $('ink').setAttribute('d', 'M' + pts.map(q => q.join(' ')).join('L')); const a = hit(...pts[0], 16); if (a && !linking && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 24) { linking = a.id; draw(); } } });
cv.addEventListener('pointercancel', () => { off(); draw(); });
cv.addEventListener('pointerup', e => {
  if (!pts) return; const q = pts, g = grab; off(); draw(); const a = q[0], b = q.at(-1); let len = 0; for (let i = 1; i < q.length; i++) len += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
  if (len < 10) { const el = document.elementFromPoint(e.clientX, e.clientY), w = el?.closest('.e'); if (el?.closest('[data-x]')) return removeSelected(); const n = hit(...a); return !n && w ? pickArrow(w.dataset.from, w.dataset.to) : pick(n?.id ?? null); } if (g) { keep(g.was); save(); draw(); return; } if (tool === 'move') return;
  const A = hit(...a, 16), B = hit(...b, 16); if (A && B && A !== B) return link(A.id, B.id);
  const xs = q.map(p => p[0]), ys = q.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), ht = Math.max(...ys) - Math.min(...ys);
  if (!A && w > 40 && ht > 28 && Math.hypot(a[0] - b[0], a[1] - b[1]) < len * .25) return newBox(Math.min(...xs) + w / 2, Math.min(...ys) + ht / 2);
  hint(A ? 'End the line on another box to connect them.' : "I couldn't read that. Draw a closed shape for a step, or a line from one box to another.");
});
const setTool = t => { tool = t; $('tDraw').setAttribute('aria-pressed', t === 'draw'); $('tMove').setAttribute('aria-pressed', t === 'move'); cv.classList.toggle('move', t === 'move'); };
cv.addEventListener('keydown', e => {
  const x = e.target.closest('[data-x]'), k = e.target.closest('[data-key]');
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (x) removeSelected(); else if (k?.dataset.from) pickArrow(k.dataset.from, k.dataset.to); else if (k) pick(k.dataset.key); }
});
addEventListener('keydown', e => { if ((e.key === 'Delete' || e.key === 'Backspace') && !$('v-draw').hidden && !document.querySelector('dialog[open]') && !e.target.closest('input, textarea, button, a, summary') && (arrowSel || by(sel))) { e.preventDefault(); removeSelected(); } });
$('del').onclick = removeSelected;
$('tDraw').onclick = () => setTool('draw'); $('tMove').onclick = () => setTool('move'); $('add').onclick = () => newBox(...spot(by(sel)));
$('tidy').onclick = () => { keep(); arrange(); save(); draw(); };
$('undo').onclick = () => { const p = hist.pop(); if (!p) return; nodes = JSON.parse(p.n); if (p.t !== tables) { tables = p.t; openT = null; cards = []; saveData(); dsay(''); } fit(); if (!by(sel)) sel = null; arrowSel = null; changed(); hint('Undone.'); };
$('clear').onclick = () => { if (!nodes.length) return; keep(); nodes = []; sel = null; changed(); hint('Draw a rough rectangle, or tap a table below to start. Undo brings the old drawing back.'); };
$('ex').onclick = () => { keep(); useCafe(); nodes = arrange(copyEx()); sel = 'e'; changed(); hint('Press Build and run to see it work.'); };
const fit = () => { const need = Math.max(400, ...nodes.map(n => n.y + H / 2 + 24)); if (need > height()) cv.style.height = need + 'px'; };

/* ---------- agents and step panels ---------- */
const AG = [['Reader', 'Works out the order'], ['Writer', 'Turns words into SQL'], ['Tester', 'Runs and checks each step'], ['Fixer', 'Repairs what fails']];
const ICON = { Reader: 'M5 6h6M5 12h14M5 18h9M15 3l4 3-4 3', Writer: 'M4 20l1-5L16 4l4 4L9 19z M13 7l4 4', Tester: 'M4 12l5 5L20 6', Fixer: 'M20 7a5 5 0 0 1-7 6l-6 7-3-3 7-6a5 5 0 0 1 6-7l-3 3 3 3z' };
const face = n => s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICON[n] }));
const strip = () => { const A = $('agents'); if (!A.childElementCount) A.append(...AG.map(([n]) => h('div', {}, face(n), h('p', { style: 'margin:0' }, h('b', {}, n), h('span'))))); AG.forEach(([n, d], i) => { const e = A.children[i]; e.className = agents[n]?.[1] ? 'on' : ''; e.querySelector('span').textContent = agents[n]?.[0] || d; }); };
const tell = (n, t, on) => { for (const k in agents) agents[k][1] = false; agents[n] = [t, on]; strip(); };
const fmt = v => v == null ? 'empty' : typeof v === 'number' ? (Math.round(v * 100) / 100).toLocaleString() : String(v);
const cellText = v => v == null ? 'empty' : String(typeof v === 'number' ? Math.round(v * 100) / 100 : v).slice(0, 80);
function show(r) {
  const t = r.cols.findIndex((_, i) => typeof r.rows[0]?.[i] === 'string'), num = r.cols.findLastIndex((_, i) => r.rows.length && r.rows.every(x => typeof x[i] === 'number'));
  if (r.n <= ENOUGH && t >= 0 && num >= 0) { const mx = Math.max(...r.rows.map(x => Math.abs(x[num])), 1e-9); return [h('p', {}, plain(r.cols[num])), ...r.rows.map((x, k) => h('div', { className: 'bar' }, h('span', {}, x.filter((v, i) => i !== num && typeof v === 'string').join(', ')), h('i', { className: Math.abs(x[num]) === mx ? 'top' : '', style: `width:${Math.abs(x[num]) / mx * 100}%;animation-delay:${k * 70}ms` }), h('b', {}, fmt(x[num]))))]; }
  return [h('div', { className: 'scroll', tabIndex: 0 }, h('table', {}, h('thead', {}, h('tr', {}, ...r.cols.map(x => h('th', {}, x)))), h('tbody', {}, ...r.rows.slice(0, 8).map(x => h('tr', {}, ...x.map(v => h('td', {}, cellText(v)))))))), h('p', { style: 'margin-top:8px' }, r.n > 8 ? `First 8 of ${r.n.toLocaleString()} rows` : `${r.n} ${r.n === 1 ? 'row' : 'rows'}`)];
}
function ideas() { const n = by(sel), list = busy ? [] : Suggest.ideas(n, nodes, tables); $('ideas').replaceChildren(...(list.length ? [h('b', {}, !n ? 'Start with:' : n.text.trim() ? 'Next you could:' : 'This step could:')] : []), ...list.map(i => h('button', { onclick: () => useIdea(i) }, i.text))); }
const verdict = n => { const p = Suggest.check(nodes, tables).find(p => p.id === n.id), v = p ? { ok: false, text: p.text } : Suggest.verdict(n, nodes, tables), e = $('verdict'); if (e) { e.textContent = v.text; e.className = 'verdict' + (v.ok === false ? ' no' : ''); } };
let typing = false;
function panel() {
  strip(); data(); ideas(); const n = by(sel), P = $('edit');
  if (arrowSel) { const a = by(arrowSel.from), b = by(arrowSel.to), p = problem(arrowSel.to, arrowSel.from); P.replaceChildren(h('h2', {}, 'This arrow'), h('p', {}, `Sends the result of "${a.text || 'the empty box'}" into "${b.text || 'the empty box'}".`), p ? h('p', { className: 'verdict no' }, p.text) : '', h('div', { className: 'row' }, h('button', { disabled: busy, onclick: removeSelected }, 'Remove arrow'), h('button', { disabled: busy || reaches(b.id, a.id), onclick() { const { from, to } = arrowSel; keep(); by(to).from = by(to).from.filter(f => f !== from); if (reaches(from, to)) { nodes = JSON.parse(hist.pop().n); draw(); return hint('Turning it around would make a loop.'); } by(from).from.push(to); arrowSel = { from: to, to: from }; changed(); const q = problem(from, to); hint(q ? 'Turned around, but check it: ' + q.text : 'Turned around.'); } }, 'Turn it around'))); return results(); }
  if (!n) P.replaceChildren(h('h2', {}, 'Pick a box'), h('p', {}, 'Click a box to change its words or see its result. Click an arrow to remove it or turn it around.'));
  else {
    const ta = h('textarea', { id: 'words', value: n.text, maxLength: 240, placeholder: 'For example: keep only orders above 100 rupees', disabled: busy });
    ta.onfocus = () => typing = false; ta.oninput = () => { if (!typing) { keep(); typing = true; } n.text = ta.value; reset(); save(); draw(); ideas(); verdict(n); strip(); results(); };
    const others = nodes.filter(m => m !== n && (n.from.includes(m.id) || !reaches(n.id, m.id)));
    P.replaceChildren(h('h2', {}, 'This step'), h('label', { htmlFor: 'words' }, 'What should it do?'), ta, h('p', { id: 'verdict', role: 'status' }), others.length ? h('div', { className: 'from', role: 'group', 'aria-label': 'Takes data from' }, h('h3', {}, 'Takes data from'), ...others.map(m => { const c = h('input', { type: 'checkbox', id: 'f-' + m.id, checked: n.from.includes(m.id), disabled: busy }); c.onchange = () => { if (c.checked) link(m.id, n.id); else { keep(); n.from = n.from.filter(f => f !== m.id); changed(); } }; return h('label', { htmlFor: 'f-' + m.id }, c, m.text || 'Empty box'); })) : null,
      h('div', { className: 'row', style: 'margin-top:12px' }, h('button', { disabled: busy, onclick: removeSelected }, 'Remove box'))); verdict(n);
  }
  results();
}
const copyBtn = (label, text) => { const b = h('button', { async onclick() { try { await navigator.clipboard.writeText(text()); b.textContent = 'Copied'; } catch { b.textContent = 'Copy was blocked'; } } }, label); return b; };
function results() {
  const O = $('out'), id = sel, c = id && code?.[id], r = id && res[id];
  if (!code) return O.replaceChildren(h('h2', {}, 'Your answer appears here'), h('p', {}, nodes.length ? 'Press Build and run. Each box fills up as its step finishes, and its result shows here.' : 'Describe your business at the top, draw your first box, or load the café example.'));
  const kids = c ? [h('h2', {}, 'Result'), ...(r?.err ? [h('p', {}, 'The database said: ' + r.err)] : r ? show(r) : [h('p', {}, 'This step has not run yet.')]), h('h3', {}, c.fixed ? 'What the Fixer changed' : 'How it understood your words'), h('p', {}, c.note), h('details', {}, h('summary', {}, 'See the code'), h('pre', {}, c.sql))] : [h('h2', {}, 'Built'), h('p', {}, 'Tap a box to see its result.')];
  O.replaceChildren(...kids, h('p', { style: 'margin-top:12px' }, src), h('div', { className: 'row' }, copyBtn('Copy all the code', () => order().map(n => `-- ${n.text.replace(/\s+/g, ' ')}\nCREATE TABLE step_${n.id} AS\n${code[n.id].sql};`).join('\n\n')), c && r?.rows && r.n <= r.rows.length ? h('button', { onclick() { const x = tag({ question: by(id).text, headline: by(id).text, action: '', checked: true, sql: c.sql, cols: r.cols, rows: r.rows, n: r.n }), had = saved.some(y => same(x, y)); this.textContent = had || (saved.length < 50 && keepSaved([x, ...saved])) ? 'Saved in Insights' : 'Could not save'; } }, 'Save to Insights') : '', h('button', { onclick: () => location.hash = 'insights' }, 'Find insights')));
}

/* ---------- data ---------- */
function bring(list, made) {
  const got = list.filter(x => x.rows.length && x.cols.length); if (!got.length) throw Error('I found no rows in that.');
  const fresh = isEx() || !nodes.length, base = fresh ? tables.filter(x => !x.cafe) : [...tables], add = [];
  for (const x of got) { if (base.length >= MAXT) break; x.name = freeName(x.name, base); base.push(x); add.push(x); }
  if (!add.length) throw Error(`This version holds ${MAXT} tables. Remove one first.`);
  keep(); if (made) add.forEach(x => x.made = true); tables = base; cards = [];
  if (fresh) { nodes = arrange(add.slice(0, 4).map(x => ({ id: 'n' + nid++, text: plain(x.name), from: [], x: 0, y: 0 }))); sel = nodes[0].id; }
  openT = add[0].name; const kept = saveData(), cut = add.filter(x => x.cut).map(x => x.name).join(', '), lost = got.length - add.length; changed();
  dsay(`Added ${add.map(x => x.name).join(', ')}.${cut ? ` Only the first ${MAXR.toLocaleString()} rows of ${cut} are used.` : ''}${lost ? ` ${lost} more did not fit.` : ''}${kept ? '' : ' It is too big to remember, so add it again after a reload.'}`);
  hint(fresh ? 'Your tables are on the drawing. Tap a suggestion to add the next step, or press "Draw it with my data" at the top.' : 'Tap a table name above to put it on the drawing.');
}
const takeFile = f => f && work(async () => { dsay('Reading ' + f.name); bring(await readFile(f, E)); }, dsay);
const toTables = v => (v?.tables || []).filter(x => Array.isArray(x?.columns) && Array.isArray(x.rows)).map(x => makeTable(x.name, x.columns, x.rows.filter(Array.isArray)));
const invent = () => { if (!desc.trim()) return dsay('Describe your database first.'); work(async () => { dsay('Making your tables. This can take a little while.'); bring(toTables(await E.invent(desc)), true); desc = ''; }, dsay); };
function data() {
  const flip = k => () => { openT = openT === k ? null : k; data(); }, x = tables.find(y => y.name === openT), was = document.activeElement?.id, O = $('dopen');
  $('chips').replaceChildren(h('h3', {}, 'Data'), ...tables.map(y => h('button', { id: 't-' + y.name, 'aria-expanded': openT === y.name, onclick: flip(y.name) }, y.name)), h('button', { id: 'dadd', 'aria-expanded': openT === '+', onclick: flip('+') }, 'Add your own'));
  O.className = openT === '+' || x ? 'open' : '';
  if (openT === '+') {
    const ta = h('textarea', { id: 'desc', value: desc, maxLength: 6000, disabled: busy, placeholder: 'For example: a gym with members, classes and bookings. Or paste your CREATE TABLE code.' }); ta.oninput = () => desc = ta.value;
    O.replaceChildren(h('div', { className: 'two' }, h('div', {}, h('label', { htmlFor: 'file' }, 'Use a file you have'), h('input', { type: 'file', id: 'file', accept: '.csv,.tsv,.txt,.db,.sqlite,.sqlite3', disabled: busy, onchange() { takeFile(this.files[0]); } }), h('p', {}, "CSV or SQLite. The AI is sent the column names and a few sample rows when you build. Don't add private or company data.")), h('div', {}, h('label', { htmlFor: 'desc' }, 'Or describe a database'), ta, h('p', { style: 'margin-top:6px' }, 'The AI makes the tables and fills them with made-up rows.'), h('button', { id: 'mk', disabled: busy, onclick: invent }, 'Create it'))));
  } else if (x) O.replaceChildren(h('p', {}, `${x.rows.length.toLocaleString()} rows${x.cafe || x.made ? ', all made up' : ''}${x.rows.length > 5 ? '. The first 5:' : ':'}`), h('div', { className: 'scroll', tabIndex: 0 }, h('table', {}, h('thead', {}, h('tr', {}, ...x.cols.map((c, i) => h('th', {}, c, h('br'), h('span', {}, { TEXT: 'text', INTEGER: 'whole number', REAL: 'number' }[x.types[i]]))))), h('tbody', {}, ...x.rows.slice(0, 5).map(r => h('tr', {}, ...r.map(v => h('td', {}, cellText(v)))))))),
    h('div', { className: 'row', style: 'margin-top:12px' }, h('button', { disabled: busy, onclick() { keep(); const id = addBox(...spot(null), plain(x.name)); if (!id) return hist.pop(); sel = id; changed(); hint('Added to the drawing.'); } }, 'Put on the drawing'), h('button', { disabled: busy, onclick() { keep(); tables = tables.filter(y => y !== x); openT = null; cards = []; saveData(); changed(); dsay(`Removed ${x.name}. Undo brings it back.`); } }, 'Remove')));
  else O.replaceChildren();
  if (was && document.activeElement?.id !== was) $(was)?.focus({ preventScroll: true });
}

/* ---------- describe a business, get a drawing ---------- */
function toSteps(v) {
  const raw = (v?.steps || []).filter(x => x && typeof x.text === 'string' && x.text.trim()).slice(0, 12), ids = new Map(raw.map((x, i) => [String(x.id), 'p' + (i + 1)])), out = [];
  raw.forEach((x, i) => out.push({ id: 'p' + (i + 1), text: x.text.trim().slice(0, 240), from: [], x: 0, y: 0, want: (Array.isArray(x.from) ? x.from : []).map(f => ids.get(String(f))).filter(Boolean) }));
  const feeds = (a, b) => a === b || out.find(n => n.id === b).from.some(f => feeds(a, f));
  for (const n of out) { for (const f of n.want) if (f !== n.id && !n.from.includes(f) && !feeds(n.id, f)) n.from.push(f); delete n.want; }
  if (!out.length) throw Error('No drawing came back. Try adding a little more detail.'); return out;
}
const biz = () => $('biz').value.trim(); $('biz').oninput = () => store('sketch1-biz', $('biz').value);
const plan = mine => { if (!mine && biz().length < 8) { hint('Say a little about your business at the top first.'); $('biz').focus(); return; }
  work(async () => { hint('Drawing your pipeline. This can take a little while.'); const v = await E.plan(biz(), mine ? tables : null), steps = toSteps(v); let t = tables;
    if (!mine) { const got = toTables(v).filter(x => x.rows.length && x.cols.length); if (!got.length) throw Error('No sample data came back. Try again.'); t = tables.filter(x => !x.cafe && !x.made); for (const x of got) { x.made = true; const old = plain(x.name); x.name = freeName(x.name, t); if (plain(x.name) !== old) for (const n of steps) if (!n.from.length && n.text.toLowerCase() === old) n.text = plain(x.name); t.push(x); } }
    keep(); if (!mine) { tables = t; openT = null; cards = []; saveData(); dsay(''); } nodes = arrange(steps); sel = nodes.at(-1).id; reset(); save(); hint(`Here is a pipeline for ${mine ? 'your data' : 'your business, with made-up data'}. Change anything you like, then press Build and run.`); }, hint); };
$('planNew').onclick = () => plan(false); $('planMine').onclick = () => plan(true);

/* ---------- run ---------- */
const order = () => { const out = [], seen = new Set, go = n => { if (seen.has(n.id)) return; seen.add(n.id); n.from.forEach(f => go(by(f))); out.push(n); }; nodes.forEach(go); return out; };
async function runAll(canFix, kit) {
  st = {}; res = {}; draw(); const list = order(); let fixes = 0;
  for await (const e of E.run(list, Object.fromEntries(list.map(n => [n.id, code[n.id].sql])), withBreak(), canFix, kit)) {
    const n = by(e.id);
    if (e.type === 'running') { st[e.id] = 'run'; draw(); tell('Tester', `Running "${n.text}"`, true); await rest(550); }
    if (e.type === 'done') { st[e.id] = 'done'; res[e.id] = e; draw(); }
    if (e.type === 'failed') { st[e.id] = 'bad'; res[e.id] = { err: e.error }; sel = e.id; draw(); panel(); tell('Tester', 'Found a failure: ' + e.error, false); await rest(1100); }
    if (e.type === 'fixing') tell('Fixer', 'Reading the error', true);
    if (e.type === 'fixed') { code[e.id] = { note: e.why, sql: e.sql, fixed: true }; fixes++; tell('Fixer', e.why, true); await pause(700); }
    if (e.type === 'gave_up') { tell('Fixer', e.reason === 'no_ai' ? 'Needs the AI, which is not available here' : 'Gave up after two repairs', false); hint(e.reason === 'no_ai' ? 'This step failed, and the repair needs the AI. The failed box is black.' : 'Two repairs did not work. Try saying the step in different words.'); return; }
  }
  tell('Tester', `All ${list.length} steps passed`, false); sel = list.at(-1).id;
  draw(); splash(by(sel)); hint(fixes ? 'Repaired and running again. Tap a box to see what changed.' : broken ? 'It still works, because no step used that column.' : 'It works! Want to see it repair itself? Press Break the data.');
}
$('run').onclick = () => work(async () => {
  reset(); tell('Reader', 'Following the arrows', true); 
  if (!tables.length) { agents = {}; return hint('There is no data yet. Add some at the top first.'); }
  const stop = Suggest.check(nodes, tables).filter(p => p.level === 'error');
  if (stop.length) { const p = stop[0]; agents = {}; if (p.from) { arrowSel = { from: p.from, to: p.id }; sel = null; } else { sel = p.id; arrowSel = null; } return hint(`Fix this first. ${p.text}`); }
  arrowSel = null; const list = order(); draw(); await pause(400); agents.Reader = [`${list.length} steps, in order`, false]; tell('Writer', 'Writing SQL for each box', true); hint('Writing the code. This can take a little while.');
  let ai = true;
  try { const out = {}; for (const x of await E.build(list, tables)) if (by(x?.id) && typeof x.sql === 'string') out[x.id] = { note: String(x.note || ''), sql: x.sql }; const miss = list.find(n => !out[n.id]); if (miss) throw Error(`The Writer skipped "${miss.text}". Try again.`); code = out; src = `${E.writer} wrote this code from your drawing.`; }
  catch (e) { if (!isEx() || e?.code !== 'not_granted') throw e; ai = false; useSaved(); src = E.ai ? 'The AI was not available, so this is the example code saved in the page.' : `This is the example code saved in the page, because ${AI_OFF()}. The database really ran it.`; }
  tell('Writer', ai ? `Wrote ${list.length} queries` : 'Used the saved example code', false); hint('Running each step.'); await runAll(ai);
}, hint);
$('brk').onclick = () => work(async () => {
  agents = {};
  if (broken) { broken = null; code = before; before = null; $('brk').textContent = 'Break the data'; hint('The column is back, with the original code.'); }
  else {
    before = structuredClone(code); const all = Object.values(code).map(c => c.sql).join('\n'); let best = null;
    for (const x of tables) for (const c of x.cols) { const n = (all.match(new RegExp('\\b' + c + '\\b', 'gi')) || []).length + (x.cafe && c === 'item' ? 99 : 0); if (n && (!best || n > best.n)) best = { n, t: x.name, c, cols: x.cols }; }
    if (!best) return hint('This code names no columns, so renaming one would not break it.');
    let to = best.c === 'item' ? 'product' : 'new_' + best.c; while (best.cols.includes(to)) to += '_2';
    broken = { t: best.t, c: best.c, to }; $('brk').textContent = 'Undo the break'; hint(`In ${best.t}, "${best.c}" is now called "${to}". That happens in real life, and the pipeline does not know yet.`);
  }
  const kit = !E.ai && !E.server && broken?.c === 'item' && isEx() ? CAFE_REPAIR : null; if (kit) src = 'AI is off in this public demo, so this repair is one saved in the page. The database still ran it and tested it.';
  await pause(900); await runAll(E.ai, kit);
}, hint);

/* ---------- a splash, the demo and example businesses ---------- */
const rest = async ms => { let left = ms; while (!hurry && (held || left > 0)) { const t = performance.now(); await pause(held ? 80 : Math.min(80, left)); if (!held) left -= performance.now() - t; } };
/* A how-to line under the story, with the matching buttons lit up. */
function tip(text, ...ids) { document.querySelectorAll('.spot').forEach(e => e.classList.remove('spot')); $('tip').hidden = !text; $('tip').replaceChildren(...(text ? [h('b', {}, text.split(': ')[0] + ': '), text.split(': ')[1]] : [])); for (const id of ids) $(id).classList.add('spot'); }
const HOW = {
  a: ['Make a box: drag a box shape on the canvas, or press Add box. Name the box after a list to bring in its data.', 'tDraw', 'add'],
  c: ['Say what it does: use plain words. Then drag from one box to the next to connect them.', 'tDraw'],
  b: ['Use your own lists: press Add your own, above the drawing, and choose a CSV or SQLite file.'],
  d: ['Join two lists: draw an arrow from each into one box. They need something in common. Here it is the day.', 'tDraw'],
  e: ['Ask your question: it can be a total, an average, a count or a top 5. Ideas for the next step show up here as you draw.'] };
function splash(n) { if (calm || !n) return; $('fx').replaceChildren(...[0, 1, 2].map(i => { const c = s('rect', { x: n.x - W / 2, y: n.y - H / 2, width: W, height: H, rx: 14 }); c.style.animationDelay = i * 160 + 'ms'; return c; })); setTimeout(() => $('fx').replaceChildren(), 1700); }
async function sketch(points, ms) {
  if (calm || hurry) return; const pen = $('pen'), P = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1])), total = P.reduce((a, b) => a + b, 0), t0 = performance.now(); pen.removeAttribute('hidden');
  for (;;) { const k = hurry ? 1 : Math.min(1, (performance.now() - t0) / ms); let left = k * total, d = 'M' + points[0].join(' '), at = points[0]; for (let i = 0; i < P.length && left > 0; i++) { const f = Math.min(1, left / P[i]); at = [0, 1].map(j => points[i][j] + (points[i + 1][j] - points[i][j]) * f); d += 'L' + at.join(' '); left -= P[i]; } $('ink').setAttribute('d', d); pen.setAttribute('transform', `translate(${at.join(' ')})`); if (k === 1) break; await Promise.race([new Promise(requestAnimationFrame), pause(60)]); }
  $('ink').removeAttribute('d');
}
const useCafe = () => { if (hasCafe()) return; tables = [...CAFE, ...tables.filter(x => !x.cafe).map(x => CAFE.some(c => c.name === x.name) ? { ...x, name: freeName(x.name, [...tables, ...CAFE]) } : x)]; cards = []; saveData(); };
const useSaved = () => { code = Object.fromEntries(EX.map(([id]) => [id, { note: SAVED[id][0], sql: SAVED[id][1] }])); };
const TALK = { a: 'Meet a small café. It keeps a list of every order.', c: 'The list is messy: some orders were cancelled, and some were typed in twice. So first, clean it.', b: 'The owner also noted how much it rained each day.', d: 'Now join the two lists, so every order knows whether it rained.', e: 'Then ask the question that matters.' };
const tour = () => work(async () => {
  keep(); touring = true; hurry = held = false; $('hold').textContent = 'Pause'; view(); useCafe(); openT = null; dsay(''); nodes = []; sel = arrowSel = null; reset(); cv.classList.add('tour'); const plan = arrange(copyEx()); draw(); panel(); $('studio').scrollIntoView({ block: 'start' });
  try {
    for (const id of ['a', 'c', 'b', 'd', 'e']) {
      const n = plan.find(x => x.id === id), l = n.x - W / 2, t = n.y - H / 2, me = { ...n, text: '', from: [] }; hint(TALK[id]); tip(...HOW[id]); await rest(1300);
      await sketch([[l + 4, t - 3], [l + W + 3, t + 4], [l + W - 4, t + H + 3], [l - 3, t + H - 4], [l + 4, t - 3]], 480); nodes.push(me); draw();
      for (let i = 3; i < n.text.length + 3; i += 3) { me.text = n.text.slice(0, i); draw(); await rest(38); }
      for (const f of n.from) { const a = by(f); const { p, q } = pipe(a, me); await sketch([p, q], 380); me.from.push(f); draw(); }
      await rest(2000);
    }
    $('pen').setAttribute('hidden', ''); hint('That is a data pipeline. Now run it, and watch the data flow through.'); agents.Reader = ['5 steps, in order', false]; agents.Writer = ['Used the code saved for this demo', false]; strip(); tip('Run it: press Build and run. The number on each box is how many rows are left after that step.', 'run'); await rest(3200);
    useSaved(); src = 'This demo uses code saved in the page. Your own drawings get code written by AI.'; await runAll(false);
    const cups = (i, w) => res.e?.rows?.find(r => r.includes(i) && r.includes(w))?.find(v => typeof v === 'number');
    const answer = `The answer: on rainy days this café sells ${cups('Masala chai', 'Rainy')} cups of chai a day, against ${cups('Masala chai', 'Dry')} when it's dry. Now it knows what to stock.`;
    if (res.e?.rows) hint(answer);
    tip('See how it got there: click any box for its result and its code.'); await rest(3600);
    if (!hurry) { sel = null; arrowSel = { from: 'c', to: 'd' }; draw(); panel(); hint('Drew something wrong?'); tip('Remove a mistake: click the box or arrow, then press the cross on it or Remove. Undo brings it back.', 'del', 'undo'); await rest(4000); arrowSel = null; sel = 'e'; draw(); panel(); }
    if (res.e?.rows) hint(answer + ' Your turn!');
  } finally { touring = hurry = held = false; arrowSel = null; tip(''); toured = true; cv.classList.remove('tour'); $('pen').setAttribute('hidden', ''); $('ink').removeAttribute('d'); if (nodes.length < 5) { nodes = arrange(copyEx()); } save(); store('sketch1-seen', '1'); }
}, hint);
$('watch').onclick = $('again').onclick = () => { if (location.hash && location.hash !== '#draw') location.hash = 'draw'; tour(); }; $('skip').onclick = () => { hurry = true; held = false; }; $('hold').onclick = () => { held = !held; $('hold').textContent = held ? 'Carry on' : 'Pause'; };
$('howto').onclick = () => $('guide').showModal(); $('gx').onclick = () => $('guide').close(); $('gdemo').onclick = () => { $('guide').close(); $('again').onclick(); };
$('begin').onclick = () => { store('sketch1-seen', '1'); $('start').scrollIntoView(); $('biz').focus({ preventScroll: true }); };
const PICKS = [['Clothing shop', 'I run a small clothing shop. I want to know which items sell best, and which get returned.'], ['Tuition centre', 'I run a tuition centre. I want to know which classes earn the most, and which students have stopped coming.'], ['Home bakery', 'I bake cakes at home and take orders by phone. I want to know my busiest days and my best customers.'], ['Gym', 'I run a gym. I want to know which membership plans earn the most, and which class times are empty.'], ['Travel agency', 'I plan small group trips. I want to know which trips make money after costs.']];
$('picks').append(...PICKS.map(([n, w]) => h('button', { onclick() { $('biz').value = w; store('sketch1-biz', w); $('biz').focus(); } }, n)));

/* ---------- Databricks ---------- */
let book = null; const D = $('dlg');
$('dbx').onclick = () => { book = null; say('nbmsg', ''); D.showModal(); }; $('dlgx').onclick = () => D.close();
async function notebook() { if (book) return book; const steps = order(), sql = Object.fromEntries(steps.map(n => [n.id, code[n.id].sql])); let q = sql; if (!EX.every(([id]) => sql[id] === SAVED[id][1]) || steps.length !== 5) { say('nbmsg', 'Translating the code for Databricks. This can take a little while.'); q = await E.port(steps, sql); const miss = steps.find(n => typeof q?.[n.id] !== 'string'); if (miss) throw Error('One step was not translated. Try again.'); } return book = Databricks.notebook({ steps, code: q, tables, madeUp: madeUp() }); }
async function take(f) { $('getnb').disabled = $('cpnb').disabled = true; try { await f(await notebook()); } catch (e) { say('nbmsg', e?.code === 'declined' ? 'The download was cancelled.' : trouble(e)); } $('getnb').disabled = $('cpnb').disabled = false; }
$('getnb').onclick = () => take(async text => {
  const filename = 'sketch_to_pipeline.sql', zipped = 'sketch_to_pipeline.zip';
  if (self.claude?.use) { const d = await Promise.race([self.claude.use('downloads'), pause(9000).then(() => null)]); if (!d) return say('nbmsg', 'Downloads are not available here. Copy it as text instead, and save it as sketch_to_pipeline.sql.'); await d.save({ filename: zipped, data: Databricks.zip(filename, text) }); return say('nbmsg', `The notebook is ready. Import ${zipped} into Databricks as it is, without unzipping it.`); }
  else { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  say('nbmsg', 'The notebook is ready. Import sketch_to_pipeline.sql into Databricks.');
});
$('cpnb').onclick = () => take(async text => { try { await navigator.clipboard.writeText(text); say('nbmsg', 'Copied. Save it in a file called sketch_to_pipeline.sql.'); } catch { say('nbmsg', 'Copying was blocked. Press the button once more.'); } });

/* ---------- insights ---------- */
const madeUp = () => tables.some(t => t.cafe || t.made);
const KIND = { bars: 'Bars', columns: 'Columns', line: 'Line', pie: 'Pie', dots: 'Dots', table: 'Table' };
let saved = [];
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const tag = c => ({ ...c, made: madeUp(), from: tables.map(t => plain(t.name)), date: today(), kind: Charts.kinds(c)[0] });
function keepSaved(list) { try { localStorage.setItem('sketch1-saved', JSON.stringify(list)); saved = list; return true; } catch { return false; } }
/* Gives the person a file: through claude.ai when the page runs there, or straight from the browser. */
async function give(filename, data, type) {
  if (self.claude?.use) { const d = await Promise.race([self.claude.use('downloads'), pause(9000).then(() => null)]); if (!d) throw Error('Downloads are not available here.'); return d.save({ filename, data }); }
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const fileName = (c, end) => (c.headline.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'result') + end;
async function png(c) {
  const svg = Charts.draw(c, { kind: c.kind, measure: c.measure, width: 800, look: 'light', title: c.headline, note: c.made ? 'Uses made-up sample data' : '' }), img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
  const k = 2, v = h('canvas', { width: img.width * k, height: img.height * k }); v.getContext('2d').drawImage(img, 0, 0, v.width, v.height); return new Promise((ok, no) => v.toBlob(b => b ? ok(b) : no(Error('The graph could not be turned into a picture.')), 'image/png'));
}
function table(c) { return [h('div', { className: 'scroll', tabIndex: 0 }, h('table', {}, h('thead', {}, h('tr', {}, ...c.cols.map(x => h('th', {}, plain(x))))), h('tbody', {}, ...c.rows.map(x => h('tr', {}, ...x.map(v => h('td', {}, cellText(v)))))))), h('p', { className: 'small' }, `${c.rows.length} ${c.rows.length === 1 ? 'row' : 'rows'}`)]; }
const wide = new ResizeObserver(list => { for (const { target } of list) if (target.clientWidth && target.clientWidth !== target.was) target.paint(); });
function card(c) {
  const kinds = Charts.kinds(c), isSaved = saved.includes(c), info = Charts.read(c, c.measure), box = h('div', { className: 'chart' }), msg = h('p', { className: 'meta', style: 'margin-top:10px' }); msg.setAttribute('role', 'status');
  if (!kinds.includes(c.kind)) c.kind = kinds[0];
  const keepLook = () => { if (isSaved) keepSaved(saved); };
  const pics = h('button', { onclick: () => out(async () => give(fileName(c, '.png'), await png(c), 'image/png')) }, 'Download graph');
  box.paint = () => { box.was = box.clientWidth; $('tt').hidden = true; if (c.kind === 'table') box.replaceChildren(...table(c)); else box.innerHTML = Charts.draw(c, { kind: c.kind, measure: c.measure, width: box.clientWidth || 480 }); pics.hidden = c.kind === 'table'; };
  const out = async f => { msg.textContent = ''; try { await f(); msg.textContent = 'Downloaded.'; } catch (e) { msg.textContent = e?.code === 'declined' ? 'The download was cancelled.' : 'That did not download. ' + (e?.message || ''); } };
  const tabs = kinds.map(k => h('button', { 'aria-pressed': String(k === c.kind), onclick() { c.kind = k; tabs.forEach(b => b.setAttribute('aria-pressed', String(b === this))); box.paint(); keepLook(); } }, KIND[k]));
  const pickM = info.values.length > 1 ? h('label', {}, 'Show ', h('select', { onchange() { c.measure = +this.value; const now = Charts.kinds(c); if (!now.includes(c.kind)) c.kind = now[0]; box.paint(); keepLook(); } }, ...info.values.map(i => h('option', { value: i, selected: i === info.m }, plain(c.cols[i]))))) : null;
  const keepBtn = isSaved ? h('button', { onclick() { const was = saved; if (keepSaved(saved.filter(x => x !== c))) { view(); say('kmsg', ''); $('kmsg').hidden = false; $('kmsg').replaceChildren('Removed. ', h('button', { onclick() { keepSaved(was); say('kmsg', ''); view(); } }, 'Undo')); } } }, 'Remove')
    : h('button', { disabled: saved.some(x => same(x, c)), onclick() { if (saved.length >= 50) return msg.textContent = 'You have 50 saved results. Remove one first.'; if (keepSaved([JSON.parse(JSON.stringify(c)), ...saved])) { view(); say('imsg', 'Saved. Find it under Saved results, below.'); } else msg.textContent = 'This browser would not save it. Download it instead.'; } }, saved.some(x => same(x, c)) ? 'Saved' : 'Save');
  wide.observe(box);
  return h('section', {}, h('h2', {}, c.headline), c.action ? h('p', {}, c.action) : null, c.checked ? null : h('p', {}, 'The written summary had a figure that is not in the result, so only the result is shown.'), isSaved ? h('p', { className: 'meta' }, `Saved ${c.date}, from ${c.from.join(', ')}${c.made ? ' (made-up data)' : ''}`) : null,
    kinds.length > 1 ? h('div', { className: 'row kinds', role: 'group', 'aria-label': 'Graph type' }, ...tabs, ...(pickM ? [pickM] : [])) : null, box,
    h('div', { className: 'row acts' }, keepBtn, pics, h('button', { onclick: () => out(() => give(fileName(c, '.csv'), Charts.csv(c), 'text/csv')) }, 'Download numbers')), msg, h('details', {}, h('summary', {}, 'See the code'), h('pre', {}, c.sql)));
}
const same = (a, b) => a.sql === b.sql && a.headline === b.headline && JSON.stringify(a.rows) === JSON.stringify(b.rows);
$('report').onclick = async () => { try { await give('insights_report.html', Charts.report(saved, today()), 'text/html'); say('kmsg', 'Downloaded. Open it in any browser, or print it to PDF.'); } catch (e) { say('kmsg', e?.code === 'declined' ? 'The download was cancelled.' : 'That did not download. ' + (e?.message || '')); } };
addEventListener('pointermove', e => { const m = e.target.closest?.('[data-tip]'), T = $('tt'); T.hidden = !m; if (m) { T.textContent = m.dataset.tip; T.style.left = Math.max(8, Math.min(innerWidth - T.offsetWidth - 8, e.clientX + 14)) + 'px'; T.style.top = Math.max(8, e.clientY - T.offsetHeight - 12) + 'px'; } });
addEventListener('scroll', () => $('tt').hidden = true, { passive: true });
$('find').onclick = () => work(async () => { if (!E.ai) { if (!hasCafe()) throw { code: 'not_granted' }; cards = (await E.saved(CAFE, CAFE_INSIGHTS)).map(tag); return say('imsg', 'These café questions are saved in the page. The answers were worked out just now by the database.'); } say('imsg', 'Choosing the best questions for your data and working them out. This can take a little while.'); cards = (await E.insights(tables, biz())).map(tag); say('imsg', ''); }, t => say('imsg', t));
$('askf').onsubmit = e => { e.preventDefault(); const q = $('q').value.trim(); if (!q) return; const no = Suggest.limits(q, tables); if (no.length) return say('imsg', no.join(' ')); work(async () => { say('imsg', 'Working it out.'); const r = await E.ask(tables, q); if (r.cannot) return say('imsg', r.cannot); cards = [tag(r), ...cards]; $('q').value = ''; say('imsg', ''); }, t => say('imsg', t)); };

/* ---------- pitch ---------- */
$('mkp').onclick = () => work(async () => { say('pmsg', 'Writing your pitch. This can take a little while.'); const v = !E.ai && isEx() ? CAFE_PITCH : await E.pitch(biz(), order().map(n => n.text), cards.filter(c => c.checked).map(c => c.headline)), L = x => (Array.isArray(x) ? x : []).map(String).slice(0, 6); if (!v?.title) throw Error('No pitch came back. Try again.');
  const known = [biz(), ...nodes.map(n => n.text), ...cards.filter(c => c.checked).map(c => c.headline)].join(' '), T = x => { const y = String(x || ''); return Suggest.figuresHold(y, { n: 9, rows: [] }, known) ? y : ''; }; /* no invented figures */
  pitch = { title: String(v.title), summary: T(v.summary), problem: T(v.problem), how: L(v.how).filter(T), next: L(v.next).filter(T), found: cards.filter(c => c.checked).slice(0, 4).map(c => c.headline), made: madeUp() }; say('pmsg', E.ai ? '' : `This café pitch is saved in the page, because ${AI_OFF()}.`); }, t => say('pmsg', t));
const MADE = 'These figures come from made-up sample data, to show how the system works.';
const pitchText = () => [pitch.title, pitch.summary, 'The problem\n' + pitch.problem, 'How it works\n' + pitch.how.map((x, i) => `${i + 1}. ${x}`).join('\n'), pitch.found.length ? 'What the data shows\n' + pitch.found.map(x => '- ' + x).join('\n') + (pitch.made ? '\n' + MADE : '') : '', 'Next steps\n' + pitch.next.map(x => '- ' + x).join('\n')].filter(Boolean).join('\n\n');
$('cpp').onclick = async () => { try { await navigator.clipboard.writeText(pitchText()); $('cpp').textContent = 'Copied'; } catch { $('cpp').textContent = 'Copy was blocked'; } };
function picture() { const g = cv.cloneNode(true), xs = nodes.map(n => n.x), ys = nodes.map(n => n.y), x = Math.min(...xs) - W / 2 - 24, y = Math.min(...ys) - H / 2 - 34; g.querySelectorAll('#fx, #pen, #ink').forEach(e => e.remove()); for (const e of [g, ...g.querySelectorAll('*')]) { if (e.id) e.id += '-p'; for (const k of ['marker-end']) { const v = e.getAttribute(k); if (v?.startsWith('url(#')) e.setAttribute(k, v.replace(')', '-p)')); } } g.removeAttribute('style'); g.querySelectorAll('.n').forEach(e => { e.removeAttribute('tabindex'); e.removeAttribute('role'); e.classList.remove('sel'); }); g.querySelectorAll('.x, .bang, .flash').forEach(e => e.remove()); g.querySelectorAll('.e').forEach(e => { e.removeAttribute('tabindex'); e.removeAttribute('role'); }); g.setAttribute('viewBox', `${x} ${y} ${Math.max(...xs) + W / 2 + 24 - x} ${Math.max(...ys) + H / 2 + 24 - y}`); g.setAttribute('aria-label', 'Your pipeline drawing'); return g; }

/* ---------- views ---------- */
const VIEWS = ['draw', 'insights', 'pitch']; let seen = false, toured = false, heroPlay = null;
function view() {
  if (!touring) $('hero').hidden = seen; heroPlay?.(); $('again').hidden = !seen && !toured;
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'draw';
  for (const x of VIEWS) $('v-' + x).hidden = x !== v; document.querySelectorAll('nav a').forEach(a => a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('find').disabled = $('askb').disabled = busy || !tables.length; $('mkp').disabled = busy || !nodes.length;
  if (v === 'insights') { $('iabout').textContent = tables.length ? `Using ${tables.map(t => plain(t.name)).join(', ')}.${madeUp() ? ' Some or all of this data is made up, so treat the answers as a demonstration.' : ''}` : 'Add some data on the Draw page first.'; $('cards').replaceChildren(...cards.map(card)); $('kept').hidden = !saved.length && $('kmsg').hidden; $('report').disabled = !saved.length; $('saved').replaceChildren(...saved.map(card)); $('facts').replaceChildren(h('h2', {}, 'Health check'), h('div', { className: 'two' }, ...tables.map(t => h('div', {}, h('h3', {}, plain(t.name)), h('ul', {}, ...Suggest.facts(t).map(f => h('li', {}, f))))))); }
  if (v === 'pitch') { $('cpp').hidden = !pitch; $('cpp').textContent = 'Copy the text'; $('pitchOut').replaceChildren(...(pitch ? [h('h2', { style: 'margin-bottom:16px' }, pitch.title), h('p', { className: 'lead' }, pitch.summary), nodes.length ? picture() : null, h('div', { className: 'two' }, h('div', {}, h('h3', {}, 'The problem'), h('p', {}, pitch.problem), h('h3', {}, 'How it works'), h('ol', {}, ...pitch.how.map(x => h('li', {}, x)))), h('div', {}, ...(pitch.found.length ? [h('h3', {}, 'What the data shows'), h('ul', {}, ...pitch.found.map(x => h('li', {}, x))), pitch.made ? h('p', { style: 'margin-top:8px' }, MADE) : null].filter(Boolean) : []), h('h3', {}, 'Next steps'), h('ul', {}, ...pitch.next.map(x => h('li', {}, x)))))].filter(Boolean) : [])); }
}
addEventListener('hashchange', () => { view(); if (!touring) scrollTo(0, 0); });

/* ---------- hero: scattered data is cleaned, then settles into a chart ---------- */
{
  const c = $('scene'), g = c.getContext('2d'), BARS = [['Chai', 22.2], ['Filter coffee', 17.4], ['Cold coffee', 4.4]], LOOP = 11500; let w = 0, ht = 0, parts = [], raf = 0, onScreen = true, seed = 11;
  const R = () => (seed = seed * 16807 % 2147483647) / 2147483647, ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  function build() {
    const dpr = Math.min(2, devicePixelRatio || 1); w = c.clientWidth; ht = c.clientHeight; if (!w) return; c.width = w * dpr; c.height = ht * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); seed = 11; parts = [];
    const cell = w < 520 ? 5 : 6, cols = w < 520 ? 7 : 9, gap = cell * cols + (w < 520 ? 16 : 28), x0 = w - gap * 3 - 4, base = ht - 58, tall = ht - 130;
    BARS.forEach(([, v], b) => { const rows = Math.round(v / 22.2 * tall / cell); for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) parts.push({ tx: x0 + b * gap + k * cell, ty: base - r * cell, go: 1500 + (r / rows) * 3000 + R() * 700 }); });
    const good = parts.length; for (let i = 0; i < good * .14; i++) parts.push({ bad: true, go: 1500 + R() * 3600 });
    for (const p of parts) { const a = R() * 6.283, d = Math.sqrt(R()); p.x = w * .2 + Math.cos(a) * d * w * .19; p.y = ht * .47 + Math.sin(a) * d * ht * .38; p.lane = (R() - .5) * 30; p.ph = R() * 6.283; p.s = 1.4 + R() * 1.6; p.dur = 1500 + R() * 500; }
    c.bars = { x0, gap, base, bw: cell * cols };
  }
  function frame(t) {
    g.clearRect(0, 0, w, ht); const gx = w * .5, gy = ht * .47, { x0, gap, base, bw } = c.bars, out = Math.max(0, Math.min(1, (t - 10300) / 1100));
    const near = Math.min(1, Math.max(0, (t - 1900) / 500)) * (1 - Math.min(1, Math.max(0, (t - 6300) / 600))), halo = g.createRadialGradient(gx, gy, 0, gx, gy, 110); halo.addColorStop(0, `rgba(255,90,31,${.12 + .3 * near})`); halo.addColorStop(1, 'rgba(255,90,31,0)'); g.fillStyle = halo; g.fillRect(gx - 110, gy - 110, 220, 220);
    for (const p of parts) {
      const k = Math.min(1, Math.max(0, (t - p.go) / p.dur)); let x = p.x + Math.sin(t / 900 + p.ph) * 7, y = p.y + Math.cos(t / 1100 + p.ph) * 7, a = .55, sz = p.s, hot = 0;
      if (k > 0 && k < .5) { const u = ease(k * 2); x += (gx - x) * u; y += (gy + p.lane - y) * u; a = .55 + .4 * u; }
      if (k >= .5) { const u = ease((k - .5) * 2); if (p.bad) { x = gx + u * 34; y = gy + p.lane + u * u * ht * .4; a = .7 * (1 - u); } else { x = gx + (p.tx - gx) * u; y = gy + p.lane + (p.ty - gy - p.lane) * u; hot = 1; a = 1; sz = p.s + ((w < 520 ? 4 : 4.6) - p.s) * u; } }
      if (out) { a *= 1 - out; } if (t < 700) a *= t / 700;
      g.globalAlpha = a; g.fillStyle = hot ? '#ff5a1f' : p.bad ? '#7d7772' : '#e9e4e0'; g.fillRect(x - (hot ? 0 : sz / 2), y - (hot ? 0 : sz / 2), sz, sz);
    }
    g.globalAlpha = 1; g.strokeStyle = near ? '#ff5a1f' : '#8a837e'; g.lineWidth = 2; g.beginPath(); g.roundRect(gx - 15, gy - 46, 30, 92, 15); g.stroke();
    g.font = '500 14px Archivo, sans-serif'; g.fillStyle = '#b8b0aa'; g.textAlign = 'center'; g.fillText('Your messy lists', w * .2, ht - 32); g.fillText('Cleaned', gx, gy - 60);
    BARS.forEach(([n, v], b) => { const x = x0 + b * gap + bw / 2, on = Math.max(0, Math.min(1, (t - 5600) / 500)) * (1 - out); g.fillStyle = '#b8b0aa'; const q = n.split(' '); q.forEach((m, i) => g.fillText(m, x, base + 26 + i * 16)); g.globalAlpha = on; g.fillStyle = '#fff'; g.font = '700 19px Archivo, sans-serif'; g.fillText(Math.round(v), x, base - Math.round(v / 22.2 * (ht - 130)) - 8); g.font = '500 14px Archivo, sans-serif'; g.globalAlpha = 1; });
  }
  const t0 = performance.now() - 2300, tick = () => { raf = 0; if (!w || $('hero').hidden || !onScreen || document.hidden) return; frame((performance.now() - t0) % LOOP); raf = requestAnimationFrame(tick); };
  heroPlay = () => { if ($('hero').hidden || $('v-draw').hidden) return; if (c.clientWidth !== w || c.clientHeight !== ht) build(); if (!w) return; if (calm) frame(8000); else if (!raf) raf = requestAnimationFrame(tick); };
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; heroPlay(); }); io.observe(c); const so = new ResizeObserver(() => heroPlay()); so.observe(c); document.addEventListener('visibilitychange', () => heroPlay());
}

/* ---------- start ---------- */
const hot = self.claude?.hot; hot?.snapshot(() => ({ nodes, desc, biz: $('biz').value, q: $('q').value, pitch }));
const okN = a => Array.isArray(a) && a.length && a.every(n => n && typeof n.id === 'string' && /^\w+$/.test(n.id) && typeof n.text === 'string' && isFinite(n.x) && isFinite(n.y) && Array.isArray(n.from) && n.from.every(f => a.some(m => m.id === f)));
const okT = x => x && /^[a-z]\w*$/.test(x.name) && Array.isArray(x.cols) && x.cols.every(c => /^[a-z]\w*$/.test(c)) && x.types?.length === x.cols.length && x.types.every(y => /^(TEXT|INTEGER|REAL)$/.test(y)) && Array.isArray(x.rows) && x.rows.every(r => Array.isArray(r) && r.length === x.cols.length);
async function start(d) {
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } }, read = k => { try { return JSON.parse(get(k)); } catch { return null; } }; { const v = read('sketch1-saved'); saved = Array.isArray(v) ? v.filter(c => c && Array.isArray(c.cols) && Array.isArray(c.rows) && Array.isArray(c.from) && typeof c.headline === 'string') : []; }
  desc = d?.desc || ''; $('biz').value = d?.biz ?? get('sketch1-biz') ?? ''; $('q').value = d?.q || ''; pitch = d?.pitch || null;
  seen = !!get('sketch1-seen');

  const t = read('sketch1-data'); if (Array.isArray(t)) tables = t.map(x => x?.cafe ? CAFE.find(c => c.name === x.cafe) : x).filter(okT);
  const a = d?.nodes || read('sketch1'); if (okN(a)) { nodes = a; fit(); clamp(); if (isEx()) arrange(); } else nodes = arrange(copyEx());
  sel = nodes.at(-1).id; busy = true; hint(TOOL_TIP); draw(); panel(); view();
  const prompts = await fetch('prompts.json').then(r => r.json()), browser = BrowserEngine(prompts), cfg = self.claude || location.hostname.endsWith('.github.io') ? null : await fetch('/api/config').then(r => r.ok ? r.json() : null).catch(() => null);
  E = cfg?.engine ? ServerEngine(cfg, browser) : browser; $('ename').textContent = `Right now that is ${E.name}.`; busy = false; draw(); panel(); view();
  if (!E.ai) { const at = location.hostname.endsWith('.github.io') && location.pathname.split('/')[1]; $('noai').hidden = false; $('noai').append(h('b', {}, E.server ? 'No AI model is set up. ' : 'This is a public demo with AI turned off. '), 'The café example runs for real, and drawing, mistake checks, graphs and downloads all work. Turning your own words into code needs AI.', at ? h('a', { href: `https://github.com/${location.hostname.split('.')[0]}/${at}` }, 'See the code on GitHub') : ''); }
}
const go = d => start(d).catch(e => hint('The app could not start. Reload the page. ' + (e?.message || '')));
hot?.ready ? hot.ready(go) : go(hot?.data);
let lw = 0; const ro = new ResizeObserver(() => { const w = cv.clientWidth; if (!w || w === lw) return; if (lw && !touring) { if ((w < 640) !== (lw < 640)) arrange(); else for (const n of nodes) n.x *= w / lw; clamp(); draw(); } lw = w; }); ro.observe(cv);
}
