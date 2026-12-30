// 実験室「流れ」の、ポンプの2画面：運転点と、吸込み（キャビテーション）
import { curve, operate, suction } from './pump.js';
import { h, controls, readParams, toQuery, outs, assume, quests, chart, sig } from './ui.js';
export const FILE_VERSION = '0.1.0';
const layout = (host, main, side, q) => host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, ...main), h('div', { cls: 'lb side' }, ...side), q));
const line = (a, b, f, n = 80) => Array.from({ length: n + 1 }, (_, i) => { const x = a + (b - a) * i / n; return [x, f(x)]; });

export const PUMP_DEFS = [{ k: 'how', label: 'ポンプ', options: [['one', '1台'], ['par', '同じ物を2台並列'], ['ser', '同じ物を2台直列']] }, { k: 'H0', label: '流量 0 での揚程（1台）', unit: 'm', min: 5, max: 100, step: 1 }, { k: 'a', label: '揚程の下がり方 a（1台）', unit: 'm/(L/s)²', min: 0.005, max: 1, step: 0.005 }, { k: 's', label: '回転数（定格を 100 とする）', unit: '%', min: 40, max: 120, step: 1 }, { k: 'z', label: '送り先との高さの差', unit: 'm', min: 0, max: 80, step: 0.5 }, { k: 'r', label: '管路の損失の係数 r', unit: 'm/(L/s)²', min: 0.005, max: 2, step: 0.005 }, { k: 'eta', label: 'ポンプの効率', unit: '%', min: 20, max: 90, step: 1 }];
export const PUMP0 = { how: 'one', H0: 32, a: 0.05, s: 100, z: 12, r: 0.15, eta: 70 };
export const pumpCase = (v) => operate({ ...v, s: v.s / 100, eta: v.eta / 100 });
export function mountPump(host, api) {
  const v = { ...PUMP0 }; readParams(api.params, PUMP_DEFS, v); const out = outs(), c1 = chart(260), c2 = chart(190), c3 = chart(190), msg = h('p', { cls: 'lb-warn', role: 'alert', hidden: true });
  const run = () => {
    const R = pumpCase(v), one = pumpCase({ ...v, how: 'one' }), two = v.how !== 'one', C = curve({ ...v, s: v.s / 100 }), D = curve({ ...v, how: 'one', s: v.s / 100 }), qm = Math.max(1, 1.15 * Math.sqrt(C.A / C.B), two ? 1.15 * Math.sqrt(D.A / D.B) : 0), q = Math.min(qm, Math.max(2 * (R.Q || one.Q), qm / 4)), up = (A, B) => line(0, q, x => (A - B * x * x >= 0 ? A - B * x * x : NaN));
    msg.hidden = R.ok; msg.textContent = `ポンプの出せる揚程は最大 ${sig(R.A)} m で、高さの差 ${sig(v.z)} m に届きません。水は送れません。`;
    out.set(R.ok ? [{ name: two ? '合計の流量' : '流量', v: R.Q, unit: 'L/s', note: two ? (one.ok ? `1台のときの ${sig(R.Q / one.Q)} 倍` : '1台では送れない') : `1時間に ${sig(R.Q * 3.6)} m³` }, { name: two ? '合計の揚程' : '揚程', v: R.H, unit: 'm', note: `高さの差 ${sig(v.z)} m ＋ 損失 ${sig(R.loss)} m` }, { name: two ? '2台の軸動力の合計' : '軸動力', v: R.P / 1e3, unit: 'kW', note: '水に渡す動力 ÷ 効率' }, { name: '1 m³ を送る仕事', v: R.e, unit: 'Wh/m³', note: '軸動力 ÷ 流量' }, two && { name: '1台あたり', v: `${sig(R.each.Q)} L/s・${sig(R.each.H)} m` }] : [{ name: '流量', v: 0, unit: 'L/s', st: 'ng', note: '揚程が足りない' }]);
    c1.set({ title: 'ポンプの揚程と、管路に必要な揚程 [m]', xl: '流量 [L/s]', xlim: [0, q], ylim: [0, 1.1 * Math.max(R.A, v.z, R.H)], pts: R.ok ? [{ x: R.Q, y: R.H, t: '運転点' }] : [], series: [{ name: two ? 'ポンプ（2台）' : 'ポンプ', pts: up(C.A, C.B) }, { name: '管路に必要な揚程', pts: line(0, q, x => v.z + v.r * x * x) }, ...(two ? [{ name: 'ポンプ（1台）', dash: 1, pts: up(D.A, D.B) }] : [])] });
    const vx = [{ x: v.s, t: 'いま' }], sw = (f) => line(40, 120, s => { const x = pumpCase({ ...v, s }); return x.ok ? f(x) : 0; }, 160);
    c2.set({ title: '回転数を変えたときの流量 [L/s]', xl: '回転数 [%]', vx, series: [{ name: '流量', pts: sw(x => x.Q) }] }); c3.set({ title: '回転数を変えたときの軸動力 [kW]', xl: '回転数 [%]', vx, series: [{ name: '軸動力', pts: sw(x => x.P / 1e3) }] });
  };
  const C = controls(PUMP_DEFS, v, run);
  layout(host, [msg, c1, out, c2, c3], [C, assume(['ポンプの揚程は H = H₀ − aQ²、管路に必要な揚程は 高さの差 ＋ rQ² とします（Q は L/s）。どちらの水槽も大気に開いています。管路は、流量によらず管摩擦係数が一定とみなした形です。', '水の密度は 1000 kg/m³、重力加速度は 9.81 m/s² です。', '並列は、同じ揚程で流量を足し、直列は、同じ流量で揚程を足します。2台の特性はまったく同じで、合流の損失は無いとします。', '回転数を変えたときは、相似則（流量は回転数に、揚程は回転数の2乗に比例）で揚程曲線を動かします。', '効率は、流量と回転数によらず一定とします。実際には、効率は最高になる流量から離れると下がるので、軸動力は違ってきます。キャビテーションは、この画面では見ていません。'])],
    quests([{ q: '同じポンプをもう1台、並列に足します。管路はそのままです。合計の流量は？', c: ['2 倍になる', '1 割ほど増える', '変わらない'], a: 1, why: '流量が増えると管路の損失が2乗で増えるためです。この条件では損失の大半が管路にあるので、10 L/s が 11.1 L/s になるだけです。管路の損失の係数を小さくすると、並列の効果が大きくなります。', set: { ...PUMP0, how: 'par' } }, { q: '高さ 12 m へ送っているポンプの回転数を 80 % に下げると、流量は？', c: ['ちょうど 80 % になる', '80 % より少なくなる', '変わらない'], a: 1, why: 'ポンプの揚程は 64 % に下がりますが、高さの差 12 m は変わらないためです。流量は約 65 % になります。高さの差が無い管路なら、ちょうど 80 % です。', set: { ...PUMP0, s: 80 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}

export const NPSH_DEFS = [{ k: 't', label: '水の温度', unit: '℃', min: 0, max: 100, step: 1 }, { k: 'pa', label: '水面の圧力（絶対圧）', unit: 'kPa', min: 50, max: 200, step: 0.1 }, { k: 'z', label: '水面からポンプまでの高さ（下なら負）', unit: 'm', min: -10, max: 10, step: 0.1 }, { k: 'hl', label: '吸込み管の損失', unit: 'm', min: 0, max: 5, step: 0.1 }, { k: 'req', label: 'ポンプの必要 NPSH', unit: 'm', min: 0.5, max: 10, step: 0.1 }, { k: 'm', label: '余裕', unit: 'm', min: 0, max: 3, step: 0.1 }];
export const NPSH0 = { t: 20, pa: 101.3, z: 3, hl: 1.2, req: 4, m: 0.5 };
export function mountNpsh(host, api) {
  const v = { ...NPSH0 }; readParams(api.params, NPSH_DEFS, v); const out = outs(), c1 = chart(240), c2 = chart(240);
  const run = () => {
    const R = suction(v), vx = [{ x: v.t, t: 'いま' }], sw = (f) => line(0, 100, t => f(suction({ ...v, t })), 100), need = v.req + v.m;
    out.set([{ name: '有効 NPSH', v: R.av, unit: 'm', st: R.ok ? 'ok' : 'ng', note: R.ok ? `必要 NPSH ＋ 余裕 = ${sig(need)} m を満たす` : R.short ? '必要 NPSH より小さく、キャビテーションが起きる' : '必要 NPSH は満たすが、余裕が足りない' }, { name: 'ポンプの高さの上限', v: R.zmax, unit: 'm', note: R.zmax < 0 ? '負なので、水面より低く置く' : '水面より上' }, { name: '飽和蒸気圧', v: R.pv, unit: 'kPa', note: 'この圧力まで下がると沸く' }, { name: '水の密度', v: R.rho, n: 4, unit: 'kg/m³' }]);
    c1.set({ title: '水の温度と NPSH [m]', xl: '水の温度 [℃]', vx, pts: [{ x: v.t, y: R.av }], series: [{ name: '有効 NPSH', pts: sw(x => x.av) }, { name: '必要 NPSH ＋ 余裕', dash: 1, pts: sw(() => need) }] });
    c2.set({ title: '水の温度と、ポンプの高さの上限 [m]', xl: '水の温度 [℃]', vx, pts: [{ x: v.t, y: v.z, t: 'ポンプ' }], series: [{ name: '高さの上限', pts: sw(x => x.zmax) }, { name: '水面', dash: 1, pts: sw(() => 0) }] });
  };
  const C = controls(NPSH_DEFS, v, run);
  layout(host, [c1, out, c2], [C, assume(['有効 NPSH は、（水面の圧力 − 飽和蒸気圧）÷（密度 × 重力加速度）− ポンプの高さ − 吸込み管の損失 です。', '飽和蒸気圧はバックの式、密度は1気圧での近似式で、温度から計算します。0〜100 ℃ の純水だけに使えます。', '吸込み管の損失と必要 NPSH は、いまの流量での値を入れます。どちらも、流量が増えると大きくなります。', '必要 NPSH は、ポンプの性能が少し下がり始める所で決めた値が普通で、それより手前でも泡はでき始めます。余裕の大きさは、ポンプのメーカーの指示に従ってください。水に溶けた空気の影響は入っていません。'])],
    quests([{ q: '20 ℃ の水なら、水面より 3 m 上のポンプで吸い上げられました。90 ℃ の湯に変えると？', c: ['同じように吸い上げられる', 'ポンプを水面より下に置かないと、泡ができる', '3 m より高くても吸い上げられる'], a: 1, why: '90 ℃ の水は約 70 kPa で沸きます。大気圧との差が小さく、吸い上げて圧力が下がるとすぐに沸くためです。この条件では、水面より 2.4 m ほど下に置く必要があります。', set: { ...NPSH0, t: 90 } }, { q: '20 ℃ の水を吸い上げるポンプを、気圧が 70 kPa の高地で使うと、置ける高さの上限は？', c: ['変わらない', '3 m ほど低くなる', '高くなる'], a: 1, why: '水を押し上げているのは大気圧なので、気圧が 31.3 kPa 下がると、その分の水の高さ 3.2 m だけ上限が下がります。', set: { ...NPSH0, z: 1, pa: 70 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}
