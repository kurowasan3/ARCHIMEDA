// つなぎの強さ：はめあい（すき間・しめしろ）と圧入、すみ肉溶接。画面に依らない計算。長さ mm、力 N、応力 MPa、しめしろは直径で mm
export const FILE_VERSION = '0.1.0';
export const STEEL = { E: 206000, nu: 0.3, alpha: 11.7e-6 };

// すき間（正）としめしろ（負のすき間）の最大・最小。穴 [h1, h2]、軸 [s1, s2]：基準の寸法からのずれ
export function fitRange({ h1, h2, s1, s2 }) { const H = [Math.min(h1, h2), Math.max(h1, h2)], S = [Math.min(s1, s2), Math.max(s1, s2)], cmax = H[1] - S[0], cmin = H[0] - S[1]; return { H, S, cmax, cmin, kind: cmin >= 0 ? 'clear' : cmax <= 0 ? 'tight' : 'mid' }; }
// 圧入。軸（内径 di、0 なら中実）とハブ（外径 D）が同じ材料の、ラーメの式。delta：しめしろ（直径）
export function press({ d, di = 0, D, L, mu, delta, E = STEEL.E }) {
  const co = (D * D + d * d) / (D * D - d * d), ci = (d * d + di * di) / (d * d - di * di), p = Math.max(0, delta) * E / (d * (co + ci)), area = Math.PI * d * L;   // ポアソン比の項は、同じ材料なので打ち消し合う
  const hub = (r) => { const A = p * d * d / (D * D - d * d), q = (D / 2 / r) ** 2; return { r, sr: A * (1 - q), st: A * (1 + q) }; }, shaft = (r) => { const A = -p * d * d / (d * d - di * di), q = r > 0 ? (di / 2 / r) ** 2 : 0; return { r, sr: A * (1 - q), st: A * (1 + q) }; };
  const tr = (s) => Math.max(s.sr, s.st, 0) - Math.min(s.sr, s.st, 0);   // 最大せん断応力説（トレスカ）の相当応力。軸方向の応力は 0
  return { p, F: mu * p * area, T: mu * p * area * d / 2, hub, shaft, sh: hub(d / 2).st, eqHub: tr(hub(d / 2)), eqShaft: tr(shaft(di / 2)) };
}
// すみ肉溶接（左右2本）。s：脚の長さ、l：1本の有効長さ。lap：引張力に平行な2本、bkt：腕の長さ e の力を受ける縦の2本
export function weld({ k, s, l, F, e = 0 }) {
  const a = s / Math.SQRT2, A = 2 * a * l, Z = 2 * a * l * l / 6, tau = F / A, sig = k === 'bkt' ? F * e / Z : 0, max = Math.hypot(sig, tau);
  return { a, A, Z, tau, sig, max, vol: s * s * l, at: (y) => Math.hypot(sig * 2 * y / l, tau) };   // vol：2本の溶着金属の体積（断面 s²/2）
}
// 許容応力を満たす最小の長さ・脚の長さ
export function need(o, allow, key) { let a = 1e-6, b = 1; const f = (x) => weld({ ...o, [key]: x }).max > allow; while (f(b)) b *= 2; for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (f(m)) a = m; else b = m; } return b; }
