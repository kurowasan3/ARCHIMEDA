// 流体：理想流体のポテンシャル流れ（重ね合わせ）、粘性のある流れ（格子ボルツマン法 D2Q9）、円管の流れ。画面に依らない。
export const FILE_VERSION = '0.1.0';

// ---------- ポテンシャル流れ。要素：{ t:'U', U, a° } 一様流 | { t:'S', x, y, m } わき出し（負は吸い込み） | { t:'D', x, y, k } 二重わき出し（x の負の向き） | { t:'V', x, y, g } 渦（反時計回りが正）
export function potential(els) {
  const vel = (x, y) => {
    let u = 0, v = 0;
    for (const e of els) {
      if (e.t === 'U') { const a = (e.a || 0) * Math.PI / 180; u += e.U * Math.cos(a); v += e.U * Math.sin(a); continue; }
      const X = x - e.x, Y = y - e.y, r2 = X * X + Y * Y || 1e-12;
      if (e.t === 'S') { u += e.m * X / (2 * Math.PI * r2); v += e.m * Y / (2 * Math.PI * r2); }
      if (e.t === 'V') { u -= e.g * Y / (2 * Math.PI * r2); v += e.g * X / (2 * Math.PI * r2); }
      if (e.t === 'D') { u -= e.k * (X * X - Y * Y) / (2 * Math.PI * r2 * r2); v -= e.k * 2 * X * Y / (2 * Math.PI * r2 * r2); }
    }
    return [u, v];
  };
  const psi = (x, y) => { let s = 0; for (const e of els) { if (e.t === 'U') { const a = (e.a || 0) * Math.PI / 180; s += e.U * (y * Math.cos(a) - x * Math.sin(a)); continue; } const X = x - e.x, Y = y - e.y, r2 = X * X + Y * Y || 1e-12; if (e.t === 'S') s += e.m / (2 * Math.PI) * Math.atan2(Y, X); if (e.t === 'V') s -= e.g / (4 * Math.PI) * Math.log(r2); if (e.t === 'D') s -= e.k / (2 * Math.PI) * Y / r2; } return s; };
  return { vel, psi };
}
// 一様流 U の中の半径 R の円柱（循環 G）。G は反時計回りが正。揚力は L = −ρUG（時計回りに回すと上向き）
export const cylinder = (U, R, G = 0) => [{ t: 'U', U }, { t: 'D', x: 0, y: 0, k: 2 * Math.PI * U * R * R }, ...(G ? [{ t: 'V', x: 0, y: 0, g: G }] : [])];
// 円柱の表面の圧力係数を積分した力（単位長さ）。[抗力, 揚力]
export function surfaceForce(els, R, U, rho, n = 720) {
  const { vel } = potential(els); let D = 0, L = 0;
  for (let i = 0; i < n; i++) { const a = 2 * Math.PI * (i + 0.5) / n, c = Math.cos(a), s = Math.sin(a), [u, v] = vel(R * c, R * s), p = 0.5 * rho * (U * U - u * u - v * v), dl = 2 * Math.PI * R / n; D -= p * c * dl; L -= p * s * dl; }
  return [D, L];
}

// ---------- 格子ボルツマン法（D2Q9、2つの緩和時間 TRT）。左から流れ込み、右へ出る
const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1], CY = [0, 0, 1, 0, -1, 1, 1, -1, -1], WT = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36], OP = [0, 3, 4, 1, 2, 7, 8, 5, 6];
export class LBM {
  // U：代表の流速（格子単位。0.1 以下）、nu：動粘性係数（格子単位）、wall：上下が壁（true）か、滑る境界（false）、inlet：'flat' | 'parabola'（U は最大流速）| 'force'（左右は周期。体積力 g で流す）
  constructor({ nx, ny, U = 0.08, nu = 0.02, wall = false, inlet = 'flat', g = 0 }) {
    Object.assign(this, { nx, ny, U, nu, wall, inlet, g });
    const n = this.n = nx * ny;
    this.f = Array.from({ length: 9 }, () => new Float32Array(n)); this.h = Array.from({ length: 9 }, () => new Float32Array(n));
    this.solid = new Uint8Array(n); this.ux = new Float32Array(n); this.uy = new Float32Array(n); this.rho = new Float32Array(n).fill(1);
    this.t = 0; this.Fx = 0; this.Fy = 0; this.reset();
  }
  uin(y) { if (this.inlet === 'parabola') { const H = this.ny, s = (y + 0.5) / H; return 4 * this.U * s * (1 - s); } return this.inlet === 'force' ? 0 : this.U; }
  reset() {
    const { nx, ny } = this; this.t = 0; this.Fx = this.Fy = 0; this._l = null;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const c = y * nx + x, u = this.solid[c] ? 0 : this.uin(y), v = u && this.inlet === 'flat' ? 0.002 * u * Math.sin(x * 0.3) : 0; this.rho[c] = 1; this.ux[c] = u; this.uy[c] = v; for (let i = 0; i < 9; i++) this.f[i][c] = this.eq(i, 1, u, v); }
  }
  // 特別な行き先の一覧：升目 c・向き i の値を、升目 s・向き j から取る（b=1 は物体での跳ね返り）。形が変わったら作り直す
  links() {
    if (this._l) return this._l;
    const { nx, ny, solid } = this, per = this.inlet === 'force', L = [[], [], [], [], []];
    const put = (i, c, j, s, b) => { L[0].push(i); L[1].push(c); L[2].push(j); L[3].push(s); L[4].push(b); };
    for (let i = 1; i < 9; i++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const c = y * nx + x; if (solid[c]) continue;
      let X = x - CX[i]; const Y = y - CY[i], out = X < 0 || X >= nx;
      if (Y < 0 || Y >= ny) { if (this.wall) put(i, c, OP[i], c, 0); else put(i, c, [0, 0, 4, 0, 2, 8, 7, 6, 5][i], y * nx + Math.min(nx - 1, Math.max(0, X)), 0); continue; }
      if (out && !per) { put(i, c, i, c, 0); continue; }
      if (out) X = (X + nx) % nx;
      const s = Y * nx + X;
      if (solid[s]) put(i, c, OP[i], c, 1); else if (out) put(i, c, i, s, 0);
    }
    return (this._l = { li: Uint8Array.from(L[0]), lc: Int32Array.from(L[1]), lj: Uint8Array.from(L[2]), ls: Int32Array.from(L[3]), lb: Uint8Array.from(L[4]), m: L[0].length });
  }
  eq(i, r, u, v) { const cu = 3 * (CX[i] * u + CY[i] * v); return WT[i] * r * (1 + cu + 0.5 * cu * cu - 1.5 * (u * u + v * v)); }
  step(times = 1) {
    const { nx, ny, n, solid, ux, uy, rho } = this, per = this.inlet === 'force';
    const tp = 3 * this.nu + 0.5, wp = 1 / tp, lam = Math.min(0.25, 0.33 * (tp - 0.5)), wm = 1 / (lam / (tp - 0.5) + 0.5), g = this.g;   // 2つ目の緩和：粘性が小さいときは減衰を強めて、計算を安定させる
    for (let k = 0; k < times; k++) {
      const f = this.f, h = this.h;
      // 衝突
      for (let c = 0; c < n; c++) {
        if (solid[c]) { for (let i = 0; i < 9; i++) h[i][c] = f[i][c]; continue; }
        const f0 = f[0][c], f1 = f[1][c], f2 = f[2][c], f3 = f[3][c], f4 = f[4][c], f5 = f[5][c], f6 = f[6][c], f7 = f[7][c], f8 = f[8][c];
        const r = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8, u = (f1 - f3 + f5 - f6 - f7 + f8) / r + (per ? g / 2 : 0), v = (f2 - f4 + f5 + f6 - f7 - f8) / r;
        rho[c] = r; ux[c] = u; uy[c] = v;
        const q = 1 - 1.5 * (u * u + v * v);
        h[0][c] = f0 - wp * (f0 - 4 / 9 * r * q);
        const pair = (a, b, A, B, w, cu) => { const sp = 0.5 * (A + B), sm = 0.5 * (A - B), ep = w * r * (q + 4.5 * cu * cu), em = w * r * 3 * cu, P = wp * (sp - ep), M = wm * (sm - em); h[a][c] = A - P - M; h[b][c] = B - P + M; };
        pair(1, 3, f1, f3, 1 / 9, u); pair(2, 4, f2, f4, 1 / 9, v); pair(5, 7, f5, f7, 1 / 36, u + v); pair(8, 6, f8, f6, 1 / 36, u - v);
        if (per) { const G = 3 * r * g * (1 - wm / 2); h[1][c] += G / 9; h[3][c] -= G / 9; h[5][c] += G / 36; h[7][c] -= G / 36; h[8][c] += G / 36; h[6][c] -= G / 36; }
      }
      // 移動：まず全体をまとめてずらし、壁・物体・端に関わる行き先だけを作り直す（links）
      //   物体に当たって跳ね返った分の運動量の変化が、物体の受ける力
      for (let i = 0; i < 9; i++) { const o = CY[i] * nx + CX[i]; if (o >= 0) f[i].set(h[i].subarray(0, n - o), o); else f[i].set(h[i].subarray(-o), 0); }
      const { li, lc, ls, lj, lb, m } = this.links(); let Fx = 0, Fy = 0;
      for (let e = 0; e < m; e++) { const v = h[lj[e]][ls[e]]; f[li[e]][lc[e]] = v; if (lb[e]) { Fx -= 2 * CX[li[e]] * v; Fy -= 2 * CY[li[e]] * v; } }
      // 入口（速度を決める。非平衡分は隣から外挿）と出口（密度を 1 へゆるやかに戻す。音の波を跳ね返しにくくするため）
      if (!per) for (let y = 0; y < ny; y++) {
        const c = y * nx, d = c + 1, o = c + nx - 1, p = o - 1;
        if (!solid[c]) { const u = this.uin(y); let r = 0, a = 0, b = 0; for (let i = 0; i < 9; i++) { const q = f[i][d]; r += q; a += CX[i] * q; b += CY[i] * q; } a /= r; b /= r; for (let i = 0; i < 9; i++) f[i][c] = this.eq(i, r, u, 0) + f[i][d] - this.eq(i, r, a, b); }
        if (!solid[o]) { let r = 0, a = 0, b = 0; for (let i = 0; i < 9; i++) { const q = f[i][p]; r += q; a += CX[i] * q; b += CY[i] * q; } a /= r; b /= r; const ro = r + 0.3 * (1 - r); for (let i = 0; i < 9; i++) f[i][o] = this.eq(i, ro, a, b) + f[i][p] - this.eq(i, r, a, b); }
      }
      this.Fx = Fx; this.Fy = Fy; this.t++;
    }
    return Number.isFinite(this.rho[(ny >> 1) * nx + (nx >> 1)]);
  }
  // 縦の列 x を右へ横切る質量流量（定常なら、どの列でも同じ）
  flux(x) { const { nx, ny, f } = this; let s = 0; for (let y = 0; y < ny; y++) { const c = y * nx + x; if (!this.solid[c]) s += f[1][c] + f[5][c] + f[8][c] - f[3][c] - f[6][c] - f[7][c]; } return s; }
  vort(x, y) { const { nx, ny, ux, uy } = this; if (x < 1 || y < 1 || x > nx - 2 || y > ny - 2) return 0; const c = y * nx + x; return (uy[c + 1] - uy[c - 1] - ux[c + nx] + ux[c - nx]) / 2; }
}
// 揚力の記録 h = [[時間, CD, CL]…] から、渦の放出を調べる。amp：揚力係数の振れ、St：ストローハル数（放出が続いていなければ NaN）、fade：揺れが減っている途中
// 始めに与えた乱れが消えていくあいだの揺れ（Re がおよそ 47 より小さいとき）を、渦の放出と数えない。流れ始め（時間 45 D/U まで）は判定しない
export function shedding(h) {
  const m = h.reduce((s, f) => s + f[2], 0) / (h.length || 1), L = h.map(f => f[2] - m), big = (a) => a.reduce((s, x) => Math.max(s, Math.abs(x)), 0), k = L.length >> 1, amp = big(L), fade = big(L.slice(k)) < 0.85 * big(L.slice(0, k)), up = [];
  for (let i = 1; i < L.length; i++) if (L[i - 1] < 0 && L[i] >= 0 && (!up.length || h[i][0] - up.at(-1) > 2)) up.push(h[i][0]);
  return { amp, fade, St: up.length > 3 && amp > 0.05 && !fade && h.at(-1)[0] > 45 ? (up.length - 1) / (up.at(-1) - up[0]) : NaN };
}
export const SHAPES = {
  cylinder: { name: '円柱', f: (x, y) => x * x + y * y <= 0.25 },
  square: { name: '角柱', f: (x, y) => Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5 },
  plate: { name: '立てた板', f: (x, y) => Math.abs(x) <= 0.07 && Math.abs(y) <= 0.5 },
  foil: { name: '流線形（厚さ 1・長さ 4）', f: (x, y) => { const s = (x + 1.2) / 4; if (s < 0 || s > 1) return false; return Math.abs(y) <= 0.5 * (2.969 * Math.sqrt(s) - 1.26 * s - 3.516 * s * s + 2.843 * s ** 3 - 1.036 * s ** 4); } },
  none: { name: '物体なし', f: () => false },
};

// ---------- 円管の流れ。d 内径、L 長さ、Q 流量、nu 動粘性係数、rho 密度、eps 粗さ
export function friction(Re, rel = 0) {
  if (Re <= 0) return 0;
  if (Re < 2300) return 64 / Re;
  let x = -1.8 * Math.log10((rel / 3.7) ** 1.11 + 6.9 / Re);   // ハーランドの近似式から始めて、コールブルックの式を繰り返しで解く（x = 1/√f）
  for (let i = 0; i < 30; i++) x = -2 * Math.log10(rel / 3.7 + 2.51 * x / Re);
  return 1 / (x * x);
}
export function pipe({ d, L, Q, nu, rho, eps = 0, K = 0 }) {
  const A = Math.PI * d * d / 4, V = Q / A, Re = V * d / nu, f = friction(Re, eps / d), dp = (f * L / d + K) * rho * V * V / 2;
  return { A, V, Re, f, dp, head: dp / (rho * 9.81), P: dp * Q, regime: Re < 2300 ? '層流' : Re < 4000 ? '遷移域' : '乱流' };
}
export const FLUIDS = { water: { name: '水（20℃）', rho: 998, nu: 1.004e-6 }, air: { name: '空気（20℃・1気圧）', rho: 1.204, nu: 1.516e-5 }, oil: { name: '潤滑油（ISO VG46 相当・40℃）', rho: 860, nu: 46e-6 } };
