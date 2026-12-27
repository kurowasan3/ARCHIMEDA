// 実験室：はり・軸の応力。はりの SFD・BMD・たわみ・断面の応力、軸のねじりと曲げ、モールの応力円
import { section, solveBeam, shaft, plane, rotate, strain, euler, MATERIALS } from './beam.js';
import { h, css, controls, readParams, toQuery, outs, btn, row, note, assume, quests, chart, stage, arrow, ground, shell, sig, lut, color, bar } from './ui.js';
export const FILE_VERSION = '0.1.0';
const matOpt = Object.entries(MATERIALS).map(([k, m]) => [k, m.name]);
const SUP = { ss: ['両端支持', L => [{ x: 0, type: 'pin' }, { x: L, type: 'pin' }]], cant: ['片持ち（左端固定）', () => [{ x: 0, type: 'fix' }]], prop: ['左端固定・右端支持', L => [{ x: 0, type: 'fix' }, { x: L, type: 'pin' }]], fix: ['両端固定', L => [{ x: 0, type: 'fix' }, { x: L, type: 'fix' }]], over: ['張り出し（右の支点が途中）', (L, v) => [{ x: 0, type: 'pin' }, { x: L * v.sx, type: 'pin' }]], cont: ['3点支持（中央にも支点）', L => [{ x: 0, type: 'pin' }, { x: L / 2, type: 'pin' }, { x: L, type: 'pin' }]] };
export const BEAM_DEFS = [
  { k: 'sup', label: '支え方', options: Object.entries(SUP).map(([k, v]) => [k, v[0]]) }, { k: 'L', label: '長さ L', unit: 'm', min: 0.2, max: 6, step: 0.1 }, { k: 'sx', label: '途中の支点の位置（長さに対する割合）', unit: '', min: 0.3, max: 0.95, step: 0.05 },
  { k: 'P', label: '集中荷重 P（下向き）', unit: 'kN', min: 0, max: 50, step: 0.5 }, { k: 'a', label: 'P の位置（長さに対する割合）', unit: '', min: 0, max: 1, step: 0.05 }, { k: 'q', label: '等分布荷重 q（全長・下向き）', unit: 'kN/m', min: 0, max: 30, step: 0.5 },
  { k: 'sec', label: '断面', options: [['rect', '長方形'], ['circle', '中実の円'], ['pipe', '円管'], ['I', 'I 形']] }, { k: 'h', label: '高さ（円は直径）', unit: 'mm', min: 10, max: 400, step: 2 }, { k: 'b', label: '幅', unit: 'mm', min: 5, max: 300, step: 1 }, { k: 't', label: '板の厚さ', unit: 'mm', min: 1, max: 40, step: 0.5 }, { k: 'mat', label: '材料', options: matOpt }];
export const BEAM0 = { sup: 'ss', L: 2, sx: 0.7, P: 10, a: 0.5, q: 0, sec: 'rect', h: 100, b: 50, t: 8, mat: 'steel' };
export function beamCase(v) {
  const M = MATERIALS[v.mat], H = v.h / 1e3, B = v.b / 1e3, t = Math.min(v.t / 1e3, 0.45 * H, 0.45 * B + (v.sec === 'pipe' ? 1 : 0)), S = section(v.sec === 'rect' ? { type: 'rect', b: B, h: H } : v.sec === 'circle' ? { type: 'circle', d: H } : v.sec === 'pipe' ? { type: 'pipe', d: H, t } : { type: 'I', b: B, h: H, tf: t, tw: t });
  const loads = []; if (v.P) loads.push({ type: 'P', x: v.L * v.a, P: v.P * 1e3 }); if (v.q) loads.push({ type: 'q', a: 0, b: v.L, q: v.q * 1e3 });
  const r = solveBeam({ L: v.L, EI: M.E * S.I, supports: SUP[v.sup][1](v.L, v), loads }), smax = Math.abs(r.Mmax) * H / 2 / S.I, tmax = Math.abs(r.Vmax) * S.S(0) / (S.I * S.b(0));
  // 柱として押したとき：曲がりやすい（弱い）向きの I でオイラーの荷重を出し、押しつぶれる（降伏する）荷重と比べる
  const Iw = v.sec === 'rect' ? Math.min(S.I, H * B ** 3 / 12) : v.sec === 'I' ? Math.min(S.I, (2 * t * B ** 3 + (H - 2 * t) * t ** 3) / 12) : S.I;
  return { M, S, H, t, loads, r, smax, tmax, sf: M.sy / smax, mass: M.rho * S.A * v.L, Pcr: euler(M.E, Iw, v.L), Py: M.sy * S.A };
}
const QB = [
  { q: '長方形断面のはりで、高さだけを2倍にすると、たわみは？', c: ['1/2', '1/4', '1/8'], a: 2, why: 'たわみは EI に反比例し、I = bh³/12 は高さの3乗に比例します。応力は Z = bh²/6 に反比例するので 1/4 です。', set: { sup: 'ss', L: 2, P: 10, a: 0.5, q: 0, sec: 'rect', h: 200, b: 50 } },
  { q: '同じ荷重・同じ断面で、両端支持を両端固定に変えると、中央集中荷重のたわみは？', c: ['1/2', '1/4', '変わらない'], a: 1, why: '両端支持は PL³/(48EI)、両端固定は PL³/(192EI)。端の回転を止めるだけで 1/4 になります。そのかわり、固定端にもモーメントが生じます。', set: { sup: 'fix', L: 2, P: 10, a: 0.5, q: 0, sec: 'rect', h: 100, b: 50 } },
  { q: '鋼のはりを、寸法はそのままアルミ合金に変えると、最大曲げ応力は？', c: ['約 1/3 になる', '変わらない', '約 3 倍になる'], a: 1, why: '静定はりの応力 M/Z は、荷重と寸法だけで決まり、材料によりません。変わるのはたわみ（約 3 倍）と、耐えられる応力です。', set: { sup: 'ss', L: 2, P: 10, a: 0.5, q: 0, sec: 'rect', h: 100, b: 50, mat: 'al' } },
];
function mountBeam(host, api) {
  const v = { ...BEAM0 }; readParams(api.params, BEAM_DEFS, v); let R, cut = null, field = 's';
  const out = outs(), cb = bar(), sfd = chart(150), bmd = chart(150), ctl = h('div'), cutNote = h('p', { cls: 'lb-note', role: 'status' });
  const draw = () => stg.paint();
  const stg = stage((c, W, H) => {
    if (!R) return; const x0 = 46, x1 = W - 46, X = x => x0 + (x1 - x0) * x / v.L, ym = H * 0.46, hp = Math.min(46, Math.max(16, (x1 - x0) * R.H / v.L)), vm = Math.abs(R.r.vmax) || 1e-12, ds = Math.min(H * 0.2, 60) / vm, Y = x => { const A = R.r.X; let i = 0; while (i < A.length - 2 && A[i + 1] < x) i++; const f = (x - A[i]) / (A[i + 1] - A[i] || 1); return ym - (R.r.v[i] + (R.r.v[i + 1] - R.r.v[i]) * f) * ds; };
    const T = lut(field === 's' ? 'div' : 'seq'), n = 110, m = 14, g2 = css('--text-2');
    c.strokeStyle = css('--line-strong'); c.setLineDash([5, 5]); c.lineWidth = 1; c.strokeRect(X(0), ym - hp / 2, x1 - x0, hp); c.setLineDash([]);
    for (let i = 0; i < n; i++) { const a = v.L * i / n, b = v.L * (i + 1) / n, xm = (a + b) / 2, M = R.r.M(xm), V = R.r.V(xm); for (let j = 0; j < m; j++) { const y = (0.5 - (j + 0.5) / m) * R.H, s = -M * y / R.S.I, t = Math.abs(V) * R.S.S(y) / (R.S.I * Math.max(R.S.b(y), 1e-9)); c.fillStyle = field === 's' ? color(T, 0.5 + 0.5 * s / (R.smax || 1)) : color(T, t / (R.tmax || 1)); const ya = Y(a) - hp / 2 + hp * j / m, yb = Y(b) - hp / 2 + hp * j / m; c.beginPath(); c.moveTo(X(a), ya); c.lineTo(X(b) + 0.7, yb); c.lineTo(X(b) + 0.7, yb + hp / m + 0.7); c.lineTo(X(a), ya + hp / m + 0.7); c.fill(); } }
    for (const s of R.r.reactions) { if (s.type === 'fix') { const l = s.x < v.L / 2, xx = X(s.x); c.fillStyle = g2; c.fillRect(l ? xx - 8 : xx, ym - hp / 2 - 16, 8, hp + 32); } else ground(c, X(s.x), ym + hp / 2, 12); if (Math.abs(s.R) > 1e-6) { const yy = ym + hp / 2 + (s.type === 'fix' ? 24 : 22), up = s.R > 0; arrow(c, X(s.x), up ? yy + 34 : yy, X(s.x), up ? yy : yy + 34, css('--s3')); c.fillStyle = g2; c.textAlign = 'center'; c.fillText(`${sig(Math.abs(s.R) / 1e3)} kN`, Math.max(34, Math.min(W - 34, X(s.x))), yy + 48); } }
    for (const l of R.loads) { if (l.type === 'P') { const y = Y(l.x) - hp / 2; arrow(c, X(l.x), y - 46, X(l.x), y - 2, css('--s2'), 2.5); c.fillStyle = g2; c.textAlign = 'center'; c.fillText(`${sig(l.P / 1e3)} kN`, Math.max(30, Math.min(W - 30, X(l.x))), y - 52); } if (l.type === 'q') for (let i = 0; i <= 12; i++) { const x = v.L * i / 12, y = Y(x) - hp / 2; arrow(c, X(x), y - 22, X(x), y - 2, css('--s2'), 1.3); } }
    if (cut != null) { c.strokeStyle = css('--primary'); c.lineWidth = 2; c.beginPath(); c.moveTo(X(cut), Y(cut) - hp / 2 - 8); c.lineTo(X(cut), Y(cut) + hp / 2 + 8); c.stroke(); }
    c.textAlign = 'start'; c.fillStyle = g2; c.fillText(`たわみは ${sig(ds / ((x1 - x0) / v.L), 2)} 倍に拡大`, 10, H - 8);
  }, { ratio: 0.46, min: 230, max: 360, label: 'はりの変形と応力' });
  stg.canvas.addEventListener('pointerdown', (ev) => { const [X] = stg.at(ev), [W] = stg.size(); cut = Math.max(0, Math.min(v.L, (X - 46) / (W - 92) * v.L)); run(); });
  const run = () => {
    R = beamCase(v); const { r } = R, X = r.X, lim = v.L / 300;
    const two = (a, b) => X.flatMap((x, i) => (Math.abs(a[i] - b[i]) > 1e-9 ? [[x, a[i] / 1e3], [x, b[i] / 1e3]] : [[x, b[i] / 1e3]]));
    const vx = cut != null ? [{ x: cut }] : [];
    sfd.set({ title: 'せん断力図 SFD [kN]', xl: '左端からの距離 [m]', vx, series: [{ name: 'せん断力', pts: two(r.vl, r.vr), area: 1 }] }); bmd.set({ title: '曲げモーメント図 BMD [kN·m]（下側が引っ張られる向きが正）', xl: '左端からの距離 [m]', vx, series: [{ name: '曲げモーメント', pts: two(r.ml, r.mr), area: 1 }] });
    out.set([{ name: '最大曲げ応力', v: R.smax / 1e6, unit: 'MPa', note: `x = ${sig(r.xM)} m の上下の縁` }, { name: '安全率（降伏に対して）', v: R.sf, st: R.sf >= 1 ? 'ok' : 'ng', note: R.sf >= 1 ? `降伏応力 ${sig(R.M.sy / 1e6)} MPa` : '降伏します' }, { name: '最大たわみ', v: Math.abs(r.vmax) * 1e3, unit: 'mm', note: Math.abs(r.vmax) > v.L / 10 ? '大きすぎて、この理論は使えません' : `L/${Math.round(v.L / Math.abs(r.vmax))}`, st: Math.abs(r.vmax) > v.L / 10 ? 'ng' : '' }, { name: '最大曲げひずみ', v: R.smax / R.M.E * 1e6, unit: '×10⁻⁶' }, { name: '断面の最大せん断応力', v: R.tmax / 1e6, unit: 'MPa', note: '中立軸の上' }, { name: '断面二次モーメント', v: R.S.I * 1e8, unit: 'cm⁴' }, { name: '質量', v: R.mass, unit: 'kg' }, { name: '座屈荷重（両端回転の柱なら）', v: R.Pcr / 1e3, unit: 'kN', st: R.Pcr > R.Py ? 'ng' : '', note: R.Pcr > R.Py ? `先に ${sig(R.Py / 1e3)} kN で降伏するので、この式は使えない（短すぎる柱）` : R.Pcr > R.Py / 2 ? `降伏する荷重 ${sig(R.Py / 1e3)} kN に近く、実際はこれより低い荷重で曲がる` : '曲がりやすい向きの値' }]);
    if (cut != null) { const M = r.M(cut), V = r.V(cut); cutNote.textContent = `x = ${sig(cut)} m の断面：V = ${sig(V / 1e3)} kN、M = ${sig(M / 1e3)} kN·m、縁の応力 ±${sig(Math.abs(M) * R.H / 2 / R.S.I / 1e6)} MPa、縁のひずみ ±${sig(Math.abs(M) * R.H / 2 / R.S.I / R.M.E * 1e6)}×10⁻⁶`; } else cutNote.textContent = '図を押すと、その断面の力と応力を表示します。';
    if (field === 's') cb.set('div', -R.smax / 1e6, R.smax / 1e6, '曲げ応力 [MPa]'); else cb.set('seq', 0, R.tmax / 1e6, 'せん断応力 [MPa]');
    draw();
  };
  const build = () => { const C = controls(BEAM_DEFS.filter(d => (d.k !== 'sx' || v.sup === 'over') && (d.k !== 'b' || ['rect', 'I'].includes(v.sec)) && (d.k !== 't' || ['pipe', 'I'].includes(v.sec))), v, (k) => { if (k === 'sup' || k === 'sec') build(); run(); }); ctl.replaceChildren(C); };
  const fb = (k, t) => btn(t, (e) => { field = k; e.currentTarget.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); run(); }, '', { 'aria-pressed': String(field === k) });
  host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, row(fb('s', '曲げ応力'), fb('t', 'せん断応力')), h('div', {}, stg, cb), cutNote, out, sfd, bmd), h('div', { cls: 'lb side' }, ctl, assume(['断面は曲げたあとも平面で、中立軸に垂直なまま（オイラー・ベルヌーイの仮定）。太く短いはりでは、せん断による変形の分だけ実際のたわみが大きくなります。', 'たわみは小さく、材料はフックの法則に従うとします。降伏したあとの動きは計算しません。', '座屈荷重は、はりとは別に、同じ棒を両端回転の柱として押したときのオイラーの式の値です。まっすぐな細長い柱で、応力が降伏応力よりずっと低いときだけ使えます。', '自重は入れていません。支点や荷重の近くの局所的な応力、横倒れ座屈も考えていません。', 'たわみ角と変位は、はりを 120 以上に分けた有限要素（エルミート要素）で解き、せん断力と曲げモーメントは力の釣り合いから求めています。', '材料の値は室温の代表値です。実際の値は、材質・熱処理・寸法で変わります。'])), quests(QB, (s) => { Object.assign(v, s); build(); run(); })));
  build(); run(); api.onShare(() => toQuery(v));
  return () => stg.destroy();
}

// ---------- 軸と応力円
export const SHAFT_DEFS = [{ k: 'd', label: '外径 d', unit: 'mm', min: 5, max: 200, step: 1 }, { k: 'c', label: '内径 / 外径（0 は中実）', unit: '', min: 0, max: 0.95, step: 0.05 }, { k: 'T', label: 'ねじりモーメント T', unit: 'N·m', min: 0, max: 5000, step: 10 }, { k: 'M', label: '曲げモーメント M', unit: 'N·m', min: 0, max: 5000, step: 10 }, { k: 'L', label: '長さ L', unit: 'm', min: 0.1, max: 5, step: 0.1 }, { k: 'mat', label: '材料', options: matOpt }];
export const SHAFT0 = { d: 40, c: 0, T: 400, M: 300, L: 1, mat: 'steel' };
export const MOHR_DEFS = [{ k: 'sx', label: '垂直応力 σx（引張が正）', unit: 'MPa', min: -300, max: 300, step: 5 }, { k: 'sy', label: '垂直応力 σy', unit: 'MPa', min: -300, max: 300, step: 5 }, { k: 'tx', label: 'せん断応力 τxy', unit: 'MPa', min: -300, max: 300, step: 5 }, { k: 'th', label: '面の向き θ（反時計回り）', unit: '°', min: 0, max: 180, step: 1 }];
// 応力円と、θ だけ回した要素の図
function mohrStage(get) {
  return stage((c, W, H) => {
    const { sx, sy, tx, th } = get(), p = plane(sx, sy, tx), g2 = css('--text-2'), col = css('--s1'), pr = css('--primary'), two = W > 520, w1 = two ? W * 0.6 : W, h1 = two ? H : H * 0.58;
    const lo = Math.min(0, p.s2), hi = Math.max(0, p.s1), span = Math.max(hi - lo, 2 * p.R, 1), s = Math.min((w1 - 90) / span, (h1 - 60) / (2 * Math.max(p.R, span * 0.12))), X = v => w1 / 2 + (v - (lo + hi) / 2) * s, Y = v => h1 / 2 + v * s;
    c.strokeStyle = css('--chart-axis'); c.lineWidth = 1; c.beginPath(); c.moveTo(14, Y(0)); c.lineTo(w1 - 10, Y(0)); c.moveTo(X(0), 10); c.lineTo(X(0), h1 - 10); c.stroke();
    c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.arc(X(p.c), Y(0), p.R * s, 0, 7); c.stroke();
    const a = rotate(sx, sy, tx, 0), b = rotate(sx, sy, tx, 90), r = rotate(sx, sy, tx, th), r2 = rotate(sx, sy, tx, th + 90);
    c.strokeStyle = g2; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(X(a.sn), Y(a.tn)); c.lineTo(X(b.sn), Y(b.tn)); c.stroke(); c.setLineDash([]); c.strokeStyle = pr; c.beginPath(); c.moveTo(X(r.sn), Y(r.tn)); c.lineTo(X(r2.sn), Y(r2.tn)); c.stroke();
    const dot = (x, y, k, t, dy = -10) => { c.fillStyle = k; c.beginPath(); c.arc(X(x), Y(y), 5, 0, 7); c.fill(); c.fillStyle = g2; c.textAlign = 'center'; c.fillText(t, Math.max(34, Math.min(w1 - 34, X(x))), Y(y) + dy); };
    dot(p.s1, 0, col, `σ₁ ${sig(p.s1)}`, 18); dot(p.s2, 0, col, `σ₂ ${sig(p.s2)}`, 18); if (Math.hypot(a.sn - r.sn, a.tn - r.tn) * s > 26) dot(a.sn, a.tn, g2, 'x 面'); dot(r.sn, r.tn, pr, `θ の面（${sig(r.sn)}, ${sig(r.tn)}）`, r.tn >= 0 ? 18 : -10); c.textAlign = 'start'; c.fillStyle = g2; c.fillText('σ [MPa] →', w1 - 72, Y(0) - 8); c.fillText('τ [MPa]（下向きが正）', X(0) + 6, 20);
    const cx = two ? W * 0.82 : W / 2, cy = two ? H / 2 : H * 0.8, e = two ? 42 : 34, m = Math.max(Math.abs(sx), Math.abs(sy), Math.abs(tx), p.R, 1), k = 34 / m;
    c.save(); c.translate(cx, cy); c.rotate(-th * Math.PI / 180); c.fillStyle = css('--surface-2'); c.strokeStyle = g2; c.lineWidth = 1.5; c.fillRect(-e, -e, 2 * e, 2 * e); c.strokeRect(-e, -e, 2 * e, 2 * e);
    const ar = (nx, ny, sn, tn) => { const L = Math.abs(sn) * k; if (L > 2) { const o = e + 4, q = o + L; sn > 0 ? arrow(c, nx * o, -ny * o, nx * q, -ny * q, col) : arrow(c, nx * q, -ny * q, nx * o, -ny * o, css('--s2')); } const t = tn * k, ox = nx * (e - 7), oy = -ny * (e - 7), ux = -ny, uy = -nx; if (Math.abs(t) > 2) arrow(c, ox - ux * t / 2, oy - uy * t / 2, ox + ux * t / 2, oy + uy * t / 2, css('--s3')); };
    ar(1, 0, r.sn, r.tn); ar(-1, 0, r.sn, r.tn); ar(0, 1, r2.sn, r2.tn); ar(0, -1, r2.sn, r2.tn); c.restore();
  }, { ratio: 0.5, min: 330, max: 400, label: 'モールの応力円と、回した要素' });
}
const mohrOut = (v, M) => { const p = plane(v.sx, v.sy, v.tx), e = strain(v.sx * 1e6, v.sy * 1e6, v.tx * 1e6, M.E, M.nu), sy = M.sy / 1e6; return [{ name: '主応力 σ₁', v: p.s1, unit: 'MPa', note: `x 軸から ${sig(p.th)}° の向き` }, { name: '主応力 σ₂', v: p.s2, unit: 'MPa' }, { name: '最大せん断応力', v: p.tmax, unit: 'MPa', note: p.tmax > p.R + 1e-9 ? '板の面に 45°の面（面内では ' + sig(p.R) + '）' : '面内の 45°の向き' }, { name: 'ミーゼス応力', v: p.mises, unit: 'MPa', st: p.mises > sy ? 'ng' : 'ok', note: p.mises > sy ? `降伏する（${sig(sy)} MPa）` : `安全率 ${sig(sy / p.mises)}` }, { name: 'ひずみ εx', v: e.ex * 1e6, unit: '×10⁻⁶' }, { name: 'ひずみ εy', v: e.ey * 1e6, unit: '×10⁻⁶' }, { name: '厚さ方向のひずみ εz', v: e.ez * 1e6, unit: '×10⁻⁶' }, { name: 'せん断ひずみ γxy', v: e.g * 1e6, unit: '×10⁻⁶' }]; };
function mountShaft(host, api) {
  const v = { ...SHAFT0 }, w = { th: 0 }; readParams(api.params, SHAFT_DEFS, v); const out = outs(), st = mohrStage(() => ({ sx: v.sx, sy: 0, tx: v.tx, th: w.th })), o2 = outs(), cs = stage((c, W, H) => {
    const R = H * 0.38, cx = W / 2, cy = H / 2, r = R * v.c, T = lut('seq'); for (let i = 60; i > 0; i--) { const q = r + (R - r) * i / 60; c.fillStyle = color(T, q / R); c.beginPath(); c.arc(cx, cy, q, 0, 7); c.fill(); } if (r) { c.fillStyle = css('--surface'); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); } for (let a = 0; a < 8; a++) { const t = a * Math.PI / 4 + 0.2; for (const f of [1, 0.6]) { const q = R * f; if (q < r) continue; const L = 34 * f, x = cx + q * Math.cos(t), y = cy + q * Math.sin(t); arrow(c, x + L / 2 * Math.sin(t), y - L / 2 * Math.cos(t), x - L / 2 * Math.sin(t), y + L / 2 * Math.cos(t), css('--s2'), 1.5); } } c.fillStyle = css('--text-2'); c.fillText('ねじりのせん断応力：中心で 0、外周で最大', 10, 18); }, { ratio: 0.4, min: 200, max: 280, label: '軸の断面のせん断応力' });
  const run = () => { const M = MATERIALS[v.mat], d = v.d / 1e3, s = shaft({ d, di: d * v.c, T: v.T, M: v.M, G: M.E / 2 / (1 + M.nu), L: v.L }); v.sx = s.sigma / 1e6; v.tx = s.tau / 1e6; out.set([{ name: '最大ねじり応力 τ', v: v.tx, unit: 'MPa' }, { name: '最大曲げ応力 σ', v: v.sx, unit: 'MPa' }, { name: 'ねじれ角', v: s.twist * 180 / Math.PI, unit: '°', note: `長さ ${sig(v.L)} m で` }, { name: '質量', v: M.rho * Math.PI / 4 * d * d * (1 - v.c ** 2) * v.L, unit: 'kg' }]); o2.set(mohrOut({ sx: v.sx, sy: 0, tx: v.tx }, M).slice(0, 4)); st.paint(); cs.paint(); };
  const C = controls(SHAFT_DEFS, v, run), T = controls([MOHR_DEFS[3]], w, () => st.paint());
  host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, cs, out, h('p', { cls: 'lb-cap', text: '外周の点の応力状態（軸方向 = x、円周方向 = y）' }), st, o2), h('div', { cls: 'lb side' }, C, T, assume(['断面は変形後も平らで円のまま、材料はフックの法則に従うとします。', '応力は、曲げで最も引っ張られる外周の点のものです。キー溝や段の応力集中、繰り返しの疲労は入っていません。', '最大せん断応力は、板の面の外の面も調べた値（トレスカの条件で使うもの）です。'])), quests([{ q: '外径はそのままで、内径を外径の半分にくり抜くと、最大ねじり応力は何 % 増える？', c: ['約 7 %', '約 25 %', '約 50 %'], a: 0, why: '断面二次極モーメントは d⁴ に比例するので、減るのは (1/2)⁴ = 1/16 だけ。応力は 16/15 倍（約 7 % 増）で、質量は 25 % 減ります。中空軸が使われる理由です。', set: { d: 40, c: 0.5, T: 400, M: 0 } }], (s) => { Object.assign(v, s); C.sync(); run(); })));
  run(); api.onShare(() => toQuery({ d: v.d, c: v.c, T: v.T, M: v.M, L: v.L, mat: v.mat })); return () => { st.destroy(); cs.destroy(); };
}
function mountMohr(host, api) {
  const v = { sx: 120, sy: -40, tx: 60, th: 20, mat: 'steel' }, D = [...MOHR_DEFS, { k: 'mat', label: '材料（ひずみと降伏の計算に使う）', options: matOpt }]; readParams(api.params, D, v); const out = outs(), st = mohrStage(() => v), run = () => { out.set(mohrOut(v, MATERIALS[v.mat])); st.paint(); }, C = controls(D, v, run);
  host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, st, out), h('div', { cls: 'lb side' }, C, row(btn('主応力の向きに合わせる', () => { let t = plane(v.sx, v.sy, v.tx).th; if (t < 0) t += 180; v.th = t; C.sync(); run(); })), assume(['平面応力（板の面に垂直な応力が 0）の状態です。', 'せん断応力は、要素を反時計回りに θ 回した座標で、正の面に正の向きに働くものを正とします。円では下向きを正にとるので、要素を θ 回すと円の上の点が反時計回りに 2θ 動きます。', 'ひずみは等方な材料のフックの法則、降伏はミーゼスの条件で計算します。'])), quests([{ q: '純粋なせん断（σx = σy = 0、τxy = 100 MPa）では、45°の面の垂直応力は？', c: ['0', '±50 MPa', '±100 MPa'], a: 2, why: '応力円は原点が中心の半径 100 の円。45°回すと円の上で 90°動き、せん断応力 0・垂直応力 ±100 MPa の主応力面になります。チョークをねじると 45°に割れるのはこのためです。', set: { sx: 0, sy: 0, tx: 100, th: 45 } }, { q: '内圧を受ける薄い球の殻（σx = σy）の応力円は、どんな形？', c: ['大きな円', '1点', '直線'], a: 1, why: '2つの主応力が等しいので半径が 0。面内ではどの向きの面にもせん断応力が生じません。ただし、面の外の 45°の面には σ/2 のせん断応力があります。', set: { sx: 100, sy: 100, tx: 0, th: 30 } }], (s) => { Object.assign(v, s); C.sync(); run(); })));
  run(); api.onShare(() => toQuery(v)); return () => st.destroy();
}
export function mount(host, ctx) { return shell(host, ctx, { beam: { name: 'はり', mount: mountBeam }, shaft: { name: '軸（ねじりと曲げ）', mount: mountShaft }, mohr: { name: 'モールの応力円', mount: mountMohr } }); }
