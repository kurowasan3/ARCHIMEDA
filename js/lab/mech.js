// 剛体・機構の運動（平面の多体系）。拘束つきの運動方程式  M a = F + Jᵀλ,  J a = γ  を RK4 で進め、
// 1刻みごとに位置と速度を拘束に合わせ直す（拘束からのずれがたまらないように）。画面に依らない。
//
// model = {
//   g: 重力加速度,
//   nodes:  [{ id, x, y, fix: 地面に固定, slide: 角度[°]（その向きの直線の上だけを動く）, load: [Fx, Fy] }],
//   bodies: [{ id, type: 'link' | 'disc' | 'mass', nodes: [節点ID…], m, r, w0: 初めの角速度, lock: 回転を止める, roll: 角度[°]（その傾きの面を滑らずに転がる）}],
//   springs: [{ a, b, k, c, L0 }], gears: [{ a, b, inner }]（a・b は disc の ID。inner は b が内歯車）,
//   motor: { body, w }（一定の角速度）または { body, T }（一定のトルク）, cr: 回転の粘性抵抗 }
// link は一様な細い棒（節点3つなら一様な三角形の板）、disc は一様な円板で、nodes[0] が中心。
import { solveDense, rank } from './num.js';
export const FILE_VERSION = '0.1.0';
const RAD = Math.PI / 180;

export class Mech {
  constructor(model) {
    this.model = model;
    this.g = model.g ?? 9.81;
    const N = this.N = new Map(model.nodes.map(n => [n.id, { ...n, at: [] }]));
    this.B = model.bodies.map((b, i) => {
      const P = b.nodes.map(id => N.get(id));
      let cx, cy, I;
      const m = b.m > 0 ? b.m : 1e-3;
      if (b.type === 'link') {
        cx = P.reduce((s, p) => s + p.x, 0) / P.length; cy = P.reduce((s, p) => s + p.y, 0) / P.length;
        const d2 = (p, q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
        I = P.length === 2 ? m * d2(P[0], P[1]) / 12 : m * (d2(P[0], P[1]) + d2(P[1], P[2]) + d2(P[2], P[0])) / 36;
      } else { cx = P[0].x; cy = P[0].y; I = b.type === 'disc' ? m * b.r * b.r / 2 : m * 1e-4; }
      P.forEach((p, k) => p.at.push({ b: i, lx: p.x - cx, ly: p.y - cy, k }));
      return { ...b, m, I, x0: cx, y0: cy, i };
    });
    this.byId = new Map(this.B.map(b => [b.id, b]));
    this.nq = 3 * this.B.length;
    this.q = new Float64Array(this.nq); this.v = new Float64Array(this.nq); this.t = 0;
    this.W = new Float64Array(this.nq);   // 質量行列の逆（対角）
    this.B.forEach((b, i) => { this.q[3 * i] = b.x0; this.q[3 * i + 1] = b.y0; this.W[3 * i] = this.W[3 * i + 1] = 1 / b.m; this.W[3 * i + 2] = 1 / b.I; });
    this.build();
    this.dof = this.nq - (this.free.length ? rank(this.free.map(c => this.row(c, this.q))) : 0);
    this.q0 = this.q.slice();
    this.B.forEach((b, i) => { if (b.w0) this.v[3 * i + 2] = b.w0; });
    // 初めの角速度を与えた棒は、固定した節点のまわりに回る速度にする
    this.B.forEach((b, i) => { if (!b.w0) return; const p = b.nodes.map(id => N.get(id)).find(n => n.fix); if (p) { this.v[3 * i] = -b.w0 * (b.y0 - p.y); this.v[3 * i + 1] = b.w0 * (b.x0 - p.x); } });
    this.projectV(this.q, this.v, 0);
    this.v0 = this.v.slice();
    this.lam = []; this.err = 0; this.bad = false;
    this.accel(this.q, this.v, 0, true);
  }
  // 拘束の一覧。各拘束は C(q,t)、行 J、速度の右辺 rhs（J v = rhs）
  build() {
    const C = [], N = this.N;
    for (const n of N.values()) {
      const at = n.at;
      if (!at.length) continue;
      if (n.fix) for (const a of at) { C.push({ k: 'fx', a, n }, { k: 'fy', a, n }); }
      else {
        for (let i = 1; i < at.length; i++) C.push({ k: 'jx', a: at[0], b: at[i], n }, { k: 'jy', a: at[0], b: at[i], n });
        if (n.slide != null) C.push({ k: 'sl', a: at[0], n, nx: -Math.sin(n.slide * RAD), ny: Math.cos(n.slide * RAD) });
      }
    }
    for (const b of this.B) {
      if (b.type === 'mass' || b.lock) C.push({ k: 'lock', i: b.i });
      if (b.roll != null) { const t = b.roll * RAD; C.push({ k: 'rn', i: b.i, nx: -Math.sin(t), ny: Math.cos(t) }, { k: 'rt', i: b.i, tx: Math.cos(t), ty: Math.sin(t), r: b.r }); }
    }
    for (const g of this.model.gears || []) {
      const a = this.byId.get(g.a), b = this.byId.get(g.b);
      if (a && b) C.push({ k: 'gear', a: a.i, b: b.i, ra: a.r, rb: g.inner ? -b.r : b.r, p0: Math.atan2(b.y0 - a.y0, b.x0 - a.x0), g });
    }
    this.free = C.slice();   // 原動（モータ）を除いた拘束：自由度の計算に使う
    const mo = this.model.motor, mb = mo && this.byId.get(mo.body);
    if (mb && mo.w != null) C.push({ k: 'motor', i: mb.i, w: mo.w });
    this.C = C;
  }
  pt(a, q) { const i = 3 * a.b, c = Math.cos(q[i + 2]), s = Math.sin(q[i + 2]); return [q[i] + c * a.lx - s * a.ly, q[i + 1] + s * a.lx + c * a.ly]; }
  val(c, q, t) {
    switch (c.k) {
      case 'fx': return this.pt(c.a, q)[0] - c.n.x;
      case 'fy': return this.pt(c.a, q)[1] - c.n.y;
      case 'jx': return this.pt(c.a, q)[0] - this.pt(c.b, q)[0];
      case 'jy': return this.pt(c.a, q)[1] - this.pt(c.b, q)[1];
      case 'sl': { const p = this.pt(c.a, q); return (p[0] - c.n.x) * c.nx + (p[1] - c.n.y) * c.ny; }
      case 'lock': return q[3 * c.i + 2];
      case 'rn': { const b = this.B[c.i]; return (q[3 * c.i] - b.x0) * c.nx + (q[3 * c.i + 1] - b.y0) * c.ny; }
      case 'rt': { const b = this.B[c.i]; return (q[3 * c.i] - b.x0) * c.tx + (q[3 * c.i + 1] - b.y0) * c.ty + c.r * q[3 * c.i + 2]; }
      case 'gear': {
        let p = Math.atan2(q[3 * c.b + 1] - q[3 * c.a + 1], q[3 * c.b] - q[3 * c.a]) - c.p0;
        const ref = c.last || 0; p += 2 * Math.PI * Math.round((ref - p) / (2 * Math.PI));   // 一周しても角度が飛ばないように
        return c.ra * (q[3 * c.a + 2] - p) + c.rb * (q[3 * c.b + 2] - p);
      }
      case 'motor': return q[3 * c.i + 2] - c.w * t;
    }
    return 0;
  }
  row(c, q) {
    const J = new Array(this.nq).fill(0);
    const px = (a, f) => { const i = 3 * a.b, co = Math.cos(q[i + 2]), s = Math.sin(q[i + 2]); J[i] += f; J[i + 2] += f * (-s * a.lx - co * a.ly); };
    const py = (a, f) => { const i = 3 * a.b, co = Math.cos(q[i + 2]), s = Math.sin(q[i + 2]); J[i + 1] += f; J[i + 2] += f * (co * a.lx - s * a.ly); };
    switch (c.k) {
      case 'fx': px(c.a, 1); break;
      case 'fy': py(c.a, 1); break;
      case 'jx': px(c.a, 1); px(c.b, -1); break;
      case 'jy': py(c.a, 1); py(c.b, -1); break;
      case 'sl': px(c.a, c.nx); py(c.a, c.ny); break;
      case 'lock': case 'motor': J[3 * c.i + 2] = 1; break;
      case 'rn': J[3 * c.i] = c.nx; J[3 * c.i + 1] = c.ny; break;
      case 'rt': J[3 * c.i] = c.tx; J[3 * c.i + 1] = c.ty; J[3 * c.i + 2] = c.r; break;
      case 'gear': {
        const dx = q[3 * c.b] - q[3 * c.a], dy = q[3 * c.b + 1] - q[3 * c.a + 1], d2 = dx * dx + dy * dy || 1e-12, s = -(c.ra + c.rb);
        J[3 * c.a + 2] = c.ra; J[3 * c.b + 2] = c.rb;
        J[3 * c.b] += s * (-dy / d2); J[3 * c.b + 1] += s * (dx / d2); J[3 * c.a] -= s * (-dy / d2); J[3 * c.a + 1] -= s * (dx / d2);
        break;
      }
    }
    return J;
  }
  // J W Jᵀ x = r を解く（重なった拘束があっても解けるよう、対角にごく小さい値を足す）
  solveC(J, r) {
    const m = J.length, A = Array.from({ length: m }, () => new Array(m).fill(0)), W = this.W;
    let tr = 0;
    for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) { let s = 0; for (let k = 0; k < this.nq; k++) s += J[i][k] * W[k] * J[j][k]; A[i][j] = A[j][i] = s; }
    for (let i = 0; i < m; i++) { tr = Math.max(tr, A[i][i]); }
    for (let i = 0; i < m; i++) A[i][i] += 1e-11 * tr + 1e-13 * A[i][i];
    return solveDense(A, r) || new Array(m).fill(0);
  }
  forces(q, v) {
    const F = new Float64Array(this.nq), cr = this.model.cr || 0;
    this.B.forEach((b, i) => { F[3 * i + 1] -= b.m * this.g; if (b.type !== 'mass') F[3 * i + 2] -= cr * v[3 * i + 2]; });
    const add = (n, fx, fy) => { const a = n.at[0]; if (!a || n.fix) return; const p = this.pt(a, q), i = 3 * a.b; F[i] += fx; F[i + 1] += fy; F[i + 2] += (p[0] - q[i]) * fy - (p[1] - q[i + 1]) * fx; };
    for (const s of this.model.springs || []) { const [fx, fy] = this.springForce(s, q, v); add(this.N.get(s.a), fx, fy); add(this.N.get(s.b), -fx, -fy); }
    for (const n of this.N.values()) if (n.load) add(n, n.load[0], n.load[1]);
    const mo = this.model.motor, mb = mo && this.byId.get(mo.body);
    if (mb && mo.T != null) F[3 * mb.i + 2] += mo.T;
    return F;
  }
  // ばね・減衰器が節点 s.a を引く力（s.b には逆向き）
  springForce(s, q = this.q, v = this.v) {
    const [ax, ay, au, aw] = this.nodeState(this.N.get(s.a), q, v), [bx, by, bu, bw] = this.nodeState(this.N.get(s.b), q, v);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9, ex = dx / L, ey = dy / L;
    const f = (s.k || 0) * (L - s.L0) + (s.c || 0) * ((bu - au) * ex + (bw - aw) * ey);
    return [f * ex, f * ey];
  }
  nodeState(n, q = this.q, v = this.v) {
    const a = n.at[0];
    if (!a || n.fix) return [n.x, n.y, 0, 0];
    const p = this.pt(a, q), i = 3 * a.b, w = v[i + 2];
    return [p[0], p[1], v[i] - w * (p[1] - q[i + 1]), v[i + 1] + w * (p[0] - q[i])];
  }
  accel(q, v, t, keep = false) {
    const F = this.forces(q, v), C = this.C, m = C.length, W = this.W, a = new Float64Array(this.nq);
    if (!m) { for (let k = 0; k < this.nq; k++) a[k] = F[k] * W[k]; return a; }
    const J = C.map(c => this.row(c, q));
    // 右辺 γ = −(dJ/dt) v：J を速度の向きに少しずらした中央差分で求める
    let vm = 0; for (const x of v) vm = Math.max(vm, Math.abs(x));
    const h = 1e-5 / Math.max(1, vm), qp = q.map((x, k) => x + h * v[k]), qm = q.map((x, k) => x - h * v[k]);
    const r = C.map((c, i) => { const A = this.row(c, qp), B = this.row(c, qm); let d = 0, s = 0; for (let k = 0; k < this.nq; k++) { d += (A[k] - B[k]) / (2 * h) * v[k]; s += J[i][k] * W[k] * F[k]; } return -d - s; });
    const lam = this.solveC(J, r);
    for (let k = 0; k < this.nq; k++) { let s = F[k]; for (let i = 0; i < m; i++) s += J[i][k] * lam[i]; a[k] = s * W[k]; }
    if (keep) { this.lam = lam; this.a = a; }
    return a;
  }
  projectV(q, v, t) {
    const C = this.C; if (!C.length) return;
    const J = C.map(c => this.row(c, q));
    const x = this.solveC(J, C.map((c, i) => { let s = c.k === 'motor' ? c.w : 0; for (let k = 0; k < this.nq; k++) s -= J[i][k] * v[k]; return s; }));
    for (let k = 0; k < this.nq; k++) { let s = 0; for (let i = 0; i < C.length; i++) s += J[i][k] * x[i]; v[k] += this.W[k] * s; }
  }
  step(dt) {
    const n = this.nq, q = this.q, v = this.v, t = this.t;
    const add = (a, b, h) => a.map((x, k) => x + h * b[k]);
    const a1 = this.accel(q, v, t), v2 = add(v, a1, dt / 2), q2 = add(q, v, dt / 2);
    const a2 = this.accel(q2, v2, t + dt / 2), v3 = add(v, a2, dt / 2), q3 = add(q, v2, dt / 2);
    const a3 = this.accel(q3, v3, t + dt / 2), v4 = add(v, a3, dt), q4 = add(q, v3, dt);
    const a4 = this.accel(q4, v4, t + dt);
    for (let k = 0; k < n; k++) { q[k] += dt / 6 * (v[k] + 2 * v2[k] + 2 * v3[k] + v4[k]); v[k] += dt / 6 * (a1[k] + 2 * a2[k] + 2 * a3[k] + a4[k]); }
    this.t += dt;
    let err = 0;
    for (let it = 0; it < 3 && this.C.length; it++) {
      const c = this.C.map(x => this.val(x, q, this.t)); err = Math.max(...c.map(Math.abs));
      if (err < 1e-11) break;
      const J = this.C.map(x => this.row(x, q)), x = this.solveC(J, c.map(y => -y));
      for (let k = 0; k < n; k++) { let s = 0; for (let i = 0; i < J.length; i++) s += J[i][k] * x[i]; q[k] += this.W[k] * s; }
    }
    if (this.C.length) err = Math.max(...this.C.map(x => Math.abs(this.val(x, q, this.t))));
    this.projectV(q, v, this.t);
    for (const c of this.C) if (c.k === 'gear') { const p = Math.atan2(q[3 * c.b + 1] - q[3 * c.a + 1], q[3 * c.b] - q[3 * c.a]) - c.p0; c.last = p + 2 * Math.PI * Math.round(((c.last || 0) - p) / (2 * Math.PI)); }
    this.accel(q, v, this.t, true);
    this.err = err;
    let size = 0; for (const x of this.N.values()) size = Math.max(size, Math.abs(x.x), Math.abs(x.y));
    if (!(err < 1e-4 * (size || 1)) || v.some(x => !Number.isFinite(x) || Math.abs(x) > 1e6)) this.bad = true;
    return !this.bad;
  }
  energy() {
    let T = 0, U = 0;
    this.B.forEach((b, i) => { T += 0.5 * b.m * (this.v[3 * i] ** 2 + this.v[3 * i + 1] ** 2) + 0.5 * b.I * this.v[3 * i + 2] ** 2; U += b.m * this.g * this.q[3 * i + 1]; });
    for (const s of this.model.springs || []) { const a = this.nodeState(this.N.get(s.a)), b = this.nodeState(this.N.get(s.b)); U += 0.5 * (s.k || 0) * (Math.hypot(b[0] - a[0], b[1] - a[1]) - s.L0) ** 2; }
    return { T, U, E: T + U };
  }
  // 節点のピンから、つながる部品それぞれが受ける力 parts と、固定点・案内が支える力 support（どちらも [Fx, Fy]）。拘束の無い節点は null
  //   拘束は「1つ目の部品と、ほかの部品」の組で作るので、1つ目の部品が受ける力は、全部の組・案内・節点への荷重・ばねの合計になる
  joint(id) {
    const n = this.N.get(id), parts = new Map(), ext = [0, 0], sup = [0, 0]; let any = false;
    const put = (a, x, y) => { const p = parts.get(a.b) || [0, 0]; p[0] += x; p[1] += y; parts.set(a.b, p); };
    this.C.forEach((c, i) => {
      if (!c.n || c.n.id !== id) return; const f = this.lam[i]; any = true;
      if (c.k === 'fx') { put(c.a, f, 0); sup[0] += f; } else if (c.k === 'fy') { put(c.a, 0, f); sup[1] += f; }
      else if (c.k === 'jx') { put(c.a, f, 0); put(c.b, -f, 0); } else if (c.k === 'jy') { put(c.a, 0, f); put(c.b, 0, -f); }
      else if (c.k === 'sl') { put(c.a, f * c.nx, f * c.ny); sup[0] += f * c.nx; sup[1] += f * c.ny; }
    });
    if (!any) return null;
    if (n.load) { ext[0] += n.load[0]; ext[1] += n.load[1]; }
    for (const s of this.model.springs || []) { const k = s.a === id ? 1 : s.b === id ? -1 : 0; if (k) { const [x, y] = this.springForce(s); ext[0] += k * x; ext[1] += k * y; } }
    if (n.fix) { sup[0] -= ext[0]; sup[1] -= ext[1]; } else put(n.at[0], ext[0], ext[1]);
    return { parts: [...parts].map(([b, f]) => ({ id: this.B[b].id, f })), support: n.fix || n.slide != null ? sup : null };
  }
  // 節点の力の大きさ：部品が受ける力と、固定点・案内が支える力のうち、最も大きいもの（部品を描いた順番によらない）
  reaction(id) { const j = this.joint(id); return j ? Math.max(...j.parts.map(p => Math.hypot(...p.f)), j.support ? Math.hypot(...j.support) : 0) : 0; }
  motorTorque() { const i = this.C.findIndex(c => c.k === 'motor'); return i < 0 ? null : this.lam[i]; }
  angle(id) { const b = this.byId.get(id); return [this.q[3 * b.i + 2], this.v[3 * b.i + 2], this.a ? this.a[3 * b.i + 2] : 0]; }
}

// 4節リンクのグラスホフの定理：最短＋最長 ≦ 残り2つの和 なら、どれかのリンクが完全に回転できる
export function grashof(a, b, c, d) {   // a：原動節 b：中間節 c：従動節 d：固定節
  const L = [a, b, c, d], s = Math.min(...L), l = Math.max(...L), rest = a + b + c + d - s - l;
  if (s + l > rest + 1e-9) return { ok: false, type: '両てこ機構（どのリンクも1回転できない）' };
  if (s + l > rest - 1e-9) return { ok: true, type: '境界（一直線に重なる位置＝死点がある）' };
  return { ok: true, type: s === d ? '両クランク機構' : s === a ? 'てこクランク機構（原動節が1回転する）' : s === c ? 'てこクランク機構（従動節が1回転する）' : '両てこ機構（中間節だけが1回転できる）' };
}

// ---------- 手本のモデル（画面の「手本から始める」と、テストで使う）。p は条件
export const PRESETS = {
  pendulum: { name: '振り子（剛体の棒）', p: [['L', '棒の長さ', 'm', 1, 0.3, 2, 0.05], ['a', '初めの角度', '°', 60, 5, 175, 5]], track: 'B', watch: 'b1',
    make: ({ L, a }) => ({ nodes: [{ id: 'O', x: 0, y: 0, fix: 1 }, { id: 'B', x: L * Math.sin(a * RAD), y: -L * Math.cos(a * RAD) }], bodies: [{ id: 'b1', type: 'link', nodes: ['O', 'B'], m: 1 }] }) },
  double: { name: '二重振り子', p: [['a', '1本目の角度', '°', 120, 10, 170, 5], ['b', '2本目の角度', '°', 120, 0, 170, 5]], track: 'B', watch: 'b2',
    make: ({ a, b }) => { const x = 0.8 * Math.sin(a * RAD), y = -0.8 * Math.cos(a * RAD); return { nodes: [{ id: 'O', x: 0, y: 0, fix: 1 }, { id: 'A', x, y }, { id: 'B', x: x + 0.7 * Math.sin(b * RAD), y: y - 0.7 * Math.cos(b * RAD) }], bodies: [{ id: 'b1', type: 'link', nodes: ['O', 'A'], m: 1 }, { id: 'b2', type: 'link', nodes: ['A', 'B'], m: 1 }] }; } },
  fourbar: { name: '4節リンク', p: [['a', '原動節 a', 'm', 0.4, 0.2, 1.2, 0.05], ['b', '中間節 b', 'm', 1.1, 0.4, 1.8, 0.05], ['c', '従動節 c', 'm', 0.9, 0.4, 1.8, 0.05], ['d', '固定節 d', 'm', 1.2, 0.4, 1.8, 0.05], ['w', '原動節の角速度', 'rad/s', 3, 0.5, 10, 0.5]], track: 'P', watch: 'b3',
    make: ({ a, b, c, d, w }) => {
      // 組み立てられる角度を探す（60°から始めて、届かなければ少しずつ変える）
      for (let k = 0; k < 180; k++) {
        const th = (60 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1) * RAD, ax = a * Math.cos(th), ay = a * Math.sin(th), dx = d - ax, dy = -ay, L = Math.hypot(dx, dy);
        if (L > b + c - 1e-3 || L < Math.abs(b - c) + 1e-3) continue;
        const u = (b * b - c * c + L * L) / (2 * L), h = Math.sqrt(Math.max(0, b * b - u * u)), bx = ax + (u * dx - h * dy) / L, by = ay + (u * dy + h * dx) / L;
        const px = (ax + bx) / 2 - 0.35 * (by - ay) / b, py = (ay + by) / 2 + 0.35 * (bx - ax) / b;
        return { g: 0, nodes: [{ id: 'O', x: 0, y: 0, fix: 1 }, { id: 'D', x: d, y: 0, fix: 1 }, { id: 'A', x: ax, y: ay }, { id: 'B', x: bx, y: by }, { id: 'P', x: px, y: py }],
          bodies: [{ id: 'b1', type: 'link', nodes: ['O', 'A'], m: 0.5 }, { id: 'b2', type: 'link', nodes: ['A', 'B', 'P'], m: 1 }, { id: 'b3', type: 'link', nodes: ['D', 'B'], m: 0.8 }], motor: { body: 'b1', w } };
      }
      return null;
    } },
  slider: { name: 'スライダ・クランク（エンジン）', p: [['r', 'クランク半径 r', 'm', 0.3, 0.1, 0.5, 0.02], ['l', '連接棒 l', 'm', 1, 0.55, 2, 0.05], ['w', '角速度 ω', 'rad/s', 6, 1, 20, 1]], track: 'S', watch: 'node:S',
    make: ({ r, l, w }) => ({ g: 0, nodes: [{ id: 'O', x: 0, y: 0, fix: 1 }, { id: 'A', x: r, y: 0 }, { id: 'S', x: r + l, y: 0, slide: 0 }], bodies: [{ id: 'b1', type: 'link', nodes: ['O', 'A'], m: 0.5 }, { id: 'b2', type: 'link', nodes: ['A', 'S'], m: 0.8 }, { id: 'p', type: 'mass', nodes: ['S'], m: 1 }], motor: { body: 'b1', w } }) },
  gears: { name: '歯車列', p: [['z1', '歯数 z₁', '', 16, 10, 40, 1], ['z2', '歯数 z₂', '', 32, 10, 60, 1], ['z3', '歯数 z₃', '', 24, 10, 60, 1], ['w', '歯車1の角速度', 'rad/s', 6, 1, 20, 1]], track: null, watch: 'g3',
    make: ({ z1, z2, z3, w }) => { const m = 0.02, r = [z1, z2, z3].map(z => z * m / 2); return { g: 0, nodes: [{ id: 'O1', x: 0, y: 0, fix: 1 }, { id: 'O2', x: r[0] + r[1], y: 0, fix: 1 }, { id: 'O3', x: r[0] + 2 * r[1] + r[2], y: 0, fix: 1 }], bodies: [z1, z2, z3].map((z, i) => ({ id: 'g' + (i + 1), type: 'disc', nodes: ['O' + (i + 1)], r: r[i], z, m: 60 * r[i] * r[i] })), gears: [{ a: 'g1', b: 'g2' }, { a: 'g2', b: 'g3' }], motor: { body: 'g1', w } }; } },
  planet: { name: '遊星歯車', p: [['zs', '太陽歯車の歯数', '', 24, 12, 40, 2], ['zp', '遊星歯車の歯数', '', 18, 12, 30, 2], ['w', '太陽歯車の角速度', 'rad/s', 8, 1, 20, 1]], track: 'P', watch: 'arm',
    make: ({ zs, zp, w }) => { const m = 0.02, rs = zs * m / 2, rp = zp * m / 2, zr = zs + 2 * zp, rr = zr * m / 2; return { g: 0, nodes: [{ id: 'O', x: 0, y: 0, fix: 1 }, { id: 'P', x: rs + rp, y: 0 }], bodies: [{ id: 'ring', type: 'disc', nodes: ['O'], r: rr, z: zr, m: 2, lock: 1, ring: 1 }, { id: 'sun', type: 'disc', nodes: ['O'], r: rs, z: zs, m: 1 }, { id: 'pl', type: 'disc', nodes: ['P'], r: rp, z: zp, m: 0.6 }, { id: 'arm', type: 'link', nodes: ['O', 'P'], m: 0.4 }], gears: [{ a: 'sun', b: 'pl' }, { a: 'pl', b: 'ring', inner: 1 }], motor: { body: 'sun', w } }; } },
  spring: { name: 'ばねと質点（減衰つき）', p: [['m', '質量', 'kg', 2, 0.5, 10, 0.5], ['k', 'ばね定数', 'N/m', 200, 20, 1000, 10], ['c', '減衰係数', 'N·s/m', 3, 0, 60, 1]], track: 'S', watch: 'node:S',
    make: ({ m, k, c }) => ({ g: 0, nodes: [{ id: 'W', x: 0, y: 0, fix: 1 }, { id: 'S', x: 1.3, y: 0, slide: 0 }], bodies: [{ id: 'p', type: 'mass', nodes: ['S'], m }], springs: [{ a: 'W', b: 'S', k, c, L0: 1 }] }) },
  roll: { name: '斜面を転がる円板', p: [['a', '斜面の角度', '°', 20, 5, 45, 1], ['r', '半径', 'm', 0.25, 0.1, 0.5, 0.05], ['m', '質量', 'kg', 2, 0.5, 10, 0.5]], track: null, watch: 'node:C',
    make: ({ a, r, m }) => ({ nodes: [{ id: 'C', x: 0, y: 0 }, { id: 'M', x: 0, y: r }], bodies: [{ id: 'd', type: 'disc', nodes: ['C', 'M'], r, m, roll: -a }], slope: -a }) },
};
// 設計した条件から手本のモデルを作る（p は一部だけでもよい）
export function presetModel(key, p = {}) {
  const P = PRESETS[key], q = Object.fromEntries(P.p.map(([k, , , d]) => [k, Number.isFinite(p[k]) ? p[k] : d]));
  const m = P.make(q);
  return m && { g: 9.81, springs: [], gears: [], motor: null, cr: 0, ...m };
}
