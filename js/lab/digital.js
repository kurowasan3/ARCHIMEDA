// 標本化（折り返し・周波数の刻み）と、計算機による制御（1周期のあいだ出力を保つ・計算の遅れ）。画面に依らない計算
export const FILE_VERSION = '0.1.0';
const TAU = 2 * Math.PI;

// ---------- 標本化。振動数 f を毎秒 fs 回測ったときの見かけ。s は符号つき（標本の点を通る、いちばん遅い正弦波）
export function alias(f, fs) { const s = f - fs * Math.round(f / fs); return { f: Math.abs(s), s, folded: f >= fs / 2 }; }
export const PHASE = 0.3;
// 振幅 1 の正弦波の和を N 回測り、周波数 lo〜hi の成分の振幅を、測った値だけから求める（離散フーリエ変換の定義どおり）
export function spectrum(fr, fs, T, lo = 0, hi = fs / 2) {
  const N = Math.max(4, Math.round(fs * T)), df = fs / N, x = new Float64Array(N), out = [];
  for (let i = 0; i < N; i++) for (const f of fr) x[i] += Math.sin(TAU * f * i / fs + PHASE);
  for (let k = Math.max(0, Math.ceil(lo / df - 1e-9)); k <= Math.min(N / 2, hi / df + 1e-9); k++) {
    const c = Math.cos(TAU * k / N), s = Math.sin(TAU * k / N); let a = 1, b = 0, re = 0, im = 0;
    for (let i = 0; i < N; i++) { re += x[i] * a; im -= x[i] * b; const t = a * c - b * s; b = a * s + b * c; a = t; }
    out.push([k * df, (k === 0 || k === N / 2 ? 1 : 2) * Math.hypot(re, im) / N]);
  }
  return { N, df, pts: out };
}

// ---------- 計算機制御。対象 p1：1/(τs＋1)、p2：1/(s(τs＋1))。u = K(目標 − 測った値) を周期 T のあいだ保つ。d：計算の遅れ（周期の数 0 か 1）
// 保持つきの対象の、測る時刻だけの式 G(z) = num / den（高い次数から）
export function plant({ c, tau, T }) { const a = Math.exp(-T / tau), b = -Math.expm1(-T / tau); return c === 'p1' ? { a, num: [b], den: [1, -a] } : { a, num: [T - tau * b, tau * b - a * T], den: [1, -(1 + a), a] }; }
// 閉ループの特性方程式 den·z^d ＋ K·num = 0 の係数
export function charPoly(o) { const { num, den } = plant(o), p = [...den, ...Array(o.d).fill(0)]; num.forEach((q, i) => { p[p.length - num.length + i] += o.K * q; }); return p; }
// すべての根の大きさが 1 未満か（シュール・コーンの方法。根は求めない）
export function schur(p) { let a = p.slice(); while (a.length > 1) { const n = a.length - 1, k = a[n] / a[0]; if (!(Math.abs(k) < 1)) return false; a = a.slice(0, n).map((x, i) => x - k * a[n - i]); } return true; }
// 根（デュラン・ケルナー法）。[実部, 虚部]
export function roots(p) {
  const n = p.length - 1, c = p.map(x => x / p[0]), R = 1 + Math.max(...c.slice(1).map(Math.abs)); let z = Array.from({ length: n }, (_, i) => [R * 0.5 * Math.cos(TAU * i / n + 0.4), R * 0.5 * Math.sin(TAU * i / n + 0.4)]);
  const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], div = (a, b) => { const m = b[0] ** 2 + b[1] ** 2 || 1e-300; return [(a[0] * b[0] + a[1] * b[1]) / m, (a[1] * b[0] - a[0] * b[1]) / m]; };
  for (let k = 0; k < 500; k++) { let e = 0; z.forEach((x, i) => { let f = [1, 0], g = [1, 0]; for (let j = 1; j <= n; j++) { f = mul(f, x); f[0] += c[j]; } z.forEach((y, j) => { if (j !== i) g = mul(g, [x[0] - y[0], x[1] - y[1]]); }); const s = div(f, g); z[i] = [x[0] - s[0], x[1] - s[1]]; e = Math.max(e, Math.hypot(...s)); }); if (e < 1e-14 * R) break; }
  return z;
}
// 安定でいられるゲインの上限（小さいほうから調べて、初めて不安定になる所）
export function gainLimit(o) { const f = (K) => schur(charPoly({ ...o, K })); let a = 1e-3, b = a; if (!f(a)) return 0; while (f(b)) { a = b; b *= 1.08; if (b > 1e6) return Infinity; } for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (f(m)) a = m; else b = m; } return a; }
// 位相余裕 [°]。連続の制御（w・pm）と、保持と遅れを厳密に扱った計算機制御（wd・pmd）。交差角振動数が無ければ null
export function margin(o) {
  const { c, tau, T, K, d } = o, mag = (w) => K / Math.hypot(1, w * tau) / (c === 'p1' ? 1 : w), ph = (w) => -Math.atan(w * tau) - (c === 'p1' ? 0 : Math.PI / 2), P = plant(o);
  const L = (w) => { const ev = (q) => q.reduce(([x, y], v) => { const C = Math.cos(w * T), S = Math.sin(w * T); return [x * C - y * S + v, x * S + y * C]; }, [0, 0]), n = ev(P.num), m = ev(P.den); return [K * Math.hypot(...n) / Math.hypot(...m), Math.atan2(n[1], n[0]) - Math.atan2(m[1], m[0]) - d * w * T]; };
  const cross = (f, hi) => { let a = 1e-6 / tau, b = hi; if (!(f(a) > 1) || !(f(b) < 1)) return null; for (let i = 0; i < 100; i++) { const m = Math.sqrt(a * b); if (f(m) > 1) a = m; else b = m; } return a; };
  const w = cross(mag, 1e6 / tau), wd = cross(x => L(x)[0], Math.PI / T), deg = 180 / Math.PI; let pmd = null;
  if (wd != null) { const guess = ph(wd) - wd * T * (0.5 + d), q = L(wd)[1]; pmd = 180 + deg * (q - TAU * Math.round((q - guess) / TAU)); }
  return { w, pm: w == null ? null : 180 + deg * ph(w), est: w == null ? null : 180 + deg * (ph(w) - w * T * (0.5 + d)), wd, pmd };
}
// 目標を 0 から 1 に変えたときの応答。1周期の中も、u が一定のときの厳密な解で進める
export function respond(o, tEnd) {
  const { c, tau, T, K, d } = o, N = Math.max(1, Math.min(40000, Math.ceil(tEnd / T))), sub = Math.max(1, Math.min(20, Math.floor(3000 / N))), skip = Math.ceil(N / 3000), h = T / sub, a = Math.exp(-h / tau), b = -Math.expm1(-h / tau), y = [[0, 0]], u = []; let Y = 0, V = 0, prev = 0;
  for (let k = 0; k < N; k++) {
    const now = K * (1 - Y), U = d ? prev : now; prev = now; if (k % skip === 0) u.push([k * T, U], [(k + skip) * T, U]);
    for (let i = 1; i <= sub; i++) { if (c === 'p1') Y = a * Y + b * U; else { Y += tau * b * V + (h - tau * b) * U; V = a * V + b * U; } if (k % skip === 0) y.push([k * T + i * h, Y]); }
    if (!(Math.abs(Y) < 1e9)) break;
  }
  return { y, u };
}
// 測る間隔も遅れも無い、連続の制御の応答（厳密な解）
export function smooth({ c, tau, K }, t) {
  if (c === 'p1') return K / (1 + K) * -Math.expm1(-(1 + K) * t / tau);
  const al = 1 / (2 * tau), D = al * al - K / tau, s = Math.sqrt(Math.abs(D)); if (s < 1e-9 * al) return 1 - Math.exp(-al * t) * (1 + al * t);
  return D < 0 ? 1 - Math.exp(-al * t) * (Math.cos(s * t) + al / s * Math.sin(s * t)) : 1 - 0.5 * ((1 + al / s) * Math.exp((s - al) * t) + (1 - al / s) * Math.exp((-s - al) * t));
}
export function settle({ c, tau, K }) { if (c === 'p1') return tau / (1 + K); const al = 1 / (2 * tau), D = al * al - K / tau; return 1 / (al - (D > 0 ? Math.sqrt(D) : 0)); }
