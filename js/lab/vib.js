// 振動：1自由度の自由振動・強制振動・基礎の揺れ、動吸振器、多自由度の固有振動。画面に依らない。
import { eigSym } from './num.js';
export const FILE_VERSION = '0.1.0';

export function params(m, k, c) { const wn = Math.sqrt(k / m), cc = 2 * Math.sqrt(m * k), z = c / cc; return { wn, fn: wn / (2 * Math.PI), T: 2 * Math.PI / wn, cc, z, wd: z < 1 ? wn * Math.sqrt(1 - z * z) : 0, dec: z < 1 ? 2 * Math.PI * z / Math.sqrt(1 - z * z) : Infinity }; }
// 自由振動の厳密解 x(t)
export function free(m, k, c, x0, v0) {
  const { wn, z, wd } = params(m, k, c);
  if (z < 1 - 1e-9) return t => Math.exp(-z * wn * t) * (x0 * Math.cos(wd * t) + (v0 + z * wn * x0) / wd * Math.sin(wd * t));
  if (z < 1 + 1e-9) return t => (x0 + (v0 + wn * x0) * t) * Math.exp(-wn * t);
  const s = wn * Math.sqrt(z * z - 1), a = -z * wn + s, b = -z * wn - s, A = (v0 - b * x0) / (a - b), B = x0 - A;
  return t => A * Math.exp(a * t) + B * Math.exp(b * t);
}
// 定常応答（r = ω/ωn）。mag：X/(F/k)、phase：遅れ[rad]、trans：振動伝達率
export function steady(r, z) { const a = 1 - r * r, b = 2 * z * r, d = Math.hypot(a, b); return { mag: 1 / d, phase: Math.atan2(b, a), trans: Math.hypot(1, b) / d }; }
export const peak = (z) => (z < Math.SQRT1_2 ? { r: Math.sqrt(1 - 2 * z * z), mag: 1 / (2 * z * Math.sqrt(1 - z * z)) } : { r: 0, mag: 1 });
// 運動方程式 m x" + c x' + k x = F(t) を RK4 で解く。base：基礎の変位 [y, y'] を返す関数（k・c を通して力が入る）
export function simulate({ m, k, c, x0 = 0, v0 = 0, F = () => 0, base = null, dt, T, out = 1 }) {
  const a = (t, x, v) => { const [y, w] = base ? base(t) : [0, 0]; return (F(t) - c * (v - w) - k * (x - y)) / m; };
  let x = x0, v = v0; const R = [[0, x, v]], n = Math.round(T / dt);
  for (let i = 0; i < n; i++) {
    const t = i * dt, k1 = v, l1 = a(t, x, v), k2 = v + dt / 2 * l1, l2 = a(t + dt / 2, x + dt / 2 * k1, v + dt / 2 * l1), k3 = v + dt / 2 * l2, l3 = a(t + dt / 2, x + dt / 2 * k2, v + dt / 2 * l2), k4 = v + dt * l3, l4 = a(t + dt, x + dt * k3, v + dt * l3);
    x += dt / 6 * (k1 + 2 * k2 + 2 * k3 + k4); v += dt / 6 * (l1 + 2 * l2 + 2 * l3 + l4);
    if ((i + 1) % out === 0) R.push([(i + 1) * dt, x, v]);
  }
  return R;
}
// 動吸振器つき（主系 m1・k1・c1、吸振器 m2・k2・c2、主系に F cos ωt）。主系と吸振器の振幅 / (F/k1)
export function absorber({ m1, k1, c1 = 0, m2, k2, c2 }, w) {
  // 複素数の2元連立： [k1+k2−m1ω²+i(c1+c2)ω, −(k2+ic2ω); −(k2+ic2ω), k2−m2ω²+ic2ω] [X1; X2] = [F; 0]
  const a = [k1 + k2 - m1 * w * w, (c1 + c2) * w], b = [k2, c2 * w], d = [k2 - m2 * w * w, c2 * w];
  const mul = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]], D = (() => { const p = mul(a, d), q = mul(b, b); return [p[0] - q[0], p[1] - q[1]]; })(), n = Math.hypot(...D) || 1e-12;
  return { x1: Math.hypot(...d) / n * k1, x2: Math.hypot(...b) / n * k1 };
}
// 定点理論による最適な動吸振器（主系に減衰がないとき）。mu = m2/m1、ratio = ω2/ω1、z = c2/(2 m2 ω2)
export const denHartog = (mu) => ({ ratio: 1 / (1 + mu), z: Math.sqrt(3 * mu / (8 * (1 + mu))), peak: Math.sqrt(1 + 2 / mu) });
// ばねと質点の列（m[i]、k[i] は左隣とのばね。最後の k は右の壁、なければ自由端）の固有振動
export function chain(m, k) {
  const n = m.length, K = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i <= n; i++) { const s = k[i] || 0; if (i < n) K[i][i] += s; if (i > 0) K[i - 1][i - 1] += s; if (i > 0 && i < n) { K[i][i - 1] -= s; K[i - 1][i] -= s; } }
  const A = K.map((r, i) => r.map((v, j) => v / Math.sqrt(m[i] * m[j]))), { val, vec } = eigSym(A);
  return val.map((v, i) => { const x = vec[i].map((y, j) => y / Math.sqrt(m[j])), s = x.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)); return { w: Math.sqrt(Math.max(0, v)), x: x.map(y => y / s) }; });
}
