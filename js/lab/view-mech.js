// 実験室：機構と剛体の運動。手本のモデルを動かす画面と、自分で組み立てる画面
import { Mech, PRESETS, presetModel, grashof } from './mech.js';
import { clean, encode, decode, loadAll, saveAll, diagnose } from './model-io.js';
import { h, css, controls, readParams, toQuery, outs, btn, row, note, assume, quests, chart, stage, fit, arrow, ground, loop, reduced, shell, sig } from './ui.js';
export const FILE_VERSION = '0.1.0';
const DEG = 180 / Math.PI;
let handoff = null;   // 「このモデルを改造する」で渡すモデル

// ---------- 計算：はじめから T 秒までを先に解いて、コマ（1/60 秒ごと）に残す
function record(model, T) {
  const s = new Mech(model), F = [], e0 = s.energy(), ids = [...s.N.keys()];
  const snap = () => F.push({ t: s.t, q: s.q.slice(), v: s.v.slice(), a: (s.a || s.v).slice(), E: s.energy(), R: ids.map(i => s.reaction(i)), M: s.motorTorque() });
  snap(); const n = Math.round(T * 60);
  for (let i = 0; i < n && !s.bad; i++) { for (let k = 0; k < 10 && s.step(1 / 600); k++); if (!s.bad) snap(); }
  return { s, F, ids, e0, bad: s.bad };
}
const nodeAt = (s, f, id) => s.nodeState(s.N.get(id), f.q, f.v);
function nodeAcc(s, f, id) { const n = s.N.get(id), a = n.at[0]; if (!a || n.fix) return 0; const i = 3 * a.b, p = s.pt(a, f.q), x = p[0] - f.q[i], y = p[1] - f.q[i + 1], w = f.v[i + 2], al = f.a[i + 2]; return Math.hypot(f.a[i] - al * y - w * w * x, f.a[i + 1] + al * x - w * w * y); }

// 図に出す量。対象は body（部品）・node（節点）・all
const QTY = {
  body: [['th', '角度 [°]', (s, f, i) => f.q[3 * i + 2] * DEG], ['w', '角速度 [rad/s]', (s, f, i) => f.v[3 * i + 2]], ['al', '角加速度 [rad/s²]', (s, f, i) => f.a[3 * i + 2]]],
  node: [['x', '横の位置 x [m]', (s, f, id) => nodeAt(s, f, id)[0]], ['y', '縦の位置 y [m]', (s, f, id) => nodeAt(s, f, id)[1]], ['sp', '速さ [m/s]', (s, f, id) => Math.hypot(nodeAt(s, f, id)[2], nodeAt(s, f, id)[3])], ['ac', '加速度の大きさ [m/s²]', nodeAcc], ['R', 'つなぎ目の力 [N]', (s, f, id, ids) => f.R[ids.indexOf(id)]]],
};
const label = (model, key) => { if (key === 'all') return 'エネルギー'; if (key === 'motor') return 'モータのトルク'; const [k, id] = key.split(':'); if (k === 'node') return `節点 ${id}`; const b = model.bodies.find(x => x.id === id), i = model.bodies.filter(x => x.type === b.type).indexOf(b) + 1; return `${b.type === 'disc' ? (b.z ? '歯車' : '円板') : b.type === 'mass' ? '質点' : b.nodes.length === 3 ? '三角板' : 'リンク'} ${b.type === 'link' ? model.bodies.filter(x => x.type === 'link').indexOf(b) + 1 : i}`; };

// ---------- 描画
function bounds(R) { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; const put = (x, y, r = 0) => { a = Math.min(a, x - r); b = Math.max(b, x + r); c = Math.min(c, y - r); d = Math.max(d, y + r); }; const { s } = R; for (const n of s.N.values()) if (!n.at.length) put(n.x, n.y); for (let i = 0; i < R.F.length; i += 5) { for (const id of R.ids) { const p = nodeAt(s, R.F[i], id); put(p[0], p[1]); } s.B.forEach((x, k) => { if (x.type === 'disc') put(R.F[i].q[3 * k], R.F[i].q[3 * k + 1], x.r); }); } const L = Math.max(b - a, d - c, 0.2); const cut = 12; return [Math.max(a, -cut) - 0.06 * L, Math.min(b, cut) + 0.06 * L, Math.max(c, -cut) - 0.06 * L, Math.min(d, cut) + 0.06 * L]; }
function drawDisc(c, V, x, y, b, th, col, fill) {
  const r = b.r * V.s, X = V.X(x), Y = V.Y(y); c.lineWidth = 2; c.strokeStyle = col; c.fillStyle = fill; c.beginPath();
  if (b.z) { const n = b.z, t = Math.min(7, 2 * r / n * 1.0) * (b.ring ? -1 : 1); for (let i = 0; i < n * 4; i++) { const a = -th + (i + 0.5 - (b.ring ? 2 : 0)) / (4 * n) * 2 * Math.PI, rr = r + ((i % 4) < 2 ? t : -t) * 0.8; c[i ? 'lineTo' : 'moveTo'](X + rr * Math.cos(a), Y + rr * Math.sin(a)); } c.closePath(); if (b.ring) { c.moveTo(X + r + 14, Y); c.arc(X, Y, r + 14, 0, 7); } } else c.arc(X, Y, r, 0, 7);
  c.fill(b.ring ? 'evenodd' : 'nonzero'); c.stroke();
  if (!b.ring) { c.beginPath(); c.moveTo(X, Y); c.lineTo(X + r * 0.82 * Math.cos(th), Y - r * 0.82 * Math.sin(th)); c.stroke(); }
}
function drawSpring(c, x0, y0, x1, y1, col, damp) { const L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L, n = 9, a = 7; c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.moveTo(x0, y0); const e = Math.min(14, L * 0.15); for (let i = 0; i <= 2 * n; i++) { const t = e + (L - 2 * e) * i / (2 * n), s = i === 0 || i === 2 * n ? 0 : i % 2 ? a : -a; c.lineTo(x0 + ux * t - uy * s, y0 + uy * t + ux * s); } c.lineTo(x1, y1); c.stroke(); if (damp) { c.lineWidth = 1.2; const m = 16; c.beginPath(); c.moveTo(x0 - uy * m, y0 + ux * m); c.lineTo(x0 + ux * L * 0.55 - uy * m, y0 + uy * L * 0.55 + ux * m); c.moveTo(x0 + ux * L * 0.5 - uy * (m - 5), y0 + uy * L * 0.5 + ux * (m - 5)); c.lineTo(x0 + ux * L * 0.5 - uy * (m + 5), y0 + uy * L * 0.5 + ux * (m + 5)); c.moveTo(x0 + ux * L * 0.5 - uy * m, y0 + uy * L * 0.5 + ux * m); c.lineTo(x1 - uy * m, y1 + ux * m); c.stroke(); } }
// pos(id) → [x, y]、ang(i) → 角度、cen(i) → 中心
function drawModel(c, V, model, pos, ang, cen, { sel = null, names = false } = {}) {
  const ink = css('--text'), g2 = css('--text-2'), pr = css('--primary'), surf = css('--surface-2'), steel = css('--line-strong'), mot = model.motor && model.motor.body;
  for (const b of model.bodies) if (b.roll != null) { const t = b.roll / DEG, n0 = model.nodes.find(n => n.id === b.nodes[0]), x0 = n0.x + Math.sin(t) * b.r, y0 = n0.y - Math.cos(t) * b.r, d = t < 0 ? 1 : -1; c.strokeStyle = steel; c.lineWidth = 3; c.beginPath(); c.moveTo(V.X(x0 - d * 0.6 * Math.cos(t)), V.Y(y0 - d * 0.6 * Math.sin(t))); c.lineTo(V.X(x0 + d * 40 * Math.cos(t)), V.Y(y0 + d * 40 * Math.sin(t))); c.stroke(); }
  for (const n of model.nodes) if (n.slide != null) { const a = -n.slide / DEG, X = V.X(n.x), Y = V.Y(n.y), L = 2000; c.strokeStyle = css('--line'); c.lineWidth = 1.5; for (const o of [-9, 9]) { c.beginPath(); c.moveTo(X - L * Math.cos(a) - o * Math.sin(a), Y - L * Math.sin(a) + o * Math.cos(a)); c.lineTo(X + L * Math.cos(a) - o * Math.sin(a), Y + L * Math.sin(a) + o * Math.cos(a)); c.stroke(); } }
  const isSel = (k, id) => sel && sel.k === k && sel.id === id;
  model.bodies.forEach((b, i) => { if (b.type !== 'disc') return; const p = cen(i); drawDisc(c, V, p[0], p[1], b, ang(i), isSel('body', b.id) ? pr : b.id === mot ? pr : g2, b.ring ? surf : css('--surface') + 'cc'); });
  model.springs.forEach((s, i) => { const a = pos(s.a), b = pos(s.b); drawSpring(c, V.X(a[0]), V.Y(a[1]), V.X(b[0]), V.Y(b[1]), isSel('spring', String(i)) ? pr : css('--s3'), s.c > 0); });
  model.bodies.forEach((b) => {
    const P = b.nodes.map(pos).map(p => [V.X(p[0]), V.Y(p[1])]), on = isSel('body', b.id) || b.id === mot;
    if (b.type === 'link') { c.lineCap = c.lineJoin = 'round'; const path = () => { c.beginPath(); c.moveTo(...P[0]); c.lineTo(...P[1]); if (P[2]) { c.lineTo(...P[2]); c.closePath(); } }; path(); c.strokeStyle = on ? pr : steel; c.lineWidth = 13; c.stroke(); path(); c.strokeStyle = isSel('body', b.id) ? css('--primary-soft') : surf; c.lineWidth = 9; c.stroke(); if (P[2]) { c.fillStyle = surf; c.fill(); } c.lineCap = 'butt'; }
    if (b.type === 'mass') { c.fillStyle = on ? css('--primary-soft') : surf; c.strokeStyle = on ? pr : steel; c.lineWidth = 2; const r = Math.min(20, 9 + 4 * Math.cbrt(b.m)); c.beginPath(); c.rect(P[0][0] - r, P[0][1] - r, 2 * r, 2 * r); c.fill(); c.stroke(); }
  });
  for (const n of model.nodes) { const p = pos(n.id), X = V.X(p[0]), Y = V.Y(p[1]); if (n.fix) ground(c, X, Y, 12); c.beginPath(); c.arc(X, Y, isSel('node', n.id) ? 7 : 4.5, 0, 7); c.fillStyle = isSel('node', n.id) ? pr : css('--surface'); c.fill(); c.strokeStyle = ink; c.lineWidth = 2; c.stroke(); if (names) { c.fillStyle = g2; c.font = '600 12px ' + css('--sans'); c.fillText(n.id, X + 9, Y - 9); } }
}

// ---------- 動きの再生（手本・自分のモデルで共通）
function player(api, getModel, { onResult = () => {}, pick = null } = {}) {
  let R = null, i = 0, play = !reduced(), speed = 1, acc = 0, box = null, vec = false, obj = pick || 'all', qty = null;
  const st = stage((c, W, H) => {
    if (!R) return; const f = R.F[Math.floor(i)] || R.F[0], s = R.s, m = R.model, V = fit(box, W, H, 30);
    const tr = R.track; if (tr && s.N.has(tr)) { c.strokeStyle = css('--s2'); c.lineWidth = 2; c.beginPath(); for (let k = 0; k <= i; k += 1) { const p = nodeAt(s, R.F[k], tr); c[k ? 'lineTo' : 'moveTo'](V.X(p[0]), V.Y(p[1])); } c.stroke(); }
    drawModel(c, V, m, id => nodeAt(s, f, id), k => f.q[3 * k + 2], k => [f.q[3 * k], f.q[3 * k + 1]], { names: m.nodes.length < 12 });
    if (vec) { let mx = 0; for (const id of R.ids) { const p = nodeAt(s, f, id); mx = Math.max(mx, Math.hypot(p[2], p[3])); } R.vm = Math.max(R.vm || 0, mx); for (const id of R.ids) { const p = nodeAt(s, f, id), k = 70 / (R.vm || 1); if (Math.hypot(p[2], p[3]) > 0.02 * R.vm) arrow(c, V.X(p[0]), V.Y(p[1]), V.X(p[0]) + k * p[2], V.Y(p[1]) - k * p[3], css('--s1')); } }
    c.fillStyle = css('--text-2'); c.font = '12px ' + css('--sans'); c.fillText(`t = ${f.t.toFixed(2)} s`, 10, 18);
  }, { ratio: 0.62, max: 480, label: 'モデルの動き' });
  const ch = chart(190), seek = h('input', { type: 'range', min: '0', max: '1', step: '1', 'aria-label': '時刻', style: 'flex:1 1 140px;min-width:120px;accent-color:var(--primary)' });
  const pb = btn('', () => { play = !play; if (play && R && i >= R.F.length - 1) i = 0; lab(); }, 'go'), lab = () => { pb.textContent = play ? '止める' : '動かす'; };
  lab();
  const selO = h('select', { cls: 'lb-sel', 'aria-label': 'グラフに出す対象', onchange: () => { obj = selO.value; qty = null; fillQ(); plot(); } }), selQ = h('select', { cls: 'lb-sel', 'aria-label': 'グラフに出す量', onchange: () => { qty = selQ.value; plot(); } });
  const fillQ = () => { const k = obj.split(':')[0], L = QTY[k] || []; selQ.style.display = L.length ? '' : 'none'; if (!L.some(x => x[0] === qty)) qty = L.length ? (k === 'body' ? 'w' : 'x') : null; selQ.replaceChildren(...L.map(x => h('option', { value: x[0], text: x[1] }))); if (qty) selQ.value = qty; };
  function plot() {
    if (!R) return; const { F, s, ids } = R, vx = [{ x: F[Math.floor(i)].t }];
    if (obj === 'all') { ch.set({ title: 'エネルギー [J]', xl: '時刻 [s]', vx, series: [{ name: '運動', pts: F.map(f => [f.t, f.E.T]) }, { name: '位置・ばね（初めとの差）', pts: F.map(f => [f.t, f.E.U - R.e0.U]) }, { name: '合計', pts: F.map(f => [f.t, f.E.T + f.E.U - R.e0.U]) }] }); return; }
    if (obj === 'motor') { ch.set({ title: '角速度を一定に保つためのモータのトルク [N·m]', xl: '時刻 [s]', vx, series: [{ name: 'トルク', pts: F.map(f => [f.t, f.M || 0]) }] }); return; }
    const [k, id] = obj.split(':'), Q = QTY[k].find(x => x[0] === qty), ref = k === 'body' ? s.byId.get(id).i : id;
    ch.set({ title: `${label(R.model, obj)}：${Q[1]}`, xl: '時刻 [s]', vx, y0: !['x', 'y', 'th'].includes(qty), series: [{ name: Q[1], pts: F.map(f => [f.t, Q[2](s, f, ref, ids)]) }] });
  }
  let tm = null;
  const run = () => {
    const model = getModel(); if (!model) { R = null; onResult(null); st.paint(); return; }
    const mo = model.motor, T = mo && mo.w ? Math.min(12, Math.max(3, 4 * Math.PI / Math.abs(mo.w))) : 10;
    R = { ...record(model, T), model, track: model.track }; i = 0; box = model.slope != null ? (() => { const r = model.bodies[0].r, t = model.slope / DEG; return [-4 * r, 4.2, 4.6 * Math.sin(t), 3 * r]; })() : bounds(R); seek.max = String(R.F.length - 1); seek.value = '0';
    const opts = [['all', 'エネルギー'], ...(mo && mo.w != null ? [['motor', 'モータのトルク']] : []), ...model.bodies.filter(b => b.type !== 'mass' && !b.lock).map(b => [`body:${b.id}`, label(model, `body:${b.id}`)]), ...model.nodes.filter(n => R.s.N.get(n.id).at.length).map(n => [`node:${n.id}`, `節点 ${n.id}`])];
    if (!opts.some(o => o[0] === obj)) obj = 'all'; selO.replaceChildren(...opts.map(o => h('option', { value: o[0], text: o[1] }))); selO.value = obj; fillQ(); onResult(R); plot(); st.paint();
  };
  seek.addEventListener('input', () => { play = false; lab(); i = +seek.value; st.paint(); plot(); });
  let n = 0; const stop = loop((dt) => { if (!R || !play) return; i += dt * 60 * speed; if (i >= R.F.length - 1) { i = 0; } seek.value = String(Math.floor(i)); st.now(); if (++n % 6 === 0) { acc = 0; plot(); } });
  const bar = h('div', { cls: 'lb-btns', style: 'align-items:center' }, pb, btn('初めから', () => { i = 0; seek.value = '0'; st.paint(); plot(); }), btn('ゆっくり', (e) => { speed = speed === 1 ? 0.25 : 1; e.currentTarget.setAttribute('aria-pressed', String(speed !== 1)); }, '', { 'aria-pressed': 'false' }), btn('速度の矢印', (e) => { vec = !vec; e.currentTarget.setAttribute('aria-pressed', String(vec)); st.paint(); }, '', { 'aria-pressed': 'false' }), seek);
  return { st, ch, bar, sel: row(selO, selQ), run, later: () => { clearTimeout(tm); tm = setTimeout(run, 90); }, set: (o, q) => { obj = o; qty = q; }, destroy: () => { stop(); clearTimeout(tm); st.destroy(); }, get R() { return R; } };
}

// ---------- 手本
const WATCH = { b1: ['body:b1', 'th'], b2: ['body:b2', 'th'], b3: ['body:b3', 'th'], g3: ['body:g3', 'w'], arm: ['body:arm', 'w'], 'node:S': ['node:S', 'x'], 'node:C': ['node:C', 'sp'] };
export const QUESTS = {
  pendulum: [{ q: '初めの角度を 10° から 120° にすると、振り子の周期はどうなる？', c: ['変わらない', '長くなる', '短くなる'], a: 1, why: '「周期は振れ幅によらない」は、小さい振れのときだけの近似です。振れが大きいほど、高い所で復元力が頭打ちになり、戻るのに時間がかかります。', set: { a: 120 } }],
  double: [{ q: '初めの角度を 1°だけ変えると、数秒後の動きはどうなる？', c: ['ほとんど同じ', 'まったく違う動きになる'], a: 1, why: '大きく振れる二重振り子は、初めのわずかな違いが急速に広がります（カオス）。エネルギーの合計はどちらでも一定です。', set: { a: 130, b: 131 } }],
  fourbar: [{ q: '4本の長さを 0.4・1.1・0.9・1.2 m とすると、最も短い 0.4 m のリンクは1回転できる？', c: ['できる', 'できない'], a: 0, why: '最短＋最長 = 1.6 m が、残り2つの和 = 2.0 m より小さいので、グラスホフの定理から1回転できます。', set: { a: 0.4, b: 1.1, c: 0.9, d: 1.2 } }, { q: '長さを 0.8・0.9・0.7・1.2 m に変えて 0.8 m のリンクを回すと？', c: ['1回転できる', '途中で回れなくなる'], a: 1, why: '最短＋最長 = 1.9 m が、残りの和 = 1.7 m より大きいので、どのリンクも1回転できません。リンクが伸びきった所で計算も止まります。', set: { a: 0.8, b: 0.9, c: 0.7, d: 1.2 } }],
  slider: [{ q: '連接棒を短くすると、ピストンの加速度の最大値はどうなる？（クランクは同じ速さ）', c: ['変わらない', '大きくなる', '小さくなる'], a: 1, why: '上死点での加速度は rω²(1 + r/l)。連接棒 l が短いほど r/l が大きくなります。エンジンの振動に効く量です。', set: { r: 0.3, l: 0.6 } }],
  gears: [{ q: '真ん中の歯車の歯数だけを増やすと、3枚目の歯車の速さはどうなる？', c: ['遅くなる', '速くなる', '変わらない'], a: 2, why: '3枚目の速さは ω₁z₁/z₃ で、間の歯車の歯数は消えます。間の歯車（遊び歯車）が決めるのは、回る向きと軸の間隔だけです。', set: { z2: 56 } }],
  planet: [{ q: '外側の内歯車を止めて太陽歯車を回すと、腕（キャリヤ）はどう回る？', c: ['太陽歯車と同じ向きに、遅く', '太陽歯車と逆向きに、遅く', '太陽歯車と同じ速さ'], a: 0, why: '腕の角速度は ωs·zs/(zs + zr)。同じ向きに減速します。小さな場所で大きな減速比が取れるので、自動変速機やロボットの関節に使われます。', set: { zs: 24, zp: 18 } }],
  spring: [{ q: '質量を4倍にすると、振動の周期は何倍になる？', c: ['2倍', '4倍', '変わらない'], a: 0, why: '周期は 2π√(m/k)。質量の平方根に比例するので、4倍で2倍になります。', set: { m: 8, k: 200, c: 3 } }],
  roll: [{ q: '円板の半径を2倍にすると（質量は同じ）、坂を下る加速度はどうなる？', c: ['大きくなる', '小さくなる', '変わらない'], a: 2, why: '滑らずに転がる一様な円板の加速度は (2/3)g sinθ で、半径にも質量にもよりません。慣性モーメントの「形」だけで決まります。', set: { r: 0.5 } }],
};
function info(key, v, R) {
  if (!R) return [{ name: '状態', v: '組み立てられない', st: 'ng', note: 'この長さではリンクがつながりません' }];
  const { s, F, ids } = R, drift = Math.max(...F.map(f => Math.abs(f.E.E - F[0].E.E))), scale = Math.max(...F.map(f => f.E.T), 1e-9), cons = !s.model.motor && !s.model.cr && !s.model.springs.some(x => x.c), O = [{ name: '自由度', v: String(s.dof) }];
  if (key === 'pendulum') { const i = 2, zc = []; for (let k = 1; k < F.length; k++) if (F[k - 1].v[i] < 0 !== F[k].v[i] < 0) zc.push(F[k - 1].t + (F[k].t - F[k - 1].t) * F[k - 1].v[i] / (F[k - 1].v[i] - F[k].v[i])); const T = zc.length > 2 ? (zc.at(-1) - zc[0]) / (zc.length - 1) * 2 : NaN, T0 = 2 * Math.PI * Math.sqrt(2 * v.L / (3 * 9.81)); O.push({ name: '周期（計算結果）', v: T, unit: 's', n: 4 }, { name: '小さい振れの公式', v: T0, unit: 's', n: 4, note: Number.isFinite(T) ? `計算結果は ${sig(T / T0, 4)} 倍` : '' }, { name: '支点の力の最大', v: Math.max(...F.map(f => f.R[ids.indexOf('O')])), unit: 'N', note: `重さは ${sig(9.81)} N` }); }
  if (key === 'fourbar') { const g = grashof(v.a, v.b, v.c, v.d), L = [v.a, v.b, v.c, v.d], th = F.map(f => f.q[8] * DEG); O.push({ name: 'グラスホフの判定', v: g.ok ? '成り立つ' : '成り立たない', note: g.type, st: R.bad ? 'ng' : '' }, { name: '最短＋最長 / 残りの和', v: `${(Math.min(...L) + Math.max(...L)).toFixed(2)} / ${(L.reduce((a, b) => a + b) - Math.min(...L) - Math.max(...L)).toFixed(2)}`, unit: 'm' }, { name: '従動節の揺れの幅', v: Math.max(...th) - Math.min(...th), unit: '°' }); }
  if (key === 'slider') { const a = F.map(f => nodeAcc(s, f, 'S')); O.push({ name: '行程（2r）', v: Math.max(...F.map(f => nodeAt(s, f, 'S')[0])) - Math.min(...F.map(f => nodeAt(s, f, 'S')[0])), unit: 'm' }, { name: '加速度の最大', v: Math.max(...a), unit: 'm/s²', note: `rω²(1 + r/l) = ${sig(v.r * v.w ** 2 * (1 + v.r / v.l))}` }, { name: 'トルクの最大', v: Math.max(...F.map(f => Math.abs(f.M))), unit: 'N·m', note: '重力なし・慣性だけ' }); }
  if (key === 'gears') O.push({ name: '歯車3の角速度', v: s.angle('g3')[1], unit: 'rad/s', note: `ω₁z₁/z₃ = ${sig(v.w * v.z1 / v.z3)}` }, { name: '速度比 ω₃/ω₁', v: s.angle('g3')[1] / v.w, note: `歯車2は ${sig(s.angle('g2')[1])} rad/s` });
  if (key === 'planet') O.push({ name: '腕の角速度', v: s.angle('arm')[1], unit: 'rad/s', note: `公式 ${sig(v.w * v.zs / (2 * v.zs + 2 * v.zp))}` }, { name: '減速比', v: v.w / s.angle('arm')[1], note: `1 + zr/zs（内歯車 ${v.zs + 2 * v.zp} 歯）` });
  if (key === 'spring') { const wn = Math.sqrt(v.k / v.m), z = v.c / (2 * Math.sqrt(v.k * v.m)); O.push({ name: '固有角振動数', v: wn, unit: 'rad/s', note: `周期 ${sig(2 * Math.PI / wn)} s（減衰なし）` }, { name: '減衰比 ζ', v: z, note: z < 1 ? '振動しながら止まる' : '振動せずに戻る' }); }
  if (key === 'roll') { const f = F[60], a = Math.hypot(f.v[0], f.v[1]) / f.t, t = v.a / DEG, i = s.C.findIndex(c => c.k === 'rt'); O.push({ name: '加速度', v: a, unit: 'm/s²', note: `(2/3)g sinθ = ${sig(2 / 3 * 9.81 * Math.sin(t))}` }, { name: '必要な摩擦力', v: Math.abs(s.lam[i]), unit: 'N', note: `静止摩擦係数が ${sig(Math.tan(t) / 3)} 以上なら滑らない` }); }
  if (R.bad) O.push({ name: '計算', v: '途中で停止', st: 'ng', note: 'リンクが伸びきって、原動節がそれ以上回れません' }); else if (cons) O.push({ name: 'エネルギーのずれ', v: drift / scale * 100, unit: '%', note: '計算の正確さの目安（理論では 0）' });
  return O;
}
function mountPreset(host, api) {
  const keys = Object.keys(PRESETS); let key = keys.includes(api.params.get('m')) ? api.params.get('m') : 'fourbar', v = {};
  const left = h('div', { cls: 'lb main' }), side = h('div', { cls: 'lb side' }), q = h('div', { cls: 'full' }), out = outs();
  const P = player(api, () => { const m = presetModel(key, v); return m && { ...m, track: PRESETS[key].track }; }, { onResult: (R) => out.set(info(key, v, R)) });
  const pickS = h('select', { cls: 'lb-sel', style: 'max-width:none;width:100%', 'aria-label': '手本', onchange: () => { key = pickS.value; load(); } }, keys.map(k => h('option', { value: k, text: PRESETS[k].name })));
  const ctl = h('div');
  const load = (params) => {
    const defs = PRESETS[key].p.map(([k, label, unit, , min, max, step]) => ({ k, label, unit, min, max, step })); v = Object.fromEntries(PRESETS[key].p.map(x => [x[0], x[3]]));
    if (params) readParams(params, defs, v); pickS.value = key; const C = controls(defs, v, () => P.later()); ctl.replaceChildren(C); P.set(...WATCH[PRESETS[key].watch]);
    q.replaceChildren(QUESTS[key] ? quests(QUESTS[key], (s) => { Object.assign(v, s); C.sync(); P.run(); P.st.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); }) : '');
    P.run();
  };
  left.append(P.st, P.bar, out, P.sel, P.ch);
  side.append(pickS, ctl, row(btn('このモデルを改造する', () => { handoff = clean(presetModel(key, v)); if (handoff) { handoff.slope = undefined; host.closest('.lb').querySelector('[data-k="build"]').click(); } })), assume(['部品は変形しない剛体で、平面の中だけを動きます。つなぎ目のすき間と摩擦はありません。', '棒は太さのない一様な棒、円板・歯車は一様な円板として慣性モーメントを計算します。', '拘束つきの運動方程式を、4次のルンゲ・クッタ法（刻み 1/600 秒）で解き、1刻みごとにつなぎ目のずれを直しています。', '歯車は歯の形を計算せず、ピッチ円が滑らずに転がる条件でかみ合いを表します。', '「つなぎ目の力」は、ピンから部品それぞれが受ける力と、固定点・案内が支える力のうち、最も大きいものです。']));
  host.replaceChildren(h('div', { cls: 'lb wide' }, left, side, q)); load(api.params);
  api.onShare(() => toQuery({ m: key, ...v }));
  return () => P.destroy();
}

// ---------- 自分で組み立てる
const TOOLS = [['move', '動かす・選ぶ', '節点を引っぱって動かします。部品を押すと、下で重さなどを変えられます。'], ['fix', '固定点', '何もない所を押すと固定点を置きます。節点を押すと、固定する・外すが切り替わります。'], ['link', 'リンク', '1点目と2点目を順に押します（引っぱっても引けます）。節点の上で始める・終えると、そこでピンでつながります。円板の上で終えると、円板の上の点につながります。'], ['plate', '三角板', '3点を順に押します。'], ['disc', '円板', '中心にしたい所を押します。'], ['gear', '歯車', '中心にしたい所を押します。ほかの歯車の近くに置くと、かみ合う大きさになります。'], ['mass', '質点', '節点か、何もない所を押します。'], ['spring', 'ばね', '2点を順に押します。いまの長さが自然長になります。'], ['slide', '案内', '節点を押すと、横だけ → 縦だけ → 案内なし の順に切り替わります。'], ['del', '消す', '部品か節点を押すと消えます。']];
const MOD = 0.02;
function mountBuild(host, api) {
  const blank = () => ({ g: 9.81, cr: 0, nodes: [], bodies: [], springs: [], gears: [], motor: null });
  const got = api.params.has('d') ? decode(api.params.get('d')) : null; if (api.params.has('d') && !got) api.toast('リンクのモデルを読めませんでした');
  let M = got || handoff || blank(); handoff = null; let tool = M.nodes.length ? 'move' : 'link', sel = null, pend = [], cur = null, drag = null, hist = [], running = false, P = null, box = [-1.6, 1.6, -1, 1];
  const N = (id) => M.nodes.find(n => n.id === id), newId = (p, L) => { for (let i = 1; ; i++) if (!L.some(x => x.id === p + i)) return p + i; };
  const snap = (x) => Math.round(x * 20) / 20, push = () => { hist.push(JSON.stringify(M)); if (hist.length > 60) hist.shift(); };
  const view = () => fit(box, ...st.size(), 0);
  const center = (b) => { const p = b.nodes.map(N); return b.type === 'link' ? [p.reduce((s, q) => s + q.x, 0) / p.length, p.reduce((s, q) => s + q.y, 0) / p.length] : [p[0].x, p[0].y]; };
  const st = stage((c, W, H) => {
    const V = fit(box, W, H, 0), g = css('--g-grid'), j = css('--g-major'); c.lineWidth = 1;
    for (let k = Math.ceil(V.ix(0) * 10); k <= V.ix(W) * 10; k++) { c.strokeStyle = k % 5 ? g : j; c.beginPath(); c.moveTo(V.X(k / 10), 0); c.lineTo(V.X(k / 10), H); c.stroke(); }
    for (let k = Math.ceil(V.iy(H) * 10); k <= V.iy(0) * 10; k++) { c.strokeStyle = k % 5 ? g : j; c.beginPath(); c.moveTo(0, V.Y(k / 10)); c.lineTo(W, V.Y(k / 10)); c.stroke(); }
    drawModel(c, V, M, id => { const n = N(id); return [n.x, n.y]; }, () => 0, i => center(M.bodies[i]), { sel, names: true });
    if (pend.length && cur) { c.strokeStyle = css('--primary'); c.setLineDash([6, 4]); c.lineWidth = 2; c.beginPath(); pend.forEach((id, i) => c[i ? 'lineTo' : 'moveTo'](V.X(N(id).x), V.Y(N(id).y))); c.lineTo(V.X(cur[0]), V.Y(cur[1])); c.stroke(); c.setLineDash([]); }
    c.fillStyle = css('--text-2'); c.fillText('太い線の1目盛り = 0.5 m', 10, H - 10);
    if (!M.nodes.length) { c.textAlign = 'center'; c.font = '600 14px ' + css('--sans'); c.fillText('下の道具を選んで、ここを押して組み立てます', W / 2, H / 2); c.textAlign = 'start'; }
  }, { ratio: 0.66, max: 480, grab: true, label: '組み立ての画面' });
  const nodeNear = (x, y, V, px = 18) => { let b = null, d = px / V.s; for (const n of M.nodes) { const e = Math.hypot(n.x - x, n.y - y); if (e < d) { d = e; b = n; } } return b; };
  const segD = (x, y, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a.x + t * dx - x, a.y + t * dy - y); };
  const itemNear = (x, y, V) => { const n = nodeNear(x, y, V, 14); if (n) return { k: 'node', id: n.id }; let b = null, d = 14 / V.s; M.springs.forEach((s, i) => { const e = segD(x, y, N(s.a), N(s.b)); if (e < d) { d = e; b = { k: 'spring', id: String(i) }; } }); for (const l of M.bodies) if (l.type === 'link') { const p = l.nodes.map(N); for (let i = 0; i < p.length; i++) { const e = segD(x, y, p[i], p[(i + 1) % p.length]); if (e < d) { d = e; b = { k: 'body', id: l.id }; } } } if (b) return b; const D = M.bodies.filter(q => q.type === 'disc' && Math.hypot(N(q.nodes[0]).x - x, N(q.nodes[0]).y - y) <= q.r).sort((p, q) => p.r - q.r)[0]; return D ? { k: 'body', id: D.id } : null; };
  // 押した所の節点。なければ作る（円板の上なら、円板に付いた点にする）
  const nodeAtPoint = (x, y, V, onDisc = true) => { const e = nodeNear(x, y, V); if (e) return e; if (M.nodes.length >= 40) { api.toast('節点は 40 個までです'); return null; } const n = { id: newId('', M.nodes), x: snap(x), y: snap(y) }; M.nodes.push(n); if (onDisc) { const d = M.bodies.filter(b => b.type === 'disc' && !b.ring && Math.hypot(N(b.nodes[0]).x - n.x, N(b.nodes[0]).y - n.y) <= b.r * 1.02).sort((p, q) => p.r - q.r)[0]; if (d) d.nodes.push(n.id); } return n; };
  const tidy = () => { const used = new Set([...M.bodies.flatMap(b => b.nodes), ...M.springs.flatMap(s => [s.a, s.b]), ...pend]); M.nodes = M.nodes.filter(n => used.has(n.id) || n.fix); if (M.motor && !M.bodies.some(b => b.id === M.motor.body)) M.motor = null; M.gears = M.gears.filter(g => M.bodies.some(b => b.id === g.a) && M.bodies.some(b => b.id === g.b)); };
  const addGear = (x, y, V) => {
    const ex = nodeNear(x, y, V), px = ex ? ex.x : snap(x), py = ex ? ex.y : snap(y), id = newId('g', M.bodies);
    const near = M.bodies.filter(b => b.type === 'disc' && b.z && !b.ring).map(b => ({ b, n: N(b.nodes[0]) })).map(o => ({ ...o, d: Math.hypot(o.n.x - px, o.n.y - py) })).filter(o => o.d > o.b.r + 0.07 && o.d < o.b.r + 0.75).sort((p, q) => (p.d - p.b.r) - (q.d - q.b.r))[0];
    let z = 20, cx = px, cy = py; if (near) { z = Math.max(8, Math.round(2 * (near.d - near.b.r) / MOD)); const want = near.b.r + z * MOD / 2; if (!ex) { cx = near.n.x + (px - near.n.x) * want / near.d; cy = near.n.y + (py - near.n.y) * want / near.d; } }
    const n = ex || { id: newId('', M.nodes), x: cx, y: cy, fix: 1 }; if (!ex) M.nodes.push(n); const r = near && ex ? near.d - near.b.r : z * MOD / 2;
    M.bodies.push({ id, type: 'disc', nodes: [n.id], r, z, m: +(60 * r * r).toFixed(3) }); if (near) M.gears.push({ a: near.b.id, b: id }); sel = { k: 'body', id };
  };
  const finish = () => {
    const ids = pend; pend = [];
    if (tool === 'link' || tool === 'plate') { const [a, b, c] = ids.map(N), L = Math.hypot(a.x - b.x, a.y - b.y); if (c && Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) < 1e-4) { api.toast('3点が一直線に並んでいます'); tidy(); return; } const id = newId('b', M.bodies); M.bodies.push({ id, type: 'link', nodes: ids, m: +(L * (c ? 2 : 1)).toFixed(2) || 0.1 }); sel = { k: 'body', id }; }
    if (tool === 'spring') { const [a, b] = ids.map(N); M.springs.push({ a: a.id, b: b.id, k: 100, c: 0, L0: +Math.hypot(a.x - b.x, a.y - b.y).toFixed(3) }); for (const n of [a, b]) if (!n.fix && !M.bodies.some(x => x.nodes.includes(n.id))) { if (!M.nodes.some(x => x.fix) || n === a && !M.springs.slice(0, -1).some(s => s.a === n.id || s.b === n.id)) n.fix = 1; else M.bodies.push({ id: newId('m', M.bodies), type: 'mass', nodes: [n.id], m: 1 }); } sel = { k: 'spring', id: String(M.springs.length - 1) }; }
  };
  st.canvas.addEventListener('pointerdown', (ev) => {
    const V = view(), [X, Y] = st.at(ev), x = V.ix(X), y = V.iy(Y); ev.preventDefault(); st.canvas.setPointerCapture(ev.pointerId); cur = [snap(x), snap(y)];
    if (tool === 'move') { sel = itemNear(x, y, V); if (sel && sel.k === 'node') { push(); drag = sel.id; } panel(); st.paint(); return; }
    push();
    if (tool === 'fix') { const n = nodeNear(x, y, V); if (n) { if (n.fix) delete n.fix; else { n.fix = 1; delete n.slide; } } else { const k = nodeAtPoint(x, y, V, false); if (k) k.fix = 1; } }
    if (tool === 'slide') { const n = nodeNear(x, y, V); if (!n) api.toast('節点の上を押してください'); else { delete n.fix; if (n.slide == null) n.slide = 0; else if (n.slide === 0) n.slide = 90; else delete n.slide; } }
    if (tool === 'gear') addGear(x, y, V);
    if (tool === 'disc') { const n = nodeAtPoint(x, y, V, false), id = newId('d', M.bodies); if (n) { M.bodies.push({ id, type: 'disc', nodes: [n.id], r: 0.25, m: 2 }); sel = { k: 'body', id }; } }
    if (tool === 'mass') { const n = nodeAtPoint(x, y, V), id = newId('m', M.bodies); if (n) { M.bodies.push({ id, type: 'mass', nodes: [n.id], m: 1 }); sel = { k: 'body', id }; } }
    if (tool === 'del') { const it = itemNear(x, y, V); if (it) { if (it.k === 'node') { M.bodies = M.bodies.filter(b => !(b.nodes.includes(it.id) && (b.type !== 'disc' || b.nodes[0] === it.id))); M.bodies.forEach(b => { b.nodes = b.nodes.filter(n => n !== it.id); }); M.springs = M.springs.filter(s => s.a !== it.id && s.b !== it.id); M.nodes = M.nodes.filter(n => n.id !== it.id); } if (it.k === 'body') M.bodies = M.bodies.filter(b => b.id !== it.id); if (it.k === 'spring') M.springs.splice(+it.id, 1); sel = null; tidy(); } }
    if (['link', 'plate', 'spring'].includes(tool)) { const n = nodeAtPoint(x, y, V); if (n && pend.at(-1) !== n.id && !pend.includes(n.id)) pend.push(n.id); if (pend.length === (tool === 'plate' ? 3 : 2)) finish(); }
    panel(); st.paint();
  });
  st.canvas.addEventListener('pointermove', (ev) => { const V = view(), [X, Y] = st.at(ev), x = V.ix(X), y = V.iy(Y); cur = [snap(x), snap(y)]; if (drag) { const n = N(drag); n.x = cur[0]; n.y = cur[1]; st.paint(); } else if (pend.length) st.paint(); });
  st.canvas.addEventListener('pointerup', (ev) => { const V = view(), [X, Y] = st.at(ev), x = V.ix(X), y = V.iy(Y); if (drag) { drag = null; panel(); return; } if (pend.length === 1 && tool !== 'plate') { const a = N(pend[0]); if (a && Math.hypot(a.x - x, a.y - y) > 0.12) { const n = nodeAtPoint(x, y, V); if (n && n.id !== a.id) { pend.push(n.id); finish(); panel(); st.paint(); } } } });
  const help = h('p', { cls: 'lb-note', role: 'status' }), bar = h('div', { cls: 'lb-btns', role: 'group', 'aria-label': '道具' }, TOOLS.map(([k, n]) => h('button', { type: 'button', 'data-t': k, text: n, onclick: () => { tool = k; pend = []; tidy(); tb(); st.paint(); } })));
  const tb = () => { bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === tool))); help.textContent = TOOLS.find(t => t[0] === tool)[2]; };
  const prop = h('div', { cls: 'lb' }), msgs = h('div', { role: 'status' }), runB = btn('動かしてみる', () => { if (running) stopRun(); else startRun(); }, 'go'), out = outs(), runBox = h('div', { cls: 'lb' });
  function panel() {
    tidy(); const D = diagnose(M); msgs.replaceChildren(...D.msgs.map(([s, t]) => h('p', { cls: s === 'ok' ? 'lb-note' : 'lb-warn', text: t }))); runB.disabled = D.dof === null;
    const changed = () => { msgs.replaceChildren(...diagnose(M).msgs.map(([s, t]) => h('p', { cls: s === 'ok' ? 'lb-note' : 'lb-warn', text: t }))); st.paint(); };
    const common = controls([{ k: 'g', label: '重力加速度', unit: 'm/s²', min: 0, max: 20, step: 0.01 }, { k: 'cr', label: '回転の抵抗（すべての部品）', unit: 'N·m·s', min: 0, max: 2, step: 0.01 }], M, changed);
    let el = null, ttl = '全体';
    if (sel && sel.k === 'body') { const b = M.bodies.find(x => x.id === sel.id); if (b) { ttl = label(M, `body:${b.id}`); const o = { m: b.m, r: b.r, z: b.z, mo: M.motor && M.motor.body === b.id ? (M.motor.T != null ? 'T' : 'w') : 'no', w: M.motor && M.motor.w != null ? M.motor.w : 2, T: M.motor && M.motor.T != null ? M.motor.T : 1, w0: b.w0 || 0 };
      const gear = M.gears.some(g => g.a === b.id || g.b === b.id);
      el = h('div'); const draw = () => el.replaceChildren(controls([{ k: 'm', label: '質量', unit: 'kg', min: 0.1, max: 20, step: 0.1 }, b.type === 'disc' && !b.z ? { k: 'r', label: '半径', unit: 'm', min: 0.05, max: 1, step: 0.01 } : null, b.z && !gear ? { k: 'z', label: `歯数（モジュール ${MOD * 1000} mm）`, unit: '', min: 8, max: 80, step: 1 } : null, b.type !== 'mass' && !b.lock ? { k: 'mo', label: '原動節（モータ）', options: [['no', 'なし'], ['w', '決まった速さで回す'], ['T', '決まったトルクで回す']] } : null, o.mo === 'w' ? { k: 'w', label: '角速度（反時計回りが正）', unit: 'rad/s', min: -15, max: 15, step: 0.5 } : null, o.mo === 'T' ? { k: 'T', label: 'トルク', unit: 'N·m', min: -20, max: 20, step: 0.5 } : null, o.mo === 'no' && b.type !== 'mass' ? { k: 'w0', label: '初めの角速度', unit: 'rad/s', min: -15, max: 15, step: 0.5 } : null], o, (k) => { if (k === 'mo') draw(); b.m = o.m; if (o.r) b.r = o.r; if (b.z && k === 'z') { b.z = Math.round(o.z); b.r = b.z * MOD / 2; } if (o.w0) b.w0 = o.w0; else delete b.w0; if (o.mo === 'no') { if (M.motor && M.motor.body === b.id) M.motor = null; } else M.motor = o.mo === 'w' ? { body: b.id, w: o.w } : { body: b.id, T: o.T }; changed(); })); draw(); } }
    if (sel && sel.k === 'spring') { const s = M.springs[+sel.id]; if (s) { ttl = `ばね（${s.a} – ${s.b}）`; el = controls([{ k: 'k', label: 'ばね定数', unit: 'N/m', min: 0, max: 2000, step: 10 }, { k: 'c', label: '減衰係数', unit: 'N·s/m', min: 0, max: 100, step: 1 }, { k: 'L0', label: '自然長', unit: 'm', min: 0, max: 3, step: 0.01 }], s, changed); } }
    if (sel && sel.k === 'node') { const n = N(sel.id); if (n) { ttl = `節点 ${n.id}`; const o = { x: n.x, y: n.y, s: n.fix ? 'fix' : n.slide != null ? (n.slide === 0 ? 'h' : n.slide === 90 ? 'v' : 'a') : 'free', a: n.slide || 0 }; el = controls([{ k: 'x', label: '横の位置', unit: 'm', min: -5, max: 5, step: 0.01 }, { k: 'y', label: '縦の位置', unit: 'm', min: -5, max: 5, step: 0.01 }, { k: 's', label: '支え方', options: [['free', 'なし（ピンだけ）'], ['fix', '固定'], ['h', '横の案内'], ['v', '縦の案内'], ['a', '斜めの案内']] }, { k: 'a', label: '斜めの案内の角度', unit: '°', min: -90, max: 90, step: 5 }], o, () => { n.x = o.x; n.y = o.y; delete n.fix; delete n.slide; if (o.s === 'fix') n.fix = 1; if (o.s === 'h') n.slide = 0; if (o.s === 'v') n.slide = 90; if (o.s === 'a') n.slide = o.a; changed(); }); } }
    prop.replaceChildren(h('p', { cls: 'lb-cap', text: ttl }), el || common);
  }
  const edit = h('div', { cls: 'lb main' }, st, bar, help, row(btn('1つ戻す', () => { if (!hist.length) return; M = JSON.parse(hist.pop()); sel = null; pend = []; panel(); st.paint(); }), btn('全体を表示', () => { zoomAll(); }), btn('すべて消す', () => { push(); M = blank(); sel = null; pend = []; panel(); st.paint(); })));
  const zoomAll = () => { if (M.nodes.length) { let a = [Infinity, -Infinity, Infinity, -Infinity]; const put = (x, y, r) => { a = [Math.min(a[0], x - r), Math.max(a[1], x + r), Math.min(a[2], y - r), Math.max(a[3], y + r)]; }; M.nodes.forEach(n => put(n.x, n.y, 0.3)); M.bodies.forEach(b => { if (b.type === 'disc') put(N(b.nodes[0]).x, N(b.nodes[0]).y, b.r + 0.15); }); box = a; } else box = [-1.6, 1.6, -1, 1]; if (box[1] - box[0] < 1.6) { const c = (box[0] + box[1]) / 2; box[0] = c - 0.8; box[1] = c + 0.8; } st.paint(); };
  const startRun = () => { pend = []; tidy(); const m = clean(M); P = player(api, () => ({ ...m, track: (() => { const free = m.nodes.filter(n => !n.fix && m.bodies.some(b => b.nodes.includes(n.id))); return sel && sel.k === 'node' && free.some(n => n.id === sel.id) ? sel.id : free.at(-1)?.id; })() }), { onResult: (R) => { if (!R) return; const cons = !m.motor && !m.cr && !m.springs.some(s => s.c), sc = Math.max(...R.F.map(f => f.E.T), 1e-9); let rm = 0, rn = ''; R.ids.forEach((id, k) => { for (const f of R.F) if (f.R[k] > rm) { rm = f.R[k]; rn = id; } }); out.set([{ name: '自由度', v: String(R.s.dof) }, { name: 'つなぎ目の力の最大', v: rm, unit: 'N', note: rn ? `節点 ${rn}${R.s.joint(rn)?.parts.length > 2 ? '（部品が3つ以上集まる。力の最も大きい部品か支点の値）' : ''}` : '' }, m.motor && m.motor.w != null ? { name: 'モータのトルクの最大', v: Math.max(...R.F.map(f => Math.abs(f.M || 0))), unit: 'N·m' } : null, R.bad ? { name: '計算', v: '途中で停止', st: 'ng', note: 'これ以上動けない位置（死点・伸びきり）に来ました' } : cons ? { name: 'エネルギーのずれ', v: Math.max(...R.F.map(f => Math.abs(f.E.E - R.F[0].E.E))) / sc * 100, unit: '%', note: '計算の正確さの目安' } : null]); } });
    runBox.replaceChildren(P.st, P.bar, out, P.sel, P.ch); edit.style.display = 'none'; runBox.style.display = ''; running = true; runB.textContent = '組み立てに戻る'; P.set('all'); P.run(); };
  const stopRun = () => { P?.destroy(); P = null; running = false; runBox.replaceChildren(); runBox.style.display = 'none'; edit.style.display = ''; runB.textContent = '動かしてみる'; st.paint(); };
  // 保存（端末の中だけ）
  const list = h('div', { cls: 'lb' }), drawList = () => { const L = loadAll(localStorageSafe()); list.replaceChildren(...(L.length ? L.map((x, i) => h('div', { cls: 'lb-btns', style: 'align-items:center' }, h('span', { text: x.name, style: 'flex:1 1 120px;font-size:14px' }), btn('開く', () => { if (running) stopRun(); push(); M = x.model; sel = null; panel(); zoomAll(); }), btn('消す', () => { L.splice(i, 1); saveAll(localStorageSafe(), L); drawList(); }))) : [note('まだありません。')])); };
  const name = h('input', { type: 'text', maxlength: '40', placeholder: 'モデルの名前', 'aria-label': 'モデルの名前', style: 'flex:1 1 150px;min-height:42px;padding:4px 10px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface-2);font-size:16px' });
  const save = h('details', {}, h('summary', { text: '保存したモデル' }), h('div', { cls: 'lb', style: 'padding-bottom:12px' }, row(name, btn('いまのモデルを保存', () => { if (!M.bodies.length) return api.toast('部品がありません'); const L = loadAll(localStorageSafe()), n = name.value.trim() || `モデル ${L.length + 1}`, k = L.findIndex(x => x.name === n), it = { name: n, t: Date.now(), model: clean(M) }; if (k >= 0) L[k] = it; else L.unshift(it); api.toast(saveAll(localStorageSafe(), L) ? (k >= 0 ? '同じ名前のモデルを上書きしました' : '保存しました') : 'この端末に保存できませんでした'); drawList(); })), list, note('この端末の中だけに保存します（学習記録のバックアップには入りません）。別の端末へは、下の「この条件のリンクをコピー」で渡せます。')));
  save.addEventListener('toggle', drawList); runBox.style.display = 'none';
  host.replaceChildren(h('div', { cls: 'lb wide plain build' }, h('div', { cls: 'lb main' }, edit, row(runB), runBox), h('div', { cls: 'lb side' }, msgs, prop, save, assume(['ピンのつなぎ目にすき間と摩擦はなく、部品どうしはぶつからずに通り抜けます。', '固定点・案内・ピンは、どんな大きさの力にも耐えるとします。', '「つなぎ目の力」は、つなぎ目を外れないように保つために必要な力です。ピンから部品それぞれが受ける力と、固定点・案内が支える力のうち、最も大きいものを表示します。', '軸やピンの太さを決めるときの荷重の目安になります。部品が3つ以上集まるピンの断面に働くせん断力は、部品を重ねる順番でも変わります。衝撃・疲労・安全率は入っていません。']))));
  tb(); panel(); zoomAll(); api.onShare(() => toQuery({ d: encode(M) }));
  return () => { stopRun(); st.destroy(); };
}
function localStorageSafe() { try { return window.localStorage; } catch { return { getItem: () => null, setItem: () => { throw new Error('no storage'); } }; } }

export function mount(host, ctx) { return shell(host, ctx, { sim: { name: '手本を動かす', mount: mountPreset }, build: { name: '自分で組み立てる', mount: mountBuild } }, ctx.params.has('d') ? 'build' : 'sim'); }
