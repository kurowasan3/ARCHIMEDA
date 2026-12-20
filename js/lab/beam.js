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
  const keys = [0, L, ...supports.map(s => s.x), ...loads.flatMap(l => (l.type === 'q' ? [l.a, l.b] : [l.x]))].filter(x => x >= 0 && x <= L);
  const X = [...new Set([...keys.map(x => +x.toFixed(9)), ...Array.from({ length: n + 1 }, (_, i) => +(L * i / n).toFixed(9))])].sort((a, b) => a - b)
    .filter((x, i, a) => !i || x - a[i - 1] > 1e-7 * L || keys.some(k => Math.abs(k - x) < 1e-12));
  const N = X.length, nd = 2 * N, K = new BandSPD(nd, 3), f = new Float64Array(nd);
  const at = (x) => { let b = 0; X.forEach((y, i) => { if (Math.abs(y - x) < Math.abs(X[b] - x)) b = i; }); return b; };
  const ke = [];
  for (let e = 0; e < N - 1; e++) {
    const l = X[e + 1] - X[e], c = EI / l ** 3;
    const k = [[12, 6 * l, -12, 6 * l], [6 * l, 4 * l * l, -6 * l, 2 * l * l], [-12, -6 * l, 12, -6 * l], [6 * l, 2 * l * l, -6 * l, 4 * l * l]].map(r => r.map(v => v * c));
    ke.push(k);
    for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) K.add(2 * e + i, 2 * e + j, k[i][j]);
    const xm = (X[e] + X[e + 1]) / 2;
    for (const q of loads) if (q.type === 'q' && xm > Math.min(q.a, q.b) && xm < Math.max(q.a, q.b)) { const w = -q.q; f[2 * e] += w * l / 2; f[2 * e + 1] += w * l * l / 12; f[2 * e + 2] += w * l / 2; f[2 * e + 3] -= w * l * l / 12; }
  }
  for (const l of loads) { const i = at(l.x); if (l.type === 'P') f[2 * i] -= l.P; if (l.type === 'M') f[2 * i + 1] += l.M; }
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
  for (let e = 0; e < N - 1; e++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) r[2 * e + i] += ke[e][i][j] * u[2 * e + j];
  const reactions = supports.map(s => { const i = at(s.x); return { x: s.x, type: s.type, R: r[2 * i] - f[2 * i], M: s.type === 'fix' ? r[2 * i + 1] - f[2 * i + 1] : 0 }; });
  // せん断力・曲げモーメントは、左側の力の釣り合いから正確に（M は下に凸に曲げる向きが正）
  const V = (x, side = 1) => { let v = 0; const on = (a) => (side > 0 ? a <= x + 1e-9 : a < x - 1e-9); for (const s of reactions) if (on(s.x)) v += s.R; for (const l of loads) { if (l.type === 'P' && on(l.x)) v -= l.P; if (l.type === 'q') { const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b); v -= l.q * Math.max(0, Math.min(x, b) - a); } } return v; };
  const M = (x, side = 1) => { let m = 0; const on = (a) => (side > 0 ? a <= x + 1e-9 : a < x - 1e-9); for (const s of reactions) if (on(s.x)) m += s.R * (x - s.x) - s.M; for (const l of loads) { if (l.type === 'P' && on(l.x)) m -= l.P * (x - l.x); if (l.type === 'M' && on(l.x)) m -= l.M; if (l.type === 'q') { const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b), c = Math.max(0, Math.min(x, b) - a); m -= l.q * c * (x - a - c / 2); } } return m; };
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
  const v = X.map((_, i) => u[2 * i]), th = X.map((_, i) => u[2 * i + 1]);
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
