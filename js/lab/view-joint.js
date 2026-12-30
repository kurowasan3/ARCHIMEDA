// 実験室：はめあいと溶接継手。寸法のばらつきとしめしろ・圧入で伝えるトルク、すみ肉溶接の応力
import { fitRange, press, weld, need, STEEL } from './joint.js';
import { h, css, controls, readParams, toQuery, outs, assume, quests, chart, stage, shell, sig } from './ui.js';
export const FILE_VERSION = '0.1.0';
const layout = (host, main, side, q) => host.replaceChildren(h('div', { cls: 'lb wide' }, h('div', { cls: 'lb main' }, ...main), h('div', { cls: 'lb side' }, ...side), q));
const line = (a, b, f, n = 80) => Array.from({ length: n + 1 }, (_, i) => { const x = a + (b - a) * i / n; return [x, f(x)]; });

// ---------- はめあいと圧入
const um = (k, label) => ({ k, label, unit: 'μm', min: -200, max: 200, step: 1 });
export const FIT_DEFS = [{ k: 'd', label: '基準の直径 d', unit: 'mm', min: 10, max: 200, step: 1 }, um('h1', '穴のずれの下限'), um('h2', '穴のずれの上限'), um('s1', '軸のずれの下限'), um('s2', '軸のずれの上限'), { k: 'D', label: 'ハブの外径 D', unit: 'mm', min: 12, max: 500, step: 1 }, { k: 'di', label: '軸の内径（0 なら中実）', unit: 'mm', min: 0, max: 190, step: 1 }, { k: 'L', label: 'はめあいの長さ', unit: 'mm', min: 5, max: 300, step: 1 }, { k: 'mu', label: '接触面の摩擦係数', unit: '', min: 0.02, max: 0.3, step: 0.01 }, { k: 'sy', label: '材料の降伏応力', unit: 'MPa', min: 100, max: 1000, step: 10 }];
export const FIT0 = { d: 50, h1: 0, h2: 25, s1: 26, s2: 42, D: 100, di: 0, L: 40, mu: 0.12, sy: 300 };
export const fitCase = (v) => { const R = fitRange(v), g = (um) => press({ ...v, delta: um / 1e3 }), ok = v.D > v.d && v.di < v.d; return { ...R, ok, lo: ok ? g(-R.cmax) : null, hi: ok ? g(-R.cmin) : null, dT: Math.max(0, -R.cmin) / 1e3 / (STEEL.alpha * v.d) }; };
const KIND = { clear: 'すきまばめ', tight: 'しまりばめ', mid: '中間ばめ' };
function mountFit(host, api) {
  const v = { ...FIT0 }; readParams(api.params, FIT_DEFS, v); const out = outs(), c1 = chart(220), c2 = chart(200), msg = h('p', { cls: 'lb-warn', role: 'alert', hidden: true }); let R = fitCase(v);
  const st = stage((c, W, H) => {   // 許される寸法の範囲の図
    const all = [...R.H, ...R.S, 0], lo = Math.min(...all), hi = Math.max(...all), pad = 26, Y = (y) => pad + (hi - y) / (hi - lo || 1) * (H - 2 * pad), box = (x, w, [a, b], col, name) => { c.fillStyle = css(col); c.globalAlpha = 0.25; c.fillRect(x, Y(b), w, Math.max(2, Y(a) - Y(b))); c.globalAlpha = 1; c.strokeStyle = css(col); c.lineWidth = 2; c.strokeRect(x, Y(b), w, Math.max(2, Y(a) - Y(b))); c.fillStyle = css('--text'); c.textAlign = 'center'; const t = (y) => `${y > 0 ? '+' : ''}${+y.toFixed(1)}`; c.fillText(t(b), x + w / 2, Y(b) - 6); if (b !== a) c.fillText(t(a), x + w / 2, Y(a) + 15); c.textAlign = 'left'; c.fillText(name, x + w + 8, (Y(a) + Y(b)) / 2 + 4); };
    c.strokeStyle = css('--chart-axis'); c.setLineDash([5, 4]); c.lineWidth = 1; c.beginPath(); c.moveTo(8, Y(0)); c.lineTo(W - 8, Y(0)); c.stroke(); c.setLineDash([]); c.fillStyle = css('--text-2'); c.textAlign = 'left'; c.fillText('基準', 8, Y(0) - 5);
    box(W * 0.2, W * 0.17, R.H, '--s1', '穴'); box(W * 0.6, W * 0.17, R.S, '--s2', '軸');
  }, { ratio: 0.5, min: 190, max: 300, label: '穴と軸の、許される寸法の範囲 [μm]' });
  const run = () => {
    R = fitCase(v); const tight = R.cmin < 0, bad = R.ok && tight && Math.max(R.hi.eqHub, R.hi.eqShaft) > v.sy, show = R.ok && tight; msg.hidden = R.ok && !bad; msg.textContent = !R.ok ? 'ハブの外径は基準の直径より大きく、軸の内径は小さくしてください。' : `最大しめしろのとき、相当応力が降伏応力 ${sig(v.sy)} MPa を超えます。弾性の式は使えず、下の圧力・トルク・応力は正しくありません。`;
    const um = (x) => `${+Math.abs(x).toFixed(1)}`;
    out.set([{ name: 'はめあいの種類', v: KIND[R.kind], note: R.kind === 'clear' ? 'どの組み合わせでも、しめしろにならない' : R.kind === 'tight' ? 'どの組み合わせでも、すき間ができない' : '部品によって、すき間にもしめしろにもなる' }, { name: R.kind === 'tight' ? '最小しめしろ' : '最大すき間', v: um(R.cmax), unit: 'μm', note: '穴が最大で、軸が最小' }, { name: tight ? '最大しめしろ' : '最小すき間', v: um(R.cmin), unit: 'μm', note: '穴が最小で、軸が最大' },
      show && { name: '接触面の圧力', v: R.kind === 'tight' ? `${sig(R.lo.p)}〜${sig(R.hi.p)}` : `0〜${sig(R.hi.p)}`, unit: 'MPa' }, show && { name: '必ず伝えられるトルク', v: R.lo.T / 1e3, unit: 'N·m', st: R.lo.T > 0 ? '' : 'ng', note: R.lo.T > 0 ? `最小しめしろのとき。最大なら ${sig(R.hi.T / 1e3)} N·m` : 'しめしろの無い組み合わせがあり、伝えられない' }, show && { name: 'ハブの内面の円周方向の応力', v: R.hi.sh, unit: 'MPa', note: '最大しめしろのとき（引張）' }, show && { name: '相当応力の最大', v: Math.max(R.hi.eqHub, R.hi.eqShaft), unit: 'MPa', st: bad ? 'ng' : 'ok', note: `${R.hi.eqHub >= R.hi.eqShaft ? 'ハブ' : '軸'}の内面。降伏応力の ${sig(100 * Math.max(R.hi.eqHub, R.hi.eqShaft) / v.sy)} %` }, show && { name: '焼きばめに要る温度差', v: R.dT, unit: '℃', note: '最大しめしろを、ハブの熱膨張だけで無くすとき' }]);
    st.paint(); c1.hidden = c2.hidden = !show; if (!show) return;
    const rs = [v.di / 2, v.d / 2, v.D / 2], a = line(rs[0], rs[1], r => r, 60).map(p => R.hi.shaft(p[0])), b = line(rs[1], rs[2], r => r, 60).map(p => R.hi.hub(p[0])), mk = (k) => [...a.map(s => [s.r, s[k]]), [rs[1], NaN], ...b.map(s => [s.r, s[k]])];
    c1.set({ title: '最大しめしろのときの応力 [MPa]（正が引張）', xl: '中心からの距離 [mm]', table: false, tip: false, vx: [{ x: rs[1], t: '接触面' }], series: [{ name: '円周方向', pts: mk('st') }, { name: '半径方向', pts: mk('sr') }] });
    const m = Math.max(10, -R.cmin * 1.3), T = (x) => press({ ...v, delta: x / 1e3 }).T / 1e3; c2.set({ title: 'しめしろと、滑らずに伝えられるトルク [N·m]', xl: 'しめしろ（直径）[μm]', series: [{ name: 'トルク', pts: line(0, m, T) }], pts: R.cmax < 0 && R.cmax !== R.cmin ? [{ x: -R.cmax, y: T(-R.cmax), t: '最小' }, { x: -R.cmin, y: T(-R.cmin), t: '最大' }] : [{ x: -R.cmin, y: T(-R.cmin), t: '最大' }] });
  };
  const C = controls(FIT_DEFS, v, run);
  layout(host, [msg, h('div', {}, h('p', { cls: 'lb-cap', text: '穴と軸の、許される寸法の範囲（基準からのずれ [μm]）' }), st), out, c1, c2], [C, assume(['軸とハブは同じ鋼（縦弾性係数 206 GPa、線膨張係数 11.7×10⁻⁶ /K）で、降伏しない範囲の弾性変形とします。', '応力は厚肉円筒の式（ラーメの式）で、軸方向の応力は 0 とします。ハブの端では、これより大きな応力が集まります。端の応力集中は入っていません。', '相当応力は、最大せん断応力説（トレスカ）で求めます。', '表面の粗さがつぶれてしめしろが減ること、回転による遠心力、温度差、繰返し荷重での表面の傷み（フレッティング）は入っていません。摩擦係数は、油や表面の状態で大きく変わります。', '寸法のずれは自由に入力します。規格の公差の記号や表は使っていません。'])],
    quests([{ q: '圧入のしめしろが半分になると、滑らずに伝えられるトルクは？', c: ['変わらない', '半分になる', '4 分の 1 になる'], a: 1, why: '接触面の圧力はしめしろに比例し、摩擦力とトルクは圧力に比例します。寸法のばらつきで、しめしろの小さい組み合わせになると、伝えられるトルクも小さくなります。', set: { ...FIT0, h1: 0, h2: 0, s1: 15, s2: 30 } }, { q: 'しめしろを変えずに、ハブの外径を直径の 2 倍から 4 倍に太くすると、伝えられるトルクは？', c: ['4 倍になる', '25 % 増える', '変わらない'], a: 1, why: 'ハブの外側は応力が小さく、太くしても圧力はあまり上がらないためです。中実の軸では、圧力は 1 − (d/D)² に比例し、0.75 から 0.94 に増えるだけです。', set: { ...FIT0, D: 200 } }], (s) => { Object.assign(v, s); C.sync(); run(); }));
  run(); api.onShare(() => toQuery(v)); return () => st.destroy();
}

// ---------- すみ肉溶接
export const WELD_DEFS = [{ k: 'k', label: '継手', options: [['lap', '重ねた板を引っ張る（左右2本）'], ['bkt', '柱に付けた腕（縦に2本）']] }, { k: 's', label: '脚の長さ', unit: 'mm', min: 2, max: 25, step: 0.5 }, { k: 'l', label: '有効長さ（1本）', unit: 'mm', min: 10, max: 500, step: 5 }, { k: 'F', label: '力', unit: 'kN', min: 1, max: 300, step: 1 }, { k: 'e', label: '溶接部から力までの距離', unit: 'mm', min: 0, max: 1000, step: 10 }, { k: 'al', label: '許容応力', unit: 'MPa', min: 20, max: 200, step: 5 }];
export const WELD0 = { k: 'lap', s: 6, l: 80, F: 60, e: 150, al: 70 };
export const weldCase = (v) => { const o = { ...v, F: v.F * 1e3 }; return { ...weld(o), o, ln: need(o, v.al, 'l'), sn: need(o, v.al, 's') }; };
function mountWeld(host, api) {
  const v = { ...WELD0 }; readParams(api.params, WELD_DEFS, v); const out = outs(), c1 = chart(220), c2 = chart(220), C = h('div');
  const run = () => {
    const R = weldCase(v), b = v.k === 'bkt', ok = R.max <= v.al * (1 + 1e-9), sw = (k, x) => weld({ ...R.o, [k]: x }).max;
    out.set([{ name: 'のど厚', v: R.a, unit: 'mm', note: '脚の長さ ÷ √2（最も薄い所）' }, { name: b ? '力による平均のせん断応力' : 'せん断応力', v: R.tau, unit: 'MPa', st: b ? '' : ok ? 'ok' : 'ng', note: b ? '' : `許容応力 ${sig(v.al)} MPa ${ok ? '以下' : 'を超える'}` }, b && { name: '曲げによる最大の応力', v: R.sig, unit: 'MPa', note: '上端と下端' }, b && { name: '合成した最大の応力', v: R.max, unit: 'MPa', st: ok ? 'ok' : 'ng', note: `許容応力 ${sig(v.al)} MPa ${ok ? '以下' : 'を超える'}` }, { name: '必要な有効長さ（1本）', v: R.ln, unit: 'mm', note: '脚の長さはそのまま' }, { name: '必要な脚の長さ', v: R.sn, unit: 'mm', note: '有効長さはそのまま' }, { name: '溶接で足す金属', v: R.vol / 1e3, unit: 'cm³', note: '2本の合計。脚の長さの2乗に比例' }]);
    const lim = (a, z) => ({ name: '許容応力', dash: 1, pts: [[a, v.al], [z, v.al]] }), m = Math.max(2 * v.l, 1.3 * R.ln), top = { ylim: [0, 1.8 * Math.max(R.max, v.al)] };
    c1.set({ title: '有効長さと、最大の応力 [MPa]', xl: '有効長さ（1本）[mm]', xlim: [0, m], ...top, pts: [{ x: v.l, y: R.max, t: 'いま' }], series: [{ name: '最大の応力', pts: line(m / 100, m, x => sw('l', x), 99) }, lim(0, m)] });
    if (b) c2.set({ title: '溶接部の高さごとの応力 [MPa]', xl: '中央からの高さ [mm]', series: [{ name: '合成した応力', pts: line(-v.l / 2, v.l / 2, y => R.at(y)) }, { name: '曲げの応力（大きさ）', dash: 1, pts: line(-v.l / 2, v.l / 2, y => R.sig * Math.abs(2 * y / v.l)) }] }); else { const z = Math.max(2 * v.s, 1.3 * R.sn); c2.set({ title: '脚の長さと、せん断応力 [MPa]', xl: '脚の長さ [mm]', xlim: [0, z], ...top, pts: [{ x: v.s, y: R.max, t: 'いま' }], series: [{ name: 'せん断応力', pts: line(z / 100, z, x => sw('s', x), 99) }, lim(0, z)] }); }
  };
  const build = () => C.replaceChildren(controls(WELD_DEFS.filter(d => v.k === 'bkt' || d.k !== 'e'), v, (k) => { if (k === 'k') build(); run(); }));
  layout(host, [out, c1, c2], [C, assume(['溶接の断面は直角二等辺三角形で、応力はのど断面（最も薄い所）で考えます。', '重ねた板では、せん断応力が長さ方向に一様とします。実際には両端で大きく、長い溶接ほど差が開きます。', '腕では、2本ののど断面を1つの長方形の断面とみなし、曲げの応力と平均のせん断応力を、互いに直角な成分として足し合わせます。上端にも平均のせん断応力がそのまま働くとする、安全側の扱いです。', '溶接の端（止端）の応力集中、残留応力、溶け込み、欠陥、板そのものの強さ、繰返し荷重による疲労は入っていません。', '許容応力は入力した値です。規格や法令の値・計算法ではないので、実際の溶接の設計や、適合の確認には使えません。'])],
    quests([{ q: '重ねた板の溶接の応力を半分にしたい。足す金属が少なくて済むのは？', c: ['脚の長さを 2 倍にする', '有効長さを 2 倍にする', 'どちらも同じ'], a: 1, why: 'どちらも応力は半分になりますが、金属の量は長さなら 2 倍、脚の長さなら 4 倍になります。断面が、脚の長さの 2 乗で増えるためです。', set: { ...WELD0, l: 160 } }, { q: '柱に付けた腕の溶接で、高さ方向の長さを 2 倍にすると、曲げによる応力は？', c: ['半分になる', '4 分の 1 になる', '変わらない'], a: 1, why: '断面係数は、のど厚には比例し、長さには 2 乗で効きます。力の作用点が離れた継手では、溶接を太くするより、長くするほうが効きます。', set: { k: 'bkt', s: 7, l: 240, F: 20, e: 150, al: 70 } }], (s) => { Object.assign(v, s); build(); run(); }));
  build(); run(); api.onShare(() => toQuery(v));
}
export function mount(host, ctx) { return shell(host, ctx, { fit: { name: 'はめあいと圧入', mount: mountFit }, weld: { name: 'すみ肉溶接', mount: mountWeld } }); }
