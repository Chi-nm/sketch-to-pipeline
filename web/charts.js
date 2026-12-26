/* Turns a result table into graphs. Everything here is plain code: no AI picks or draws a graph. */
(function (root) {
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const plain = s => String(s).replace(/_/g, ' '), DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const num = v => typeof v === 'number' && Number.isFinite(v), show = v => v == null ? 'empty' : num(v) ? (Math.round(v * 100) / 100).toLocaleString('en') : String(v);
  const short = v => Math.abs(v) >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e4 ? +(v / 1e3).toFixed(1) + 'K' : show(v);
  const cut = (t, px, size = 13) => { const n = Math.max(3, Math.floor(px / (size * .56))); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
  const LOOK = {
    dark: { bg: '#151313', ink: '#ffffff', soft: '#b8b0aa', grid: '#332d2a', series: ['#ff5a1f', '#f1ece8', '#8b817b'], quiet: '#6e4434', slices: ['#ff5a1f', '#d24a1a', '#a63c17', '#7d3118', '#5b2817', '#8b817b'] },
    light: { bg: '#ffffff', ink: '#0b0a0a', soft: '#5d5550', grid: '#e4dfdb', series: ['#e8470f', '#1f1a18', '#a39993'], quiet: '#f0b79f', slices: ['#e8470f', '#ee7447', '#f39b7a', '#f6bba4', '#8b817b', '#bdb4ae'] } };

  /* Dates read better short on an axis: 2026-06-01 becomes 1 Jun. */
  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), near = c => { const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-(\d\d))?$/.exec(c); return m ? m[3] ? `${+m[3]} ${MONTHS[m[2] - 1]}` : `${MONTHS[m[2] - 1]} ${m[1]}` : c; };
  /* Which column names the rows, which ones are measured, and is there a second grouping? */
  function read(r, measure) {
    const ix = r.cols.map((_, i) => i), nums = ix.filter(i => r.rows.some(x => num(x[i])) && r.rows.every(x => x[i] == null || num(x[i]))), words = ix.filter(i => !nums.includes(i) && r.rows.some(x => x[i] != null));
    const ordered = i => /(^|_)(year|month|week|day|date|hour)$/i.test(r.cols[i]) || r.rows.every(x => /^\d{4}(-\d\d){1,2}/.test(String(x[i])));
    const unique = i => new Set(r.rows.map(x => x[i])).size === r.rows.length;
    let names = words;
    if (!words.length && nums.length > 1) { const i = nums.find(i => unique(i) && (ordered(i) || /(^|_)id$/i.test(r.cols[i]))); if (i != null) names = [i]; }
    const values = nums.filter(i => !names.includes(i) && !(/(^|_)id$/i.test(r.cols[i]) && nums.length > 1)), m = values.includes(measure) ? measure : values.at(-1);
    let group = null;
    if (names.length === 2) for (const g of [names[1], names[0]]) {
      const o = names.find(i => i !== g), kinds = new Set(r.rows.map(x => x[g])).size, cats = new Set(r.rows.map(x => x[o])).size;
      if (kinds > 1 && kinds < 4 && cats > 1 && !ordered(g) && new Set(r.rows.map(x => JSON.stringify([x[o], x[g]]))).size === r.rows.length) { group = g; break; }
    }
    const main = names.filter(i => i !== group), name = x => main.map(i => x[i] == null ? 'empty' : String(x[i])).join(', '), series = group == null ? [null] : [...new Set(r.rows.map(x => x[group]))];
    let cats = [...new Set(r.rows.map(name))]; const time = main.length === 1 && ordered(main[0]);
    if (time) { const day = v => DAYS.indexOf(v.slice(0, 3).toLowerCase()); cats.sort((a, b) => day(a) >= 0 && day(b) >= 0 ? day(a) - day(b) : a.localeCompare(b, 'en', { numeric: true })); }
    const at = new Map(r.rows.map(x => [JSON.stringify([name(x), group == null ? null : x[group]]), num(x[m]) ? x[m] : null]));
    return { names, values, m, group, series, cats, time, get: (c, g) => at.get(JSON.stringify([c, g])) ?? null };
  }
  /* Only graphs that make sense for this result. A pie needs parts of one whole, so averages and rates are left out. */
  function kinds(r) {
    const d = read(r), out = [], all = d.m == null ? [] : d.cats.map(c => d.get(c, d.series[0])).filter(num);
    if (d.m != null && d.names.length && d.cats.length > 1 && all.length) {
      if (d.time && d.cats.length > 2) out.push('line');
      out.push('bars'); if (d.cats.length <= 12) out.push('columns');
    }
    if (pieable(r, d)) out.push('pie');
    if (d.values.length > 1 && r.rows.length > 4) out.push('dots');
    return [...out, 'table'];
  }
  function pieable(r, d) { const v = d.cats.map(c => d.get(c, null)); return d.m != null && d.names.length > 0 && d.group == null && !d.time && v.length > 1 && v.length <= 6 && v.every(x => num(x) && x > 0) && !/(^|_)(avg|average|mean|median|per|rate|ratio|percent|pct|share|price|min|max|rank|score)(_|$)/i.test(r.cols[d.m]); }

  function ticks(lo, hi, n = 4) { if (lo === hi) hi = lo + 1; const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw * .999), out = []; for (let k = Math.floor(lo / step + 1e-9); ; k++) { out.push(+(k * step).toPrecision(12)); if (k * step >= hi - step * 1e-6) return out; } }
  function draw(r, { kind, measure, width = 560, look = 'dark', title = '', note = '' } = {}) {
    const L = LOOK[look], d = read(r, measure), W = Math.max(260, Math.round(width)), o = []; let y = 0;
    const text = (x, y, t, a = {}) => o.push(`<text x="${x}" y="${y}" fill="${a.fill || L.soft}" font-size="${a.size || 13}" font-weight="${a.bold ? 700 : 500}" text-anchor="${a.anchor || 'start'}">${esc(t)}</text>`);
    const tip = t => `class="mark" data-tip="${esc(t)}"`, line = (a, b, c, e) => o.push(`<path d="M${a} ${b}L${c} ${e}" stroke="${L.grid}" stroke-width="1" fill="none"/>`);
    if (title) { let row = ''; const rows = []; for (const w of title.split(/\s+/)) { if ((row + ' ' + w).length * 11.5 > W - 40 && row) { rows.push(row); row = w; } else row = (row + ' ' + w).trim(); } rows.push(row); y = 18; for (const t of rows) { y += 24; text(20, y, t, { size: 20, bold: true, fill: L.ink }); } y += 16; }
    const pad = title ? 20 : 0, R = W - pad, unit = d.m == null ? '' : plain(r.cols[d.m]), label = (c, g) => (g == null ? c : `${c}, ${g}`);
    if (kind !== 'dots' && kind !== 'pie') { text(pad, y + 14, unit); y += 24; }
    if (d.series.length > 1 && kind !== 'dots') { let x = pad; d.series.forEach((g, i) => { const w = 26 + String(g).length * 7.6; if (x + w > R && x > pad) { x = pad; y += 22; } o.push(`<rect x="${x}" y="${y + 3}" width="12" height="12" rx="3" fill="${L.series[i]}"/>`); text(x + 18, y + 14, String(g ?? 'empty'), { fill: L.ink }); x += w + 10; }); y += 28; }
    if (kind === 'bars') {
      const cats = d.cats.slice(0, 30), v = cats.flatMap(c => d.series.map(g => d.get(c, g) ?? 0)), lo = Math.min(0, ...v), hi = Math.max(0, ...v), wide = Math.min(W * .36, Math.max(...cats.map(c => c.length)) * 7.4 + 12), num0 = Math.max(...v.map(x => show(x).length)) * 8 + 12, x0 = pad + wide + (lo < 0 ? num0 : 0), span = Math.max(20, R - num0 - x0), X = q => x0 + (q - lo) / (hi - lo || 1) * span, t = d.series.length > 1 ? 16 : 22, big = Math.max(...v.map(Math.abs));
      for (const c of cats) { const tall = d.series.length * (t + 2), mid = y + tall / 2; text(pad, mid + 4, cut(c, wide - 8), { fill: L.ink });
        d.series.forEach((g, i) => { const q = d.get(c, g), top = y + i * (t + 2), a = X(Math.min(0, q ?? 0)), w = X(Math.max(0, q ?? 0)) - a, k = Math.min(4, w), neg = q < 0; if (q != null) o.push(`<path ${tip(`${label(c, g)}: ${show(q)}`)} d="${neg ? `M${a + w} ${top}h${k - w}a${k} ${k} 0 0 0 ${-k} ${k}v${t - 2 * k}a${k} ${k} 0 0 0 ${k} ${k}h${w - k}z` : `M${a} ${top}h${w - k}a${k} ${k} 0 0 1 ${k} ${k}v${t - 2 * k}a${k} ${k} 0 0 1 ${-k} ${k}h${k - w}z`}" fill="${d.series.length > 1 ? L.series[i] : Math.abs(q) === big ? L.series[0] : L.quiet}"/>`); text(neg ? a - 6 : a + w + 7, top + t / 2 + 5, show(q), { fill: q == null ? L.soft : L.ink, bold: q != null, anchor: neg ? 'end' : 'start' }); }); y += tall + (d.series.length > 1 ? 10 : 8); }
      if (d.cats.length > 30) { text(pad, y + 14, `First 30 of ${d.cats.length} shown`); y += 22; }
    } else if (kind === 'columns' || kind === 'line') {
      const v = d.cats.flatMap(c => d.series.map(g => d.get(c, g))).filter(num), T = ticks(Math.min(0, ...v), Math.max(0, ...v)), lo = T[0], hi = T.at(-1), left = pad + Math.max(...T.map(t => short(t).length)) * 7.6 + 10, right = R - (kind === 'line' ? 14 : 0), H = 220, top = y + 14, Y = q => top + H - (q - lo) / (hi - lo) * H;
      for (const t of T) { line(left, Y(t), right, Y(t)); text(left - 8, Y(t) + 4, short(t), { anchor: 'end' }); }
      if (kind === 'columns') { const band = (right - left) / d.cats.length, t = Math.min(24, (band - 8) / d.series.length - 2), big = Math.max(...v.map(Math.abs)); d.cats.forEach((c, j) => { const mid = left + band * (j + .5); d.series.forEach((g, i) => { const q = d.get(c, g); if (q == null) return; const x = mid + (i - d.series.length / 2) * (t + 2) + 1, b = Y(0), h = Math.abs(Y(q) - b), k = Math.min(4, h, t / 2), s = q < 0 ? 1 : -1; o.push(`<path ${tip(`${label(c, g)}: ${show(q)}`)} d="M${x} ${b}v${s * (h - k)}q0 ${s * k} ${k} ${s * k}h${t - 2 * k}q${k} 0 ${k} ${-s * k}v${-s * (h - k)}z" fill="${d.series.length > 1 ? L.series[i] : Math.abs(q) === big ? L.series[0] : L.quiet}"/>`); if (d.series.length === 1 && band > show(q).length * 7.6) text(x + t / 2, q < 0 ? Y(q) + 16 : Y(q) - 6, show(q), { fill: L.ink, bold: true, anchor: 'middle' }); });
          const c1 = near(c), ws = c1.split(' '), two = c1.length * 7.4 > band && ws.length > 1, a = two ? ws.slice(0, Math.ceil(ws.length / 2)).join(' ') : c1; text(mid, top + H + 20, cut(a, band - 4, 12), { anchor: 'middle', size: 12 }); if (two) text(mid, top + H + 35, cut(ws.slice(Math.ceil(ws.length / 2)).join(' '), band - 4, 12), { anchor: 'middle', size: 12 }); }); y = top + H + 42; }
      else { const n = d.cats.length, X = j => left + 8 + (right - left - 8) * (n > 1 ? j / (n - 1) : .5); d.series.forEach((g, i) => { let p = '', pen = false; d.cats.forEach((c, j) => { const q = d.get(c, g); if (q == null) { pen = false; return; } p += `${pen ? 'L' : 'M'}${X(j).toFixed(1)} ${Y(q).toFixed(1)}`; pen = true; }); if (d.series.length === 1 && d.cats.every(c => d.get(c, g) != null)) o.push(`<path d="${p}L${X(n - 1)} ${Y(0)}L${X(0)} ${Y(0)}z" fill="${L.series[0]}" opacity=".1"/>`); o.push(`<path d="${p}" fill="none" stroke="${L.series[i]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`); d.cats.forEach((c, j) => { const q = d.get(c, g); if (q != null) o.push(`<g ${tip(`${label(c, g)}: ${show(q)}`)}><circle cx="${X(j)}" cy="${Y(q)}" r="${Math.max(5, Math.min(14, (right - left) / n / 2))}" fill="transparent"/><circle cx="${X(j)}" cy="${Y(q)}" r="${n > 31 ? 0 : 4}" fill="${L.series[i]}" stroke="${L.bg}" stroke-width="2"/></g>`); }); });
        if (d.series.length === 1) { const top1 = d.cats.reduce((a, c) => (d.get(c, null) ?? -Infinity) > (d.get(a, null) ?? -Infinity) ? c : a), j = d.cats.indexOf(top1); text(X(j), Y(d.get(top1, null)) - 11, show(d.get(top1, null)), { fill: L.ink, bold: true, anchor: j === 0 ? 'start' : j === n - 1 ? 'end' : 'middle' }); }
        const each = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((right - left) / (Math.max(...d.cats.map(c => near(c).length)) * 7.4 + 18))))); d.cats.forEach((c, j) => { const t = near(c), half = t.length * 3.6; if (j % each === 0) text(Math.max(half, Math.min(W - half, X(j))), top + H + 20, t, { size: 12, anchor: 'middle' }); }); y = top + H + 30; }
    } else if (kind === 'pie') {
      const v = d.cats.map(c => [c, d.get(c, null)]).sort((a, b) => b[1] - a[1]), sum = v.reduce((a, x) => a + x[1], 0), side = W < 420, rad = 88, cx = side ? W / 2 : pad + rad + 6, cy = y + rad + 8; let a = -Math.PI / 2;
      v.forEach(([c, q], i) => { const b = a + q / sum * 2 * Math.PI, gap = .012, big = b - a > Math.PI ? 1 : 0, P = (ang, r) => `${(cx + Math.cos(ang) * r).toFixed(2)} ${(cy + Math.sin(ang) * r).toFixed(2)}`; o.push(`<path ${tip(`${c}: ${show(q)}, ${Math.round(q / sum * 100)}%`)} d="M${P(a + gap, rad)}A${rad} ${rad} 0 ${big} 1 ${P(b - gap, rad)}L${P(b - gap * 1.7, 52)}A52 52 0 ${big} 0 ${P(a + gap * 1.7, 52)}z" fill="${L.slices[i]}"/>`); a = b; });
      text(cx, cy + 2, short(sum), { fill: L.ink, bold: true, size: 20, anchor: 'middle' }); text(cx, cy + 19, cut(unit, 88, 12), { size: 12, anchor: 'middle' });
      const lx = side ? pad : cx + rad + 26, end = Math.min(R, lx + 340); let ly = side ? cy + rad + 30 : cy - v.length * 13 + 8; for (const [i, [c, q]] of v.entries()) { o.push(`<rect x="${lx}" y="${ly - 10}" width="12" height="12" rx="3" fill="${L.slices[i]}"/>`); text(lx + 20, ly, cut(c, end - lx - 64), { fill: L.ink }); text(end, ly, `${Math.round(q / sum * 100)}%`, { fill: L.ink, bold: true, anchor: 'end' }); ly += 26; } y = Math.max(cy + rad + 12, ly - 8);
    } else if (kind === 'dots') {
      const yi = d.m, xi = d.values.find(i => i !== yi), pts = r.rows.filter(x => num(x[xi]) && num(x[yi])), TX = ticks(Math.min(...pts.map(x => x[xi])), Math.max(...pts.map(x => x[xi]))), TY = ticks(Math.min(...pts.map(x => x[yi])), Math.max(...pts.map(x => x[yi]))), left = pad + Math.max(...TY.map(t => short(t).length)) * 7.6 + 10, right = R - 16, H = 230; text(pad, y + 14, unit); const top = y + 32, X = q => left + (q - TX[0]) / (TX.at(-1) - TX[0]) * (right - left), Y = q => top + H - (q - TY[0]) / (TY.at(-1) - TY[0]) * H;
      for (const t of TY) { line(left, Y(t), right, Y(t)); text(left - 8, Y(t) + 4, short(t), { anchor: 'end' }); } for (const t of TX) text(X(t), top + H + 20, short(t), { anchor: 'middle', size: 12 });
      for (const x of pts) { const n = d.names.map(i => x[i]).filter(q => q != null).join(', '); o.push(`<circle ${tip(`${n ? n + ': ' : ''}${plain(r.cols[xi])} ${show(x[xi])}, ${unit} ${show(x[yi])}`)} cx="${X(x[xi]).toFixed(1)}" cy="${Y(x[yi]).toFixed(1)}" r="5" fill="${L.series[0]}" stroke="${L.bg}" stroke-width="2"/>`); }
      text(right, top + H + 40, plain(r.cols[xi]), { anchor: 'end' }); y = top + H + 50;
    }
    if (note) { y += 20; text(pad, y, note, { size: 12 }); } if (title) y += 20; y = Math.ceil(y + 4);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}" font-family="Archivo, Arial, Helvetica, sans-serif" role="img" aria-label="${esc(`${title || unit}. ${summary(r, d)}`)}">${title ? `<rect width="${W}" height="${y}" fill="${L.bg}"/>` : ''}${o.join('')}</svg>`;
  }
  const summary = (r, d) => d.m == null ? '' : r.rows.slice(0, 12).map(x => `${d.names.map(i => x[i]).join(', ')} ${show(x[d.m])}`).join('; ');
  /* Opens cleanly in Excel. Text that a spreadsheet would run as a formula is made harmless. */
  function csv(r) { const one = v => { let t = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t; }; return '\uFEFF' + [r.cols, ...r.rows].map(x => x.map(one).join(',')).join('\r\n') + '\r\n'; }
  function report(list, date) {
    const table = r => `<table><tr>${r.cols.map(c => `<th>${esc(plain(c))}</th>`).join('')}</tr>${r.rows.slice(0, 50).map(x => `<tr>${x.map(v => `<td>${esc(show(v))}</td>`).join('')}</tr>`).join('')}</table>${r.rows.length > 50 ? `<p>First 50 of ${r.rows.length} rows.</p>` : ''}`;
    return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Insights report</title><style>body{font:16px/1.5 Archivo,Arial,sans-serif;color:#0b0a0a;max-width:760px;margin:40px auto;padding:0 20px}h1{border-bottom:4px solid #e8470f;padding-bottom:12px}section{margin:40px 0;break-inside:avoid}svg{max-width:100%;height:auto}table{border-collapse:collapse;font-size:14px;margin-top:14px;display:block;overflow-x:auto}th,td{text-align:left;padding:6px 16px 6px 0;border-bottom:1px solid #ddd6d1}.note{color:#5d5550;font-size:14px}</style><h1>Insights report</h1><p class="note">${esc(date)}</p>${list.map(c => `<section><h2>${esc(c.headline)}</h2>${c.action ? `<p>${esc(c.action)}</p>` : ''}${c.made ? '<p class="note">Uses made-up sample data.</p>' : ''}${c.kind && c.kind !== 'table' ? draw(c, { kind: c.kind, measure: c.measure, width: 700, look: 'light' }) : ''}${table(c)}</section>`).join('')}</html>`;
  }
  const api = { read, kinds, draw, csv, report }; if (typeof module !== 'undefined') module.exports = api; else root.Charts = api;
})(this);
