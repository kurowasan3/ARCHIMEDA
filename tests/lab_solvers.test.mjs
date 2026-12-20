// 実験室の計算を、理論解・文献値と比べる（画面を使わない）
import { Mech, presetModel, PRESETS, grashof } from '../js/lab/mech.js';
import { section, solveBeam, shaft, plane, euler } from '../js/lab/beam.js';
import { gridMesh, holeMesh, solveFEM, holePlate, topopt } from '../js/lab/fem.js';
import { Plate, fin, hx } from '../js/lab/heat.js';
import { potential, cylinder, surfaceForce, LBM, pipe, friction } from '../js/lab/flow.js';
import * as V from '../js/lab/vib.js';
import * as O from '../js/lab/opt.js';
import { BandSPD, eigSym, rank } from '../js/lab/num.js';
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('✗ ' + m); } };
const eq = (a, b, tol, m) => ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), `${m}：計算 ${a}、理論 ${b}（許容 ${tol}）`), R = Math.PI / 180;
const run = (m, T, dt = 1 / 600) => { const s = new Mech(m), k = Math.round(T / dt); for (let i = 0; i < k && s.step(dt); i++); return s; };

// ---- 機構・剛体
{ const K = Math.PI * 2 * Math.sqrt(2 / (3 * 9.81)), agm = (a) => { let x = 1, y = Math.cos(a / 2); for (let i = 0; i < 20; i++) [x, y] = [(x + y) / 2, Math.sqrt(x * y)]; return 1 / x; };
  for (const a of [5, 60, 120]) { const s = new Mech(presetModel('pendulum', { L: 1, a })); let p = s.angle('b1')[1], z = []; for (let i = 0; i < 6000; i++) { s.step(1 / 600); const q = s.angle('b1')[1]; if (p < 0 !== q < 0 && i > 5) z.push(s.t - 1 / 600 * q / (q - p)); p = q; } eq((z.at(-1) - z[0]) / (z.length - 1) * 2, K * agm(a * R), 1e-4, `振り子の周期（振れ ${a}°、楕円積分）`); } }
for (const k of ['pendulum', 'double', 'roll']) { const s = new Mech(presetModel(k)), e = s.energy().E; let T = 0; for (let i = 0; i < 6000; i++) { s.step(1 / 600); T = Math.max(T, s.energy().T); } ok(Math.abs(s.energy().E - e) < 1e-5 * T, `${k}：エネルギーの保存（ずれ ${Math.abs(s.energy().E - e) / T}）`); ok(s.err < 1e-8, `${k}：つなぎ目のずれ ${s.err}`); }
{ const s = run(presetModel('roll', { a: 20, r: 0.3 }), 1), c = s.nodeState(s.N.get('C')); eq(Math.hypot(c[2], c[3]), 2 / 3 * 9.81 * Math.sin(20 * R), 1e-6, '斜面を転がる円板の速さ'); eq(Math.abs(s.lam[s.C.findIndex(x => x.k === 'rt')]), 2 * 9.81 * Math.sin(20 * R) / 3, 1e-6, '転がる円板の摩擦力 mg sinθ/3'); }
{ const p = { r: 0.3, l: 1, w: 6 }, s = new Mech(presetModel('slider', p)); for (const T of [0.1, 0.5, 1.3]) { while (s.t < T - 1e-9) s.step(1 / 600); const t = p.w * s.t, q = Math.sqrt(p.l ** 2 - (p.r * Math.sin(t)) ** 2); eq(s.nodeState(s.N.get('S'))[0], p.r * Math.cos(t) + q, 1e-8, 'スライダの位置'); eq(s.nodeState(s.N.get('S'))[2], -p.r * p.w * Math.sin(t) - p.r ** 2 * p.w * Math.sin(t) * Math.cos(t) / q, 1e-6, 'スライダの速度'); } }
{ const s = run(presetModel('gears', { z1: 16, z2: 32, z3: 24, w: 6 }), 1); eq(s.angle('g3')[1], 6 * 16 / 24, 1e-8, '歯車列の速度比'); eq(s.angle('g2')[1], -3, 1e-8, '間の歯車は逆向き'); const q = run(presetModel('planet', { zs: 24, zp: 18, w: 8 }), 5); eq(q.angle('arm')[1], 8 * 24 / 84, 1e-7, '遊星歯車の腕（何周もしたあと）'); }
{ const s = run(presetModel('spring', { m: 2, k: 200, c: 3 }), 2), x = V.free(2, 200, 3, 0.3, 0)(2); eq(s.nodeState(s.N.get('S'))[0] - 1, x, 1e-6, 'ばねと質点の減衰振動'); }
for (const k in PRESETS) { const s = new Mech(presetModel(k)); ok(s.dof === (k === 'double' ? 2 : 1), `${k} の自由度 ${s.dof}`); }
{ // 静止した構造：2本の棒で荷重を支える（釣り合い）。どの棒にも P/(2cosθ) が働く
  const s = new Mech({ g: 0, nodes: [{ id: 'A', x: -1, y: 1, fix: 1 }, { id: 'B', x: 1, y: 1, fix: 1 }, { id: 'C', x: 0, y: 0, load: [0, -100] }], bodies: [{ id: 'a', type: 'link', nodes: ['A', 'C'], m: 1 }, { id: 'b', type: 'link', nodes: ['B', 'C'], m: 1 }] }); ok(s.dof === 0, '三角形の骨組みの自由度は 0'); eq(s.reaction('A'), 100 / Math.SQRT2, 1e-6, '骨組みの支点の力'); }
ok(new Mech({ ...presetModel('fourbar'), motor: { body: 'b1', w: 5 } }) && !run(presetModel('fourbar', { a: 0.8, b: 0.9, c: 0.7, d: 1.2, w: 3 }), 4).err < 1, '回れない4節リンクは止まる'); ok(run(presetModel('fourbar', { a: 0.8, b: 0.9, c: 0.7, d: 1.2, w: 3 }), 4).bad, '回れない4節リンクを検出する'); ok(!run(presetModel('fourbar', { a: 0.4, b: 1.1, c: 0.9, d: 1.2, w: 3 }), 5).bad, '回れる4節リンクは回り続ける');
ok(grashof(0.4, 1.1, 0.9, 1.2).ok && !grashof(0.8, 0.9, 0.7, 1.2).ok, 'グラスホフの判定');

// ---- はり・軸
{ const B = (sup, loads, L = 2) => solveBeam({ L, EI: 1e4, supports: sup, loads }), pin = (x) => ({ x, type: 'pin' }), fx = (x) => ({ x, type: 'fix' }), P = [{ type: 'P', x: 1, P: 100 }], q = [{ type: 'q', a: 0, b: 2, q: 50 }];
  let r = B([pin(0), pin(2)], P); eq(r.vmax, -100 * 8 / 48e4, 1e-6, '両端支持・中央荷重のたわみ'); eq(r.Mmax, 50, 1e-6, '同 M');
  r = B([pin(0), pin(2)], q); eq(r.vmax, -5 * 50 * 16 / 384e4, 1e-5, '両端支持・等分布のたわみ'); eq(r.Mmax, 25, 1e-6, '同 M');
  r = B([fx(0)], q); eq(r.vmax, -50 * 16 / 8e4, 1e-6, '片持ち・等分布'); eq(r.Mmax, -100, 1e-6, '同 M'); r = B([fx(0), fx(2)], P); eq(r.vmax, -100 * 8 / 192e4, 1e-6, '両端固定'); eq(Math.abs(r.Mmax), 25, 1e-6, '同 M = PL/8');
  r = B([fx(0), pin(2)], q); eq(r.reactions[1].R, 37.5, 1e-6, '固定・支持の反力 3qL/8'); ok(r.ml.concat(r.mr).some(m => Math.abs(m - 9 / 128 * 200) < 0.05), '途中の最大 9qL²/128'); r = B([pin(0), pin(1), pin(2)], q); eq(r.reactions[1].R, 1.25 * 50, 1e-5, '3点支持の中央反力 5qL/4（半スパン）');
  r = B([pin(0), pin(2)], [{ type: 'M', x: 1, M: 80 }]); eq(Math.abs(r.reactions[0].R), 40, 1e-6, '中央の偶力の反力'); ok(B([pin(0)], P) === null, '支えが足りないはりは解かない');
  const S = section({ type: 'I', b: 0.1, h: 0.2, tf: 0.01, tw: 0.01 }); eq(S.I, 2.292667e-5, 1e-6, 'I 形断面'); let a = 0; for (let i = 0; i < 4000; i++) { const y = -0.1 + 0.2 * (i + 0.5) / 4000; a += S.b(y) * y * y * 0.2 / 4000; } eq(a, S.I, 1e-3, 'I 形断面（積分）'); const c = section({ type: 'circle', d: 2 }); eq(c.S(0) / (c.I * c.b(0)), 4 / 3 / c.A, 1e-9, '円断面の最大せん断応力 4V/3A');
  eq(shaft({ d: 0.04, T: 400 }).tau, 16 * 400 / Math.PI / 0.04 ** 3, 1e-9, 'ねじり'); eq(plane(80, -20, 50).s1, 30 + 50 * Math.SQRT2, 1e-9, '主応力'); eq(plane(80, -20, 50).th, 22.5, 1e-9, '主応力の向き'); eq(euler(206e9, 0.04 * 0.02 ** 3 / 12, 1.5), 24096, 1e-3, '座屈'); }

// ---- 有限要素法
{ for (const kind of ['T3', 'Q4', 'Q4I']) { // パッチテスト：ゆがんだ要素でも、一様な応力を正確に出す
    const X = new Float64Array([0, 0, 0, 1, 0, 2, 1.2, 0, 0.9, 1.15, 1.1, 2, 2, 0, 2, 0.9, 2, 2]), mesh = { X, E: [[0, 3, 4, 1], [1, 4, 5, 2], [3, 6, 7, 4], [4, 7, 8, 5]], alt: 2 }, r = solveFEM({ mesh, E: 200, nu: 0.3, kind, fix: new Map([[0, 0], [1, 0], [2, 0], [4, 0]]), load: new Map([[12, 10 * 0.45], [14, 10], [16, 10 * 0.55]]) });
    ok(r.sx.every(s => Math.abs(s - 10) < 1e-8) && r.sy.every(s => Math.abs(s) < 1e-8), `${kind}：パッチテスト`); }
  const L = 1, H = 0.1, tip = 1000 / (3 * 2e11 * 0.01 * H ** 3 / 12) + 1.2 * 1000 / (2e11 / 2.6 * 0.01 * H), can = (nx, ny, kind) => { const M = gridMesh(nx, ny, L, H), fix = new Map(), load = new Map(); for (let j = 0; j <= ny; j++) { fix.set(2 * M.id(0, j), 0); fix.set(2 * M.id(0, j) + 1, 0); load.set(2 * M.id(nx, j) + 1, -1000 * (j === 0 || j === ny ? 0.5 : 1) / ny); } const r = solveFEM({ mesh: M, E: 2e11, nu: 0.3, t: 0.01, kind, fix, load }); let Ry = 0; for (const [d, f] of r.R) if (d % 2) Ry += f; eq(Ry, 1000, 1e-6, `${kind}：反力の合計`); eq(r.W, 0.5 * 1000 * -r.u[2 * M.id(nx, ny / 2) + 1], 2e-3, `${kind}：ひずみエネルギー ＝ 外力の仕事`); return -r.u[2 * M.id(nx, ny / 2) + 1] / tip; };
  eq(can(40, 8, 'Q4I'), 1, 0.005, '片持ちの板の先端のたわみ（ティモシェンコのはり）'); const t = [can(10, 2, 'T3'), can(20, 4, 'T3'), can(40, 8, 'T3')]; ok(t[0] < t[1] && t[1] < t[2] && t[2] < 1, '三角形要素は下から収束する（固すぎる）'); ok(can(10, 2, 'Q4') < 0.8 && can(10, 2, 'Q4I') > 0.98, '粗い分割では、非適合モードの要素が曲げに強い');
  eq(holePlate({ W: 30, H: 30, a: 1, s: 1, E: 1, nu: 0.3, nr: 30, nt: 40 }).Kt, 3, 0.02, '円孔の応力集中 3（広い板）'); eq(holePlate({ W: 30, H: 30, a: 1, b: 2, s: 1, E: 1, nu: 0.3, nr: 40, nt: 50 }).Kt, 5, 0.02, '楕円孔 1+2b/a = 5'); eq(holePlate({ W: 15, H: 5, a: 2, s: 1, E: 1, nu: 0.3 }).KtNet, 2.24, 0.02, '帯板の円孔 d/w = 0.4（ハイウッドの式 2.22・文献値 2.24）');
  const M = holeMesh(10, 5, 1); ok(M.E.every(e => { let a = 0; for (let i = 0; i < 4; i++) { const p = e[i], q = e[(i + 1) % 4]; a += M.X[2 * p] * M.X[2 * q + 1] - M.X[2 * q] * M.X[2 * p + 1]; } return a > 0; }), '孔のまわりの要素が裏返っていない');
  let r, f = null; { const m = gridMesh(40, 20, 40, 20), fix = []; for (let j = 0; j <= 20; j++) fix.push(2 * m.id(0, j), 2 * m.id(0, j) + 1); for (r of topopt({ nx: 40, ny: 20, vol: 0.4, fix, load: new Map([[2 * m.id(40, 10) + 1, -1]]) })) f = f ?? r.c; } ok(r.c < 0.25 * f, `形の最適化で固くなる（${r.c / f}）`); eq([...r.x].reduce((a, b) => a + b, 0) / 800, 0.4, 0.01, '材料の量が一定'); ok([...Array(40).keys()].every(i => Math.abs(r.x[i * 20 + 3] - r.x[i * 20 + 16]) < 0.05), '上下対称な形になる'); }

// ---- 熱
{ const ad = { type: 'q', q: 0 }, T = (t) => ({ type: 'T', T: t }); let p = new Plate({ nx: 41, ny: 3, w: 0.1, h: 0.01, k: 50, rc: 3.6e6, T0: 100, bc: { l: T(0), r: T(0), b: ad, t: ad } }); for (let i = 0; i < 800; i++) p.step(0.05); let s = 0; for (let m = 1; m < 60; m += 2) s += 400 / (m * Math.PI) * Math.sin(m * Math.PI / 2) * Math.exp(-((m * Math.PI / 0.1) ** 2) * 50 / 3.6e6 * 40); eq(p.T[p.id(20, 1)], s, 2e-3, '板の非定常の冷却（フーリエ級数）');
  p = new Plate({ nx: 30, ny: 30, w: 1, h: 1, k: 1, rc: 1, T0: 0, bc: { l: T(0), r: T(0), b: T(0), t: T(100) } }); p.step(Infinity); eq((p.T[p.id(14, 14)] + p.T[p.id(15, 15)]) / 2, 25, 1e-6, '正方形の板の中心は、4辺の平均'); const w = p.wallHeat(); ok(Math.abs(w.l + w.r + w.b + w.t) < 1e-3, '定常では出入りの熱が釣り合う');
  const k = new Float64Array(400).fill(50); for (let j = 0; j < 10; j++) for (let i = 20; i < 40; i++) k[j * 40 + i] = 0.5; p = new Plate({ nx: 40, ny: 10, w: 0.04, h: 0.01, k, rc: 1e6, T0: 0, bc: { l: { type: 'h', h: 100, T: 80 }, r: { type: 'h', h: 10, T: 20 }, b: ad, t: ad } }); p.step(Infinity); eq(p.wallHeat().l / 0.01, 60 / (1 / 100 + 0.02 / 50 + 0.02 / 0.5 + 1 / 10), 1e-6, '2層の壁と対流の熱通過');
  const F = fin({ k: 167, h: 50, P: 2, A: 0.001, L: 0.04, Tb: 80, Ta: 20 }); eq(F.q, 167 * 0.001 * (F.T(0) - F.T(1e-6)) / 1e-6, 1e-4, 'フィンの放熱量 ＝ 根元の熱伝導'); let q = 0; for (let i = 0; i < 2000; i++) q += 50 * 2 * (F.T(0.04 * (i + 0.5) / 2000) - 20) * 0.04 / 2000; eq(q, F.q, 1e-5, 'フィンの放熱量 ＝ 表面の対流の合計');
  for (const type of ['parallel', 'counter']) for (const [a, c] of [[2000, 3000], [4000, 1500], [2000, 2000]]) { const r = hx({ type, Ch: a, Cc: c, UA: 4000, Thi: 90, Tci: 20 }), e = r.prof.at(-1); eq(r.Q, 4000 * r.lmtd, 1e-6, `${type}：ε-NTU と対数平均温度差`); eq(e[1], r.Tho, 1e-4, `${type}：温度分布の出口`); eq(e[2], type === 'parallel' ? r.Tco : 20, 1e-3, `${type}：低温側の端`); } }

// ---- 流体
{ const [D, L] = surfaceForce(cylinder(10, 0.5, -8), 0.5, 10, 1.2); ok(Math.abs(D) < 1e-8, 'ダランベールの背理'); eq(L, 96, 1e-9, 'クッタ・ジュコーフスキーの定理（表面圧力の積分）'); const P = potential(cylinder(10, 0.5, -8)), d = 1e-5; for (const [x, y] of [[1, 0.4], [-0.7, 0.6]]) { const [u, v] = P.vel(x, y); eq((P.psi(x, y + d) - P.psi(x, y - d)) / 2 / d, u, 1e-5, '流れ関数と u'); eq(-(P.psi(x + d, y) - P.psi(x - d, y)) / 2 / d, v, 1e-4, '流れ関数と v'); }
  eq(friction(1e5), 0.01799, 2e-3, 'なめらかな管 Re = 10⁵ の管摩擦係数'); eq(friction(1e5, 1e-3), 0.02217, 2e-3, '粗い管'); const q = pipe({ d: 0.02, L: 1, Q: 1e-5, nu: 46e-6, rho: 860 }); eq(q.dp, 128 * 46e-6 * 860 * 1e-5 / Math.PI / 0.02 ** 4, 1e-9, 'ハーゲン・ポアズイユ');
  let b = new LBM({ nx: 4, ny: 20, nu: 0.05, wall: true, inlet: 'force', g: 1e-5 }); b.step(10000); eq(b.ux[40], 1e-5 / 0.1 * 10.5 * 9.5, 2e-3, '格子ボルツマン法：平行な壁の間の流れ（放物線）');
  // 管路の中の円柱の検証問題（シェーファー・トゥレク 2D-1、Re = 20）：抗力係数 5.58
  const d0 = 16, ny = Math.round(4.1 * d0), nx = 12 * d0, U = 0.1, Ub = U * 2 / 3; b = new LBM({ nx, ny, U, nu: Ub * d0 / 20, wall: true, inlet: 'parabola' }); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if ((x + 0.5 - 2 * d0) ** 2 + (y + 0.5 - 2 * d0) ** 2 <= d0 * d0 / 4) b.solid[y * nx + x] = 1; b.reset(); b.step(7000); eq(b.Fx / (0.5 * Ub * Ub * d0), 5.58, 0.08, '格子ボルツマン法：管路の中の円柱の抗力係数'); }

// ---- 振動
{ const f = V.free(2, 200, 4, 0.1, 0), s = V.simulate({ m: 2, k: 200, c: 4, x0: 0.1, dt: 1e-3, T: 2 }); eq(s.at(-1)[1], f(2), 1e-7, '減衰自由振動'); for (const [c, n0] of [[40, '臨界減衰'], [100, '過減衰']]) eq(V.simulate({ m: 2, k: 200, c, x0: 0.1, v0: 1, dt: 1e-4, T: 0.5 }).at(-1)[1], V.free(2, 200, c, 0.1, 1)(0.5), 1e-6, n0);
  for (const r of [0.5, 1, 2]) { const w = 10 * r, s2 = V.simulate({ m: 2, k: 200, c: 4, F: t => 5 * Math.sin(w * t), dt: 1e-3, T: 12 }), e = s2.slice(-Math.round(2 * Math.PI / w / 1e-3) - 1).map(x => x[1]); eq((Math.max(...e) - Math.min(...e)) / 2, 5 / 200 * V.steady(r, 0.1).mag, 2e-3, `強制振動の定常振幅 r = ${r}`); }
  { const w = 25, s2 = V.simulate({ m: 2, k: 200, c: 4, base: t => [0.01 * Math.sin(w * t), 0.01 * w * Math.cos(w * t)], dt: 1e-3, T: 12 }), e = s2.slice(-300).map(x => x[1]); eq((Math.max(...e) - Math.min(...e)) / 2, 0.01 * V.steady(2.5, 0.1).trans, 5e-3, '土台の揺れの伝達率'); }
  const o = V.denHartog(0.1), a = { m1: 1, k1: 1, m2: 0.1, k2: 0.1 * o.ratio ** 2, c2: 2 * o.z * 0.1 * o.ratio }; let m = 0; for (let w = 0.5; w < 1.5; w += 5e-4) m = Math.max(m, V.absorber(a, w).x1); eq(m, o.peak, 5e-3, '最適な動吸振器の最大振幅 √(1+2/μ)'); eq(V.absorber({ m1: 1, k1: 1, m2: 0.1, k2: 0.1, c2: 0 }, 1).x1, 0, 1, '減衰のない動吸振器で主系が止まる');
  const c = V.chain([1, 1, 1, 1], [1, 1, 1, 1, 1]); c.forEach((x, i) => eq(x.w, 2 * Math.sin((i + 1) * Math.PI / 10), 1e-10, `質点の列の ${i + 1} 次`)); }

// ---- 設計・数値計算の部品
{ const { o } = O.evaluate('spring', O.defaults('spring')); eq(o.k, 78500 * 256 / (8 * 9 * 27000), 1e-9, 'コイルばね'); const r = O.optimize('beam', O.defaults('beam'), ['b', 'h']); ok(r.ok, 'はりの最適化が条件を満たす'); eq(r.v.h, (24 * 1.25e6 / 122.5) ** (1 / 3), 2e-3, 'はりの最適な高さ（手計算）'); eq(r.v.b, r.v.h / 4, 2e-3, '幅は h/4'); const pv = { ...O.defaults('pipe') }, q = O.optimize('pipe', pv, ['d']); let m = [Infinity, 0]; for (let d = 60; d < 200; d += 0.05) { const e = O.evaluate('pipe', { ...pv, d }); if (e.ok && e.o.C < m[0]) m = [e.o.C, d]; } eq(q.v.d, m[1], 5e-3, '経済的な管径（総当たりと一致）'); for (const id in O.DESIGNS) { const e = O.optimize(id, O.defaults(id), O.DESIGNS[id].free); ok(e.ok, `${id}：最適化が条件を満たす`); const b0 = O.evaluate(id, O.defaults(id)); if (b0.ok) ok(e.o[O.DESIGNS[id].obj] <= b0.o[O.DESIGNS[id].obj] * 1.0001, `${id}：初めの案より良い`); }
  const P = O.pareto('beam', O.defaults('beam'), ['b', 'h'], 'm', 'd'); ok(P.front.every((p, i) => !i || (p.a >= P.front[i - 1].a && p.b < P.front[i - 1].b)), 'パレート解は、片方が増えるともう片方が減る');
  const K = new BandSPD(50, 2); for (let i = 0; i < 50; i++) { K.add(i, i, 6); if (i) K.add(i, i - 1, -2); if (i > 1) K.add(i, i - 2, -1); } K.factor(); const x = K.solve(new Float64Array(50).fill(1)); eq(6 * x[20] - 2 * (x[19] + x[21]) - x[18] - x[22], 1, 1e-10, '帯行列のコレスキー分解'); eq(eigSym([[2, 1], [1, 2]]).val[1], 3, 1e-12, '固有値'); ok(rank([[1, 2], [2, 4]]) === 1, '階数'); }
console.log(`実験室の計算と理論の照合：${n} 件${bad ? `、${bad} 件合わない` : ' OK'}`); process.exitCode = bad ? 1 : 0;
