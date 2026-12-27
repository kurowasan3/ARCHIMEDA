// 実験室：有限要素法。升目で板の形を描いて解く画面と、円孔のある板で要素の種類・分割の数の効き方を見る画面
import { gridMesh, solveFEM, holePlate } from './fem.js';
import { MATERIALS } from './beam.js';
import { h, css, controls, readParams, toQuery, outs, btn, row, note, assume, quests, chart, stage, fit, arrow, shell, sig, lut, fillQuad, bar } from './ui.js';
export const FILE_VERSION = '0.1.0';
const KIND = [['Q4I', '四角形（曲げに強い）'], ['Q4', '四角形（1次）'], ['T3', '三角形（1次）']];
const FIELD = [['mises', 'ミーゼス応力', 'seq'], ['sx', '垂直応力 σx', 'div'], ['sy', '垂直応力 σy', 'div'], ['txy', 'せん断応力 τxy', 'div'], ['ux', '横の変位', 'div'], ['uy', '縦の変位', 'div']];
const matOpt = Object.entries(MATERIALS).map(([k, m]) => [k, m.name]);
export const NX = 40, NY = 20;   // 描く升目
// 手本。on(i,j)：材料のある升目、fix(x,y)：固定する格子点（x=0..40, y=0..20）、load(x,y)：力をかける格子点
export const SHAPES = {
  cant: { name: '片持ちの板', on: (i, j) => j >= 6 && j < 14, fix: x => x === 0, load: (x, y) => x === 40 && y >= 6 && y <= 14, dir: 'd' },
  bracket: { name: 'L 字の金具', on: (i, j) => i < 14 || j < 8, fix: (x, y) => y === 20 && x <= 14, load: (x, y) => x === 40 && y <= 8, dir: 'd' },
  notch: { name: '切り欠きのある板', on: (i, j) => j >= 4 && j < 16 && !(Math.abs(i - 19.5) < 2 && j >= 12), fix: x => x === 0, load: (x, y) => x === 40 && y >= 4 && y <= 16, dir: 'r' },
  hole: { name: '穴のあいた板', on: (i, j) => Math.hypot(i - 19.5, j - 9.5) > 4.2, fix: x => x === 0, load: x => x === 40, dir: 'r' },
  bridge: { name: 'アーチ橋', on: (i, j) => j >= 14 || Math.hypot((i - 19.5) / 16, j / 13) > 1, fix: (x, y) => y === 0 && (x <= 4 || x >= 36), load: (x, y) => y === 20 && x >= 14 && x <= 26, dir: 'd' },
  hook: { name: 'フック', on: (i, j) => { const r = Math.hypot(i - 16.5, j - 8.5); return (r > 4 && r < 8.6 && (i > 16 || j < 9)) || (i >= 14 && i < 19 && j >= 13) || (r > 4 && r < 8.6 && j > 8 && i > 12); }, fix: (x, y) => y === 20 && x >= 14 && x <= 19, load: (x, y) => y === 5 && x >= 14 && x <= 20, dir: 'd' },
};
export function shapeState(key) { const s = SHAPES[key], on = new Uint8Array(NX * NY), fix = new Set(), load = new Set(); for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) on[i * NY + j] = s.on(i, j) ? 1 : 0; const has = (x, y) => [[0, 0], [1, 0], [0, 1], [1, 1]].some(([a, b]) => { const i = x - a, j = y - b; return i >= 0 && j >= 0 && i < NX && j < NY && on[i * NY + j]; }); for (let x = 0; x <= NX; x++) for (let y = 0; y <= NY; y++) if (has(x, y)) { if (s.fix(x, y)) fix.add(x * 100 + y); else if (s.load(x, y)) load.add(x * 100 + y); } return { on, fix, load }; }
// 描いた板を解く。div：1つの升目を div×div の要素に分ける。w：板の幅[m]。力 F は、力の点に等しく分ける
export function solveShape({ on, fix, load }, { w, t, F, dir, mat, kind, div }) {
  const M = MATERIALS[mat], mesh = gridMesh(NX * div, NY * div, w, w * NY / NX, (i, j) => on[Math.floor(i / div) * NY + Math.floor(j / div)]), used = new Set(mesh.E.flat()), fx = new Map(), ld = new Map();
  const expand = (set) => { const r = new Set(); for (const k of set) { const x = Math.floor(k / 100), y = k % 100; r.add(mesh.id(x * div, y * div)); for (const [a, b] of [[1, 0], [0, 1]]) if (set.has((x + a) * 100 + y + b)) for (let q = 1; q < div; q++) r.add(mesh.id(x * div + a * q, y * div + b * q)); } return [...r].filter(n => used.has(n)); };
  const fn = expand(fix), ln = expand(load).filter(n => !fn.includes(n)); for (const n of fn) { fx.set(2 * n, 0); fx.set(2 * n + 1, 0); }
  // 力は、端の点を半分の重みにして分ける（分割を変えても同じ荷重になるように）
  const wt = ln.map(n => { const x = mesh.X[2 * n], y = mesh.X[2 * n + 1], d = w / (NX * div) * 1.01; return Math.max(1, ln.filter(m => m !== n && Math.abs(mesh.X[2 * m] - x) + Math.abs(mesh.X[2 * m + 1] - y) < d).length); }), W = wt.reduce((a, b) => a + b, 0), dv = { d: [0, -1], u: [0, 1], r: [1, 0], l: [-1, 0] }[dir];
  ln.forEach((n, i) => { ld.set(2 * n, dv[0] * F * wt[i] / W); ld.set(2 * n + 1, dv[1] * F * wt[i] / W); });
  if (!fn.length || !ln.length) return { err: !fn.length ? '固定する点がありません。「固定」で支える所を塗ってください。' : '力をかける点がありません。「力」で塗ってください。' };
  // つながっていない部分があると解けない：力の点から固定点まで、材料でつながっているかを調べる
  const adj = new Map(); for (const e of mesh.E) for (const a of e) { if (!adj.has(a)) adj.set(a, new Set()); for (const b of e) adj.get(a).add(b); } const seen = new Set(fn), q = [...fn]; while (q.length) for (const b of adj.get(q.pop())) if (!seen.has(b)) { seen.add(b); q.push(b); }
  if (ln.some(n => !seen.has(n))) return { err: '力をかけた所が、固定した所までつながっていません。' };
  mesh.E = mesh.E.filter(e => seen.has(e[0]));
  const r = solveFEM({ mesh, E: M.E, nu: M.nu, t, kind, fix: fx, load: ld }); if (!r) return { err: 'この支え方では解けません。固定する点を2つ以上にしてください。' };
  let im = 0; for (let n = 0; n < r.mises.length; n++) if (r.mises[n] > r.mises[im]) im = n;
  const R = [0, 0]; for (const [d, f] of r.R) R[d % 2] += f;
  return { mesh, r, fx, ld, M, im, R, smax: r.mises[im], area: [...on].reduce((a, b) => a + b, 0) * (w / NX) ** 2 };
}
// 最大応力が要素の細かさで変わるかを、もう1つの分け方と比べて調べる。戻り値：細かいほう / 粗いほう − 1（解けなければ null）
// 鋭い内側の角・固定端があると、細かくするほど大きくなり続け、最大応力から出した安全率は決まった値にならない
export const MESH_TOL = 0.05;
export function meshChange(D, opt, S = solveShape(D, opt)) { const d = opt.div < 3 ? opt.div + 1 : opt.div - 1, q = solveShape(D, { ...opt, div: d }); return S.err || q.err ? null : (d > opt.div ? q.smax / S.smax : S.smax / q.smax) - 1; }
// 手本「穴のあいた板」と同じ割合の、滑らかな円孔の値（帯板の近似式）。升目の階段の穴は、段の角で応力が決まらないので、こちらと比べる
export function holeGuide({ w, t, F }) { const dw = 0.4, s = F / (t * w * NY / NX); return { dw, s, smax: s * heywood(dw) / (1 - dw) }; }   // 塗られていない升目は縦に 8 つ（板の高さ 20）
const range = (a, used) => { let lo = Infinity, hi = -Infinity; a.forEach((x, i) => { if (used[i]) { lo = Math.min(lo, x); hi = Math.max(hi, x); } }); return [lo, hi]; };
function fieldOf(S, k) { const { r } = S; if (k === 'ux' || k === 'uy') { const o = k === 'ux' ? 0 : 1, a = new Float64Array(r.mises.length); for (let i = 0; i < a.length; i++) a[i] = r.u[2 * i + o] * 1e3; return a; } return r[k].map(x => x / 1e6); }
function paintMesh(c, V, S, F, kind, lim, scale, lines) {
  const { mesh, r } = S, T = lut(kind, 14), sub = Math.max(1, Math.min(5, Math.round(1400 / mesh.E.length) + 1)), p = n => [V.X(mesh.X[2 * n] + scale * r.u[2 * n]), V.Y(mesh.X[2 * n + 1] + scale * r.u[2 * n + 1])];
  for (const e of mesh.E) fillQuad(c, e.map(p), e.map(n => F[n]), T, lim[0], lim[1], sub);
  if (lines) { c.strokeStyle = css('--text'); c.globalAlpha = 0.28; c.lineWidth = 0.6; c.beginPath(); for (const e of mesh.E) { const P = e.map(p); c.moveTo(...P[3]); P.forEach(q => c.lineTo(...q)); } c.stroke(); c.globalAlpha = 1; }
}
export const FEM_DEFS = [{ k: 'sh', label: '手本の形', options: Object.entries(SHAPES).map(([k, s]) => [k, s.name]) }, { k: 'w', label: '板の幅', unit: 'mm', min: 20, max: 2000, step: 10 }, { k: 't', label: '厚さ', unit: 'mm', min: 1, max: 100, step: 1 }, { k: 'F', label: '力の合計', unit: 'kN', min: 0.1, max: 100, step: 0.1 }, { k: 'dir', label: '力の向き', options: [['d', '下'], ['u', '上'], ['r', '右'], ['l', '左']] }, { k: 'mat', label: '材料', options: matOpt }, { k: 'kind', label: '要素の種類', options: KIND }, { k: 'div', label: '要素の細かさ', options: [[1, '粗い（1升に1つ）'], [2, 'ふつう（1升に4つ）'], [3, '細かい（1升に9つ）']] }];
export const FEM0 = { sh: 'bracket', w: 200, t: 10, F: 5, dir: 'd', mat: 'steel', kind: 'Q4I', div: 1 };
const pack = (S) => { let s = ''; for (let i = 0; i < S.on.length; i += 6) { let v = 0; for (let b = 0; b < 6; b++) v |= (S.on[i + b] ? 1 : 0) << b; s += 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[v]; } return s; };
const unpack = (s) => { const on = new Uint8Array(NX * NY), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; [...s].forEach((c, k) => { const v = A.indexOf(c); for (let b = 0; b < 6; b++) if (6 * k + b < on.length) on[6 * k + b] = v >= 0 && (v >> b) & 1; }); return on; };
const ptsQ = (set) => [...set].join('.'), unpts = (s) => new Set(s.split('.').map(Number).filter(k => Number.isInteger(k) && k >= 0 && k % 100 <= NY && Math.floor(k / 100) <= NX));
function mountDraw(host, api) {
  const v = { ...FEM0 }; readParams(api.params, FEM_DEFS, v); if (api.params.has('sh') && !api.params.has('dir')) v.dir = SHAPES[v.sh].dir;
  let D = shapeState(v.sh), S = null, f = 'mises', edit = false, tool = 'add', lines = true, big = 1, custom = false, down = false, tm = 0; const seen = new Map();
  if (api.params.has('on')) { D = { on: unpack(api.params.get('on')), fix: unpts(api.params.get('fx') || ''), load: unpts(api.params.get('ld') || '') }; custom = true; }
  const out = outs(), cb = bar(), msg = h('p', { cls: 'lb-warn', role: 'alert', hidden: true }), tip = h('p', { cls: 'lb-note', hidden: true });
  const st = stage((c, W, H) => {
    const w = v.w / 1e3, V = fit([0, w, 0, w / 2], W, H, 26), s = w / NX, g2 = css('--text-2');
    if (edit || !S || S.err) { for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { c.fillStyle = D.on[i * NY + j] ? css('--line-strong') : css('--surface-2'); c.fillRect(V.X(i * s) + 0.5, V.Y((j + 1) * s) + 0.5, V.s * s - 1, V.s * s - 1); } }
    else { const F = fieldOf(S, f), k = FIELD.find(x => x[0] === f)[2], [lo, hi] = range(F, S.r.used), m = Math.max(Math.abs(lo), Math.abs(hi)), lim = k === 'div' ? [-m, m] : [0, hi]; cb.set(k, lim[0], lim[1], FIELD.find(x => x[0] === f)[1] + (f[0] === 'u' ? ' [mm]' : ' [MPa]'), 14); const sc = big * 0.06 * w / (S.r.um || 1); paintMesh(c, V, S, F, k, lim, sc, lines && v.div < 3); c.fillStyle = g2; c.fillText(big ? `変形は ${sig(sc, 2)} 倍に拡大` : '変形なしの形', 8, H - 6); if (f === 'mises') { const n = S.im, X = V.X(S.mesh.X[2 * n] + sc * S.r.u[2 * n]), Y = V.Y(S.mesh.X[2 * n + 1] + sc * S.r.u[2 * n + 1]); c.strokeStyle = css('--text'); c.lineWidth = 2; c.beginPath(); c.arc(X, Y, 7, 0, 7); c.stroke(); } }
    if (edit || !S || S.err || !big) { for (const k of D.fix) { const X = V.X(Math.floor(k / 100) * s), Y = V.Y(k % 100 * s); c.fillStyle = css('--s1'); c.fillRect(X - 3.5, Y - 3.5, 7, 7); } const dv = { d: [0, 1], u: [0, -1], r: [1, 0], l: [-1, 0] }[v.dir]; for (const k of D.load) { const X = V.X(Math.floor(k / 100) * s), Y = V.Y(k % 100 * s); arrow(c, X, Y, X + 16 * dv[0], Y + 16 * dv[1], css('--s2'), 1.6); } }
  }, { ratio: 0.56, min: 210, max: 460, label: '有限要素法の結果' });
  const run = () => { const t0 = performance.now(), opt = { w: v.w / 1e3, t: v.t / 1e3, F: v.F * 1e3, dir: v.dir, mat: v.mat, kind: v.kind, div: v.div }; S = solveShape(D, opt); clearTimeout(tm);
    // 線形なので、変化の割合は形・向き・材料・要素だけで決まる（力や寸法を動かしている間は計算し直さない）
    const key = [pack(D), ptsQ(D.fix), ptsQ(D.load), v.dir, v.mat, v.kind, v.div].join(), known = seen.has(key), g = seen.get(key), fixed = g != null && Math.abs(g) <= MESH_TOL; if (!S.err && !known) tm = setTimeout(() => { seen.set(key, meshChange(D, opt)); run(); }, 250); msg.hidden = !S.err; msg.textContent = S.err || '';
    tip.hidden = custom || v.sh !== 'hole' || !['l', 'r'].includes(v.dir); if (!tip.hidden) { const g = holeGuide(opt); tip.replaceChildren(`この穴は升目の階段で表した近似で、最大応力は要素の分け方で変わります。同じ割合の滑らかな円孔なら、およそ ${sig(g.smax / 1e6)} MPa です（帯板の近似式。端の応力 ${sig(g.s / 1e6)} MPa の ${sig(g.smax / g.s)} 倍）。`, h('a', { href: `#lab=fem&v=hole&dw=${g.dw}&ab=1&s=${Math.min(200, Math.max(1, Math.round(g.s / 1e6)))}`, text: '滑らかな孔の画面で倍率を比べる' })); }
     cb.style.display = S.err || edit ? 'none' : ''; if (S.err) out.set([]); else { const sf = S.M.sy / S.smax; out.set([{ name: '最大のミーゼス応力', v: S.smax / 1e6, unit: 'MPa', note: '図の ○ の所' }, { name: fixed ? '降伏に対する安全率' : '安全率（この要素の分け方での値）', v: sf, st: sf < 1 ? 'ng' : fixed ? 'ok' : '', note: `${sf < 1 ? '最大の所で降伏応力を超えます（弾性の計算は使えません）。' : `降伏応力 ${sig(S.M.sy / 1e6)} MPa。`}${!known ? '要素の分け方で変わるかを確認中…' : g == null ? '' : fixed ? `要素を細かくしても最大応力の変化は ${sig(Math.abs(g) * 100, 2)} %` : `要素を細かくすると最大応力が ${sig(Math.abs(g) * 100, 2)} % ${g > 0 ? '上がる' : '下がる'}。安全かどうかの判断には使えない`}` }, { name: '最大の変位', v: S.r.um * 1e3, unit: 'mm' }, { name: '反力の合計', v: Math.hypot(...S.R) / 1e3, unit: 'kN', note: `かけた力 ${sig(v.F)} kN と釣り合う` }, { name: '質量', v: S.area * v.t / 1e3 * S.M.rho, unit: 'kg' }, { name: '要素 / 未知数', v: `${S.r.nel.toLocaleString()} / ${S.r.ndof.toLocaleString()}`, note: `計算 ${Math.round(performance.now() - t0)} ms` }]); } st.paint(); };
  const paintAt = (ev) => { const [W, H] = st.size(), w = v.w / 1e3, V = fit([0, w, 0, w / 2], W, H, 26), [X, Y] = st.at(ev), s = w / NX, x = V.ix(X) / s, y = V.iy(Y) / s; custom = true;
    if (tool === 'add' || tool === 'del') { for (let a = -1; a < 1; a++) for (let b = -1; b < 1; b++) { const p = Math.round(x) + a, q = Math.round(y) + b; if (p >= 0 && q >= 0 && p < NX && q < NY) D.on[p * NY + q] = tool === 'add' ? 1 : 0; } } else { const p = Math.round(x), q = Math.round(y); if (p >= 0 && q >= 0 && p <= NX && q <= NY) { const k = p * 100 + q; D.fix.delete(k); D.load.delete(k); if (tool === 'fix') D.fix.add(k); if (tool === 'load') D.load.add(k); } } st.paint(); };
  st.canvas.addEventListener('pointerdown', (ev) => { if (!edit) return; down = true; st.canvas.setPointerCapture(ev.pointerId); paintAt(ev); }); st.canvas.addEventListener('pointermove', (ev) => { if (down) paintAt(ev); }); st.canvas.addEventListener('pointerup', () => { down = false; });
  const C = controls(FEM_DEFS, v, (k) => { if (k === 'sh') { D = shapeState(v.sh); v.dir = SHAPES[v.sh].dir; custom = false; C.sync(); } run(); });
  const press = (b, on) => b.setAttribute('aria-pressed', String(on)), T = [['add', '材料を塗る'], ['del', '材料を消す'], ['fix', '固定'], ['load', '力'], ['clr', '固定・力を消す']].map(([k, t]) => btn(t, () => { tool = k; T.forEach((b, i) => press(b, ['add', 'del', 'fix', 'load', 'clr'][i] === k)); }, '', { 'aria-pressed': String(k === 'add') })), tools = row(...T, btn('全部消す', () => { D = { on: new Uint8Array(NX * NY), fix: new Set(), load: new Set() }; custom = true; st.paint(); })); tools.style.display = 'none';
  const eb = btn('形を描く', () => { edit = !edit; eb.textContent = edit ? '計算する' : '形を描く'; tools.style.display = edit ? '' : 'none'; sel.style.display = edit ? 'none' : ''; st.classList.toggle('grab', edit); if (edit) cb.style.display = 'none'; else run(); st.paint(); }, 'go'), fs = h('select', { cls: 'lb-sel', 'aria-label': '色で表す量', onchange: () => { f = fs.value; st.paint(); } }, FIELD.map(x => h('option', { value: x[0], text: x[1] }))), b1 = btn('要素の線', () => { lines = !lines; press(b1, lines); st.paint(); }, '', { 'aria-pressed': 'true' }), b2 = btn('変形を表示', () => { big = big ? 0 : 1; press(b2, big); st.paint(); }, '', { 'aria-pressed': 'true' }), sel = row(fs, b1, b2);
  host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, h('div', {}, st, cb), row(eb), tools, sel, msg, tip, out), h('div', { cls: 'lb side' }, C, assume(['薄い板の平面応力問題です。厚さ方向の応力は 0 とし、板は面内だけで変形します。', '材料は等方・線形弾性で、変形は小さいとします。降伏したあとの動き・割れ・座屈は計算しません。', '内側の鋭い角（L 字の隅など）では、理論上の応力が無限大になります。要素を細かくするほど最大応力が上がり続けるのは、計算の誤りではなくこのためです。実物では角に丸みを付けます。', '固定した点は縦・横とも動かないとします。固定した所の端でも、同じ理由で応力が高く出ます。丸い形も升目の階段で表すので、段の角で同じことが起きます。', '安全率は、図の ○ の1点の応力から出しています。要素を細かくして最大応力が 5 % より大きく変わるときは、緑の印を付けません。実物では、角の丸み・疲労・荷重のばらつきも調べる必要があります。', '応力は、要素の積分点の値を節点に外挿し、隣り合う要素で平均しています。'])), quests([{ q: 'L 字の金具の要素を細かくしていくと、内側の角の最大応力は？', c: ['ある値に近づく', '細かくするほど大きくなり続ける'], a: 1, why: '丸みのない内側の角は「応力の特異点」で、理論の応力が無限大です。要素を細かくするほど大きな値が出ます。変位のほうは、ちゃんと一定の値に近づきます。', set: { sh: 'bracket', div: 3 } }, { q: '片持ちの板を「三角形（1次）」の粗い要素で解くと、変位は「四角形（曲げに強い）」と比べて？', c: ['小さく出る（固すぎる）', '大きく出る（柔らかすぎる）', 'ほぼ同じ'], a: 0, why: '1次の三角形は要素の中でひずみが一定なので、曲げの変形を表しきれず、実際より固い板として振る舞います。細かく分けるか、曲げに強い要素を使います。', set: { sh: 'cant', kind: 'T3', div: 1 } }], (s) => { Object.assign(v, s); if (s.sh) { D = shapeState(s.sh); v.dir = SHAPES[s.sh].dir; custom = false; } C.sync(); run(); })));
  run(); api.onShare(() => toQuery({ ...v, ...(custom ? { on: pack(D), fx: ptsQ(D.fix), ld: ptsQ(D.load) } : {}) }));
  return () => { clearTimeout(tm); st.destroy(); };
}
// ---------- 円孔のある板：理論と比べる
export const HOLE_DEFS = [{ k: 'dw', label: '孔の直径 / 板の幅', unit: '', min: 0.04, max: 0.7, step: 0.02 }, { k: 'ab', label: '孔の形（引張に垂直な半径 / 平行な半径）', unit: '', min: 0.4, max: 3, step: 0.1 }, { k: 's', label: '引っ張る応力（板の端）', unit: 'MPa', min: 1, max: 200, step: 1 }, { k: 'kind', label: '要素の種類', options: KIND }, { k: 'n', label: '分割の数（孔のまわり）', unit: '', min: 6, max: 48, step: 2 }];
export const holeCase = (v) => { const W = 1, b = v.dw * W, a = b / v.ab; return holePlate({ W: Math.max(3 * a, 2), H: W, a, b, s: v.s * 1e6, E: 206e9, nu: 0.3, nt: v.n, nr: Math.max(4, Math.round(v.n * 0.75)), kind: v.kind }); };
const heywood = (x) => 2 + (1 - x) ** 3;   // 帯板の円孔の応力集中係数（最小断面の公称応力を基準にした近似式）
function mountHole(host, api) {
  const v = { dw: 0.2, ab: 1, s: 100, kind: 'Q4I', n: 24 }; readParams(api.params, HOLE_DEFS, v); let R = null; const out = outs(), cb = bar(), ch = chart(190), cv = chart(190);
  const st = stage((c, W, H) => { if (!R) return; const X = R.mesh.X; let w = 0; for (let i = 0; i < X.length; i += 2) w = Math.max(w, X[i]); const V = fit([0, w, 0, 1], W, H, 24), F = R.r.sx.map(x => x / 1e6), hi = range(F, R.r.used)[1], S = { mesh: R.mesh, r: R.r }; cb.set('div', -hi, hi, '引張方向の応力 σx [MPa]', 14); paintMesh(c, V, S, F, 'div', [-hi, hi], 0, true); for (let i = 0; i <= 8; i++) arrow(c, V.X(w) + 2, V.Y(i / 8), V.X(w) + 20, V.Y(i / 8), css('--s2'), 1.5); c.fillStyle = css('--text-2'); c.fillText('対称なので 1/4 だけを解く', 8, 16); }, { ratio: 0.5, min: 220, max: 400, label: '円孔のある板の応力' });
  let tm; const run = () => { R = holeCase(v); const { mesh, r, top } = R, nr = mesh.nr, pts = [], b = v.dw, kg = heywood(v.dw) / (1 - v.dw); for (let i = 0; i <= nr; i++) { const n = mesh.id(i, mesh.nt); pts.push([mesh.X[2 * n + 1] / b, r.sx[n] / (v.s * 1e6)]); }
    const th = v.ab === 1 ? Array.from({ length: 60 }, (_, i) => { const y = 1 + (1 / b - 1) * i / 59; return [y, 1 + 0.5 / y ** 2 + 1.5 / y ** 4]; }) : [];
    ch.set({ title: '孔の縁から板の端までの応力（板の端の応力を 1 とする）', xl: '孔の中心からの距離 / 孔の半径', series: [{ name: 'FEM', pts }, ...(th.length ? [{ name: '無限に広い板の厳密解（キルシュ）', pts: th, dash: 1 }] : [])] });
    out.set([{ name: '孔の縁の最大応力', v: r.sx[top] / 1e6, unit: 'MPa' }, { name: '応力集中係数（端の応力を基準）', v: R.Kt, note: v.ab === 1 ? `帯板の近似式 ${sig(kg)}（差 ${sig((R.Kt / kg - 1) * 100, 2)} %）` : `無限板の楕円孔 1 + 2b/a = ${sig(1 + 2 * v.ab)}` }, { name: '最小断面の平均応力を基準', v: R.KtNet, note: v.ab === 1 ? `近似式 2 + (1−d/w)³ = ${sig(heywood(v.dw))}` : '' }, { name: '未知数の数', v: r.ndof.toLocaleString() }]); st.paint();
    clearTimeout(tm); tm = setTimeout(() => { cv.set({ title: '分割を細かくしたときの応力集中係数', xl: '孔のまわりの分割の数', y0: false, series: KIND.map(([k, n]) => ({ name: n, pts: [6, 8, 12, 16, 24, 32, 40].map(q => [q, holeCase({ ...v, kind: k, n: q }).Kt]) })), vx: [{ x: v.n, t: 'いま' }] }); }, 250); };
  const C = controls(HOLE_DEFS, v, run);
  host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, h('div', {}, st, cb), out, ch, cv), h('div', { cls: 'lb side' }, C, assume(['幅の決まった帯板を引っ張る平面応力問題で、上下・左右の対称から 1/4 だけを解いています。', '近似式は、最小断面の公称応力を基準にした応力集中係数 2 + (1 − d/w)³ です（円孔のとき）。', '無限に広い板の厳密解との差は、板の幅が限られていることと、要素の誤差の両方から来ます。'])), quests([{ q: '広い板に小さな丸い孔をあけて引っ張ると、孔の縁の応力は、離れた所の何倍？', c: ['約 1.5 倍', '約 2 倍', '約 3 倍'], a: 2, why: '無限に広い板の円孔の応力集中係数はちょうど 3 です。孔の大きさにはよりません（小さな孔でも 3 倍）。', set: { dw: 0.04, ab: 1, n: 40 } }, { q: '孔を、引張に垂直な向きに長い楕円（2 : 1）にすると？', c: ['約 2 倍', '約 3 倍', '約 5 倍'], a: 2, why: '楕円孔の応力集中係数は 1 + 2b/a。b/a = 2 で 5 になります。き裂は b/a がとても大きい孔なので、先端の応力が非常に高くなります。', set: { dw: 0.06, ab: 2, n: 48 } }], (s) => { Object.assign(v, s); C.sync(); run(); })));
  run(); api.onShare(() => toQuery(v)); return () => { clearTimeout(tm); st.destroy(); };
}
export function mount(host, ctx) { return shell(host, ctx, { draw: { name: '形を描いて解く', mount: mountDraw }, hole: { name: '孔のある板（理論と比べる）', mount: mountHole } }); }
