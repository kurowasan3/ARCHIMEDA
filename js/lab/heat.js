// 伝熱：板の2次元熱伝導（有限体積法・後退オイラー）、放熱フィン、熱交換器（ε-NTU 法と、流れに沿った積分）。画面に依らない。
export const FILE_VERSION = '0.1.0';

// 板 w×h [m] を nx×ny の升目に分ける。k・rc（密度×比熱）・q（発熱 W/m³）は升目ごと。fixT：温度を決めた升目（NaN は決めない）
// bc = { l, r, b, t }：{ type: 'T', T }（壁の温度） | { type: 'h', h, T }（対流） | { type: 'q', q }（入ってくる熱流束。0 は断熱）
export class Plate {
  constructor({ nx, ny, w, h, k, rc, q = 0, T0 = 20, bc }) {
    Object.assign(this, { nx, ny, w, h, dx: w / nx, dy: h / ny, bc });
    const n = nx * ny, arr = (v) => (typeof v === 'number' ? new Float64Array(n).fill(v) : Float64Array.from(v));
    this.n = n; this.k = arr(k); this.rc = arr(rc); this.q = arr(q); this.T = arr(T0); this.fixT = new Float64Array(n).fill(NaN); this.t = 0;
    this.assemble();
  }
  id(i, j) { return j * this.nx + i; }
  // 升目の間の熱コンダクタンス（奥行き 1 m あたり）。熱伝導率の違う升目の間は調和平均
  assemble() {
    const { nx, ny, dx, dy, k, n, bc } = this, hm = (a, b) => 2 * a * b / (a + b);
    const E = this.E = new Float64Array(n), N = this.Nn = new Float64Array(n), D = this.D = new Float64Array(n), B = this.Bv = new Float64Array(n);
    const wall = (b, c, kc, d, A) => {   // 壁との間：半分の升目の熱抵抗と、対流の熱抵抗を直列に
      if (b.type === 'q') { B[c] += b.q * A; return; }
      const U = b.type === 'T' ? kc / (d / 2) : 1 / (d / 2 / kc + 1 / b.h); D[c] += U * A; B[c] += U * A * b.T;
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (i < nx - 1) { E[c] = hm(k[c], k[c + 1]) * dy / dx; D[c] += E[c]; D[c + 1] += E[c]; } else wall(bc.r, c, k[c], dx, dy);
      if (j < ny - 1) { N[c] = hm(k[c], k[c + nx]) * dx / dy; D[c] += N[c]; D[c + nx] += N[c]; } else wall(bc.t, c, k[c], dy, dx);
      if (i === 0) wall(bc.l, c, k[c], dx, dy);
      if (j === 0) wall(bc.b, c, k[c], dy, dx);
    }
  }
  // 1刻み進める（dt = Infinity なら定常）。共役勾配法（対角の前処理つき）
  step(dt, tol = 1e-9) {
    const { n, nx, T, D, E, Nn, Bv, q, rc, dx, dy, fixT } = this, V = dx * dy, st = !Number.isFinite(dt);
    const fx = (c) => !Number.isNaN(fixT[c]), d = new Float64Array(n), b = new Float64Array(n);
    for (let c = 0; c < n; c++) { const m = st ? 0 : rc[c] * V / dt; d[c] = D[c] + m; b[c] = Bv[c] + q[c] * V + m * T[c]; if (fx(c)) { T[c] = fixT[c]; } }
    const mul = (x, y) => {
      for (let c = 0; c < n; c++) y[c] = d[c] * x[c];
      for (let c = 0; c < n; c++) { if (E[c]) { y[c] -= E[c] * x[c + 1]; y[c + 1] -= E[c] * x[c]; } if (Nn[c]) { y[c] -= Nn[c] * x[c + nx]; y[c + nx] -= Nn[c] * x[c]; } }
      for (let c = 0; c < n; c++) if (fx(c)) y[c] = 0;
    };
    const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), Ap = new Float64Array(n);
    mul(T, Ap);
    let rz = 0, b2 = 0;
    for (let c = 0; c < n; c++) { r[c] = fx(c) ? 0 : b[c] - Ap[c]; z[c] = r[c] / d[c]; p[c] = z[c]; rz += r[c] * z[c]; b2 += b[c] * b[c] / d[c]; }
    let it = 0;
    for (; it < 4 * (n + 20) && rz > tol * tol * (b2 || 1); it++) {
      mul(p, Ap); let pa = 0; for (let c = 0; c < n; c++) pa += p[c] * Ap[c];
      if (!(pa > 0)) break;
      const a = rz / pa; let nz = 0;
      for (let c = 0; c < n; c++) { T[c] += a * p[c]; r[c] -= a * Ap[c]; z[c] = r[c] / d[c]; nz += r[c] * z[c]; }
      const be = nz / rz; rz = nz; for (let c = 0; c < n; c++) p[c] = z[c] + be * p[c];
    }
    if (!st) this.t += dt;
    return it;
  }
  // 各辺から板に入る熱 [W/m]
  wallHeat() {
    const { nx, ny, dx, dy, k, T, bc } = this, o = { l: 0, r: 0, b: 0, t: 0 };
    const f = (b, c, d, A) => (b.type === 'q' ? b.q * A : (b.T - T[c]) * A * (b.type === 'T' ? k[c] / (d / 2) : 1 / (d / 2 / k[c] + 1 / b.h)));
    for (let j = 0; j < ny; j++) { o.l += f(bc.l, j * nx, dx, dy); o.r += f(bc.r, j * nx + nx - 1, dx, dy); }
    for (let i = 0; i < nx; i++) { o.b += f(bc.b, i, dy, dx); o.t += f(bc.t, (ny - 1) * nx + i, dy, dx); }
    return o;
  }
  // 升目の中の熱流束 [W/m²]：左右（上下）の面を通る熱の平均。材料の境目でも、熱の収支と同じ熱コンダクタンスを使う
  flux(i, j) {
    const { nx, ny, dx, dy, k, T, E, Nn, bc } = this, c = this.id(i, j);
    const wall = (b, d) => (b.type === 'q' ? b.q : (b.T - T[c]) * (b.type === 'T' ? k[c] / (d / 2) : 1 / (d / 2 / k[c] + 1 / b.h)));   // 壁から入る向きが正
    const l = i > 0 ? E[c - 1] * (T[c - 1] - T[c]) / dy : wall(bc.l, dx), r = i < nx - 1 ? E[c] * (T[c] - T[c + 1]) / dy : -wall(bc.r, dx);
    const b = j > 0 ? Nn[c - nx] * (T[c - nx] - T[c]) / dx : wall(bc.b, dy), t = j < ny - 1 ? Nn[c] * (T[c] - T[c + nx]) / dx : -wall(bc.t, dy);
    return [(l + r) / 2, (b + t) / 2];
  }
}

// 熱が板の厚さ L に行きわたるまでの目安の時間
export const diffusionTime = (L, k, rc) => L * L * rc / k;

// ---------- 放熱フィン（一様な断面。先端は断熱）。P 周長、A 断面積、L 長さ
export function fin({ k, h, P, A, L, Tb, Ta }) {
  const m = Math.sqrt(h * P / (k * A)), th = Math.tanh(m * L), q = Math.sqrt(h * P * k * A) * (Tb - Ta) * th;
  return { m, mL: m * L, q, eta: th / (m * L), eps: q / (h * A * (Tb - Ta)), T: x => Ta + (Tb - Ta) * Math.cosh(m * (L - x)) / Math.cosh(m * L) };
}

// ---------- 熱交換器。Ch・Cc：高温側・低温側の熱容量流量 [W/K]、UA [W/K]、入口温度 Thi・Tci
export function hx({ type = 'counter', Ch, Cc, UA, Thi, Tci }) {
  const Cmin = Math.min(Ch, Cc), Cmax = Math.max(Ch, Cc), Cr = Cmin / Cmax, NTU = UA / Cmin;
  const eps = type === 'parallel' ? (1 - Math.exp(-NTU * (1 + Cr))) / (1 + Cr) : Math.abs(1 - Cr) < 1e-9 ? NTU / (1 + NTU) : (1 - Math.exp(-NTU * (1 - Cr))) / (1 - Cr * Math.exp(-NTU * (1 - Cr)));
  const Q = eps * Cmin * (Thi - Tci), Tho = Thi - Q / Ch, Tco = Tci + Q / Cc;
  const d1 = type === 'parallel' ? Thi - Tci : Thi - Tco, d2 = type === 'parallel' ? Tho - Tco : Tho - Tci;
  const lmtd = Math.abs(d1 - d2) < 1e-9 * Math.abs(d1) ? d1 : (d1 - d2) / Math.log(d1 / d2);
  // 長さ方向の温度（x = 0〜1。高温側は左から右へ流れる）。RK4 で積分する
  const N = 60, prof = [[0, Thi, type === 'parallel' ? Tci : Tco]];
  let a = Thi, b = prof[0][2];
  const s = type === 'parallel' ? 1 : -1, f = (p, q) => [-UA / Ch * (p - q), s * UA / Cc * (p - q)];
  for (let i = 1; i <= N; i++) {
    const H = 1 / N, k1 = f(a, b), k2 = f(a + H / 2 * k1[0], b + H / 2 * k1[1]), k3 = f(a + H / 2 * k2[0], b + H / 2 * k2[1]), k4 = f(a + H * k3[0], b + H * k3[1]);
    a += H / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]); b += H / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]); prof.push([i / N, a, b]);
  }
  return { Cmin, Cr, NTU, eps, Q, Tho, Tco, lmtd, prof, cross: Tco > Tho };
}
