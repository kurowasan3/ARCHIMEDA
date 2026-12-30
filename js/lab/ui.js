// 実験室の画面の部品：入力・結果の表・折れ線グラフ・場の色塗り・予想の問題・仮定の一覧
import { sig } from './num.js';
export const FILE_VERSION = '0.1.0';
export { sig };

// 要素を作る。attrs の on… は関数、html は中身の HTML（アプリの中で書いた文だけに使う。入力された文字は text か子に渡す）
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k === 'text') e.textContent = v; else if (k === 'cls') e.className = v; else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
let uid = 0;

// ---------- 入力。defs：{ k, label, unit, min, max, step } または { k, label, options: [[値, 名前]…] }。values を直接書きかえ、onChange(k) を呼ぶ
export function controls(defs, values, onChange) {
  const el = h('div', { cls: 'lb-ctl' }), up = {};
  for (const d of defs) {
    if (!d) continue;
    const id = `lb${++uid}`;
    if (d.options) {
      const s = h('select', { id, onchange: () => { const o = d.options.find(x => String(x[0]) === s.value); values[d.k] = o[0]; onChange(d.k); } }, d.options.map(([v, n]) => h('option', { value: String(v), text: n })));
      up[d.k] = () => { s.value = String(values[d.k]); }; up[d.k]();
      el.append(h('div', { cls: 'lb-row' }, h('label', { for: id, text: d.label }), s));
      continue;
    }
    const r = h('input', { type: 'range', min: String(d.min), max: String(d.max), step: String(d.step), 'aria-label': d.label }), n = h('input', { type: 'number', id, min: String(d.min), max: String(d.max), step: 'any', inputmode: 'decimal' });
    const show = () => { r.value = values[d.k]; n.value = +(+values[d.k]).toPrecision(6); };
    up[d.k] = show; show();
    r.addEventListener('input', () => { values[d.k] = +r.value; n.value = +(+r.value).toPrecision(6); onChange(d.k); });
    n.addEventListener('change', () => { const v = parseFloat(n.value); if (Number.isFinite(v)) values[d.k] = Math.min(d.max, Math.max(d.min, v)); show(); onChange(d.k); });
    el.append(h('div', { cls: 'lb-row' }, h('label', { for: id, text: d.label }), h('span', { cls: 'v' }, n, d.unit || ''), r));
  }
  el.sync = () => Object.values(up).forEach(f => f());
  return el;
}
// 共有リンク・問題から渡された条件を values に入れる（知らない鍵・範囲外は使わない）
export function readParams(params, defs, values) {
  let hit = false;
  for (const d of defs) {
    if (!d || !params.has(d.k)) continue;
    const s = params.get(d.k);
    if (d.options) { const o = d.options.find(x => String(x[0]) === s); if (o) { values[d.k] = o[0]; hit = true; } } else { const v = parseFloat(s); if (Number.isFinite(v)) { values[d.k] = Math.min(d.max, Math.max(d.min, v)); hit = true; } }
  }
  return hit;
}
export const toQuery = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, typeof v === 'number' ? String(+v.toPrecision(6)) : String(v)])).toString();

// ---------- 結果。list：{ name, v, unit, note, st: 'ok' | 'ng' }（v が数なら有効数字3桁）
export function outs() {
  const el = h('div', { cls: 'lb-out', 'aria-live': 'off' });
  el.set = (list) => { el.replaceChildren(...list.filter(Boolean).map(o => h('div', { cls: o.st || '' }, h('span', { text: o.name }), h('b', {}, typeof o.v === 'number' ? sig(o.v, o.n || 3) : String(o.v), o.unit ? h('small', { text: o.unit }) : null), o.note ? h('em', { text: o.note }) : null))); };
  return el;
}
export function tabs(items, cur, onPick) {
  const el = h('div', { cls: 'lb-tabs', role: 'group' }, items.map(([k, n]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === cur), text: n, onclick: () => { el.pick(k); onPick(k); } })));
  // 選んだタブに印を付け、狭い画面で横に隠れていれば見える所まで動かす
  el.pick = (k) => el.querySelectorAll('button').forEach(b => { const on = b.dataset.k === k; b.setAttribute('aria-pressed', String(on)); if (on) { const p = el.getBoundingClientRect(), q = b.getBoundingClientRect(); el.scrollLeft += q.left - p.left - (p.width - q.width) / 2; } });
  return el;
}
export const btn = (text, onclick, cls = '', attrs = {}) => h('button', { type: 'button', cls, text, onclick, ...attrs });
export const row = (...k) => h('div', { cls: 'lb-btns' }, ...k);
export const note = (text) => h('p', { cls: 'lb-note', text });
export function assume(list) { return h('details', {}, h('summary', { text: 'このモデルの仮定と計算方法' }), h('ul', {}, list.map(t => h('li', { text: t })))); }

// ---------- 予想 → 実験。qs：{ q, c: [選択肢], a: 正解の番号, why, set: 条件 }。先に予想を選び、そのあと条件を入れて結果を見る
export function quests(qs, apply) {
  let i = 0;
  const el = h('div', { cls: 'lb-quest full' });
  const draw = () => {
    const x = qs[i], ans = h('div', { cls: 'ans', role: 'status' });
    const cs = x.c.map((t, k) => h('button', { type: 'button', cls: 'choice', text: t, onclick: () => {
      cs.forEach((b, j) => { b.disabled = true; b.classList.toggle('right', j === x.a); if (j === k && k !== x.a) b.classList.add('wrong'); });
      if (x.set) apply(x.set);
      ans.replaceChildren(h('p', { style: 'margin:8px 0' }, h('b', { text: k === x.a ? '予想どおり。' : '予想と違う結果です。' }), x.why), row(qs.length > 1 ? btn('次の予想', () => { i = (i + 1) % qs.length; draw(); }) : null));
    } }));
    el.replaceChildren(h('b', { cls: 'lb-cap', text: `予想してから動かす（${i + 1} / ${qs.length}）` }), h('p', { cls: 'q', text: x.q }), h('div', { cls: 'choices' }, cs), ans);
  };
  draw();
  return el;
}

// ---------- 折れ線グラフ（SVG）。set({ title, xl, yl, series: [{ name, pts: [[x, y]…], color, dash, area }], vx: [{ x, t }], pts: [{ x, y, t, color }], y0: 0 を含める, ylim, xlim, table・tip: false で数の表・指した所の値を出さない（同じ x に点が2つある、輪になる線） })
const SER = ['--s1', '--s2', '--s3', '--s4'];
function ticks(lo, hi, n) { const s = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(s)), e = s / p, st = (e < 1.5 ? 1 : e < 3.5 ? 2 : e < 7.5 ? 5 : 10) * p, r = []; for (let v = Math.ceil(lo / st - 1e-9) * st; v <= hi + st * 1e-6; v += st) r.push(Math.abs(v) < st * 1e-9 ? 0 : v); return r; }
const tickText = (v, all) => { const m = Math.max(...all.map(Math.abs)); if (m >= 1e5 || (m < 1e-2 && m > 0)) { if (v === 0) return '0'; const e = Math.floor(Math.log10(m)); return `${+(v / 10 ** e).toPrecision(3)}e${e}`; } return String(+v.toPrecision(6)); };
export function chart(height = 210) {
  const el = h('div', { cls: 'lb-chart' }); let spec = null;
  const draw = () => {
    if (!spec || !el.isConnected) return;
    const W = Math.max(240, el.clientWidth - 20), H = spec.h || height, S = spec.series.filter(s => s.pts.length), all = S.flatMap(s => s.pts).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const ex = spec.pts || [];
    let x0 = Math.min(...all.map(p => p[0]), ...ex.map(p => p.x)), x1 = Math.max(...all.map(p => p[0]), ...ex.map(p => p.x)), y0 = Math.min(...all.map(p => p[1]), ...ex.map(p => p.y)), y1 = Math.max(...all.map(p => p[1]), ...ex.map(p => p.y));
    if (!all.length && !ex.length) { x0 = y0 = 0; x1 = y1 = 1; }
    if (spec.xlim) [x0, x1] = spec.xlim; if (spec.y0 !== false) { y0 = Math.min(0, y0); y1 = Math.max(0, y1); }
    if (spec.ylim) { y0 = spec.ylim[0] ?? y0; y1 = spec.ylim[1] ?? y1; }
    if (y1 - y0 < 1e-12 * Math.max(1, Math.abs(y1))) { y0 -= 1e-6 + Math.abs(y0) * 0.1; y1 += 1e-6 + Math.abs(y1) * 0.1; } if (!spec.ylim) { const p = (y1 - y0) * 0.06; if (y1 !== 0) y1 += p; if (y0 !== 0) y0 -= p; } if (x1 === x0) x1 = x0 + 1;
    const ty = ticks(y0, y1, 4), L = 12 + 7 * Math.max(...ty.map(t => tickText(t, ty).length)), R = 12, T = spec.yl ? 22 : 8, B = 36, X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => T + (y1 - y) / (y1 - y0) * (H - T - B), tx = ticks(x0, x1, W < 420 ? 4 : 7);
    const g2 = css('--text-2'), gr = css('--chart-grid'), ax = css('--chart-axis'), c = (s, i) => css(s.color || SER[i % 4]);
    const path = (s) => { let d = '', on = false; for (const p of s.pts) { if (!Number.isFinite(p[1]) || !Number.isFinite(p[0])) { on = false; continue; } d += `${on ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Math.min(H * 3, Math.max(-H * 2, Y(p[1]))).toFixed(1)}`; on = true; } return d; };
    const cid = `cl${++uid}`, t = (x, y, s, a = 'middle', k = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}" font-size="11.5" fill="${g2}" ${k}>${s}</text>`;
    const E = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    el.innerHTML = `${spec.title ? `<p class="lb-cap">${E(spec.title)}</p>` : ''}${S.length > 1 ? `<ul class="lb-legend">${S.map((s, i) => `<li><i style="background:${c(s, i)}"></i>${E(s.name)}</li>`).join('')}</ul>` : ''}
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${E(spec.title || spec.yl || 'グラフ').replace(/"/g, '')}"><defs><clipPath id="${cid}"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>
      ${ty.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 0 ? ax : gr}"/>${t(L - 6, Y(v) + 4, tickText(v, ty), 'end')}`).join('')}
      <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="${ax}"/>${tx.map(v => t(X(v), H - B + 16, tickText(v, tx))).join('')}
      ${t((L + W - R) / 2, H - 4, E(spec.xl || ''))}${spec.yl ? t(2, 12, E(spec.yl), 'start') : ''}
      <g clip-path="url(#${cid})">${S.map((s, i) => `${s.area ? `<path d="${path(s)}L${X(s.pts.at(-1)[0])} ${Y(0)}L${X(s.pts[0][0])} ${Y(0)}Z" fill="${c(s, i)}" opacity=".13"/>` : ''}${s.dots ? s.pts.map(p => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="${s.dots}" fill="${c(s, i)}" opacity="${s.op || 1}"/>`).join('') : `<path d="${path(s)}" fill="none" stroke="${c(s, i)}" stroke-width="2" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="6 4"' : ''}/>`}`).join('')}</g>
      ${(spec.vx || []).filter(v => v.x >= x0 && v.x <= x1).map(v => `<line x1="${X(v.x)}" x2="${X(v.x)}" y1="${T}" y2="${H - B}" stroke="${g2}" stroke-dasharray="3 3"/>${t(Math.min(W - R - 4, X(v.x) + 4), T + 11, E(v.t || ''), X(v.x) > W * 0.75 ? 'end' : 'start')}`).join('')}
      ${ex.map(p => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="5" fill="${css(p.color || '--primary')}" stroke="${css('--surface')}" stroke-width="2"/>${p.t ? t(X(p.x) + (X(p.x) > W * 0.7 ? -9 : 9), Y(p.y) - 8, E(p.t), X(p.x) > W * 0.7 ? 'end' : 'start', 'font-weight="600"') : ''}`).join('')}
      <line class="cx" y1="${T}" y2="${H - B}" stroke="${g2}" visibility="hidden"/><rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg>`;
    const svg = el.querySelector('svg'), cx = el.querySelector('.cx'); let tip = null;
    const off = () => { cx.setAttribute('visibility', 'hidden'); tip?.remove(); tip = null; };
    if (spec.tip !== false && !S.some(s => s.dots)) svg.addEventListener('pointermove', (ev) => {
      const b = svg.getBoundingClientRect(), x = x0 + (ev.clientX - b.left - L) / (W - L - R) * (x1 - x0); if (x < x0 || x > x1 || !S.length) return off();
      const near = S.map(s => s.pts.reduce((a, p) => (Math.abs(p[0] - x) < Math.abs(a[0] - x) ? p : a))), xx = X(near[0][0]);
      cx.setAttribute('x1', xx); cx.setAttribute('x2', xx); cx.setAttribute('visibility', 'visible');
      if (!tip) { tip = h('div', { cls: 'tip' }); el.append(tip); }
      tip.innerHTML = `${E(spec.xl || 'x')}：${sig(near[0][0])}<br>${near.map((p, i) => `${S.length > 1 ? E(S[i].name) + '：' : ''}${sig(p[1])}`).join('<br>')}`;
      const w = tip.offsetWidth; tip.style.top = `${svg.offsetTop + T + 2}px`; tip.style.left = `${Math.max(0, Math.min(el.clientWidth - w - 4, xx + 20 + w > el.clientWidth ? xx - w : xx + 20))}px`;
    });
    svg.addEventListener('pointerleave', off);
    if (spec.table !== false && S.length && !S.some(s => s.dots)) {
      const d = h('details', { style: 'border:0;padding:0 4px;background:none' }, h('summary', { text: '数値の表', style: 'font-size:12.5px;font-weight:400;color:var(--text-2);min-height:34px' }));
      d.addEventListener('toggle', () => { if (!d.open || d.children.length > 1) return; const n = S[0].pts.length, k = [...new Set(Array.from({ length: 11 }, (_, i) => Math.round(i * (n - 1) / 10)))]; d.append(h('div', { cls: 'lb-scroll' }, h('table', { cls: 'lb-table' }, h('tr', {}, h('th', { text: spec.xl || 'x' }), S.map(s => h('th', { text: s.name || spec.yl }))), k.map(i => h('tr', {}, h('td', { text: sig(S[0].pts[i][0]) }), S.map(s => h('td', { text: sig((s.pts.length === n ? s.pts[i] : s.pts.reduce((a, p) => (Math.abs(p[0] - S[0].pts[i][0]) < Math.abs(a[0] - S[0].pts[i][0]) ? p : a)))[1]) }))))))); });
      el.append(d);
    }
  };
  const ro = new ResizeObserver(() => requestAnimationFrame(() => { if (el.clientWidth !== el._w) { el._w = el.clientWidth; draw(); } })); ro.observe(el);   // 大きさの通知の中で大きさを変えない（次のフレームで描く）
  el.set = (s) => { spec = s; if (!el.contains(document.activeElement)) draw(); }; el.redraw = draw;
  return el;
}

// ---------- 図の台（canvas）。draw(ctx, W, H) は CSS の px で描く。ratio：高さ / 幅
export function stage(draw, { ratio = 0.56, min = 220, max = 520, grab = false, label = '' } = {}) {
  const cv = h('canvas', { role: 'img', 'aria-label': label }), el = h('div', { cls: `lb-stage${grab ? ' grab' : ''}` }, cv); let W = 0, H = 0, queued = false, dead = false;
  const paint = () => { queued = false; if (dead || !W) return; const d = Math.min(2, devicePixelRatio || 1), c = cv.getContext('2d'); if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); cv.style.height = `${H}px`; } c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H); c.font = '12px ' + css('--sans'); draw(c, W, H); };
  const ro = new ResizeObserver(() => requestAnimationFrame(() => { const w = el.clientWidth; if (!dead && w && w !== W) { W = w; H = Math.round(Math.min(max, Math.max(min, w * ratio))); paint(); } })); ro.observe(el);
  el.paint = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  el.now = paint; el.canvas = cv; el.size = () => [W, H]; el.destroy = () => { dead = true; ro.disconnect(); };
  el.at = (ev) => { const b = cv.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
  return el;
}
// 画面に合わせて世界座標を写す。box = [x0, x1, y0, y1]
export function fit(box, W, H, pad = 24) { const s = Math.min((W - 2 * pad) / (box[1] - box[0] || 1), (H - 2 * pad) / (box[3] - box[2] || 1)), ox = W / 2 - s * (box[0] + box[1]) / 2, oy = H / 2 + s * (box[2] + box[3]) / 2; return { s, X: x => ox + s * x, Y: y => oy - s * y, ix: X => (X - ox) / s, iy: Y => (oy - Y) / s }; }
export function arrow(c, x0, y0, x1, y1, color, w = 2) { const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0); if (L < 1) return; const k = Math.min(9, L * 0.6); c.strokeStyle = c.fillStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1 - k * 0.8 * Math.cos(a), y1 - k * 0.8 * Math.sin(a)); c.stroke(); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - k * Math.cos(a - 0.42), y1 - k * Math.sin(a - 0.42)); c.lineTo(x1 - k * Math.cos(a + 0.42), y1 - k * Math.sin(a + 0.42)); c.fill(); }
export function ground(c, x, y, size = 12, ang = 0) { c.save(); c.translate(x, y); c.rotate(ang); c.strokeStyle = css('--text-2'); c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 0); c.lineTo(-size * 0.7, size); c.lineTo(size * 0.7, size); c.closePath(); c.stroke(); c.beginPath(); for (let i = -1; i <= 2; i++) { c.moveTo(i * size * 0.5, size); c.lineTo(i * size * 0.5 - size * 0.4, size * 1.45); } c.stroke(); c.restore(); }

// ---------- 色。seq：大きさ（1つの色相の濃淡）、heat：温度（橙の濃淡）、div：正負（青 − 灰 − 赤）
const hex = (s) => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
const RAMP = { seq: ['#e3effc', '#9dc8f7', '#519ced', '#2370cd', '#1757ac', '#0b2f63'], heat: ['#fdf0e2', '#f9cfa2', '#f39b55', '#dd6a26', '#a83f12', '#5c1c08'], div: ['#0f4a96', '#519ced', '#b6d5f8', '#ececec', '#f7bdb6', '#e0574f', '#8f1d22'] };
const DARK = { seq: ['#16222e', '#1b4a80', '#2370cd', '#519ced', '#9dc8f7', '#e8f3ff'], heat: ['#2a1a12', '#7a3110', '#c4561c', '#f0893c', '#f9bf85', '#fff0dc'], div: ['#9dc8f7', '#338ced', '#1c4f87', '#3a3f42', '#8a3030', '#eb6263', '#f9bdb7'] };
const lutC = {};
export function lut(kind, bands = 0) {
  const key = kind + isDark() + bands; if (lutC[key]) return lutC[key];
  const R = (isDark() ? DARK : RAMP)[kind].map(hex), T = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) { let f = i / 255; if (bands) f = (Math.min(bands - 1, Math.floor(f * bands)) + 0.5) / bands; const p = f * (R.length - 1), a = Math.min(R.length - 2, Math.floor(p)); for (let k = 0; k < 3; k++) T[3 * i + k] = R[a][k] + (R[a + 1][k] - R[a][k]) * (p - a); }
  return (lutC[key] = T);
}
export const color = (T, f) => { const i = 3 * Math.max(0, Math.min(255, Math.round(f * 255))); return `rgb(${T[i]},${T[i + 1]},${T[i + 2]})`; };
// 色の目盛り。set(kind, lo, hi, 単位)
export function bar() {
  const cv = h('canvas', { width: 256, height: 1, 'aria-hidden': 'true' }), a = h('span'), b = h('span'), n = h('span'), el = h('div', { cls: 'lb-bar' }, n, a, cv, b);
  el.set = (kind, lo, hi, name = '', bands = 0) => { const T = lut(kind, bands), c = cv.getContext('2d'), I = c.createImageData(256, 1); for (let i = 0; i < 256; i++) { I.data[4 * i] = T[3 * i]; I.data[4 * i + 1] = T[3 * i + 1]; I.data[4 * i + 2] = T[3 * i + 2]; I.data[4 * i + 3] = 255; } c.putImageData(I, 0, 0); n.textContent = name; a.textContent = sig(lo); b.textContent = sig(hi); };
  return el;
}
// 升目の場 v(i, j)（j は下から）を、左上 (x, y)・大きさ w×h に描く。alpha(i,j) が 0 の升目は描かない
export function raster(c, nx, ny, val, T, lo, hi, x, y, w, h0, { mask = null, smooth = true } = {}) {
  const o = document.createElement('canvas'); o.width = nx; o.height = ny; const g = o.getContext('2d'), I = g.createImageData(nx, ny), s = 255 / (hi - lo || 1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = 4 * ((ny - 1 - j) * nx + i), k = 3 * Math.max(0, Math.min(255, Math.round((val(i, j) - lo) * s))); I.data[p] = T[k]; I.data[p + 1] = T[k + 1]; I.data[p + 2] = T[k + 2]; I.data[p + 3] = mask && !mask(i, j) ? 0 : 255; }
  g.putImageData(I, 0, 0); c.imageSmoothingEnabled = smooth; c.drawImage(o, x, y, w, h0);
}
// 節点の値をもつ四角形の要素を、なめらかに塗る（要素を細かく分けて、形状関数で補間）
export function fillQuad(c, P, v, T, lo, hi, sub) {
  for (let a = 0; a < sub; a++) for (let b = 0; b < sub; b++) {
    const q = (x, y) => [(1 - x) * (1 - y), x * (1 - y), x * y, (1 - x) * y], at = (x, y) => { const n = q(x / sub, y / sub); let X = 0, Y = 0; for (let i = 0; i < 4; i++) { X += n[i] * P[i][0]; Y += n[i] * P[i][1]; } return [X, Y]; }, m = q((a + 0.5) / sub, (b + 0.5) / sub);
    c.fillStyle = c.strokeStyle = color(T, (m[0] * v[0] + m[1] * v[1] + m[2] * v[2] + m[3] * v[3] - lo) / (hi - lo || 1));
    c.beginPath(); c.moveTo(...at(a, b)); c.lineTo(...at(a + 1, b)); c.lineTo(...at(a + 1, b + 1)); c.lineTo(...at(a, b + 1)); c.closePath(); c.fill(); c.lineWidth = 0.6; c.stroke();
  }
}
// 毎フレーム f(経過秒) を呼ぶ。止める関数を返す。画面が隠れているあいだは進めない
export function loop(f) { let id = 0, last = performance.now(), on = true; const go = (t) => { if (!on) return; const d = Math.min(0.05, (t - last) / 1000); last = t; if (!document.hidden) f(d); id = requestAnimationFrame(go); }; id = requestAnimationFrame(go); return () => { on = false; cancelAnimationFrame(id); }; }
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// タブのある実験室の土台。views：{ 鍵: { name, mount(host, api) → 片付ける関数 } }
export function shell(host, ctx, views, first) {
  const body = h('div'), keys = Object.keys(views); let off = null, share = () => '', req = ctx.params;
  const want = ctx.params.get('v'); let cur = views[want] ? want : first || keys[0];
  // 開いている画面を知らせる（画面の指定が無いリンクは、最初の画面を指す）
  const open = (k) => { if (off) off(); cur = k; if (ctx.onView) ctx.onView(k, k === keys[0]); body.replaceChildren(); off = views[k].mount(body, { ...ctx, params: req, onShare: (f) => { share = f; } }) || null; req = new URLSearchParams(); };
  const T = keys.length > 1 ? tabs(keys.map(k => [k, views[k].name]), cur, (k) => { T.pick(k); open(k); }) : null;
  host.replaceChildren(h('div', { cls: 'lb' }, T, body, row(btn('この条件のリンクをコピー', () => ctx.share([keys.length > 1 ? `v=${cur}` : '', share()].filter(Boolean).join('&'))))));
  if (T) T.pick(cur);
  open(cur);
  return { destroy() { if (off) off(); off = null; } };
}
