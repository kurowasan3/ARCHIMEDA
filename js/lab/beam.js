// 材料力学：断面の量・はり（オイラー・ベルヌーイの仮定、エルミート要素の有限要素法）・軸のねじり・応力の変換
// 単位は SI（m, N, Pa）。画面に依らない。
import { BandSPD } from './num.js';
export const FILE_VERSION = '0.1.0';

// ---------- 断面。戻り値：A 面積、I 断面二次モーメント（中立軸まわり）、h 高さ、b(y) 高さ y での幅、S(y) y より上の面積モーメント
export function section(s) {
  const P = Math.PI;
  if (s.type === 'circle') {
    const R = s.d / 2;
    return { A: P * R * R, I: P * s.d ** 4 / 64, h: s.d, b: y => 2 * Math.sqrt(Math.max(0, R * R - y * y)), S: y => 2 / 3 * Math.max(0, R * R - y * y) ** 1.5 };
  }
  if (s.type === 'pipe') {
    const R = s.d / 2, r = Math.max(0, R - s.t), f = (Q, y) => Math.max(0, Q * Q - y * y);
    return { A: P * (R * R - r * r), I: P * (R ** 4 - r ** 4) / 4, h: s.d, b: y => 2 * (Math.sqrt(f(R, y)) - Math.sqrt(f(r, y))), S: y => 2 / 3 * (f(R, y) ** 1.5 - f(r, y) ** 1.5) };
  }
  if (s.type === 'I') {
    const { b, h, tf, tw } = s, hw = h - 2 * tf;
    return { A: b * h - (b - tw) * hw, I: (b * h ** 3 - (b - tw) * hw ** 3) / 12, h, b: y => (Math.abs(y) > hw / 2 ? b : tw),
      S: y => { const a = Math.abs(y); return a > hw / 2 ? b / 2 * (h * h / 4 - a * a) : b / 2 * (h * h / 4 - hw * hw / 4) + tw / 2 * (hw * hw / 4 - a * a); } };
  }
  const { b, h } = s;
  return { A: b * h, I: b * h ** 3 / 12, h, b: () => b, S: y => b / 2 * (h * h / 4 - y * y) };
}

// ---------- はり
// spec = { L, EI, supports: [{ x, type: 'pin' 回転できる支点 | 'fix' 固定 }], loads: [{ type: 'P', x, P } | { type: 'q', a, b, q } | { type: 'M', x, M }] }
//   P・q は下向きが正、M は反時計回りが正。戻り値の v は上向きが正（下にたわむと負）
export function solveBeam({ L, EI, supports, loads }, n = 120) {
  // 計算の節点は、支点と等分点だけに置く。荷重の位置に節点を足すと、等分点のすぐ隣（位置 0.33333 など）で
  // 極端に短い要素ができて桁落ちし、反力が大きく狂う。荷重は要素の途中のまま、形状関数で節点の力に直す（節点の値は厳密）
  const uniq = (a, d) => a.sort((p, q) => p - q).filter((x, i, t) => !i || x - t[i - 1] > d), into = (x) => Math.min(L, Math.max(0, x)), gap = L / n / 4;
  const must = uniq([0, L, ...supports.map(s => into(s.x))], 1e-9 * L), X0 = uniq([...must, ...Array.from({ length: n + 1 }, (_, i) => L * i / n).filter(x => must.every(k => Math.abs(k - x) > gap))], 0);
  const N0 = X0.length, nd = 2 * N0, K = new BandSPD(nd, 3), f = new Float64Array(nd);
  const at = (x) => { let b = 0; X0.forEach((y, i) => { if (Math.abs(y - x) < Math.abs(X0[b] - x)) b = i; }); return b; }, elemAt = (x) => { let e = 0; while (e < N0 - 2 && X0[e + 1] <= x) e++; return e; };
  const shape = (e, x) => { const l = X0[e + 1] - X0[e], s = (x - X0[e]) / l; return [1 - 3 * s * s + 2 * s ** 3, l * (s - 2 * s * s + s ** 3), 3 * s * s - 2 * s ** 3, l * (s ** 3 - s * s)]; }, slope = (e, x) => { const l = X0[e + 1] - X0[e], s = (x - X0[e]) / l; return [6 * (s * s - s) / l, 1 - 4 * s + 3 * s * s, 6 * (s - s * s) / l, 3 * s * s - 2 * s]; };
  const G2 = [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)];   // 2点のガウス積分（3次式まで厳密）
  const ke = [];
  for (let e = 0; e < N0 - 1; e++) {
    const l = X0[e + 1] - X0[e], c = EI / l ** 3;
    const k = [[12, 6 * l, -12, 6 * l], [6 * l, 4 * l * l, -6 * l, 2 * l * l], [-12, -6 * l, 12, -6 * l], [6 * l, 2 * l * l, -6 * l, 4 * l * l]].map(r => r.map(v => v * c));
    ke.push(k);
    for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) K.add(2 * e + i, 2 * e + j, k[i][j]);
    for (const q of loads) if (q.type === 'q') { const a = Math.max(X0[e], Math.min(q.a, q.b)), d = Math.min(X0[e + 1], Math.max(q.a, q.b)) - a; if (d > 0) for (const g of G2) shape(e, a + g * d).forEach((w, i) => { f[2 * e + i] -= q.q * d / 2 * w; }); }
  }
  for (const l of loads) if (l.type !== 'q') { const x = into(l.x), e = elemAt(x); (l.type === 'P' ? shape(e, x).map(w => -l.P * w) : slope(e, x).map(w => l.M * w)).forEach((w, i) => { f[2 * e + i] += w; }); }
  const fixed = [];
  for (const s of supports) { const i = at(s.x); fixed.push({ d: 2 * i, s, k: 'R' }); if (s.type === 'fix') fixed.push({ d: 2 * i + 1, s, k: 'M' }); }
  // 支点が足りない（動いてしまう）はりは解けない
  if (!supports.some(s => s.type === 'fix') && new Set(supports.map(s => s.x)).size < 2) return null;
  const big = EI / (L / n) ** 3 * 1e9;
  for (const c of fixed) K.add(c.d, c.d, big * (c.k === 'M' ? (L / n) ** 2 : 1));
  if (!K.factor()) return null;
  const u = K.solve(f);
  // 反力は、要素の力の釣り合いから（大きなばね×変位 で求めるより正確）
  const r = new Float64Array(nd);
  for (let e = 0; e < N0 - 1; e++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) r[2 * e + i] += ke[e][i][j] * u[2 * e + j];
  const reactions = supports.map(s => { const i = at(s.x); return { x: s.x, type: s.type, R: r[2 * i] - f[2 * i], M: s.type === 'fix' ? r[2 * i + 1] - f[2 * i + 1] : 0 }; });
  // せん断力・曲げモーメントは、左側の力の釣り合いから正確に（M は下に凸に曲げる向きが正）
  const V = (x, side = 1) => { let v = 0; const on = (a) => (side > 0 ? a <= x + 1e-9 : a < x - 1e-9); for (const s of reactions) if (on(s.x)) v += s.R; for (const l of loads) { if (l.type === 'P' && on(l.x)) v -= l.P; if (l.type === 'q') { const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b); v -= l.q * Math.max(0, Math.min(x, b) - a); } } return v; };
  const M = (x, side = 1) => { let m = 0; const on = (a) => (side > 0 ? a <= x + 1e-9 : a < x - 1e-9); for (const s of reactions) if (on(s.x)) m += s.R * (x - s.x) - s.M; for (const l of loads) { if (l.type === 'P' && on(l.x)) m -= l.P * (x - l.x); if (l.type === 'M' && on(l.x)) m -= l.M; if (l.type === 'q') { const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b), c = Math.max(0, Math.min(x, b) - a); m -= l.q * c * (x - a - c / 2); } } return m; };
  // 出力の点：計算の節点に、荷重の位置（図が折れる・跳ぶ所）を足す
  const X = uniq([...X0, ...loads.flatMap(l => (l.type === 'q' ? [l.a, l.b] : [l.x])).map(into)], 1e-9), N = X.length;
  const at0 = (side) => X.map(x => [V(x, side), M(x, side)]);
  const p = at0(1), q = at0(-1);
  // 節点の左右の値（集中荷重の所で跳ぶ）。両端は内側の値だけを使う
  const vl = X.map((_, i) => (i === 0 ? p[0][0] : q[i][0])), vr = X.map((_, i) => (i === N - 1 ? q[i][0] : p[i][0]));
  const ml = X.map((_, i) => (i === 0 ? p[0][1] : q[i][1])), mr = X.map((_, i) => (i === N - 1 ? q[i][1] : p[i][1]));
  const big1 = (a, b) => { let m = 0, x = 0; X.forEach((y, i) => { for (const v of [a[i], b[i]]) if (Math.abs(v) > Math.abs(m)) { m = v; x = y; } }); return [m, x]; };
  // せん断力が 0 になる所（曲げモーメントの極値）も調べる
  let [Mmax, xM] = big1(ml, mr);
  for (let i = 0; i < N - 1; i++) if (vr[i] * vl[i + 1] < 0) { const x = X[i] + (X[i + 1] - X[i]) * vr[i] / (vr[i] - vl[i + 1]), m = M(x); if (Math.abs(m) > Math.abs(Mmax)) { Mmax = m; xM = x; } }
  const [Vmax, xV] = big1(vl, vr);
  // 節点の間の点は、左の節点の値から v'' = M/EI を積分する（M は区間ごとに2次式なので厳密）
  const v = [], th = [];
  for (const x of X) { const e = elemAt(x), x0 = X0[e]; if (x === X0[e + 1]) { v.push(u[2 * e + 2]); th.push(u[2 * e + 3]); continue; } let y = u[2 * e] + u[2 * e + 1] * (x - x0), t = u[2 * e + 1], a = x0; for (const b of X) if (b > a && b <= x) { for (const g of G2) { const z = a + g * (b - a), w = M(z) * (b - a) / 2 / EI; y += (x - z) * w; t += w; } a = b; } v.push(y); th.push(t); }
  let k = 0; v.forEach((y, i) => { if (Math.abs(y) > Math.abs(v[k])) k = i; });
  return { X, v, th, vl, vr, ml, mr, reactions, Mmax, xM, Vmax, xV, vmax: v[k], xv: X[k], V, M };
}

// ---------- 丸軸のねじりと曲げ（外径 d、内径 di）。戻り値：tau 最大せん断応力、sigma 最大曲げ応力、twist 長さ L のねじれ角[rad]
export function shaft({ d, di = 0, T = 0, M = 0, G = 79e9, L = 1 }) {
  const Ip = Math.PI * (d ** 4 - di ** 4) / 32, I = Ip / 2;
  return { Ip, tau: T * d / 2 / Ip, sigma: M * d / 2 / I, twist: T * L / (G * Ip) };
}

// ---------- 平面応力の変換（角度は度）
export function plane(sx, sy, t) {
  const c = (sx + sy) / 2, R = Math.hypot((sx - sy) / 2, t), s1 = c + R, s2 = c - R;
  return { c, R, s1, s2, th: 0.5 * Math.atan2(2 * t, sx - sy) * 180 / Math.PI, tmax: Math.max(R, Math.abs(s1) / 2, Math.abs(s2) / 2), mises: Math.sqrt(sx * sx - sx * sy + sy * sy + 3 * t * t) };
}
export function rotate(sx, sy, t, deg) {
  const a = deg * Math.PI / 90, c = (sx + sy) / 2, d = (sx - sy) / 2;
  return { sn: c + d * Math.cos(a) + t * Math.sin(a), tn: -d * Math.sin(a) + t * Math.cos(a) };
}
// 平面応力のひずみ（フックの法則）
export const strain = (sx, sy, t, E, nu) => ({ ex: (sx - nu * sy) / E, ey: (sy - nu * sx) / E, ez: -nu * (sx + sy) / E, g: 2 * (1 + nu) * t / E });

// オイラーの座屈荷重。K：有効長さの係数（両端回転 1、片端固定・他端自由 2、両端固定 0.5、固定・回転 0.699）
export const euler = (E, I, L, K = 1) => Math.PI ** 2 * E * I / (K * L) ** 2;

// ---------- 材料（室温の代表値。実際の値は材質・熱処理・寸法で変わる）
export const MATERIALS = {
  steel: { name: '軟鋼（SS400 相当）', E: 206e9, nu: 0.3, rho: 7850, sy: 245e6, k: 50, c: 460, cost: 1 },
  alloy: { name: '合金鋼（SCM435 調質相当）', E: 206e9, nu: 0.3, rho: 7850, sy: 785e6, k: 43, c: 460, cost: 2.2 },
  stainless: { name: 'ステンレス（SUS304 相当）', E: 193e9, nu: 0.3, rho: 7930, sy: 205e6, k: 16, c: 500, cost: 4 },
  al: { name: 'アルミ合金（A6061-T6 相当）', E: 69e9, nu: 0.33, rho: 2700, sy: 275e6, k: 167, c: 900, cost: 4.5 },
  ti: { name: 'チタン合金（Ti-6Al-4V 相当）', E: 114e9, nu: 0.34, rho: 4430, sy: 880e6, k: 6.7, c: 560, cost: 40 },
  cu: { name: '純銅', E: 117e9, nu: 0.34, rho: 8960, sy: 70e6, k: 398, c: 385, cost: 9 },
};
