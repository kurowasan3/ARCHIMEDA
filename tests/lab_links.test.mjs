// 問題から開く実験室の条件（鍵・範囲・選択肢）が正しいか、その条件の計算が問題の答えと合うか。予想の問題の答えが計算と合うか
import fs from 'fs';
globalThis.document = { documentElement: {} };
const [B, F, H, W, V, Op, M, beam, opt, mech, Cy, Dg, Pp, Jv, Rc] = await Promise.all(['view-beam', 'view-fem', 'view-heat', 'view-flow', 'view-vib', 'view-opt', 'view-mech', 'beam', 'opt', 'mech', 'view-cycle', 'view-digital', 'view-pump', 'view-joint', 'view-radconv'].map(x => import(`../js/lab/${x}.js`)));
const IO = await import('../js/lab/model-io.js'), Vb = await import('../js/lab/vib.js');
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('✗ ' + m); } }, near = (a, b, t, m) => ok(Math.abs(a / b - 1) < t, `${m}：${a} と ${b}`);
const DEFS = { 'beam/beam': B.BEAM_DEFS, 'beam/shaft': B.SHAFT_DEFS, 'beam/mohr': [...B.MOHR_DEFS, { k: 'mat', options: [['steel']] }], 'fem/draw': F.FEM_DEFS, 'fem/hole': F.HOLE_DEFS, 'heat/plate': H.PLATE_DEFS, 'heat/fin': H.FIN_DEFS, 'heat/hx': H.HX_DEFS, 'heat/rad': Rc.RAD_DEFS, 'heat/shld': Rc.SHLD_DEFS, 'heat/conv': Rc.CONV_DEFS, 'cycle/gas': Cy.GAS_DEFS, 'cycle/hp': Cy.HP_DEFS, 'cycle/noz': Cy.NOZ_DEFS, 'digital/smp': Dg.SMP_DEFS, 'digital/dig': Dg.DIG_DEFS, 'flow/visc': W.FLOW_DEFS, 'flow/pot': W.POT_DEFS, 'flow/pipe': W.PIPE_DEFS, 'flow/pump': Pp.PUMP_DEFS, 'flow/npsh': Pp.NPSH_DEFS, 'joint/fit': Jv.FIT_DEFS, 'joint/weld': Jv.WELD_DEFS, 'vib/one': V.V1_DEFS, 'vib/abs': V.ABS_DEFS, 'vib/chain': V.CH_DEFS, 'opt/top': Op.TOP_DEFS };
const P = {};
for (const f of fs.readdirSync('content/problems')) for (const p of JSON.parse(fs.readFileSync(`content/problems/${f}`, 'utf8'))) {
  P[p.id] = p; if (!p.lab) continue; const { m, p: q } = p.lab;
  const defs = m === 'mech' ? (ok(mech.PRESETS[q.m], `${p.id}：手本 ${q.m} が無い`), mech.PRESETS[q.m].p.map(([k, , , , min, max]) => ({ k, min, max }))) : m === 'opt' && q.v === 'des' ? Op.designDefs(q.d0) : DEFS[`${m}/${q.v}`];
  ok(defs, `${p.id}：実験室 ${m}/${q.v} が無い`); if (!defs) continue;
  for (const [k, v] of Object.entries(q)) { if (['v', 'd0', 'st'].includes(k) || (m === 'mech' && k === 'm')) continue; const d = defs.find(x => x.k === k); ok(d, `${p.id}：条件 ${k} は ${m} に無い`); if (d) ok(d.options ? d.options.some(o => String(o[0]) === String(v)) : v >= d.min && v <= d.max, `${p.id}：${k} = ${v} が範囲の外`); }
}
{ // 実験室 → 問題：一覧の lb が原稿のリンクと過不足なく合い、どの画面かが実際の実験室にある
  const idx = JSON.parse(fs.readFileSync('data/index.json', 'utf8')).problems, want = Object.values(P).filter(p => p.lab), views = {};
  const src = (m) => fs.readFileSync(`js/lab/view-${m}.js`, 'utf8').split('\n').find(l => l.startsWith('export function mount(host, ctx)'));
  ok(idx.filter(e => e.lb).length === want.length, `一覧の lb の数 ${idx.filter(e => e.lb).length} と原稿のリンク ${want.length}`);
  for (const e of idx) { const l = P[e.id].lab, w = l && (l.p.v ? `${l.m}/${l.p.v}` : l.m); ok((e.lb || undefined) === (w || undefined), `${e.id}：一覧の lb ${e.lb} と原稿 ${w}`); if (!e.lb) continue; const [m, v] = e.lb.split('/'); views[m] ??= [...src(m).matchAll(/(\w+): \{ name:/g)].map(x => x[1]); ok(v ? views[m].includes(v) : views[m].length > 0, `${e.id}：画面 ${e.lb} が無い`); }
}
const lab = (id) => P[id].lab.p, beamOf = (id) => B.beamCase({ ...B.BEAM0, ...lab(id) });
near(beamOf('S-BEA-001').smax, 60e6, 1e-6, 'S-BEA-001 の曲げ応力'); near(Math.abs(beamOf('S-BEA-002').r.Mmax), 1e4, 1e-5, 'S-BEA-002 の固定端モーメント qL²/2'); near(Math.abs(beamOf('S-BEA-004').r.Mmax), 5000, 1e-5, 'S-BEA-004 qL²/8'); near(beamOf('S-BEA-003').S.I, 2.293e-5, 1e-3, 'S-BEA-003 の I');
{ // ふく射と対流：問題の答えと、開いた条件・説明文と予想の問題に書いた条件での値
  const Q = await import('../js/lab/radconv.js'), r = (o) => Q.surface({ ...lab('T-HTR-007'), ...o }), s = (o) => Rc.shldCase({ ...lab('T-HTR-008'), ...o }), t = (o) => Rc.convCase({ ...lab('T-HTR-009'), ...o }), p = (o) => Rc.convCase({ ...lab('T-HTR-010'), ...o });
  near(r({}).rad, 397, 0.002, 'T-HTR-007 のふく射'); near(r({}).conv, 400, 1e-9, 'T-HTR-007 の対流'); near(r({ eps: 0.1 }).sum, 450, 0.002, 'T-HTR-007 の磨いた面'); near(r({ eps: 0.1 }).sum / r({}).sum, 0.564, 0.002, '予想の問題：6 割弱'); near(r({ Ts: 327, Ta: 227 }).rad / r({}).rad, 3.83, 0.002, '予想の問題：4 倍近く'); near(r({ Ts: 327, Ta: 227 }).conv, r({}).conv, 1e-9, '予想の問題：対流は同じ');
  near(s({}).ratio, 0.037, 0.002, 'T-HTR-008 の放射率 0.05 の板'); near(s({ es: 0.8 }).ratio, 0.5, 1e-9, 'T-HTR-008 の同じ放射率の板'); near(s({ T1: 500, T2: -100 }).ratio, s({}).ratio, 1e-9, 'T-HTR-008：倍率は温度によらない（説明文）'); near(s({ es: 0.8, n: 5 }).ratio, 1 / 6, 1e-9, '予想の問題：n＋1 分の 1');
  near(t({}).Re, 37500, 1e-9, 'T-HTR-009 のレイノルズ数'); near(t({}).h, 6340, 0.001, 'T-HTR-009 の熱伝達率'); near(t({ V: 3 }).h / t({}).h, 1.74, 0.001, 'T-HTR-009 の流速 2 倍'); near(t({ V: 6, d: 10 }).h / t({}).h, 3.48, 0.001, 'T-HTR-009 の内径半分'); { const x = t({ V: 6, d: 10 }).loss / t({}).loss; ok(x > 26 && x < 32, `予想の問題：損失水頭が 30 倍近く ${x}`); }
  near(p({}).Re, 1.56e5, 0.002, 'T-HTR-010 のレイノルズ数'); near(p({}).h / p({}).end, 2, 1e-9, 'T-HTR-010 の平均と後端'); near(p({}).h, 12.2, 0.003, 'T-HTR-010 の平均'); near(p({}).Q, 73.1, 0.001, 'T-HTR-010 の放熱量'); near(p({ L: 0.125 }).h / p({}).h, 2, 1e-9, '予想の問題：4 分の 1 に切る'); ok(!p({ V: 20 }).lam, 'T-HTR-010：20 m/s で乱流に移る（説明文）');
}
{ // はめあいと溶接：問題の答えと、開いた条件・説明文と予想の問題に書いた条件での値
  const J = (id, o = {}) => Jv.fitCase({ ...lab(id), ...o }), w = (id, o = {}) => Jv.weldCase({ ...lab(id), ...o }), a = J('M-ELE-007', { s1: -25, s2: -9 }), b = J('M-ELE-007'), c = J('M-ELE-008');
  ok(a.kind === 'clear' && a.cmax === 50 && a.cmin === 9, 'M-ELE-007 の軸 A'); ok(b.kind === 'tight' && b.cmin === -42 && b.cmax === -1, 'M-ELE-007 の軸 B'); near(c.hi.p, 46.4, 0.002, 'M-ELE-008 の圧力'); near(c.hi.T / 1e3, 874, 0.001, 'M-ELE-008 のトルク'); near(c.hi.sh, 77.3, 0.002, 'M-ELE-008 の応力');
  near(w('M-ELE-009').a, 4.24, 0.002, 'M-ELE-009 ののど厚'); near(w('M-ELE-009').max, 88.4, 0.001, 'M-ELE-009 のせん断応力'); ok(Math.ceil(w('M-ELE-009').ln) === 102 && w('M-ELE-009', { l: 102 }).max <= 70 && w('M-ELE-009', { l: 101 }).max > 70, 'M-ELE-009 の必要な長さ（切り上げ）');
  near(w('M-ELE-010').tau, 16.7, 0.003, 'M-ELE-010 の平均のせん断応力'); near(w('M-ELE-010').sig, 125, 1e-3, 'M-ELE-010 の曲げ'); near(w('M-ELE-010').max, 126, 0.002, 'M-ELE-010 の合成'); near(w('M-ELE-010', { l: 240 }).sig / w('M-ELE-010').sig, 0.25, 1e-9, 'M-ELE-010 の4分の1');
  const q = Jv.fitCase({ ...Jv.FIT0, h1: 0, h2: 0, s1: 15, s2: 30 }); near(q.hi.T / q.lo.T, 2, 1e-9, '予想の問題：しめしろとトルク'); near(Jv.fitCase({ ...Jv.FIT0, D: 200 }).lo.T / Jv.fitCase(Jv.FIT0).lo.T, 1.25, 1e-9, '予想の問題：ハブの外径 4 倍');
  const W0 = Jv.weldCase(Jv.WELD0), L2 = Jv.weldCase({ ...Jv.WELD0, l: 160 }), S2 = Jv.weldCase({ ...Jv.WELD0, s: 12 }); near(L2.max / W0.max, 0.5, 1e-9, '予想の問題：長さ 2 倍'); near(S2.max / W0.max, 0.5, 1e-9, '予想の問題：脚の長さ 2 倍'); near(L2.vol / W0.vol, 2, 1e-9, '予想の問題：金属の量'); near(S2.vol / W0.vol, 4, 1e-9, '予想の問題：金属の量');
}
{ // ポンプ：問題の答えと、開いた条件・説明文と予想の問題に書いた条件での値
  const Pm = await import('../js/lab/pump.js'), a = lab('F-PIP-007'), b = lab('F-PIP-008'), G = (o) => Pp.pumpCase({ ...a, ...o }), S = (o) => Pm.suction({ ...b, ...o });
  near(G({}).Q, 10, 1e-9, 'F-PIP-007 の流量'); near(G({}).P, 3780, 0.002, 'F-PIP-007 の軸動力'); near(G({ how: 'par' }).Q, 11.1, 0.002, 'F-PIP-007 の並列'); near(G({ s: 80 }).Q, 6.5, 0.003, '予想の問題：回転数 80 %');
  near(S({}).av, 5.91, 0.002, 'F-PIP-008 の有効 NPSH'); near(S({}).zmax, 4.40, 0.002, 'F-PIP-008 の高さの上限'); near(S({ t: 90 }).zmax, -2.41, 0.001, 'F-PIP-008 の 90 ℃（説明文の値）'); ok(S({ t: 90 }).av < 0 && S({}).ok, 'F-PIP-008：90 ℃ では有効 NPSH が負'); near(S({}).zmax - S({ pa: 70 }).zmax, 3.2, 0.002, '予想の問題：気圧 70 kPa');
}
{ // 標本化と計算機制御：問題の答えと、開いた条件・説明文と予想の問題に書いた条件での値
  const s = lab('D-VIB-007'), S = (o) => Dg.smpCase({ ...s, ...o }), a = lab('C-CTL-007'), b = lab('C-CTL-008'), G = (o) => Dg.digCase(o);
  near(S({}).limit, 500, 1e-9, 'D-VIB-007 の上限'); near(S({}).A.f, 130, 1e-9, 'D-VIB-007 の見かけ'); near(S({ fs: 1600 }).A.f, 730, 1e-9, 'D-VIB-007 の見かけ（1600 回）'); const w = S({ f: 24.5, f2: 25, fs: 200, T: 2 }); near(w.df, w.hi - w.lo, 1e-9, 'D-VIB-007 の測る時間');
  near(G(a).a, 0.905, 0.001, 'C-CTL-007 の a'); near(G(a).pole[0], -0.903, 0.001, 'C-CTL-007 の p'); near(G(a).Kmax, 20.0, 0.002, 'C-CTL-007 の上限'); near(G({ ...a, T: 1 }).Kmax, 10.0, 0.004, 'C-CTL-007 の上限（1 s）'); ok(G(a).stable && !G({ ...a, T: 1 }).stable, 'C-CTL-007：周期を延ばすと発散する');
  near(G(b).w, 1, 0.001, 'C-CTL-008 の交差角振動数'); near(G(b).pm, 45, 0.001, 'C-CTL-008 の連続の位相余裕'); near(G(b).est, 27.8, 0.002, 'C-CTL-008 の見積もり'); near(G(b).pmd, 27.9, 0.002, 'C-CTL-008 の厳密な位相余裕'); near(G({ ...b, d: 0 }).pmd, 39.3, 0.002, '予想の問題：遅れが無いとき'); near(G({ ...b, T: 0.17453 }).est, 30, 0.001, 'C-CTL-008 の周期の上限');
  const D = await import('../js/lab/digital.js'), top = (o) => Math.max(...D.respond(o, 40).y.map(p => p[1])); ok(top(b) > 1.2 * top({ ...b, d: 0 }) - 0.2 && top(b) > top({ ...b, d: 0 }) + 0.05, '予想の問題：計算の遅れで行き過ぎが大きくなる');
}
{ // 熱サイクル：問題の答えと、開いた条件での値
  const g = (id) => Cy.gasCase({ ...Cy.GAS0, ...lab(id) }), d = g('T-THD-002'), o = g('T-THD-003'), b = g('T-THD-004'), h = Cy.hpCase(lab('T-THD-005')), n = Cy.nozCase(lab('T-THD-006'));
  near(d.S[1].T, 953, 0.001, 'T-THD-002 の温度'); near(d.S[1].p, 5.72e6, 0.001, 'T-THD-002 の圧力'); near(o.eta, 0.602, 0.001, 'T-THD-003 の熱効率'); near(o.carnot, 0.88, 1e-9, 'T-THD-003 のカルノー'); near(b.S[1].T, 610, 0.001, 'T-THD-004 の温度'); near(b.w, 403e3, 0.002, 'T-THD-004 の仕事'); near(b.eta, 0.508, 0.001, 'T-THD-004 の熱効率');
  near(h.rev, 14.75, 0.001, 'T-THD-005 の可逆の性能係数'); near(h.W, 775, 0.002, 'T-THD-005 の電力'); near(h.Sgen, 1.83, 0.003, 'T-THD-005 のエントロピー'); near(n.crit, 0.528, 0.001, 'T-THD-006 の臨界圧力比'); near(n.M, 1, 1e-9, 'T-THD-006 の出口は音速'); near(n.T / 300, 2 / 2.4, 1e-9, 'T-THD-006 の温度比');
  for (const id of ['T-THD-002', 'T-THD-003', 'T-THD-004']) ok(g(id).ok, `${id}：成り立つ条件で開く`);
}
near(H.hxCase({ ...lab('T-HEX-002') }).Q, 251000, 0.01, 'T-HEX-002 の交換熱量'); near(H.finCase(lab('T-HTR-005')).q, 184, 0.01, 'T-HTR-005 の放熱量'); near(H.hxCase(lab('T-HEX-003')).NTU, 4, 0.001, 'T-HEX-003 の NTU'); near(W.pipeCase(lab('F-PIP-002')).dp, 51600, 0.02, 'F-PIP-002 の圧力損失');
const o = opt.optimize('beam', { ...opt.defaults('beam'), ...lab('M-OPT-005') }, ['b', 'h']); near(o.v.b * o.v.h, 979, 0.01, 'M-OPT-005 の最小の断面積');
{ // 問題の答えと、開いた条件での実験室の値（説明文で「こう変えると」と書いた条件も）
  const hx = (id, q = {}) => H.hxCase({ ...lab(id), ...q }), h1 = hx('T-HEX-001'); near(h1.Q, 251400, 0.005, 'T-HEX-001 の交換熱量'); near(h1.Tho, 50, 0.002, 'T-HEX-001 の高温側の出口'); near(h1.Tco, 35, 0.002, 'T-HEX-001 の低温側の出口');
  const h4 = hx('T-HEX-004'); ok(hx('T-HEX-004', { U: 1430 }).Q < 0.9 * h4.Q, 'T-HEX-004 汚れると熱量が減る'); near(hx('T-HEX-004', { U: 1430, A: 4.2 }).Q, h4.Q, 0.001, 'T-HEX-004 面積 1.4 倍で元の熱量');
  const h5 = hx('T-HEX-005'), s = 1 / 4185 + 1 / 6277.5; near(h5.Q, 60 / s * (1 - Math.exp(-4500 * s)), 1e-6, 'T-HEX-005 (2) の式'); for (const [x, a, b] of h5.prof) near(a - b, 60 * Math.exp(-4500 * s * x), 1e-3, `T-HEX-005 (1) の式（位置 ${x}）`);
  const step = (id) => { const { m, k, c, F } = lab(id), X = Vb.simulate({ m, k, c, F: () => F, dt: 0.0005, T: 20 }), end = X.at(-1)[1], at = (f) => X.find(q => q[1] >= f * end)[0]; return { end, at, max: Math.max(...X.map(q => q[1])), z: Vb.params(m, k, c).z }; };
  const c1 = step('C-CTL-001'); near(c1.end, 4, 1e-3, 'C-CTL-001 の最終値'); near(c1.at(1 - Math.exp(-1)), 2, 0.005, 'C-CTL-001 の時定数'); near(c1.at(0.95), 5.99, 0.005, 'C-CTL-001 の 95 % の時刻');
  const c3 = step('C-CTL-003'); near(1 - c3.end, 0.05, 1e-3, 'C-CTL-003 の定常偏差'); near(c3.at(1 - Math.exp(-1)), 5 / 20, 0.01, 'C-CTL-003 の時定数 5/(1+K)');
  const c5 = step('C-CTL-005'); near(c5.z, 1 / (2 * 2 ** 0.25), 1e-3, 'C-CTL-005 の減衰比'); near(c5.end, 1, 1e-3, 'C-CTL-005 の最終値'); near(c5.max - 1, Math.exp(-Math.PI * c5.z / Math.sqrt(1 - c5.z ** 2)), 0.01, 'C-CTL-005 の行き過ぎ');
  const d4 = lab('D-VIB-004'); near(Vb.params(d4.m, d4.k, d4.c).wn, Math.sqrt(2 * d4.k / (3 * 2)), 1e-9, 'D-VIB-004 の固有角振動数（M = 2 kg）');
  const id = 'M-OPT-004', o4 = beamOf(id), alt = (q) => B.beamCase({ ...B.BEAM0, ...lab(id), ...q }), stiff = alt({ b: 100, h: 173.2 }), y = (r) => Math.abs(r.r.vmax); near(Math.hypot(lab(id).b, lab(id).h), 200, 1e-3, 'M-OPT-004 丸太の直径'); near(alt({ sec: 'circle', h: 200 }).smax / o4.smax, 0.653, 0.002, 'M-OPT-004 (3) 断面係数の比');
  for (const b of [90, 100, 108, 123, 130, 141]) { const q = alt({ b, h: Math.sqrt(4e4 - b * b) }); ok(q.smax > o4.smax, `M-OPT-004 応力は √2 のとき最小（幅 ${b}）`); ok(b === 100 || y(q) > y(stiff), `M-OPT-004 たわみは √3 のとき最小（幅 ${b}）`); }
  near(opt.evaluate('gear', { ...opt.defaults('gear'), ...lab('M-ELE-001') }).o.a, 120, 1e-9, 'M-ELE-001 の中心距離');
}
// 予想の問題（計算で確かめられるもの）
const b0 = { ...B.BEAM0 }, v = (q) => Math.abs(B.beamCase({ ...b0, ...q }).r.vmax); near(v({ h: 200 }) / v({}), 1 / 8, 1e-4, '高さ2倍でたわみ 1/8'); near(v({ sup: 'fix' }) / v({}), 1 / 4, 1e-4, '両端固定でたわみ 1/4'); near(B.beamCase({ ...b0, mat: 'al' }).smax, B.beamCase(b0).smax, 1e-6, '材料を変えても応力は同じ');
near(beam.shaft({ d: 1, di: 0.5, T: 1 }).tau / beam.shaft({ d: 1, T: 1 }).tau, 16 / 15, 1e-9, '中空軸の応力');
const fem = (sh, kind, div) => F.solveShape(F.shapeState(sh), { w: 0.2, t: 0.01, F: 5000, dir: F.SHAPES[sh].dir, mat: 'steel', kind, div }), s1 = fem('bracket', 'Q4I', 1), s3 = fem('bracket', 'Q4I', 3); ok(s3.smax > 1.2 * s1.smax, 'L 字の角の応力は、細かくすると大きくなる'); ok(Math.abs(s3.r.um / s1.r.um - 1) < 0.05, '変位はほとんど変わらない'); ok(fem('cant', 'T3', 1).r.um < fem('cant', 'Q4I', 1).r.um, '三角形1次要素は固すぎる');
for (const k of Object.keys(F.SHAPES)) { const s = fem(k, 'Q4I', 1); ok(!s.err && s.r, `${k} が解ける：${s.err || ''}`); near(Math.hypot(...s.R), 5000, 1e-6, `${k} の反力`); }
{ // 最大応力の安全率に印を付けるのは、要素の分け方で変わらないときだけ
  for (const k of ['bracket', 'notch', 'hook']) { const c = F.meshChange(F.shapeState(k), { w: 0.2, t: 0.01, F: 5000, dir: F.SHAPES[k].dir, mat: 'steel', kind: 'Q4I', div: 1 }); ok(c > F.MESH_TOL, `${k}：角の応力は決まった値にならない（変化 ${c}）`); }
  const on = new Uint8Array(F.NX * F.NY).fill(1), fix = new Set(), load = new Set(); for (let y = 0; y <= F.NY; y++) { fix.add(y); load.add(F.NX * 100 + y); } const D = { on, fix, load }, o = { w: 0.2, t: 0.01, F: 5000, dir: 'r', mat: 'steel', kind: 'Q4I', div: 1 }, a = F.meshChange(D, o); near(F.meshChange(D, { ...o, F: 50000, w: 1, t: 0.05 }) + 1, a + 1, 1e-9, '変化の割合は、力と寸法によらない'); }
{ // 座屈：I 形は弱い向き（フランジの向き）で曲がる。短い柱は先に降伏する
  const c = B.beamCase({ ...B.BEAM0, sec: 'I', h: 200, b: 100, t: 10, L: 6 }), Iy = (2 * 10 * 100 ** 3 + 180 * 10 ** 3) / 12 * 1e-12; near(c.Pcr, Math.PI ** 2 * 206e9 * Iy / 36, 1e-9, 'I 形の柱の座屈荷重は弱い向き'); ok(c.Pcr < c.Py, '長い I 形の柱は降伏より先に座屈する'); const s = B.beamCase({ ...B.BEAM0, L: 1 }); near(s.Pcr, Math.PI ** 2 * 206e9 * (0.1 * 0.05 ** 3 / 12), 1e-9, '長方形の柱の座屈荷重'); near(s.Py, 245e6 * 0.005, 1e-9, '降伏する荷重'); ok(s.Pcr > s.Py, '短く太い柱は、座屈より先に降伏する'); }
{ // 手本「穴のあいた板」：案内に出す滑らかな円孔の値が、滑らかな要素分割の計算と合う。穴の割合は手本の形から数える
  const g = F.holeGuide({ w: 0.2, t: 0.01, F: 5000 }), on = F.shapeState('hole').on, open = Math.max(...Array.from({ length: F.NX }, (_, i) => Array.from({ length: F.NY }, (_, j) => (on[i * F.NY + j] ? 0 : 1)).reduce((a, b) => a + b))); near(g.s, 5e6, 1e-9, '板の端の応力'); near(g.dw, open / F.NY, 1e-9, '穴の高さの割合'); near(g.smax / g.s, F.holeCase({ dw: g.dw, ab: 1, s: 100, kind: 'Q4I', n: 40 }).Kt, 0.03, '案内の最大応力'); }
near(F.holeCase({ dw: 0.04, ab: 1, s: 100, kind: 'Q4I', n: 40 }).Kt, 3, 0.03, '小さな円孔の応力集中'); near(F.holeCase({ dw: 0.06, ab: 2, s: 100, kind: 'Q4I', n: 48 }).Kt, 5, 0.04, '楕円孔の応力集中');
{ const c = H.hxCase({ type: 'counter', mh: 1, mc: 1, Thi: 80, Tci: 20, U: 1500, A: 6 }); ok(c.cross, '向流では低温側の出口が高温側の出口より熱くなれる'); const q = (L) => H.finCase({ m: 'al', L, t: 1, h: 50, Tb: 80, Ta: 20 }).q; ok(q(300) / q(200) < 1.01, 'フィンの放熱の頭打ち'); near(W.pipeCase({ fl: 'oil', d: 10, L: 1, V: 4, eps: 0, K: 0 }).dp / W.pipeCase({ fl: 'oil', d: 20, L: 1, V: 1, eps: 0, K: 0 }).dp, 16, 1e-6, '内径半分（流量は同じ）で 16 倍'); const r = W.pipeCase({ fl: 'water', d: 50, L: 100, V: 3, eps: 0.05, K: 0 }).dp / W.pipeCase({ fl: 'water', d: 50, L: 100, V: 1.5, eps: 0.05, K: 0 }).dp; ok(r > 3.5 && r < 4, `乱流で流速2倍の圧力損失 ${r} 倍`); near(V.chCase({ n: 3, end: 'wall', m: 1, k: 400, r: 5 })[1].w, V.chCase({ n: 3, end: 'wall', m: 1, k: 400, r: 1 })[1].w, 1e-9, '節の質量は2次の振動数に影響しない'); ok(V.absCase({ mu: 0.1, g: 1, z: 0, z1: 0 }).pts.some(p => p[1].x1 < 0.05), '減衰のない動吸振器で揺れが 0 になる'); }
{ const drag = (sh) => { const b = W.makeFlow({ sh, Re: 150, D: 14, wall: 0 }); b.step(5000); let s = 0; for (let i = 0; i < 2500; i++) { b.step(); s += b.Fx; } return s / 2500 / (0.5 * b.U ** 2 * 14); }, c = drag('cylinder'), f = drag('foil'); ok(c > 1.4 * f, `円柱の抗力 ${c} は流線形 ${f} より大きい`); }
// 組み立てたモデルの保存・リンク
{ for (const k in mech.PRESETS) { const m = IO.clean(mech.presetModel(k)), r = IO.decode(IO.encode(m)); ok(r && JSON.stringify(r.bodies.map(b => b.nodes)) === JSON.stringify(m.bodies.map(b => b.nodes)) && r.gears.length === m.gears.length, `${k}：リンクにして戻せる`); ok(IO.diagnose(r).dof >= 1, `${k}：リンクから戻したモデルが動く`); }
  ok(IO.decode('こわれた') === null && IO.decode(btoa('{"nodes":1}')) === null && IO.clean(null) === null, '壊れたリンクは開かない'); const x = IO.clean({ nodes: [{ id: '<img>', x: 1, y: 1 }, { id: 'A', x: NaN, y: 0 }, { id: 'B', x: 1e9, y: 0 }, { id: 'C', x: 0, y: 0, fix: 1 }], bodies: [{ id: 'b', type: 'link', nodes: ['B', 'C'], m: -5 }, { id: 'c', type: 'evil', nodes: ['B'] }], motor: { body: 'zz', w: 1 } }); ok(x.nodes.length === 2 && x.nodes[0].x === 20 && x.bodies.length === 1 && x.bodies[0].m > 0 && x.motor === null, 'おかしな値・知らない部品は取り除く'); }
console.log(`実験室と問題のつながり：${n} 件${bad ? `、${bad} 件失敗` : ' OK'}`); process.exitCode = bad ? 1 : 0;
