// 問題から開く実験室の条件（鍵・範囲・選択肢）が正しいか、その条件の計算が問題の答えと合うか。予想の問題の答えが計算と合うか
import fs from 'fs';
globalThis.document = { documentElement: {} };
const [B, F, H, W, V, Op, M, beam, opt, mech] = await Promise.all(['view-beam', 'view-fem', 'view-heat', 'view-flow', 'view-vib', 'view-opt', 'view-mech', 'beam', 'opt', 'mech'].map(x => import(`../js/lab/${x}.js`)));
const IO = await import('../js/lab/model-io.js');
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('✗ ' + m); } }, near = (a, b, t, m) => ok(Math.abs(a / b - 1) < t, `${m}：${a} と ${b}`);
const DEFS = { 'beam/beam': B.BEAM_DEFS, 'beam/shaft': B.SHAFT_DEFS, 'beam/mohr': [...B.MOHR_DEFS, { k: 'mat', options: [['steel']] }], 'fem/draw': F.FEM_DEFS, 'fem/hole': F.HOLE_DEFS, 'heat/plate': H.PLATE_DEFS, 'heat/fin': H.FIN_DEFS, 'heat/hx': H.HX_DEFS, 'flow/visc': W.FLOW_DEFS, 'flow/pot': W.POT_DEFS, 'flow/pipe': W.PIPE_DEFS, 'vib/one': V.V1_DEFS, 'vib/abs': V.ABS_DEFS, 'vib/chain': V.CH_DEFS, 'opt/top': Op.TOP_DEFS };
const P = {};
for (const f of fs.readdirSync('content/problems')) for (const p of JSON.parse(fs.readFileSync(`content/problems/${f}`, 'utf8'))) {
  P[p.id] = p; if (!p.lab) continue; const { m, p: q } = p.lab;
  const defs = m === 'mech' ? (ok(mech.PRESETS[q.m], `${p.id}：手本 ${q.m} が無い`), mech.PRESETS[q.m].p.map(([k, , , , min, max]) => ({ k, min, max }))) : m === 'opt' && q.v === 'des' ? Op.designDefs(q.d0) : DEFS[`${m}/${q.v}`];
  ok(defs, `${p.id}：実験室 ${m}/${q.v} が無い`); if (!defs) continue;
  for (const [k, v] of Object.entries(q)) { if (['v', 'd0', 'st'].includes(k) || (m === 'mech' && k === 'm')) continue; const d = defs.find(x => x.k === k); ok(d, `${p.id}：条件 ${k} は ${m} に無い`); if (d) ok(d.options ? d.options.some(o => String(o[0]) === String(v)) : v >= d.min && v <= d.max, `${p.id}：${k} = ${v} が範囲の外`); }
}
const lab = (id) => P[id].lab.p, beamOf = (id) => B.beamCase({ ...B.BEAM0, ...lab(id) });
near(beamOf('S-BEA-001').smax, 60e6, 1e-6, 'S-BEA-001 の曲げ応力'); near(Math.abs(beamOf('S-BEA-002').r.Mmax), 1e4, 1e-5, 'S-BEA-002 の固定端モーメント qL²/2'); near(Math.abs(beamOf('S-BEA-004').r.Mmax), 5000, 1e-5, 'S-BEA-004 qL²/8'); near(beamOf('S-BEA-003').S.I, 2.293e-5, 1e-3, 'S-BEA-003 の I');
near(H.hxCase({ ...lab('T-HEX-002') }).Q, 251000, 0.01, 'T-HEX-002 の交換熱量'); near(H.finCase(lab('T-HTR-005')).q, 184, 0.01, 'T-HTR-005 の放熱量'); near(H.hxCase(lab('T-HEX-003')).NTU, 4, 0.001, 'T-HEX-003 の NTU'); near(W.pipeCase(lab('F-PIP-002')).dp, 51600, 0.02, 'F-PIP-002 の圧力損失');
const o = opt.optimize('beam', { ...opt.defaults('beam'), ...lab('M-OPT-005') }, ['b', 'h']); near(o.v.b * o.v.h, 979, 0.01, 'M-OPT-005 の最小の断面積');
// 予想の問題（計算で確かめられるもの）
const b0 = { ...B.BEAM0 }, v = (q) => Math.abs(B.beamCase({ ...b0, ...q }).r.vmax); near(v({ h: 200 }) / v({}), 1 / 8, 1e-4, '高さ2倍でたわみ 1/8'); near(v({ sup: 'fix' }) / v({}), 1 / 4, 1e-4, '両端固定でたわみ 1/4'); near(B.beamCase({ ...b0, mat: 'al' }).smax, B.beamCase(b0).smax, 1e-6, '材料を変えても応力は同じ');
near(beam.shaft({ d: 1, di: 0.5, T: 1 }).tau / beam.shaft({ d: 1, T: 1 }).tau, 16 / 15, 1e-9, '中空軸の応力');
const fem = (sh, kind, div) => F.solveShape(F.shapeState(sh), { w: 0.2, t: 0.01, F: 5000, dir: F.SHAPES[sh].dir, mat: 'steel', kind, div }), s1 = fem('bracket', 'Q4I', 1), s3 = fem('bracket', 'Q4I', 3); ok(s3.smax > 1.2 * s1.smax, 'L 字の角の応力は、細かくすると大きくなる'); ok(Math.abs(s3.r.um / s1.r.um - 1) < 0.05, '変位はほとんど変わらない'); ok(fem('cant', 'T3', 1).r.um < fem('cant', 'Q4I', 1).r.um, '三角形1次要素は固すぎる');
for (const k of Object.keys(F.SHAPES)) { const s = fem(k, 'Q4I', 1); ok(!s.err && s.r, `${k} が解ける：${s.err || ''}`); near(Math.hypot(...s.R), 5000, 1e-6, `${k} の反力`); }
near(F.holeCase({ dw: 0.04, ab: 1, s: 100, kind: 'Q4I', n: 40 }).Kt, 3, 0.03, '小さな円孔の応力集中'); near(F.holeCase({ dw: 0.06, ab: 2, s: 100, kind: 'Q4I', n: 48 }).Kt, 5, 0.04, '楕円孔の応力集中');
{ const c = H.hxCase({ type: 'counter', mh: 1, mc: 1, Thi: 80, Tci: 20, U: 1500, A: 6 }); ok(c.cross, '向流では低温側の出口が高温側の出口より熱くなれる'); const q = (L) => H.finCase({ m: 'al', L, t: 1, h: 50, Tb: 80, Ta: 20 }).q; ok(q(300) / q(200) < 1.01, 'フィンの放熱の頭打ち'); near(W.pipeCase({ fl: 'oil', d: 10, L: 1, V: 4, eps: 0, K: 0 }).dp / W.pipeCase({ fl: 'oil', d: 20, L: 1, V: 1, eps: 0, K: 0 }).dp, 16, 1e-6, '内径半分（流量は同じ）で 16 倍'); const r = W.pipeCase({ fl: 'water', d: 50, L: 100, V: 3, eps: 0.05, K: 0 }).dp / W.pipeCase({ fl: 'water', d: 50, L: 100, V: 1.5, eps: 0.05, K: 0 }).dp; ok(r > 3.5 && r < 4, `乱流で流速2倍の圧力損失 ${r} 倍`); near(V.chCase({ n: 3, end: 'wall', m: 1, k: 400, r: 5 })[1].w, V.chCase({ n: 3, end: 'wall', m: 1, k: 400, r: 1 })[1].w, 1e-9, '節の質量は2次の振動数に影響しない'); ok(V.absCase({ mu: 0.1, g: 1, z: 0, z1: 0 }).pts.some(p => p[1].x1 < 0.05), '減衰のない動吸振器で揺れが 0 になる'); }
{ const drag = (sh) => { const b = W.makeFlow({ sh, Re: 150, D: 14, wall: 0 }); b.step(5000); let s = 0; for (let i = 0; i < 2500; i++) { b.step(); s += b.Fx; } return s / 2500 / (0.5 * b.U ** 2 * 14); }, c = drag('cylinder'), f = drag('foil'); ok(c > 1.4 * f, `円柱の抗力 ${c} は流線形 ${f} より大きい`); }
// 組み立てたモデルの保存・リンク
{ for (const k in mech.PRESETS) { const m = IO.clean(mech.presetModel(k)), r = IO.decode(IO.encode(m)); ok(r && JSON.stringify(r.bodies.map(b => b.nodes)) === JSON.stringify(m.bodies.map(b => b.nodes)) && r.gears.length === m.gears.length, `${k}：リンクにして戻せる`); ok(IO.diagnose(r).dof >= 1, `${k}：リンクから戻したモデルが動く`); }
  ok(IO.decode('こわれた') === null && IO.decode(btoa('{"nodes":1}')) === null && IO.clean(null) === null, '壊れたリンクは開かない'); const x = IO.clean({ nodes: [{ id: '<img>', x: 1, y: 1 }, { id: 'A', x: NaN, y: 0 }, { id: 'B', x: 1e9, y: 0 }, { id: 'C', x: 0, y: 0, fix: 1 }], bodies: [{ id: 'b', type: 'link', nodes: ['B', 'C'], m: -5 }, { id: 'c', type: 'evil', nodes: ['B'] }], motor: { body: 'zz', w: 1 } }); ok(x.nodes.length === 2 && x.nodes[0].x === 20 && x.bodies.length === 1 && x.bodies[0].m > 0 && x.motor === null, 'おかしな値・知らない部品は取り除く'); }
console.log(`実験室と問題のつながり：${n} 件${bad ? `、${bad} 件失敗` : ' OK'}`); process.exitCode = bad ? 1 : 0;
