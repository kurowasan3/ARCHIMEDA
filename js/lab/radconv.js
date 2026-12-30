// ふく射（広い部屋の中の物体、平行な板と遮へい板）と、強制対流の実験式。画面に依らない計算。温度は ℃ で受け取る
import { friction } from './flow.js';
export const FILE_VERSION = '0.1.0';
export const SB = 5.670374e-8, K0 = 273.15;
const E4 = (t) => SB * (t + K0) ** 4;

// 広い部屋の中の小さな物体。壁と空気は同じ温度 Ta。逃げる向きが正 [W]
export function surface({ A, eps, h, Ts, Ta }) { const rad = eps * A * (E4(Ts) - E4(Ta)), conv = h * A * (Ts - Ta); return { rad, conv, sum: rad + conv, hr: Ts === Ta ? 4 * eps * SB * (Ts + K0) ** 3 : rad / A / (Ts - Ta) }; }   // hr：熱伝達率に直したふく射
// 広い平行な2枚の板の間に、両面の放射率 es の薄い板を n 枚入れる。真空、灰色・拡散面
export function shields({ T1, T2, e1, e2, n, es }) {
  const R0 = 1 / e1 + 1 / e2 - 1, gaps = n ? [1 / e1 + 1 / es - 1, ...Array(n - 1).fill(2 / es - 1), 1 / es + 1 / e2 - 1] : [R0], R = gaps.reduce((a, b) => a + b, 0), q = (E4(T1) - E4(T2)) / R, T = [T1]; let e = E4(T1);
  for (const g of gaps.slice(0, -1)) { e -= q * g; T.push((e / SB) ** 0.25 - K0); } T.push(T2); return { q, q0: (E4(T1) - E4(T2)) / R0, ratio: R0 / R, T };
}
// 強制対流。V：流速、nu：動粘性係数、k：熱伝導率、Pr：プラントル数
export const RE_PLATE = 5e5;   // 平板の境界層が乱流に移る目安
export function tube({ V, d, nu, k, Pr }) {   // 十分に発達した管内の流れ。2300〜10⁴ は、使える式を入れていない
  const Re = V * d / nu, mode = Re < 2300 ? 'lam' : Re < 1e4 ? 'mid' : 'tur', Nu = mode === 'lam' ? 3.66 : mode === 'mid' ? NaN : 0.023 * Re ** 0.8 * Pr ** 0.4; return { Re, mode, Nu, h: Nu * k / d, loss: friction(Re) * V * V / (2 * 9.81 * d) };   // loss：なめらかな管の、1 m あたりの損失水頭
}
export function plate({ V, L, nu, k, Pr }) {   // 一定の温度の平板。前縁から層流、Re = 5×10⁵ から乱流
  const at = (x) => { const Re = V * x / nu; return (Re <= RE_PLATE ? 0.332 * Math.sqrt(Re) : 0.0296 * Re ** 0.8) * Math.cbrt(Pr) * k / x; }, Re = V * L / nu, lam = Re <= RE_PLATE;
  const Nu = (lam ? 0.664 * Math.sqrt(Re) : 0.664 * Math.sqrt(RE_PLATE) + 0.037 * (Re ** 0.8 - RE_PLATE ** 0.8)) * Math.cbrt(Pr); return { Re, lam, at, Nu, h: Nu * k / L, end: at(L), xc: RE_PLATE * nu / V };   // Nu・h：板全体の平均
}
