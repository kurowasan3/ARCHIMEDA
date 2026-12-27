// 数値計算の共通部品（画面に依らない。tests/lab_*.test.mjs で理論解と比べる）
export const FILE_VERSION = '0.1.0';

// 連立1次方程式（部分ピボットつきガウスの消去法）。A は n×n の配列の配列。A・b は書きかえる。特異なら null
export function solveDense(A, b) {
  const n = b.length;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    if (!(Math.abs(A[p][k]) > 1e-300)) return null;
    if (p !== k) { [A[p], A[k]] = [A[k], A[p]]; [b[p], b[k]] = [b[k], b[p]]; }
    for (let i = k + 1; i < n; i++) {
      const f = A[i][k] / A[k][k];
      if (f === 0) continue;
      for (let j = k; j < n; j++) A[i][j] -= f * A[k][j];
      b[i] -= f * b[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * b[j];
    b[i] = s / A[i][i];
  }
  return b;
}

// 行列の階数（完全ピボット。行の大きさで正規化してから判定）
export function rank(A, tol = 1e-7) {
  const M = A.map(r => { const s = Math.hypot(...r) || 1; return r.map(x => x / s); });
  const m = M.length, n = m ? M[0].length : 0;
  let r = 0;
  const cols = [...Array(n).keys()];
  for (; r < Math.min(m, n); r++) {
    let best = 0, bi = r, bj = r;
    for (let i = r; i < m; i++) for (let j = r; j < n; j++) { const v = Math.abs(M[i][cols[j]]); if (v > best) { best = v; bi = i; bj = j; } }
    if (best < tol) break;
    [M[r], M[bi]] = [M[bi], M[r]]; [cols[r], cols[bj]] = [cols[bj], cols[r]];
    for (let i = r + 1; i < m; i++) { const f = M[i][cols[r]] / M[r][cols[r]]; if (f) for (let j = r; j < n; j++) M[i][cols[j]] -= f * M[r][cols[j]]; }
  }
  return r;
}

// 対称正定値の帯行列（コレスキー分解）。bw は半帯幅（対角を除く）。a[i*(bw+1)+(i-j)] に下三角 (i,j) を入れる
export class BandSPD {
  constructor(n, bw) { this.n = n; this.bw = bw; this.w = bw + 1; this.a = new Float64Array(n * this.w); this.done = false; }
  add(i, j, v) { if (j > i) return; this.a[i * this.w + (i - j)] += v; }
  factor() {
    const { n, bw, w, a } = this;
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - bw);
      for (let j = i0; j <= i; j++) {
        const k0 = Math.max(i0, j - bw);
        let s = a[i * w + (i - j)];
        for (let k = k0, p = i * w + (i - k0), q = j * w + (j - k0); k < j; k++, p--, q--) s -= a[p] * a[q];
        if (i === j) { if (!(s > 0)) return false; a[i * w] = Math.sqrt(s); } else a[i * w + (i - j)] = s / a[j * w];
      }
    }
    this.done = true;
    return true;
  }
  solve(f) {
    const { n, bw, w, a } = this, x = Float64Array.from(f);
    for (let i = 0; i < n; i++) { let s = x[i]; for (let k = Math.max(0, i - bw); k < i; k++) s -= a[i * w + (i - k)] * x[k]; x[i] = s / a[i * w]; }
    for (let i = n - 1; i >= 0; i--) { x[i] /= a[i * w]; const v = x[i]; for (let k = Math.max(0, i - bw); k < i; k++) x[k] -= a[i * w + (i - k)] * v; }
    return x;
  }
}

// 対称行列の固有値・固有ベクトル（ヤコビ法）。小さい順。vec[k] が k 番目の固有ベクトル
export function eigSym(A0) {
  const n = A0.length, A = A0.map(r => r.slice()), V = A.map((_, i) => A.map((_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0, dg = 0;
    for (let i = 0; i < n; i++) { dg += A[i][i] ** 2; for (let j = i + 1; j < n; j++) off += A[i][j] ** 2; }
    if (off <= 1e-26 * (dg || 1)) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (A[p][q] === 0) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.hypot(th, 1)), c = 1 / Math.hypot(t, 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
  }
  const idx = [...Array(n).keys()].sort((i, j) => A[i][i] - A[j][j]);
  return { val: idx.map(i => A[i][i]), vec: idx.map(i => V.map(r => r[i])) };
}

// 決まった種の乱数（同じ条件なら同じ結果になるように）
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 制約つきの最小化（差分進化）。f(x) → { obj, viol }（viol は制約からのはみ出しの合計。0 なら満たす）
//   満たすものどうしは obj、片方だけ満たすならそちら、どちらも満たさなければ viol の小さい方を選ぶ
export function diffEvo(f, lo, hi, { pop = 36, gen = 140, seed = 1, fix = (x) => x } = {}) {
  const r = rng(seed), n = lo.length;
  const better = (a, b) => (a.viol <= 1e-12 && b.viol <= 1e-12 ? a.obj <= b.obj : a.viol <= b.viol);
  const mk = (x) => { const y = fix(x.map((v, i) => Math.min(hi[i], Math.max(lo[i], v)))); return { x: y, ...f(y) }; };
  let P = Array.from({ length: pop }, () => mk(lo.map((l, i) => l + (hi[i] - l) * r())));
  let evals = pop;
  for (let g = 0; g < gen; g++) {
    const best = P.reduce((a, b) => (better(a, b) ? a : b));
    if (P.every(p => p.viol <= 1e-12 && p.obj - best.obj <= 1e-10 * Math.abs(best.obj))) break;   // 全部の案が同じ値に集まったら終わり
    P = P.map((p) => {
      const a = P[Math.floor(r() * pop)], b = P[Math.floor(r() * pop)], base = r() < 0.4 ? best : P[Math.floor(r() * pop)], k = Math.floor(r() * n), F = 0.45 + 0.4 * r();
      const t = mk(p.x.map((v, i) => (i === k || r() < 0.85 ? base.x[i] + F * (a.x[i] - b.x[i]) : v)));
      evals++;
      return better(t, p) ? t : p;
    });
  }
  return { ...P.reduce((a, b) => (better(a, b) ? a : b)), evals };
}

// 表示用：有効数字 n 桁。大きすぎる・小さすぎる数は指数表記
export function sig(v, n = 3) {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-3) { const [m, e] = v.toExponential(n - 1).split('e'); return `${m}×10${[...String(+e)].map(c => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c])).join('')}`; }
  const d = Math.max(0, n - 1 - Math.floor(Math.log10(a)));
  return v.toLocaleString('ja-JP', { minimumFractionDigits: Math.min(d, 6), maximumFractionDigits: Math.min(d, 6) });
}
