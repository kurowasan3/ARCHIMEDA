// 設計の比較と最適化。設計の対象ごとに「変数 → 結果と条件」を計算する関数と、最適化・パレート解を探す関数。画面に依らない。
import { MATERIALS, section } from './beam.js';
import { pipe, FLUIDS } from './flow.js';
import { hx } from './heat.js';
import { diffEvo, rng } from './num.js';
export const FILE_VERSION = '0.1.0';

// vars：[鍵, 名前, 単位, 初めの値, 最小, 最大, 刻み]。free：最適化で動かしてよい変数（初めの選択）
// outs：[鍵, 名前, 単位, 向き]。向き -1 小さいほどよい・1 大きいほどよい・0 どちらでもない
// cons：計算結果 o と変数 v から、[名前, はみ出しの割合（0 以下なら満たす）] の並びを返す
export const DESIGNS = {
  beam: {
    name: '両端支持のはり', note: '長方形断面の単純支持はり。中央に集中荷重。自重は無視します。',
    vars: [['L', 'スパン L', 'mm', 1000, 200, 3000, 50], ['P', '中央の荷重 P', 'N', 5000, 100, 30000, 100], ['b', '幅 b', 'mm', 40, 5, 120, 1], ['h', '高さ h', 'mm', 60, 5, 200, 1], ['dmax', '許すたわみ', 'mm', 3, 0.5, 20, 0.5], ['sf', '求める安全率', '', 2, 1, 5, 0.5]],
    mats: true, free: ['b', 'h'], obj: 'm',
    outs: [['m', '質量', 'kg', -1], ['d', 'たわみ', 'mm', -1], ['s', '最大曲げ応力', 'MPa', -1], ['S', '安全率', '', 1], ['cost', '材料費（軟鋼 1 kg = 1）', '', -1]],
    calc: (v, M) => { const { A, I } = section({ type: 'rect', b: v.b / 1e3, h: v.h / 1e3 }), L = v.L / 1e3, m = M.rho * A * L, s = v.P * L / 4 * (v.h / 2e3) / I; return { m, d: v.P * L ** 3 / (48 * M.E * I) * 1e3, s: s / 1e6, S: M.sy / s, cost: m * M.cost }; },
    cons: (o, v) => [['たわみ', o.d / v.dmax - 1], ['強さ（安全率）', v.sf / o.S - 1], ['横倒れ（h ≦ 4b）', v.h / (4 * v.b) - 1]],
  },
  spring: {
    name: '圧縮コイルばね', note: '丸線の円筒コイルばね。両端の座巻きを1巻ずつとします。せん断応力にはワールの修正係数を掛けます。横弾性係数は 78.5 GPa。自由高さは、最大の荷重のときに、密着までたわみの 15 % のすき間が残るように決めます。端の支え方による座屈の違い・へたり・疲労は考えていません。',
    vars: [['F', '最大の荷重 F', 'N', 300, 10, 3000, 10], ['k0', 'ほしいばね定数', 'N/mm', 10, 0.5, 100, 0.5], ['d', '線径 d', 'mm', 4, 1, 14, 0.1], ['D', 'コイル平均径 D', 'mm', 30, 8, 120, 0.5], ['n', '有効巻数 n', '巻', 9, 3, 25, 0.5], ['ta', '許容せん断応力', 'MPa', 600, 200, 900, 10]],
    free: ['d', 'D', 'n'], obj: 'm',
    outs: [['m', '質量', 'kg', -1], ['k', 'ばね定数', 'N/mm', 0], ['t', '最大せん断応力', 'MPa', -1], ['x', '最大たわみ', 'mm', 0], ['H', '密着高さ', 'mm', -1], ['h0', '自由高さ', 'mm', -1], ['C', 'ばね指数 D/d', '', 0], ['fs', 'サージングの固有振動数', 'Hz', 1]],
    calc: (v) => { const G = 78500, C = v.D / v.d, K = (4 * C - 1) / (4 * C - 4) + 0.615 / C, k = G * v.d ** 4 / (8 * v.n * v.D ** 3), m = 7850e-9 * Math.PI * v.d ** 2 / 4 * Math.PI * v.D * (v.n + 2), ma = 7850e-9 * Math.PI * v.d ** 2 / 4 * Math.PI * v.D * v.n; const H = (v.n + 2) * v.d; return { k, t: K * 8 * v.F * v.D / (Math.PI * v.d ** 3), x: v.F / k, H, h0: H + 1.15 * v.F / k, C, m, fs: 0.5 * Math.sqrt(k * 1e3 / ma) }; },
    cons: (o, v) => [['ばね定数（±2%）', Math.abs(o.k / v.k0 - 1) / 0.02 - 1], ['せん断応力', o.t / v.ta - 1], ['ばね指数 4 以上', 4 / o.C - 1], ['ばね指数 12 以下', o.C / 12 - 1], ['座屈しにくい（自由高さ ≦ 4D）', o.h0 / (4 * v.D) - 1]],
  },
  gear: {
    name: '平歯車の対', note: '圧力角 20°の標準平歯車。歯元の曲げはルイスの式、歯面はヘルツの式（鋼どうし）。速度・荷重分布などの係数は1つの動荷重係数にまとめた簡単な見積もりです。',
    vars: [['P', '伝える動力', 'kW', 5, 0.1, 50, 0.1], ['n1', '小歯車の回転数', 'rpm', 1500, 100, 6000, 50], ['u', '歯数比 z₂/z₁', '', 3, 1, 6, 0.1], ['m', 'モジュール m', 'mm', 3, 1, 10, 0.25], ['z1', '小歯車の歯数 z₁', '', 20, 17, 40, 1], ['b', '歯幅 b', 'mm', 30, 5, 120, 1], ['sa', '許容曲げ応力', 'MPa', 200, 50, 500, 10], ['ha', '許容接触応力', 'MPa', 800, 300, 1600, 20]],
    free: ['m', 'z1', 'b'], obj: 'W', int: ['z1'],
    outs: [['W', '質量（2枚）', 'kg', -1], ['sb', '歯元の曲げ応力', 'MPa', -1], ['sh', '歯面の接触応力', 'MPa', -1], ['a', '中心距離', 'mm', -1], ['Ft', '接線力', 'N', 0], ['V', 'ピッチ円の速さ', 'm/s', 0]],
    calc: (v) => { const z2 = Math.round(v.u * v.z1), u = z2 / v.z1, d1 = v.m * v.z1, d2 = v.m * z2, T = v.P * 1e3 / (2 * Math.PI * v.n1 / 60), Ft = 2 * T / (d1 / 1e3), V = Math.PI * d1 / 1e3 * v.n1 / 60, Kv = (6 + V) / 6, Y = Math.PI * (0.154 - 0.912 / v.z1); return { Ft, V, sb: Ft * Kv / (v.b * v.m * Y), sh: 189.8 * 2.495 * Math.sqrt(Ft * Kv * (u + 1) / (v.b * d1 * u)), a: (d1 + d2) / 2, W: 7850e-9 * Math.PI / 4 * (d1 * d1 + d2 * d2) * v.b, z2 }; },
    cons: (o, v) => [['歯元の曲げ', o.sb / v.sa - 1], ['歯面の接触', o.sh / v.ha - 1], ['歯幅 8m 以上', 8 * v.m / v.b - 1], ['歯幅 14m 以下', v.b / (14 * v.m) - 1]],
  },
  pipe: {
    name: 'ポンプと配管', note: 'まっすぐな円管に水を流します。細い管は安いが圧力損失が大きく、太い管は逆。管の費用は内径の 1.3 乗に比例すると仮定し、費用は「円/年」で比べます。',
    vars: [['Q', '流量', 'm³/h', 60, 1, 400, 1], ['L', '長さ', 'm', 200, 10, 2000, 10], ['d', '内径', 'mm', 100, 20, 400, 1], ['eps', '内面の粗さ', 'mm', 0.05, 0, 0.5, 0.01], ['hr', '年間の運転時間', 'h', 4000, 100, 8760, 100], ['ce', '電力の単価', '円/kWh', 25, 5, 60, 1], ['cp', '内径 100 mm の管の費用', '円/(m·年)', 1500, 100, 8000, 100], ['eta', 'ポンプ効率', '', 0.7, 0.3, 0.9, 0.05]],
    free: ['d'], obj: 'C',
    outs: [['C', '年間の費用', '円/年', -1], ['ce', 'うち電力', '円/年', -1], ['cc', 'うち管', '円/年', -1], ['dp', '圧力損失', 'kPa', -1], ['V', '流速', 'm/s', 0], ['Re', 'レイノルズ数', '', 0]],
    calc: (v) => { const p = pipe({ d: v.d / 1e3, L: v.L, Q: v.Q / 3600, nu: FLUIDS.water.nu, rho: FLUIDS.water.rho, eps: v.eps / 1e3 }), ce = p.P / v.eta / 1e3 * v.hr * v.ce, cc = v.cp * v.L * (v.d / 100) ** 1.3; return { C: ce + cc, ce, cc, dp: p.dp / 1e3, V: p.V, Re: p.Re }; },
    cons: (o) => [['流速 3 m/s 以下', o.V / 3 - 1]],
  },
  hx: {
    name: '二重管式熱交換器', note: '内管を高温の水、外側を低温の水が逆向きに流れます。内側の熱伝達率はディッタス・ベルターの式（乱流）、外側は一定値とし、管壁の熱抵抗は無視します。',
    vars: [['mh', '高温側の流量', 'kg/s', 0.5, 0.1, 3, 0.05], ['mc', '低温側の流量', 'kg/s', 0.8, 0.1, 5, 0.05], ['Th', '高温側の入口温度', '℃', 80, 40, 95, 1], ['Tc', '低温側の入口温度', '℃', 20, 5, 35, 1], ['d', '内管の内径', 'mm', 20, 8, 60, 1], ['L', '管の長さ', 'm', 10, 1, 60, 1], ['ho', '外側の熱伝達率', 'W/(m²·K)', 3000, 200, 8000, 100], ['Q0', 'ほしい交換熱量', 'kW', 50, 5, 300, 1]],
    free: ['d', 'L'], obj: 'A',
    outs: [['A', '伝熱面積', 'm²', -1], ['Q', '交換熱量', 'kW', 1], ['Tho', '高温側の出口', '℃', 0], ['Tco', '低温側の出口', '℃', 0], ['U', '熱通過率', 'W/(m²·K)', 1], ['eps', '温度効率 ε', '', 1], ['dp', '内管の圧力損失', 'kPa', -1]],
    calc: (v) => { const nu = 0.47e-6, lam = 0.65, Pr = 3, rho = 983, cp = 4185, d = v.d / 1e3, p = pipe({ d, L: v.L, Q: v.mh / rho, nu, rho }), hi = (p.Re > 2300 ? 0.023 * p.Re ** 0.8 * Pr ** 0.3 : 3.66) * lam / d, U = 1 / (1 / hi + 1 / v.ho), A = Math.PI * d * v.L, r = hx({ type: 'counter', Ch: v.mh * cp, Cc: v.mc * cp, UA: U * A, Thi: v.Th, Tci: v.Tc }); return { A, Q: r.Q / 1e3, Tho: r.Tho, Tco: r.Tco, U, eps: r.eps, dp: p.dp / 1e3 }; },
    cons: (o, v) => [['交換熱量', v.Q0 / Math.max(o.Q, 1e-9) - 1], ['圧力損失 100 kPa 以下', o.dp / 100 - 1]],
  },
};
export const defaults = (id) => Object.fromEntries(DESIGNS[id].vars.map(v => [v[0], v[3]]));
export function evaluate(id, v, mat = 'steel') { const D = DESIGNS[id], o = D.calc(v, MATERIALS[mat]), cons = D.cons(o, v); return { o, cons, ok: cons.every(c => c[1] <= 1e-6) }; }

// free の変数だけを動かして、obj（既定は設計ごとの目的）を良くする。決まった種を使うので、同じ条件なら同じ答え
export function optimize(id, v0, free, mat = 'steel', obj = DESIGNS[id].obj) {
  const D = DESIGNS[id], R = free.map(k => D.vars.find(x => x[0] === k)), dir = -(D.outs.find(x => x[0] === obj) || [0, 0, 0, -1])[3] || 1;
  const put = (x) => { const v = { ...v0 }; free.forEach((k, i) => { v[k] = x[i]; }); return v; };
  const fix = (x) => x.map((y, i) => ((D.int || []).includes(free[i]) ? Math.round(y) : y));
  const f = (x) => { const { o, cons } = evaluate(id, put(x), mat); return { obj: dir * o[obj], viol: cons.reduce((s, c) => s + Math.max(0, c[1]), 0) }; };
  // 条件を満たす範囲が細いとき（ばね定数 ±2 % など）は、1回の探索だと途中の案に集まって止まることがある。
  // 種を変えて4回探し、そのあと最も良い案のまわり（範囲の ±5 %・±1 %）だけを探し直す
  const lo = R.map(x => x[4]), hi = R.map(x => x[5]); let r = null, evals = 0;
  const go = (seed, l, h) => { const q = diffEvo(f, l, h, { fix, seed, pop: 48, gen: 300 }), a = q.viol <= 1e-12; evals += q.evals; if (!r || (a && r.viol <= 1e-12 ? q.obj < r.obj : q.viol < r.viol)) r = q; };
  for (let seed = 1; seed <= 4; seed++) go(seed, lo, hi);
  for (const [seed, w] of [[5, 0.05], [6, 0.01]]) { const c = r.x, near = (s) => c.map((x, i) => Math.min(hi[i], Math.max(lo[i], x + s * w * (hi[i] - lo[i])))); go(seed, near(-1), near(1)); }
  const v = put(r.x);
  return { v, ...evaluate(id, v, mat), evals };
}
// 2つの結果 a・b の折り合い：条件を満たす設計をたくさん作り、どちらかを良くするともう片方が悪くなる設計（パレート解）を選ぶ
export function pareto(id, v0, free, a, b, mat = 'steel', n = 3000) {
  const D = DESIGNS[id], R = free.map(k => D.vars.find(x => x[0] === k)), r = rng(7), dir = (k) => -(D.outs.find(x => x[0] === k) || [0, 0, 0, -1])[3] || 1, da = dir(a), db = dir(b), P = [];
  for (let i = 0; i < n; i++) { const v = { ...v0 }; R.forEach(x => { v[x[0]] = x[4] + (x[5] - x[4]) * r(); if ((D.int || []).includes(x[0])) v[x[0]] = Math.round(v[x[0]]); }); const e = evaluate(id, v, mat); if (e.ok) P.push({ v, a: e.o[a], b: e.o[b] }); }
  const S = [...P].sort((p, q) => da * (p.a - q.a) || db * (p.b - q.b)); let best = Infinity; const front = S.filter(p => { if (db * p.b < best - 1e-12) { best = db * p.b; return true; } return false; });
  return { all: P, front };
}
