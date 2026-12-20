// 2次元の弾性問題の有限要素法（平面応力・平面ひずみ）と、密度法による形の最適化（SIMP）。画面に依らない。
//   要素：T3（三角形1次）・Q4（四角形1次）・Q4I（四角形1次＋非適合モード。曲げに強い）
//   mesh = { X: Float64Array [x0,y0,x1,y1,…], E: [[n1,n2,n3,n4]…]（反時計回り） }
import { BandSPD } from './num.js';
export const FILE_VERSION = '0.1.0';

export function Dmat(E, nu, strain = false) {
  if (strain) { const c = E / ((1 + nu) * (1 - 2 * nu)); return [[c * (1 - nu), c * nu, 0], [c * nu, c * (1 - nu), 0], [0, 0, c * (1 - 2 * nu) / 2]]; }
  const c = E / (1 - nu * nu); return [[c, c * nu, 0], [c * nu, c, 0], [0, 0, c * (1 - nu) / 2]];
}
const G = 1 / Math.sqrt(3), GP = [[-G, -G], [G, -G], [G, G], [-G, G]], CR = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

// 四角形要素の (xi, eta) での形状関数の微分（x・y）と面積比
function q4grad(P, xi, et) {
  const dx = CR.map(c => c[0] * (1 + c[1] * et) / 4), de = CR.map(c => c[1] * (1 + c[0] * xi) / 4);
  let a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < 4; i++) { a += dx[i] * P[2 * i]; b += dx[i] * P[2 * i + 1]; c += de[i] * P[2 * i]; d += de[i] * P[2 * i + 1]; }
  const J = a * d - b * c;
  return { J, gx: dx.map((v, i) => (d * v - b * de[i]) / J), gy: dx.map((v, i) => (a * de[i] - c * v) / J), inv: [d / J, -b / J, -c / J, a / J] };
}
const Brow = (gx, gy) => { const n = gx.length, B = [new Float64Array(2 * n), new Float64Array(2 * n), new Float64Array(2 * n)]; for (let i = 0; i < n; i++) { B[0][2 * i] = gx[i]; B[1][2 * i + 1] = gy[i]; B[2][2 * i] = gy[i]; B[2][2 * i + 1] = gx[i]; } return B; };
function addBDB(K, B, D, w, C = B) {
  for (let i = 0; i < B[0].length; i++) { const s = [0, 1, 2].map(r => (B[0][i] * D[0][r] + B[1][i] * D[1][r] + B[2][i] * D[2][r]) * w); for (let j = 0; j < C[0].length; j++) K[i][j] += s[0] * C[0][j] + s[1] * C[1][j] + s[2] * C[2][j]; }
}
const zeros = (m, n) => Array.from({ length: m }, () => new Float64Array(n));
// 非適合モード（1−ξ²、1−η²）の B。パッチテストを満たすよう、要素の中心の写像を使う
function incB(P, g, xi, et) {
  const c = q4grad(P, 0, 0), f = c.J / g.J, [a, b, d, e] = c.inv;   // [ξx, ηx; ξy, ηy] の並び：x 微分 = a·∂ξ + b·∂η、y 微分 = d·∂ξ + e·∂η
  return Brow([f * a * -2 * xi, f * b * -2 * et], [f * d * -2 * xi, f * e * -2 * et]);
}
// 要素の剛性行列。Q4I では、内部の自由度を消去するための行列 R（a = −R u）も返す
export function elemK(P, D, t, kind) {
  const K = zeros(8, 8);
  if (kind === 'Q4I') {
    const Kau = zeros(4, 8), Kaa = zeros(4, 4);
    for (const [xi, et] of GP) { const g = q4grad(P, xi, et), B = Brow(g.gx, g.gy), A = incB(P, g, xi, et); addBDB(K, B, D, g.J * t); addBDB(Kau, A, D, g.J * t, B); addBDB(Kaa, A, D, g.J * t, A); }
    // R = Kaa⁻¹ Kau（ガウス・ジョルダン）
    const M = Kaa.map((r, i) => [...r, ...Kau[i]]);
    for (let k = 0; k < 4; k++) { let p = k; for (let i = k; i < 4; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i; [M[k], M[p]] = [M[p], M[k]]; const d = M[k][k]; M[k] = M[k].map(v => v / d); for (let i = 0; i < 4; i++) if (i !== k) { const f = M[i][k]; M[i] = M[i].map((v, j) => v - f * M[k][j]); } }
    const R = M.map(r => r.slice(4));
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) for (let a = 0; a < 4; a++) K[i][j] -= Kau[a][i] * R[a][j];
    return { K, R };
  }
  for (const [xi, et] of GP) { const g = q4grad(P, xi, et); addBDB(K, Brow(g.gx, g.gy), D, g.J * t); }
  return { K };
}
function triB(P) {
  const [x1, y1, x2, y2, x3, y3] = P, A2 = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
  return { A: A2 / 2, B: Brow([(y2 - y3) / A2, (y3 - y1) / A2, (y1 - y2) / A2], [(x3 - x2) / A2, (x1 - x3) / A2, (x2 - x1) / A2]) };
}

// 解く。fix: Map(自由度 → 変位)、load: Map(自由度 → 力)。戻り値：u、節点の応力 sx・sy・txy・mises、ひずみエネルギー、反力
export function solveFEM({ mesh, E, nu, t = 1, strain = false, kind = 'Q4I', fix, load }) {
  const { X } = mesh, nn = X.length / 2, nd = 2 * nn, D = Dmat(E, nu, strain);
  const els = kind === 'T3' ? mesh.E.flatMap((e, i) => ((i + Math.floor(i / (mesh.alt || 1e9))) % 2 ? [[e[0], e[1], e[2]], [e[0], e[2], e[3]]] : [[e[0], e[1], e[3]], [e[1], e[2], e[3]]])) : mesh.E;
  let bw = 0; for (const e of els) { const lo = Math.min(...e), hi = Math.max(...e); bw = Math.max(bw, 2 * (hi - lo) + 1); }
  const used = new Uint8Array(nn), K = new BandSPD(nd, bw), cache = [];
  let last = null;   // 同じ形の要素が続くときは剛性行列を使い回す
  for (const e of els) {
    const P = e.flatMap(n => [X[2 * n], X[2 * n + 1]]), key = P.map((v, i) => (v - P[i % 2]).toPrecision(9)).join();
    let k;
    if (last && last.key === key) k = last.k;
    else if (kind === 'T3') { const { A, B } = triB(P); k = { K: zeros(6, 6), B }; addBDB(k.K, B, D, A * t); } else k = elemK(P, D, t, kind);
    last = { key, k }; cache.push({ P, k });
    e.forEach(n => { used[n] = 1; });
    const dof = e.flatMap(n => [2 * n, 2 * n + 1]);
    for (let i = 0; i < dof.length; i++) for (let j = 0; j < dof.length; j++) K.add(dof[i], dof[j], k.K[i][j]);
  }
  const f = new Float64Array(nd); for (const [d, v] of load) f[d] += v;
  let kmax = 0; for (let i = 0; i < nd; i++) kmax = Math.max(kmax, K.a[i * K.w]);
  const a0 = K.a.slice(), getK = (i, j) => (i < j ? getK(j, i) : i - j > bw ? 0 : a0[i * K.w + (i - j)]);
  for (let n = 0; n < nn; n++) if (!used[n]) { K.a[2 * n * K.w] = kmax; K.a[(2 * n + 1) * K.w] = kmax; }
  // 変位の決まった自由度：行と列を消して対角だけにする
  for (const [d, v] of fix) {
    for (let j = Math.max(0, d - bw); j <= Math.min(nd - 1, d + bw); j++) { if (j === d) continue; const idx = j < d ? d * K.w + (d - j) : j * K.w + (j - d); if (v && !fix.has(j)) f[j] -= K.a[idx] * v; K.a[idx] = 0; }
    K.a[d * K.w] = kmax;
  }
  for (const [d, v] of fix) f[d] = kmax * v;
  if (!K.factor()) return null;
  const u = K.solve(f);
  let um = 0; for (const x of u) um = Math.max(um, Math.abs(x));
  let size = 0; for (const x of X) size = Math.max(size, Math.abs(x));
  if (!Number.isFinite(um)) return null;
  // 反力
  const R = new Map();
  for (const d of fix.keys()) { let s = 0; for (let j = Math.max(0, d - bw); j <= Math.min(nd - 1, d + bw); j++) s += getK(d, j) * u[j]; R.set(d, s - (load.get(d) || 0)); }
  // 応力：積分点の値を節点へ外挿し、節点を囲む要素で平均する
  const S = [0, 1, 2].map(() => new Float64Array(nn)), cnt = new Float64Array(nn);
  let W = 0;
  els.forEach((e, ie) => {
    const { P, k } = cache[ie], ue = e.flatMap(n => [u[2 * n], u[2 * n + 1]]);
    for (let i = 0; i < ue.length; i++) for (let j = 0; j < ue.length; j++) W += 0.5 * ue[i] * k.K[i][j] * ue[j];
    const sg = (B, A, al) => { const ep = [0, 1, 2].map(r => { let s = 0; for (let i = 0; i < ue.length; i++) s += B[r][i] * ue[i]; if (A) for (let i = 0; i < 4; i++) s += A[r][i] * al[i]; return s; }); return D.map(r => r[0] * ep[0] + r[1] * ep[1] + r[2] * ep[2]); };
    if (kind === 'T3') { const s = sg(k.B); e.forEach(n => { cnt[n]++; for (let r = 0; r < 3; r++) S[r][n] += s[r]; }); return; }
    const al = k.R && k.R.map(r => { let s = 0; for (let i = 0; i < 8; i++) s -= r[i] * ue[i]; return s; });
    const gs = GP.map(([xi, et]) => { const g = q4grad(P, xi, et); return sg(Brow(g.gx, g.gy), al && incB(P, g, xi, et), al); });
    e.forEach((n, c) => { cnt[n]++; const a = CR[c][0] / G, b = CR[c][1] / G; for (let r = 0; r < 3; r++) { let s = 0; for (let q = 0; q < 4; q++) s += gs[q][r] * (1 + CR[q][0] * a) * (1 + CR[q][1] * b) / 4; S[r][n] += s; } });
  });
  const mises = new Float64Array(nn);
  for (let n = 0; n < nn; n++) if (cnt[n]) { for (let r = 0; r < 3; r++) S[r][n] /= cnt[n]; const [a, b, c] = [S[0][n], S[1][n], S[2][n]], z = strain ? nu * (a + b) : 0; mises[n] = Math.sqrt(0.5 * ((a - b) ** 2 + (b - z) ** 2 + (z - a) ** 2) + 3 * c * c); }
  return { u, sx: S[0], sy: S[1], txy: S[2], mises, R, W, um, used, ndof: nd - fix.size, nel: els.length };
}

// ---------- メッシュ
// 格子（升目 nx×ny、板の大きさ w×h）。on(i,j) が偽の升目は抜く。節点は短い辺の向きに番号を付ける（帯幅を小さくするため）
export function gridMesh(nx, ny, w, h, on = () => true) {
  const X = new Float64Array(2 * (nx + 1) * (ny + 1)), tall = ny > nx, id = (i, j) => (tall ? j * (nx + 1) + i : i * (ny + 1) + j), E = [], cell = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const n = id(i, j); X[2 * n] = w * i / nx; X[2 * n + 1] = h * j / ny; }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (on(i, j)) { E.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]); cell.push([i, j]); }
  return { X, E, cell, id, nx, ny, w, h, alt: tall ? nx : ny };
}
// 円孔（または楕円孔）のある板の 1/4。半幅 W、半分の長さ H、孔の半径 a（x 方向）・b（y 方向）。nr：孔から外へ、nt：孔のまわりの分割
export function holeMesh(W, H, a, b = a, nr = 18, nt = 24) {
  const X = new Float64Array(2 * (nr + 1) * (nt + 1)), E = [], id = (i, j) => j * (nr + 1) + i;
  const th0 = Math.atan2(H, W), half = Math.max(2, Math.round(nt * th0 / (Math.PI / 2)));
  for (let j = 0; j <= nt; j++) {
    const th = j <= half ? th0 * j / half : th0 + (Math.PI / 2 - th0) * (j - half) / (nt - half);
    const c = Math.cos(th), s = Math.sin(th), hx = a * c, hy = b * s, ox = j <= half ? W : H * c / Math.max(s, 1e-12), oy = j <= half ? W * Math.tan(th) : H;
    for (let i = 0; i <= nr; i++) { const f = (Math.exp(2.4 * i / nr) - 1) / (Math.exp(2.4) - 1), n = id(i, j); X[2 * n] = hx + (ox - hx) * f; X[2 * n + 1] = hy + (oy - hy) * f; }
  }
  for (let j = 0; j < nt; j++) for (let i = 0; i < nr; i++) E.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  return { X, E, id, nr, nt, half, alt: nr };
}
// 円孔のある帯板を x 方向に引っ張る（公称応力 s）。対称の 1/4 だけを解く
export function holePlate({ W, H, a, b = a, s, E, nu, t = 1, nr = 18, nt = 24, kind = 'Q4I' }) {
  const mesh = holeMesh(W, H, a, b, nr, nt), fix = new Map(), load = new Map(), { X, id, half } = mesh;
  for (let i = 0; i <= nr; i++) { fix.set(2 * id(i, 0) + 1, 0); fix.set(2 * id(i, nt), 0); }
  for (let j = 0; j < half; j++) { const p = id(nr, j), q = id(nr, j + 1), f = s * t * (X[2 * q + 1] - X[2 * p + 1]) / 2; for (const n of [p, q]) load.set(2 * n, (load.get(2 * n) || 0) + f); }
  const r = solveFEM({ mesh, E, nu, t, kind, fix, load });
  const top = id(0, nt);   // 孔の縁で最も応力の高い点（引張の向きに垂直な縁）
  return { mesh, r, fix, load, top, Kt: r.sx[top] / s, KtNet: r.sx[top] / (s * H / (H - b)) };
}

// ---------- 形の最適化（SIMP：剛性を最大に、材料の量を一定に）。1回ずつ進められるように generator にする
export function* topopt({ nx, ny, vol, fix, load, p = 3, rmin = 1.6, passive = null, iters = 60 }) {
  const mesh = gridMesh(nx, ny, nx, ny), D = Dmat(1, 0.3), { K: KE } = elemK([0, 0, 1, 0, 1, 1, 0, 1], D, 1, 'Q4'), ne = nx * ny;
  const el = (i, j) => i * ny + j, x = new Float64Array(ne).fill(vol), nd = mesh.X.length;
  const bw = 2 * ((ny > nx ? nx : ny) + 2) + 1, dofs = mesh.E.map(e => e.flatMap(n => [2 * n, 2 * n + 1]));
  const H = []; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const l = []; let s = 0; const R = Math.ceil(rmin); for (let k = Math.max(0, i - R); k <= Math.min(nx - 1, i + R); k++) for (let m = Math.max(0, j - R); m <= Math.min(ny - 1, j + R); m++) { const w = rmin - Math.hypot(i - k, j - m); if (w > 0) { l.push([el(k, m), w]); s += w; } } H.push({ l, s }); }
  if (passive) for (let e = 0; e < ne; e++) if (passive[e]) x[e] = passive[e] > 0 ? 1 : 1e-3;
  for (let it = 1; it <= iters; it++) {
    const K = new BandSPD(nd, bw), f = new Float64Array(nd);
    for (let e = 0; e < ne; e++) { const s = 1e-6 + x[e] ** p * (1 - 1e-6), d = dofs[e]; for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) K.add(d[i], d[j], s * KE[i][j]); }
    for (const [d, v] of load) f[d] += v;
    for (const d of fix) { for (let j = Math.max(0, d - bw); j <= Math.min(nd - 1, d + bw); j++) if (j !== d) K.a[j < d ? d * K.w + (d - j) : j * K.w + (j - d)] = 0; K.a[d * K.w] = 1; f[d] = 0; }
    if (!K.factor()) return;
    const u = K.solve(f), dc = new Float64Array(ne); let c = 0;
    for (let e = 0; e < ne; e++) { const d = dofs[e]; let s = 0; for (let i = 0; i < 8; i++) { let r = 0; for (let j = 0; j < 8; j++) r += KE[i][j] * u[d[j]]; s += u[d[i]] * r; } c += (1e-6 + x[e] ** p * (1 - 1e-6)) * s; dc[e] = -p * x[e] ** (p - 1) * s; }
    const df = H.map(({ l, s }, e) => l.reduce((a, [k, w]) => a + w * x[k] * dc[k], 0) / (s * Math.max(1e-3, x[e])));
    let lo = 0, hi = 1e9, xn = x;
    while ((hi - lo) / (hi + lo) > 1e-4) { const m = (lo + hi) / 2; xn = x.map((v, e) => (passive && passive[e] ? v : Math.max(0.001, v - 0.2, Math.min(1, v + 0.2, v * Math.sqrt(Math.max(0, -df[e] / m)))))); let s = 0; for (const v of xn) s += v; if (s > vol * ne) lo = m; else hi = m; if (hi < 1e-40) break; }
    let ch = 0; for (let e = 0; e < ne; e++) { ch = Math.max(ch, Math.abs(xn[e] - x[e])); x[e] = xn[e]; }
    yield { it, x, c, ch, nx, ny, el };
    if (ch < 0.01) return;
  }
}
