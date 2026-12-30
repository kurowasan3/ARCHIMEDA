// 実験室「熱伝導・熱交換」の、ふく射と対流の3画面
import { surface, shields, tube, plate } from './radconv.js';
import { h, controls, readParams, toQuery, outs, assume, quests, chart, sig } from './ui.js';
export const FILE_VERSION = '0.1.0';
const layout = (host, main, side, q) => host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, ...main), h('div', { cls: 'lb side' }, ...side), q));
const line = (a, b, f, n = 80) => Array.from({ length: n + 1 }, (_, i) => { const x = a + (b - a) * i / n; return [x, f(x)]; });

// ---------- ふく射と対流で逃げる熱
export const RAD_DEFS = [{ k: 'Ts', label: '表面の温度', unit: '℃', min: -20, max: 600, step: 1 }, { k: 'Ta', label: 'まわりの壁と空気の温度', unit: '℃', min: -20, max: 500, step: 1 }, { k: 'A', label: '表面積', unit: 'm²', min: 0.01, max: 5, step: 0.01 }, { k: 'eps', label: '表面の放射率', unit: '', min: 0.02, max: 1, step: 0.01 }, { k: 'h', label: '対流の熱伝達率', unit: 'W/(m²·K)', min: 0, max: 100, step: 0.5 }];
export const RAD0 = { Ts: 127, Ta: 27, A: 0.5, eps: 0.8, h: 8 };
export function mountRad(host, api) {
  const v = { ...RAD0 }; readParams(api.params, RAD_DEFS, v); const out = outs(), c1 = chart(240), c2 = chart(200);
  const run = () => {
    const R = surface(v), inn = v.Ts < v.Ta ? '物体が受け取る熱（負の値）' : '', hi = Math.max(v.Ts, v.Ta) + 50, lo = Math.min(v.Ts, v.Ta);
    out.set([{ name: 'ふく射で逃げる熱', v: R.rad, unit: 'W', note: inn || (R.sum ? `合計の ${sig(100 * R.rad / R.sum)} %` : '') }, { name: '対流で逃げる熱', v: R.conv, unit: 'W', note: inn }, { name: '合計', v: R.sum, unit: 'W', note: inn }, { name: '熱伝達率に直したふく射', v: R.hr, unit: 'W/(m²·K)', note: `対流の ${sig(v.h)} と比べる値` }]);
    c1.set({ title: '表面の温度と、逃げる熱 [W]', xl: '表面の温度 [℃]', vx: [{ x: v.Ts, t: 'いま' }], series: [['合計', 'sum'], ['ふく射', 'rad'], ['対流', 'conv']].map(([name, k]) => ({ name, pts: line(lo, hi, t => surface({ ...v, Ts: t })[k]) })) });
    c2.set({ title: '放射率と、逃げる熱の合計 [W]', xl: '表面の放射率', vx: [{ x: v.eps, t: 'いま' }], series: [{ name: '合計', pts: line(0, 1, e => surface({ ...v, eps: e }).sum) }, { name: '対流だけ', dash: 1, pts: line(0, 1, () => R.conv) }] });
  };
  const C = controls(RAD_DEFS, v, run);
  layout(host, [out, c1, c2], [C, assume(['まわりを広い壁に囲まれた、小さな物体です。へこみの無い形で、表面のどこも同じ温度とします。', 'まわりの壁と空気は同じ温度とします。', '放射率は、温度や波長によらず一定とします（灰色の面）。実際には、材料だけでなく、さび・汚れ・塗装・粗さで大きく変わります。', '対流の熱伝達率は入力した値のままで、温度による変化は入っていません。自然対流では、温度差が大きいほど大きくなります。'])],
    quests([{ q: '放射率 0.80 の機器の表面を磨いて 0.10 にすると、逃げる熱の合計は？', c: ['8 分の 1 になる', '6 割弱になる', '変わらない'], a: 1, why: 'ふく射は 8 分の 1 になりますが、対流は変わらないためです。この条件では、磨く前のふく射と対流がほぼ同じ大きさでした。放熱したい機器を磨くと、かえって熱くなります。', set: { ...RAD0, eps: 0.1 } }, { q: '温度差 100 ℃ のまま、表面を 127 → 327 ℃、まわりを 27 → 227 ℃ に上げると、ふく射は？', c: ['変わらない', '4 倍近くになる', '2 倍になる'], a: 1, why: 'ふく射は温度差でなく、絶対温度の 4 乗の差で決まるためです。温度差が同じ対流は変わりません。高温の炉などでは、ふく射が中心になります。', set: { ...RAD0, Ts: 327, Ta: 227 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}

// ---------- 遮へい板
export const SHLD_DEFS = [{ k: 'n', label: '遮へい板の枚数', unit: '枚', min: 0, max: 20, step: 1 }, { k: 'es', label: '遮へい板の放射率（両面）', unit: '', min: 0.02, max: 1, step: 0.01 }, { k: 'e1', label: '高温の板の放射率', unit: '', min: 0.02, max: 1, step: 0.01 }, { k: 'e2', label: '低温の板の放射率', unit: '', min: 0.02, max: 1, step: 0.01 }, { k: 'T1', label: '高温の板の温度', unit: '℃', min: 0, max: 800, step: 1 }, { k: 'T2', label: '低温の板の温度', unit: '℃', min: -200, max: 500, step: 1 }];
export const SHLD0 = { n: 1, es: 0.05, e1: 0.8, e2: 0.8, T1: 127, T2: 27 };
export const shldCase = (v) => shields({ ...v, n: Math.round(v.n) });
export function mountShld(host, api) {
  const v = { ...SHLD0 }; readParams(api.params, SHLD_DEFS, v); v.n = Math.round(v.n); const out = outs(), c1 = chart(220), c2 = chart(220);
  const run = () => {
    const R = shldCase(v), n = Math.round(v.n), f = 1 / R.ratio;
    out.set([{ name: '通る熱', v: Math.abs(R.q), unit: 'W/m²', note: v.T1 >= v.T2 ? '高温の板から低温の板へ、1 m² あたり' : '温度が逆なので、向きも逆' }, { name: '遮へい板が無いとき', v: Math.abs(R.q0), unit: 'W/m²' }, { name: '遮へい板による変化', v: R.ratio, unit: '倍', note: n ? `およそ ${sig(f)} 分の 1` : '遮へい板なし' }, n > 0 && { name: '遮へい板の温度', v: n > 1 ? `${sig(R.T[1])}〜${sig(R.T[n])}` : R.T[1], unit: '℃', note: '出入りする熱が釣り合う温度' }]);
    c1.set({ title: '遮へい板の枚数と、通る熱（無いときを 1 とする）', xl: '遮へい板の枚数', vx: [{ x: n, t: 'いま' }], xlim: [0, 20], ylim: [0, 1.05], series: [{ name: `放射率 ${v.es}`, pts: line(0, 20, x => shields({ ...v, n: Math.round(x) }).ratio, 20) }, { name: '放射率 0.80 の板なら', dash: 1, pts: line(0, 20, x => shields({ ...v, es: 0.8, n: Math.round(x) }).ratio, 20) }] });
    c2.set({ title: '板の温度 [℃]', xl: '左から何枚目の板か（0 = 高温の板）', xlim: [0, n + 1], pts: R.T.length <= 8 ? R.T.map((y, x) => ({ x, y })) : [], series: [{ name: '温度', dash: 1, pts: R.T.map((y, x) => [x, y]) }] });
  };
  const C = controls(SHLD_DEFS, v, run);
  layout(host, [out, c1, c2], [C, assume(['間隔に比べて十分に広い、平行な板です。端から漏れるふく射は入っていません。', '板の間は真空で、対流と空気の熱伝導は無いとします。空気が入ると、熱はずっと多く通ります。', 'どの面も、放射率が温度や波長によらず一定で、どの向きにも一様に反射する面（灰色・拡散面）とします。', '遮へい板は薄く、厚さ方向の温度差は無いとします。板どうしの接触や、板を支える部品を伝わる熱は入っていません。実物の多層の断熱材では、この分だけ性能が下がります。'])],
    quests([{ q: '2枚の板と同じ放射率（0.80）の薄い板を1枚はさむと、通る熱は？', c: ['ほとんど変わらない', '半分になる', '4 分の 1 になる'], a: 1, why: '同じ大きさの抵抗が2つ直列になるためです。薄くて熱をよく伝える金属板でも、ふく射には抵抗になります。同じ板を n 枚入れると、n＋1 分の 1 です。', set: { ...SHLD0, es: 0.8 } }, { q: 'はさむ1枚を、放射率 0.05 の光る膜に変えると、通る熱は？', c: ['半分のまま', '30 分の 1 近くになる', '16 分の 1 になる'], a: 1, why: '光る面はふく射をほとんど出さず、受けたふく射もほとんど反射します。抵抗は 1.5 から 40.5 に増え、通る熱は 27 分の 1 になります。真空断熱に光る膜を重ねる理由です。', set: { ...SHLD0 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}

// ---------- 強制対流
export const CONV_DEFS = [{ k: 'g', label: '流れの形', options: [['tube', '管の中'], ['plate', '平板に沿う流れ']] }, { k: 'V', label: '流速', unit: 'm/s', min: 0.01, max: 50, step: 0.01 }, { k: 'd', label: '管の内径', unit: 'mm', min: 1, max: 200, step: 1 }, { k: 'L', label: '板の長さ（流れの方向）', unit: 'm', min: 0.01, max: 5, step: 0.01 }, { k: 'W', label: '板の幅', unit: 'm', min: 0.01, max: 5, step: 0.01 }, { k: 'dT', label: '表面と流体の温度差', unit: 'K', min: 1, max: 100, step: 1 }, { k: 'nu', label: '動粘性係数', unit: '×10⁻⁶ m²/s', min: 0.1, max: 100, step: 0.01 }, { k: 'k', label: '流体の熱伝導率', unit: 'W/(m·K)', min: 0.01, max: 1, step: 0.001 }, { k: 'Pr', label: 'プラントル数', unit: '', min: 0.6, max: 60, step: 0.01 }];
export const TUBE0 = { g: 'tube', V: 1.5, d: 20, L: 0.5, W: 0.3, dT: 20, nu: 0.8, k: 0.615, Pr: 5.4 }, PLATE0 = { g: 'plate', V: 5, d: 20, L: 0.5, W: 0.3, dT: 40, nu: 16, k: 0.026, Pr: 0.71 };
export const convCase = (v) => { const o = { ...v, d: v.d / 1e3, nu: v.nu / 1e6 }; if (v.g === 'tube') { const R = tube(o); return { ...R, o, Q: R.h * Math.PI * o.d * v.dT }; } const R = plate(o); return { ...R, o, Q: R.h * v.L * v.W * v.dT }; };   // Q：管は 1 m あたり、板は片面の全体
const REG = { lam: '層流', mid: '層流と乱流の間', tur: '乱流' };
export function mountConv(host, api) {
  const v = { ...(api.params.get('g') === 'plate' ? PLATE0 : TUBE0) }; readParams(api.params, CONV_DEFS, v); const out = outs(), c1 = chart(230), c2 = chart(230), box = h('div'), msg = h('p', { cls: 'lb-warn', role: 'alert', hidden: true });
  const run = () => {
    const R = convCase(v), T = v.g === 'tube', far = !T && R.Re > 1e8; msg.hidden = !(T && R.mode === 'mid') && !far; msg.textContent = far ? 'レイノルズ数が 10⁸ を超え、平板の実験式の範囲の外です。下の値は目安にもなりません。' : 'レイノルズ数が 2300〜10000 の間です。流れが定まらず、この画面の式は使えないので、熱伝達率を出しません。';
    const m = 2 * v.V, sw = (o) => convCase({ ...v, ...o }), vx = [{ x: v.V, t: 'いま' }];
    if (T) {
      const ok = R.mode !== 'mid'; out.set([{ name: 'レイノルズ数', v: R.Re, note: REG[R.mode] }, ok && { name: 'ヌセルト数', v: R.Nu, note: R.mode === 'lam' ? '層流では流速によらず一定' : '0.023 Re⁰·⁸ Pr⁰·⁴' }, ok && { name: '熱伝達率', v: R.h, unit: 'W/(m²·K)', note: R.mode === 'tur' ? '10〜20 % ほどの誤差がある' : '' }, ok && { name: '管 1 m あたりに伝わる熱', v: R.Q, unit: 'W', note: `温度差 ${sig(v.dT)} K のとき` }, { name: '管 1 m あたりの損失水頭', v: R.loss, unit: 'm', note: 'なめらかな管。流すのに要る力の目安' }]);
      c1.set({ title: '流速と熱伝達率 [W/(m²·K)]', xl: '流速 [m/s]', vx, xlim: [0, m], series: [{ name: '熱伝達率', pts: line(m / 200, m, V => sw({ V }).h, 199) }] }); c2.set({ title: '流量を変えずに内径を変えたときの熱伝達率 [W/(m²·K)]', xl: '内径 [mm]', vx: [{ x: v.d, t: 'いま' }], series: [{ name: '熱伝達率', pts: line(v.d / 2, 2 * v.d, d => sw({ d, V: v.V * (v.d / d) ** 2 }).h, 120) }] });
    } else {
      out.set([{ name: '後端でのレイノルズ数', v: R.Re, note: R.lam ? '5×10⁵ より小さく、全体が層流' : `前縁から ${sig(R.xc)} m で乱流に移る` }, { name: '板全体の平均の熱伝達率', v: R.h, unit: 'W/(m²·K)', note: `後端での値の ${sig(R.h / R.end)} 倍` }, { name: '後端での熱伝達率', v: R.end, unit: 'W/(m²·K)' }, { name: '片面から逃げる熱', v: R.Q, unit: 'W', note: `温度差 ${sig(v.dT)} K のとき` }]);
      const top = Math.max(3 * R.h, R.lam ? 0 : 1.2 * R.at(R.xc * 1.0001)); c1.set({ title: '場所ごとの熱伝達率 [W/(m²·K)]', xl: '前縁からの距離 [m]', xlim: [0, v.L], ylim: [0, top], series: [{ name: 'その場所の値', pts: line(v.L / 300, v.L, x => R.at(x), 299) }, { name: '板全体の平均', dash: 1, pts: [[0, R.h], [v.L, R.h]] }] }); c2.set({ title: '流速と、板全体の平均の熱伝達率 [W/(m²·K)]', xl: '流速 [m/s]', vx, xlim: [0, m], series: [{ name: '平均', pts: line(m / 200, m, V => sw({ V }).h, 199) }] });
    }
  };
  const build = () => box.replaceChildren(controls(CONV_DEFS.filter(d => v.g === 'tube' ? !['L', 'W'].includes(d.k) : d.k !== 'd'), v, (k) => { if (k === 'g') { Object.assign(v, v.g === 'tube' ? TUBE0 : PLATE0); build(); } run(); }));
  layout(host, [msg, out, c1, c2], [box, assume(['ファンやポンプで流す、強制対流の式です。自然対流には使えません。', '管の中：入口から十分に離れた所です。層流（Re < 2300）は、壁の温度が一定のときの理論値 3.66、乱流（Re > 10000）は、流体を加熱するときの実験式 Nu = 0.023 Re⁰·⁸ Pr⁰·⁴ を使います。', '平板：表面の温度が一定で、前縁から層流が始まり、Re = 5×10⁵ で一度に乱流へ移るとします。実際に移る所は、表面の粗さや流れの乱れで大きく変わります。', '流体の物性値は入力した値のままで、温度による変化は入っていません。初めの値は、管が 30 ℃ くらいの水、平板が 30 ℃ くらいの空気の代表値です。', '実験式には 10〜20 % ほどの誤差があります。管の「1 m あたりに伝わる熱」は、流れ方向に水温が変わらないとした、その場所での値です。'])],
    quests([{ q: '管の中の乱流で、流量を変えずに内径を半分にすると、熱伝達率は？', c: ['2 倍になる', '3.5 倍ほどになる', '変わらない'], a: 1, why: '流速が 4 倍になり、内径も小さくなるためです（2 の 1.8 乗）。そのかわり、1 m あたりの損失水頭は 30 倍近くになります。よく伝わる細い管は、流すのに大きな力が要ります。', set: { ...TUBE0, V: 6, d: 10 } }, { q: '層流の平板で、板の長さを 4 分の 1 に切ると、平均の熱伝達率は？', c: ['変わらない', '2 倍になる', '4 倍になる'], a: 1, why: '前縁では境界層が薄く、熱がよく伝わるためです。平均の熱伝達率は、長さの平方根に反比例します。短いフィンを並べる放熱器は、これを利用しています。', set: { ...PLATE0, L: 0.125 } }], (s) => { Object.assign(v, s); build(); run(); }));
  build(); run(); api.onShare(() => toQuery(Object.fromEntries(Object.entries(v).filter(([k]) => v.g === 'tube' ? !['L', 'W'].includes(k) : k !== 'd'))));
}
