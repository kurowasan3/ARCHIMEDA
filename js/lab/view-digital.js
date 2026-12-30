// 実験室：標本化と計算機制御。振動を飛び飛びに測ったときの見かけと、計算機で動かす制御の安定
import { alias, spectrum, PHASE, plant, charPoly, schur, roots, gainLimit, margin, respond, smooth, settle } from './digital.js';
import { h, controls, readParams, toQuery, outs, assume, quests, chart, shell, sig } from './ui.js';
export const FILE_VERSION = '0.1.0';
const layout = (host, main, side, q) => host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, ...main), h('div', { cls: 'lb side' }, ...side), q));

// ---------- 標本化
export const SMP_DEFS = [{ k: 'f', label: '振動の周波数', unit: 'Hz', min: 1, max: 2000, step: 0.5 }, { k: 'fs', label: '1秒間に測る回数', unit: '回', min: 50, max: 2000, step: 10 }, { k: 'T', label: '測る時間', unit: 's', min: 0.1, max: 4, step: 0.1 }, { k: 'f2', label: 'もう1つの振動の周波数（0 なら無し）', unit: 'Hz', min: 0, max: 2000, step: 0.5 }];
export const SMP0 = { f: 870, fs: 1000, T: 1, f2: 0 };
export const smpCase = (v) => { const A = alias(v.f, v.fs), B = v.f2 > 0 ? alias(v.f2, v.fs) : null, N = Math.max(4, Math.round(v.fs * v.T)), df = v.fs / N, lo = Math.min(A.f, B ? B.f : A.f), hi = Math.max(A.f, B ? B.f : A.f); return { A, B, N, df, lo, hi, limit: v.fs / 2 }; };
function mountSmp(host, api) {
  const v = { ...SMP0 }; readParams(api.params, SMP_DEFS, v); const out = outs(), c1 = chart(230), c2 = chart(210), c3 = chart(210), same = (f) => [f, v.fs - f, v.fs + f].map(x => +x.toFixed(1)).join('・');
  const run = () => {
    const R = smpCase(v), { A, B } = R, name = B ? '1つ目の' : '';
    out.set([{ name: '正しく測れる上限', v: R.limit, unit: 'Hz 未満', note: '1秒間に測る回数の半分' }, { name: `${name}見かけの周波数`, v: A.f, n: 4, unit: 'Hz', st: A.folded ? 'ng' : 'ok', note: A.folded ? `折り返している。${same(A.f)} Hz は、どれも同じ周波数に見える` : '実際の周波数と同じ' }, B && { name: '2つ目の見かけの周波数', v: B.f, n: 4, unit: 'Hz', st: B.folded ? 'ng' : 'ok', note: B.folded ? '折り返している' : '実際の周波数と同じ' }, { name: '周波数の刻み', v: R.df, unit: 'Hz', note: '測る時間の逆数' }, { name: '測った点の数', v: String(R.N), unit: '点' }, B && { name: '見かけの周波数の差', v: R.hi - R.lo, unit: 'Hz', note: R.hi - R.lo >= R.df * (1 - 1e-9) ? '刻み以上なので、別々の成分になる' : '刻みより小さく、見分けられない' }]);
    const span = Math.min(v.T, Math.max(3 / v.fs, Math.min(20 / v.fs, 40 / v.f), 2 / v.f)), n = Math.min(6000, Math.max(200, Math.ceil(v.f * span * 24))), at = (f) => Array.from({ length: n + 1 }, (_, i) => { const t = span * i / n; return [t * 1e3, Math.sin(2 * Math.PI * f * t + PHASE)]; }), M = Math.min(R.N - 1, Math.floor(span * v.fs + 1e-9));
    c1.set({ title: `${name}振動と、測った点`, xl: '時間 [ms]', ylim: [-1.15, 1.15], table: false, tip: false, series: [{ name: '実際の振動', pts: at(v.f) }, ...(A.folded ? [{ name: '見かけの振動', pts: at(A.s), dash: 1 }] : []), { name: '測った点', dots: 3.5, color: '--primary', pts: Array.from({ length: M + 1 }, (_, i) => [i / v.fs * 1e3, Math.sin(2 * Math.PI * v.f * i / v.fs + PHASE)]) }] });
    const w = Math.max(8 * R.df, (R.hi - R.lo) * 0.3), S = spectrum(B ? [v.f, v.f2] : [v.f], v.fs, v.T, R.lo - w, R.hi + w);
    c2.set({ title: '測った値から求めた、周波数ごとの振幅（見かけの周波数の近く）', xl: '周波数 [Hz]', table: false, tip: false, series: [{ name: '振幅', pts: S.pts.flatMap(([x, y]) => [[x, 0], [x, y], [x, 0]]) }] });
    const F = []; for (let i = 0; i * v.fs / 2 < 2000 + v.fs / 2; i++) F.push([i * v.fs / 2, i % 2 ? v.fs / 2 : 0]);
    c3.set({ title: '実際の周波数と、見かけの周波数 [Hz]', xl: '実際の周波数 [Hz]', xlim: [0, 2000], table: false, tip: false, series: [{ name: '見かけの周波数', pts: F }], pts: [{ x: v.f, y: A.f, t: 'いま' }] });
  };
  const C = controls(SMP_DEFS, v, run);
  layout(host, [c1, out, c2, c3], [C, assume(['振動は、振幅 1 の正弦波です。2つ入れたときは、その和を測ります。初めの位相はどちらも 0.3 rad です。', '測る間隔は正確に一定で、測った値の誤差・雑音・丸めは無いとします。', '測る前に速い振動を落とす低域フィルタは入れていません。実際の計測では、折り返しを防ぐために入れます。', '周波数ごとの振幅は、測った値から離散フーリエ変換の定義どおりに計算しています。周波数が刻みのちょうど整数倍でないときは、まわりの周波数にも振幅がもれ、山も低くなります。窓関数は使っていません。', '測る回数のちょうど半分の周波数では、測る瞬間によって振幅が変わり、正しく測れません。'])],
    quests([{ q: '870 Hz の振動を、毎秒 1000 回測ります。何 Hz の振動に見える？', c: ['870 Hz', '500 Hz', '130 Hz'], a: 2, why: '正しく測れるのは 500 Hz 未満です。測るたびに 0.87 周進むのは、0.13 周戻るのと区別できないので、1000 − 870 = 130 Hz に見えます。', set: { f: 870, fs: 1000, T: 1, f2: 0 } }, { q: '24.5 Hz と 25.0 Hz の振動を1秒間測りましたが、見分けられません。どうする？', c: ['1秒間に測る回数を増やす', '測る時間を2秒以上にする', 'どちらでもよい'], a: 1, why: '周波数の刻みは、測る時間の逆数です。1秒なら 1 Hz、2秒なら 0.5 Hz。測る回数を増やしても、測れる上限が上がるだけで、刻みは変わりません。', set: { f: 24.5, f2: 25, fs: 200, T: 2 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}

// ---------- 計算機制御
export const DIG_DEFS = [{ k: 'c', label: '制御する対象', options: [['p1', '一次遅れ 1/(τs＋1)'], ['p2', '積分つき 1/(s(τs＋1))']] }, { k: 'tau', label: '対象の時定数 τ', unit: 's', min: 0.1, max: 20, step: 0.1 }, { k: 'K', label: '比例ゲイン K', unit: '', min: 0.1, max: 100, step: 0.1 }, { k: 'T', label: '制御の周期 T', unit: 's', min: 0.01, max: 5, step: 0.01 }, { k: 'd', label: '計算の遅れ', options: [[0, '無し（測ってすぐに出す）'], [1, '1周期（次の周期に出す）']] }];
export const DIG0 = { c: 'p1', tau: 5, K: 19, T: 0.5, d: 0 };
export const digCase = (v) => { const p = charPoly(v), z = roots(p), i = z.reduce((a, q, j) => (Math.hypot(...q) > Math.hypot(...z[a]) ? j : a), 0); return { a: plant(v).a, stable: schur(p), pole: z[i], rho: Math.hypot(...z[i]), Kmax: gainLimit(v), ...margin(v) }; };
function mountDig(host, api) {
  const v = { ...DIG0 }; readParams(api.params, DIG_DEFS, v); const out = outs(), c1 = chart(240), c2 = chart(170), c3 = chart(200), deg = (x) => (x == null ? '—' : sig(x));
  const run = () => {
    const R = digCase(v), S = respond(v, Math.max(40 * v.T, 6 * settle(v))), big = S.y.findIndex(p => Math.abs(p[1]) > 20), real = Math.abs(R.pole[1]) < 1e-7;
    const end = R.stable || big < 0 ? S.y.at(-1)[0] : Math.max(3 * v.T, S.y[big][0]), cut = (P) => P.filter(p => p[0] <= end * (1 + 1e-9));   // 発散するときは、大きくなる様子が見える所まで描く
    out.set([{ name: '応答', v: R.stable ? '落ち着く' : '発散する', st: R.stable ? 'ok' : 'ng', note: `${R.stable ? '一定の値に近づく' : '振動が大きくなり続ける'}。連続の制御なら、どのゲインでも落ち着く` }, { name: '安定でいられるゲインの上限', v: R.Kmax, note: 'この周期と計算の遅れのとき' }, real && v.c === 'p1' && !v.d ? { name: '1周期ごとの係数 p', v: R.pole[0], note: '|p| が 1 未満なら落ち着く。負なら1周期ごとに上下する' } : { name: '最も大きい極の大きさ', v: R.rho, note: '1 未満なら落ち着く' }, { name: '対象の係数 a = e^(−T/τ)', v: R.a }, { name: '位相余裕', v: deg(R.pmd), unit: R.pmd == null ? '' : '°', st: R.pmd != null && R.pmd <= 0 ? 'ng' : '', note: R.pmd == null ? 'この周期では、ゲインが 1 になる角振動数が無い' : `連続の制御では ${deg(R.pm)}°。遅れからの見積もりは ${deg(R.est)}°` }]);
    c1.set({ title: '目標を 0 から 1 に変えたときの出力', xl: '時間 [s]', xlim: [0, end], series: [{ name: '計算機制御', pts: cut(S.y) }, { name: '連続の制御', dash: 1, pts: Array.from({ length: 601 }, (_, i) => { const t = end * i / 600; return [t, smooth(v, t)]; }) }] });
    c2.set({ title: '計算機が出す操作量 u（1周期のあいだ保つ）', xl: '時間 [s]', xlim: [0, end], table: false, tip: false, series: [{ name: '操作量', pts: cut(S.u) }] });
    const hi = Math.max(2 * v.T, 0.4 * v.tau), L = Array.from({ length: 80 }, (_, i) => { const T = hi * (i + 1) / 80; return [T, gainLimit({ ...v, T })]; });
    c3.set({ title: '制御の周期と、安定でいられるゲインの上限', xl: '制御の周期 [s]', xlim: [0, hi], ylim: [0, Math.max(2 * v.K, 1.5 * R.Kmax)], series: [{ name: 'ゲインの上限', pts: L }], pts: [{ x: v.T, y: v.K, t: 'いま' }] });
  };
  const C = controls(DIG_DEFS, v, run);
  layout(host, [c1, out, c2, c3], [C, assume(['対象の例は、一次遅れが温度や速度、積分つきが位置の制御です。操作量は u = K(目標 − 測った値) です。測った瞬間に計算し、次の周期まで同じ値を保ちます。計算の遅れを1周期にすると、1つ前に計算した値を出します。', '1周期の中の動きは、操作量が一定のときの厳密な解で進めます。時間の刻みによる誤差はありません。', '安定の判定とゲインの上限は、測る時刻だけの式（差分の式）の極が、すべて大きさ 1 未満かで調べます。', '位相余裕の「遅れからの見積もり」は、保持を T/2、計算の遅れを T の遅れとみなした近似です。周期が長いと、厳密な値から離れます。', '測定の雑音・丸め、操作量の上限、摩擦やがたは入っていません。実機ではこれらと、対象の値のずれのために、ゲインに余裕が要ります。実機の安全の判断には使えません。'])],
    quests([{ q: '時定数 5 s の対象を K = 19、周期 0.5 s で制御すると、振れながら落ち着きました。周期を 1 s に延ばすと？', c: ['少し遅くなるだけ', '振動が大きくなり続ける', '変わらない'], a: 1, why: '安定でいられるゲインの上限は、周期 0.5 s では約 20 ですが、1 s では約 10 に下がります。古い測定値をもとに、長く動かし続けるためです。', set: { c: 'p1', tau: 5, K: 19, T: 1, d: 0 } }, { q: '位置の制御で、ゲインと周期を変えずに、計算の遅れだけを1周期に増やすと、目標からの行き過ぎは？', c: ['小さくなる', '変わらない', '大きくなる'], a: 2, why: '遅れの分だけ位相余裕が減るためです。この条件では約 39° から約 28° に減り、振動が続きやすくなります。', set: { c: 'p2', tau: 1, K: 1.414, T: 0.2, d: 1 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v));
}
export function mount(host, ctx) { return shell(host, ctx, { smp: { name: '標本化', mount: mountSmp }, dig: { name: '計算機制御', mount: mountDig } }); }
