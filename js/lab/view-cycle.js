// 実験室：熱サイクル。空気標準サイクル、ヒートポンプと冷凍機、先細ノズル
import { gasCycle, path, heatPump, nozzle } from './cycle.js';
import { h, controls, readParams, toQuery, outs, assume, quests, chart, shell, sig } from './ui.js';
export const FILE_VERSION = '0.1.0';
const layout = (host, main, side, q) => host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, ...main), h('div', { cls: 'lb side' }, ...side), q));
const line = (a, b, f, n = 60) => Array.from({ length: n + 1 }, (_, i) => { const x = a + (b - a) * i / n; return [x, f(x)]; });

// ---------- 空気標準サイクル
const CYC = { otto: 'オットー（ガソリン機関）', diesel: 'ディーゼル', brayton: 'ブレイトン（ガスタービン）' };
export const GAS_DEFS = [{ k: 'c', label: 'サイクル', options: Object.entries(CYC) }, { k: 'eps', label: '圧縮比 ε', unit: '', min: 2, max: 25, step: 0.5 }, { k: 'rp', label: '圧力比', unit: '', min: 2, max: 40, step: 0.5 }, { k: 'T1', label: '圧縮前の温度 T₁', unit: 'K', min: 250, max: 350, step: 5 }, { k: 'T3', label: '最高温度 T₃', unit: 'K', min: 800, max: 2600, step: 50 }, { k: 'k', label: '比熱比 κ', unit: '', min: 1.2, max: 1.67, step: 0.01 }, { k: 'ec', label: '圧縮機の断熱効率', unit: '%', min: 60, max: 100, step: 1 }, { k: 'et', label: 'タービンの断熱効率', unit: '%', min: 60, max: 100, step: 1 }];
export const GAS0 = { c: 'otto', eps: 10, rp: 12, T1: 300, T3: 2000, k: 1.4, ec: 100, et: 100 };
export const gasCase = (v) => gasCycle({ c: v.c, x: v.c === 'brayton' ? v.rp : v.eps, T1: v.T1, T3: v.T3, k: v.k, ec: v.ec / 100, et: v.et / 100 });
function mountGas(host, api) {
  const v = { ...GAS0 }; readParams(api.params, GAS_DEFS, v); const out = outs(), c1 = chart(240), c2 = chart(240), c3 = chart(190), c4 = chart(190), msg = h('p', { cls: 'lb-warn', role: 'alert', hidden: true }), tb = h('div', { cls: 'lb-scroll' }), C = h('div');
  const run = () => {
    const R = gasCase(v), br = v.c === 'brayton', xk = br ? 'rp' : 'eps', xn = br ? '圧力比' : '圧縮比', loss = br && (v.ec < 100 || v.et < 100); msg.hidden = R.ok; for (const e of [c1, c2, tb]) e.hidden = !R.ok;
    if (!R.ok) { msg.textContent = `圧縮だけで ${sig(R.S[1].T)} K になり、最高温度 ${sig(v.T3)} K を超えます。熱を加えられないので、${xn}を下げるか、最高温度を上げてください。`; out.set([]); } else {
      const N = ['1→2 圧縮', '2→3 加熱', '3→4 膨張', '4→1 放熱'], P = N.map((_, i) => path(R, i)), set = (ch, title, xl, f, y0) => ch.set({ title, xl, y0, table: false, tip: false, series: N.map((name, i) => ({ name, pts: P[i].map(f), dash: loss && !(i % 2) })), pts: R.S.map((s, i) => { const [x, y] = f(s); return { x, y, t: String(i + 1) }; }) });
      set(c1, '圧力 [MPa] と体積（囲む面積が正味の仕事）', '1 kg あたりの体積 [m³/kg]', s => [s.v, s.p / 1e6]); set(c2, '温度 [K] とエントロピー', '状態 1 からのエントロピーの増加 [J/(kg·K)]', s => [s.s, s.T], false);
      tb.replaceChildren(h('table', { cls: 'lb-table' }, h('tr', {}, ['状態', '圧力 [kPa]', '温度 [K]', '体積 [m³/kg]'].map(t => h('th', { text: t }))), R.S.map((s, i) => h('tr', {}, [i + 1, sig(s.p / 1e3), sig(s.T), sig(s.v)].map(t => h('td', { text: String(t) }))))));
      out.set([R.w > 0 ? { name: '理論熱効率', v: R.eta * 100, unit: '%', note: `同じ最高・最低温度のカルノーサイクルは ${sig(R.carnot * 100)} %` } : { name: '理論熱効率', v: '仕事が出ない', st: 'ng', note: '圧縮に使う仕事のほうが大きい' }, { name: '正味の仕事', v: R.w / 1e3, unit: 'kJ/kg', note: '空気 1 kg あたり' }, { name: '加えた熱', v: R.q / 1e3, unit: 'kJ/kg', note: `捨てた熱 ${sig(R.out / 1e3)} kJ/kg` }, { name: '圧縮後の温度', v: R.S[1].T, unit: 'K' }, { name: '圧縮後の圧力', v: R.S[1].p / 1e6, unit: 'MPa', note: '初めは 0.1 MPa' }, br ? { name: '圧縮機が使う仕事の割合', v: R.wc / R.wt * 100, unit: '%', note: `タービンの仕事 ${sig(R.wt / 1e3)} kJ/kg のうち` } : { name: '平均有効圧力', v: R.mep / 1e6, unit: 'MPa', note: '正味の仕事 ÷ 体積の変化' }]);
    }
    const d = GAS_DEFS.find(q => q.k === xk), sw = (f) => line(d.min, d.max, x => { const q = gasCase({ ...v, [xk]: x }); return q.ok && q.w > 0 ? f(q) : NaN; }, 120), vx = [{ x: v[xk], t: 'いま' }];
    c3.set({ title: `${xn}を変えたときの理論熱効率 [%]`, xl: xn, xlim: [d.min, d.max], ylim: [0, 100], vx, series: [{ name: '理論熱効率', pts: sw(q => q.eta * 100) }] }); c4.set({ title: `${xn}を変えたときの正味の仕事 [kJ/kg]（最高温度は同じ）`, xl: xn, xlim: [d.min, d.max], vx, series: [{ name: '正味の仕事', pts: sw(q => q.w / 1e3) }] });
  };
  const build = () => C.replaceChildren(controls(GAS_DEFS.filter(d => (v.c === 'brayton' ? d.k !== 'eps' : !['rp', 'ec', 'et'].includes(d.k))), v, (k) => { if (k === 'c') build(); run(); }));
  layout(host, [msg, c1, out, tb, c2, c3, c4], [C, assume(['作動流体は、いつも同じ空気 1 kg（理想気体、気体定数 287 J/(kg·K)）とします。燃焼は、外から熱を加えることで置きかえます。圧縮前の圧力は 100 kPa です。', '比熱は温度によらず一定とします。実際の空気の比熱は高温で大きくなるので、最高温度の高い条件では、効率も圧力も高めに出ます。', 'オットーとディーゼルは可逆断熱の圧縮・膨張です。摩擦、壁へ逃げる熱、燃え残り、吸気・排気の損失は入っていません。実際の機関の効率は、これよりかなり低くなります。', 'ブレイトンでは、断熱効率で圧縮機とタービンの損失を表せます。損失のある過程（破線）は、両端の状態だけが計算の結果で、途中の線は目安です。破線のときは、囲む面積は正味の仕事と一致しません。燃焼器の圧力損失は入っていません。'])],
    quests([{ q: 'オットーサイクルで、圧縮比を変えずに最高温度を上げると、理論熱効率は？', c: ['上がる', '変わらない', '下がる'], a: 1, why: '比熱が一定の空気なら、効率は 1 − ε^(1−κ) で、圧縮比と比熱比だけで決まります。最高温度を上げると、効率は同じまま、1 回りの仕事が増えます。', set: { c: 'otto', eps: 10, T3: 2500, k: 1.4 } }, { q: 'ガスタービンで、入口と最高の温度を変えずに圧力比を上げ続けると、空気 1 kg あたりの正味の仕事は？', c: ['増え続ける', 'ある圧力比で最大になり、その後は減る', '変わらない'], a: 1, why: '圧力比を上げると圧縮後の温度が最高温度に近づき、加えられる熱が減るためです。損失が無ければ、圧縮後の温度が √(T₁T₃) のとき最大になります。効率が最大になる圧力比とは別です。', set: { c: 'brayton', rp: 12, T1: 300, T3: 1400, k: 1.4, ec: 100, et: 100 } }, { q: '圧縮機とタービンの断熱効率をどちらも 85 % にすると、正味の仕事は、損失が無いときと比べて？', c: ['約 15 % 減る', '3 割以上減る', 'ほとんど変わらない'], a: 1, why: 'タービンの仕事の 4 割ほどを圧縮機が使うので、両方の損失が、差である正味の仕事に大きく効きます。この条件では約 40 % 減ります。', set: { c: 'brayton', rp: 12, T1: 300, T3: 1400, k: 1.4, ec: 85, et: 85 } }], (s) => { Object.assign(v, s); build(); run(); }));
  build(); run(); api.onShare(() => toQuery(v));
}

// ---------- ヒートポンプと冷凍機
export const HP_DEFS = [{ k: 'use', label: '使い方', options: [['heat', '暖房（高温側へ熱を渡す）'], ['cool', '冷房・冷凍（低温側から熱を奪う）']] }, { k: 'TL', label: '低温側の温度', unit: '℃', min: -40, max: 20, step: 1 }, { k: 'TH', label: '高温側の温度', unit: '℃', min: 21, max: 80, step: 1 }, { k: 'Q', label: '必要な熱（渡す・奪う）', unit: 'kW', min: 0.5, max: 20, step: 0.1 }, { k: 'f', label: '可逆の場合に対する性能係数の割合', unit: '%', min: 10, max: 100, step: 1 }];
export const HP0 = { use: 'heat', TL: 2, TH: 22, Q: 4, f: 35 };
export const hpCase = (v) => heatPump({ use: v.use, TL: v.TL + 273.15, TH: v.TH + 273.15, Q: v.Q * 1e3, f: v.f / 100 });
function mountHp(host, api) {
  const v = { ...HP0 }; readParams(api.params, HP_DEFS, v); const out = outs(), c1 = chart(210), c2 = chart(190);
  const run = () => { const R = hpCase(v), heat = v.use === 'heat', k = heat ? 'TL' : 'TH', d = HP_DEFS.find(x => x.k === k), n = d.label, sw = (f) => line(d.min, d.max, x => f(hpCase({ ...v, [k]: x }))), vx = [{ x: v[k], t: 'いま' }];
    out.set([{ name: '性能係数（COP）', v: R.cop, note: `可逆なら ${sig(R.rev)}` }, { name: '必要な電力', v: R.W / 1e3, unit: 'kW', note: heat ? `電気ヒータなら ${sig(v.Q)} kW` : '' }, { name: heat ? '低温側からくみ上げる熱' : '高温側へ捨てる熱', v: (heat ? R.QL : R.QH) / 1e3, unit: 'kW', note: heat ? '渡す熱 − 電力' : '奪う熱 ＋ 電力' }, { name: 'エントロピーの増える速さ', v: Math.abs(R.Sgen) < 1e-9 ? 0 : R.Sgen, unit: 'W/K', note: v.f === 100 ? '可逆なので 0' : '0 より大きい（元に戻せない変化）' }]);
    c1.set({ title: `${n}を変えたときの性能係数`, xl: `${n} [℃]`, vx, series: [{ name: '実際', pts: sw(r => r.cop) }, { name: '可逆（これより良くはできない）', pts: sw(r => r.rev), dash: 1 }] }); c2.set({ title: `${n}を変えたときの必要な電力 [kW]`, xl: `${n} [℃]`, vx, series: [{ name: '必要な電力', pts: sw(r => r.W / 1e3) }] }); };
  const C = controls(HP_DEFS, v, run);
  layout(host, [c1, out, c2], [C, assume(['部屋と外気の温度は一定とし、2つの熱源の間だけで熱をやりとりする定常運転です。', '可逆の性能係数は、暖房で T_H/(T_H − T_L)、冷房で T_L/(T_H − T_L)（温度は K）です。', '実際の性能係数は、可逆の場合に対する割合を一定として見積もります。実機では、温度・負荷・霜取りによって割合も変わります。冷媒の状態変化は計算していません。'])],
    quests([{ q: '暖房で、外の気温が下がると、同じ熱を部屋に渡すのに必要な電力は？', c: ['増える', '変わらない', '減る'], a: 0, why: '温度差が大きいほど、熱をくみ上げるのに仕事が要ります。可逆な場合でも T_H/(T_H − T_L) が小さくなります。', set: { use: 'heat', TL: -15, TH: 22, Q: 4, f: 35 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}

// ---------- 先細ノズル
export const NOZ_DEFS = [{ k: 'p0', label: 'よどみ圧力 p₀（絶対圧）', unit: 'kPa', min: 100, max: 2000, step: 10 }, { k: 'T0', label: 'よどみ温度 T₀', unit: 'K', min: 250, max: 1500, step: 10 }, { k: 'r', label: '背圧 / よどみ圧力', unit: '', min: 0.02, max: 0.99, step: 0.01 }, { k: 'A', label: '出口の面積', unit: 'mm²', min: 1, max: 2000, step: 1 }, { k: 'k', label: '比熱比 κ', unit: '', min: 1.2, max: 1.67, step: 0.01 }];
export const NOZ0 = { p0: 500, T0: 300, r: 0.7, A: 100, k: 1.4 };
export const nozCase = (v) => nozzle({ p0: v.p0 * 1e3, T0: v.T0, pb: v.r * v.p0 * 1e3, A: v.A / 1e6, k: v.k });
function mountNoz(host, api) {
  const v = { ...NOZ0 }; readParams(api.params, NOZ_DEFS, v); const out = outs(), c1 = chart(210), c2 = chart(190);
  const run = () => { const R = nozCase(v), sw = (f) => line(0.02, 0.99, r => f(nozCase({ ...v, r })), 97), vx = [{ x: v.r, t: 'いま' }];
    out.set([{ name: '質量流量', v: R.m, unit: 'kg/s', note: R.choked ? '背圧を下げても、これ以上増えない（閉そく）' : '背圧を下げると増える' }, { name: '出口の流速', v: R.V, unit: 'm/s', note: `そこでの音速 ${sig(R.a)} m/s` }, { name: '出口のマッハ数', v: R.M }, { name: '出口の圧力', v: R.p / 1e3, unit: 'kPa', note: `背圧 ${sig(v.r * v.p0)} kPa${R.choked ? '。残りの圧力は、出口の外で下がる' : 'と同じ'}` }, { name: '出口の温度', v: R.T, unit: 'K' }, { name: '臨界圧力比', v: R.crit, note: 'これより低い背圧で音速になる' }]);
    c1.set({ title: '背圧を変えたときの質量流量 [kg/s]', xl: '背圧 / よどみ圧力', vx, series: [{ name: '質量流量', pts: sw(r => r.m) }] }); c2.set({ title: '背圧を変えたときの出口の流速 [m/s]', xl: '背圧 / よどみ圧力', vx, series: [{ name: '出口の流速', pts: sw(r => r.V) }, { name: 'そこでの音速', pts: sw(r => r.a), dash: 1 }] }); };
  const C = controls(NOZ_DEFS, v, run);
  layout(host, [c1, out, c2], [C, assume(['出口に向かって細くなるだけのノズル（先細ノズル）です。広がる部分があるノズル（ラバルノズル）は扱いません。', '気体定数 287 J/(kg·K) の理想気体が、摩擦も熱の出入りも無い可逆断熱で流れるとします。比熱は一定です。', '実際の流量は、壁の近くの遅い流れや縮流のため、これより少なくなります（流量係数）。安全弁などの容量の決定には使えません。'])],
    quests([{ q: '背圧をよどみ圧力の 0.5 倍から 0.1 倍に下げると、先細ノズルの質量流量は？（κ = 1.4）', c: ['大きく増える', '変わらない', '減る'], a: 1, why: '背圧がよどみ圧力の 0.528 倍より低いと、出口はもう音速です。背圧の変化は音速で伝わるので、上流に届かず、流量は変わりません。', set: { p0: 500, T0: 300, r: 0.1, k: 1.4 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}
export function mount(host, ctx) { return shell(host, ctx, { gas: { name: '空気標準サイクル', mount: mountGas }, hp: { name: 'ヒートポンプと冷凍機', mount: mountHp }, noz: { name: '先細ノズル', mount: mountNoz } }); }
