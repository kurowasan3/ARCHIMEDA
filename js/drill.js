// 計算トレーニング：テンプレートから問題をその場で作り、入力した答えを自動採点する
import { parse, toTeX } from './parser.js';
import { parseSpec, checkField } from './answer.js';
import { addDrillLog } from './store.js';
import { LEVELS } from './catalog.js';
import { cardFeel, feelText, FEEL_LABELS, FEEL } from './drillfeel.js';

export const FILE_VERSION = '0.1.0';

// ---------------------------------------------------------------- 乱数・分数
// テンプレートの中の乱数は rand を通す。makeFromTemplate が種から作った乱数に差し替えるので、
// 同じテンプレート ID と種からは同じ問題ができる（v0.59.0）。テンプレートの中で Math.random を直接呼ばないこと。
let rand = () => Math.random();
// 種（32ビットの整数）→ [0,1) の乱数（mulberry32）
export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
function frac(n, d) { if (d < 0) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; }
const ftex = (f) => f.d === 1 ? `${f.n}` : `${f.n < 0 ? '-' : ''}\\dfrac{${Math.abs(f.n)}}{${f.d}}`;
// ---------------------------------------------------------------- 問題テンプレート
// T(id, axes, sec, tech, gen)（v0.59.0。docs/calculation-improvement-plan.md 第5・8・12章）
//   id   ：「分野.名前」。一度出した ID は変えない・消さない（tests/drill_independent.test.mjs が、消えた ID・検算の無い ID を見つける）
//   axes ：難易度の5軸を 0〜3 の数字5つで「V T I P K」の順に書く（v0.68.0 で同じ物差しで付け直した）
//          V 計算量（紙に書く行数：0 は1行・1 は2〜3行・2 は4〜5行・3 は6行以上）
//          T 変形の複雑さ（0 公式に当てはめる・1 書き換え1回・2 書き換えを2〜3回つなぐ・3 見通しのきかない中間の形）
//          I 発想（0 手順が決まっている・1 典型の手がかりが見える・2 方針を選ぶ・3 新しい文字や補助の式を入れる）
//          P 精度（落とし穴 0〜2 個・3 は条件や場合分けで答えが変わる）
//          K 技巧性（0 基本操作だけ・1 技法で短くなる・2 技法が要る・3 技法を組み合わせる）
//   sec  ：目安の秒数（見積もり。記録で直す）
//   tech ：解法カード（content/techniques.json）の ID。req 必須・short 簡潔化・alt 別解・ext 発展
//   gen  ：() → { q: 問題の TeX, ask: 問い方, ans: 採点用の答え（入力書式）, a: 答えの TeX, form?: 'factor'|'expand',
//                 look: ヒント1 着眼点, how: ヒント2 技法の名前, step: ヒント3 変形の方向（v0.62.0。$…$ の数式を含む文章） }
//          ヒント4は答え（a）。ヒント2では、tech の req・short・alt のカード名も出す（gen が cards を返せば、そちらを使う）
// 計算帯（基礎・標準・応用・発展）は axes から bandOf で求める（保存しない）。
const T = (id, axes, sec, tech, gen) => ({
  id, sec, tech, gen,
  axes: { V: +axes[0], T: +axes[1], I: +axes[2], P: +axes[3], K: +axes[4] },
});
// ---------------------------------------------------------------- 機械工学の計算（答えは数。近似値は ≈ で、相対誤差 2% まで正解）
const r3 = (v) => { if (v === 0) return '0'; const e = Math.floor(Math.log10(Math.abs(v))); return Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3 ? `${+(v / 10 ** e).toPrecision(4)}*10^(${e})` : String(+v.toPrecision(4)); };
const near = (v, unit = '') => { const e = Math.floor(Math.log10(Math.abs(v))), big = Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3; return { ans: `≈${r3(v)}`, a: `${big ? `${(v / 10 ** e).toFixed(2)}\\times10^{${e}}` : (+v.toPrecision(3))}${unit ? `\\,\\mathrm{${unit}}` : ''}` }; };
const U = (u) => `\\,\\mathrm{${u}}`;
const card = (...req) => ({ req, short: [], alt: [], ext: [] });
const GEN = {
  unit: [
    T('unit.mpa', '11010', 30, card('hooke'), () => { const F = pick([2, 5, 8, 12, 20, 30]), b = pick([5, 10, 20]), h = pick([10, 20, 40, 50]);
      return { look: '力 ÷ 面積。N と mm² でそろえる', how: '$1\\,\\mathrm{N/mm^2}=1\\,\\mathrm{MPa}$', step: `$${F}000\\div(${b}\\times${h})$`, q: `F=${F}${U('kN')},\\ ${b}\\times${h}${U('mm')}`, ask: '長方形断面の棒の引張応力 [MPa] を求めよ', ...near(F * 1e3 / b / h, 'MPa') }; }),
    T('unit.rpm', '11000', 25, card('energy'), () => { const n = pick([60, 120, 300, 600, 900, 1500, 1800, 3000, 3600]);
      return { look: '1回転は $2\\pi$ rad、1分は 60 秒', how: '$\\omega=2\\pi n/60$', step: `$2\\pi\\times${n}/60$`, q: `n=${n}${U('rpm')}`, ask: '角速度 [rad/s] を求めよ（π を使って厳密に書いてもよい）', ...near(2 * Math.PI * n / 60, 'rad/s') }; }),
    T('unit.kmh', '11000', 20, card('drag'), () => { const v = pick([18, 36, 54, 72, 90, 108, 126]);
      return { look: '1 km = 1000 m、1 時間 = 3600 秒', how: '3.6 で割る', step: `$${v}/3.6$`, q: `${v}${U('km/h')}`, ask: '[m/s] で表せ', ans: `${v / 3.6}`.slice(0, 8), a: `${v / 3.6}${U('m/s')}` }; }),
    T('unit.flow', '12010', 60, card('bernoulli'), () => { const Q = pick([6, 12, 18, 30, 60, 90]), d = pick([25, 40, 50, 80, 100]);
      return { look: '流量 ÷ 断面積。L/min を m³/s に直す', how: '$1\\,\\mathrm{L/min}=\\dfrac1{60000}\\,\\mathrm{m^3/s}$', step: `断面積は $\\dfrac\\pi4\\times${d / 1000}^2$`, q: `Q=${Q * 10}${U('L/min')},\\ d=${d}${U('mm')}`, ask: '円管の平均流速 [m/s] を求めよ', ...near(Q * 10 / 6e4 / (Math.PI / 4 * (d / 1e3) ** 2), 'm/s') }; }),
    T('unit.re', '12020', 70, card('dimless'), () => { const V = pick([0.2, 0.5, 1, 2, 3]), d = pick([10, 20, 50, 100]), w = pick([0, 1]);
      return { look: '$Re=VD/\\nu$', how: '長さを m にそろえてから代入する', step: `$${V}\\times${d / 1000}\\div${w ? '(1.5\\times10^{-5})' : '10^{-6}'}$`, q: `V=${V}${U('m/s')},\\ D=${d}${U('mm')},\\ \\nu=${w ? '1.5\\times10^{-5}' : '1.0\\times10^{-6}'}${U('m^2/s')}`, ask: 'レイノルズ数を求めよ', ...near(V * d / 1e3 / (w ? 1.5e-5 : 1e-6)) }; }),
  ],
  axial: [
    T('axial.elong', '12010', 60, card('hooke'), () => { const s = pick([50, 80, 100, 120, 150]), L = pick([0.5, 1, 1.5, 2, 3]), E = pick([206, 70, 117]);
      return { look: 'ひずみは応力 ÷ 縦弾性係数', how: '$\\delta=\\dfrac{\\sigma}{E}L$。長さを mm にする', step: `$\\dfrac{${s}}{${E}000}\\times${L * 1000}$`, q: `\\sigma=${s}${U('MPa')},\\ E=${E}${U('GPa')},\\ L=${L}${U('m')}`, ask: '棒の伸び [mm] を求めよ', ...near(s / E / 1e3 * L * 1e3, 'mm') }; }),
    T('axial.thermal', '12110', 70, card('compat', 'hooke'), () => { const E = pick([[206, 12], [70, 23], [117, 17]]), dT = pick([20, 30, 40, 50]);
      return { look: '両端が動けないので、自由に伸びる分だけ押し縮められる', how: '$\\sigma=E\\alpha\\Delta T$。長さにはよらない', step: `$${E[0]}\\times10^3\\times${E[1]}\\times10^{-6}\\times${dT}$`, q: `E=${E[0]}${U('GPa')},\\ \\alpha=${E[1]}\\times10^{-6}${U('/K')},\\ \\Delta T=${dT}${U('K')}`, ask: '両端を固定した棒を温めたときの圧縮応力 [MPa] を求めよ', ...near(E[0] * E[1] * dT / 1e3, 'MPa') }; }),
    T('axial.dia', '13110', 100, card('safety'), () => { const P = pick([10, 20, 30, 50]), s = pick([60, 80, 100, 120]);
      return { look: '必要な断面積 → 直径 の順に求める', how: '$d=\\sqrt{\\dfrac{4P}{\\pi\\sigma_a}}$', step: `$A=${P}000/${s}=${(P * 1e3 / s).toFixed(1)}${U('mm^2')}$`, q: `P=${P}${U('kN')},\\ \\sigma_a=${s}${U('MPa')}`, ask: '引張を受ける丸棒に必要な直径 [mm] を求めよ', ...near(Math.sqrt(4 * P * 1e3 / Math.PI / s), 'mm') }; }),
    T('axial.mohr', '13220', 130, card('mohr'), () => { const [p, q, h] = pick([[3, 4, 5], [4, 3, 5], [6, 8, 10], [8, 6, 10], [5, 12, 13]]), c = pick([0, 10, 20, -10]), k = 10, sx = c + p * k, sy = c - p * k, t = q * k;
      return { look: '応力円の中心は2つの垂直応力の平均', how: '半径 $\\sqrt{\\left(\\frac{\\sigma_x-\\sigma_y}2\\right)^2+\\tau^2}$ を中心に足す', step: `中心 $${c}$、半径 $\\sqrt{${p * k}^2+${t}^2}=${h * k}$`, q: `\\sigma_x=${sx},\\ \\sigma_y=${sy},\\ \\tau_{xy}=${t}${U('MPa')}`, ask: '大きい方の主応力 [MPa] を求めよ', ans: `${c + h * k}`, a: `${c + h * k}${U('MPa')}` }; }),
  ],
  beam: [
    T('beam.I', '12010', 60, card('bending'), () => { const b = pick([10, 20, 30, 40]), h = pick([30, 60, 90, 120]);
      return { look: '$I=\\dfrac{bh^3}{12}$。高さが3乗', how: 'mm⁴ で計算し、$10^4$ で割って cm⁴ にする', step: `$${b}\\times${h}^3/12/10^4$`, q: `b=${b}${U('mm')},\\ h=${h}${U('mm')}`, ask: '長方形断面の断面二次モーメント [cm⁴] を求めよ', ans: `${b * h ** 3 / 12e4}`, a: `${b * h ** 3 / 12e4}${U('cm^4')}` }; }),
    T('beam.moment', '12110', 60, card('sfd'), () => { const L = pick([2, 3, 4, 5]), a = pick([1, 2].filter(x => x < L)), P = pick([6, 10, 12, 20]);
      return { look: '荷重の真下で最大になる', how: '左の支点の反力 $P(L-a)/L$ に、距離 $a$ を掛ける', step: `反力は $${P}\\times${L - a}/${L}$`, q: `L=${L}${U('m')},\\ a=${a}${U('m')},\\ P=${P}${U('kN')}`, ask: '両端支持はりの左端から $a$ に集中荷重 $P$。最大曲げモーメント [kN·m] を求めよ', ans: `${P * a * (L - a)}/${L}`, a: ftex(frac(P * a * (L - a), L)) + U('kN\\,m') }; }),
    T('beam.stress', '22120', 110, card('bending', 'sfd'), () => { const P = pick([1, 2, 3, 4]), L = pick([0.5, 1, 1.5]), b = pick([20, 30, 40]), h = pick([50, 60, 80, 100]);
      return { look: '固定端で最大。$M=PL$', how: '$\\sigma=\\dfrac{6M}{bh^2}$。N·mm にそろえる', step: `$M=${P * L}\\times10^6${U('N\\,mm')}$`, q: `P=${P}${U('kN')},\\ L=${L}${U('m')},\\ ${b}\\times${h}${U('mm')}\\text{（幅×高さ）}`, ask: '先端に荷重を受ける片持ちはりの最大曲げ応力 [MPa] を求めよ', ...near(6 * P * L * 1e6 / b / h / h, 'MPa') }; }),
    T('beam.defl', '23130', 200, card('deflection', 'bending'), () => { const P = pick([1, 2, 5]), L = pick([1, 1.5, 2]), b = pick([30, 40, 50]), h = pick([60, 80, 100]), I = b * h ** 3 / 12;
      return { look: '中央集中荷重の両端支持はり', how: '$\\delta=\\dfrac{PL^3}{48EI}$。N と mm でそろえる', step: `$I=${(I / 1e6).toFixed(3)}\\times10^6${U('mm^4')}$`, q: `P=${P}${U('kN')},\\ L=${L}${U('m')},\\ ${b}\\times${h}${U('mm')},\\ E=206${U('GPa')}`, ask: '中央に集中荷重 $P$ を受ける両端支持はりの最大たわみ [mm] を求めよ（断面は 幅×高さ）', ...near(P * 1e3 * (L * 1e3) ** 3 / 48 / 206e3 / I, 'mm') }; }),
    T('beam.scale', '11200', 50, card('deflection'), () => { const k = pick([2, 3]), w = pick([['はりの高さ', 'たわみ', -3], ['はりの長さ', 'たわみ', 3], ['はりの幅', 'たわみ', -1], ['はりの高さ', '最大曲げ応力', -2]]), v = k ** Math.abs(w[2]);
      return { look: '式の中の、変えた量の何乗かを見る', how: 'たわみ $\\propto\\dfrac{PL^3}{bh^3}$、応力 $\\propto\\dfrac{PL}{bh^2}$', step: `$${k}$ の $${w[2]}$ 乗`, q: `\\text{${w[0]}}\\times${k}`, ask: `集中荷重を受ける長方形断面のはりで、${w[0]}だけを ${k} 倍にすると、${w[1]}は何倍か`, ans: w[2] > 0 ? `${v}` : `1/${v}`, a: w[2] > 0 ? `${v}` : `\\dfrac1{${v}}` }; }),
  ],
  rot: [
    T('rot.gear', '11000', 30, card('gear-train'), () => { const a = pick([15, 20, 24, 30]), b = a * pick([2, 3, 4]), n = pick([600, 900, 1200, 1800]);
      return { look: '歯数 × 回転数 が等しい', how: '歯数の比で割る', step: `$${n}\\times${a}/${b}$`, q: `z_1=${a},\\ z_2=${b},\\ n_1=${n}${U('rpm')}`, ask: '$n_2$ [rpm] を求めよ', ans: `${n * a / b}`, a: `${n * a / b}${U('rpm')}` }; }),
    T('rot.torque', '12010', 60, card('torsion', 'energy'), () => { const P = pick([1, 2, 3, 5, 7.5, 10, 15]), n = pick([300, 600, 1000, 1500, 3000]);
      return { look: '動力 ＝ トルク × 角速度', how: '$T=\\dfrac{60P}{2\\pi n}$', step: `$\\omega=${(2 * Math.PI * n / 60).toFixed(1)}${U('rad/s')}$`, q: `P=${P}${U('kW')},\\ n=${n}${U('rpm')}`, ask: 'トルク [N·m] を求めよ', ...near(P * 1e3 * 60 / 2 / Math.PI / n, 'N\\,m') }; }),
    T('rot.tau', '12120', 95, card('torsion'), () => { const T0 = pick([50, 100, 200, 400]), d = pick([20, 25, 30, 40]);
      return { look: '丸軸の外周で最大', how: '$\\tau=\\dfrac{16T}{\\pi d^3}$', step: `$T=${T0}000${U('N\\,mm')}$`, q: `T=${T0}${U('N\\,m')},\\ d=${d}${U('mm')}`, ask: '中実の丸軸の最大ねじり応力 [MPa] を求めよ', ...near(16 * T0 * 1e3 / Math.PI / d ** 3, 'MPa') }; }),
    T('rot.wheel', '22120', 120, card('energy', 'inertia'), () => { const m = pick([10, 20, 50, 100]), R = pick([0.2, 0.3, 0.4, 0.5]), n = pick([300, 600, 900, 1200]);
      return { look: '一様な円板の慣性モーメントは $\\frac12mR^2$', how: '$E=\\frac12I\\omega^2$', step: `$I=${+(m * R * R / 2).toFixed(4)}${U('kg\\,m^2')}$`, q: `m=${m}${U('kg')},\\ R=${R}${U('m')},\\ n=${n}${U('rpm')}`, ask: 'はずみ車（円板）の運動エネルギー [kJ] を求めよ', ...near(0.25 * m * R * R * (2 * Math.PI * n / 60) ** 2 / 1e3, 'kJ') }; }),
  ],
  vib: [
    T('vib.wn', '11000', 25, card('natfreq'), () => { const w = pick([5, 10, 20, 30]), m = pick([1, 2, 4, 5]);
      return { look: '$\\omega_n=\\sqrt{k/m}$', how: 'ばね定数を質量で割り、平方根をとる', step: `$\\sqrt{${w * w}}$`, q: `m=${m}${U('kg')},\\ k=${m * w * w}${U('N/m')}`, ask: '固有角振動数 [rad/s] を求めよ', ans: `${w}`, a: `${w}${U('rad/s')}` }; }),
    T('vib.keq', '12110', 60, card('natfreq'), () => { const a = pick([100, 200, 300, 600]), b = pick([100, 200, 300, 600]), par = pick([0, 1]);
      return { look: par ? '並列：同じだけ伸びる' : '直列：同じ力を受ける', how: par ? '足し算' : '逆数の足し算', step: par ? `$${a}+${b}$` : `$\\dfrac{${a}\\times${b}}{${a}+${b}}$`, q: `k_1=${a},\\ k_2=${b}${U('N/m')}`, ask: `2本のばねを${par ? '並列' : '直列'}につないだときのばね定数 [N/m] を求めよ`, ans: par ? `${a + b}` : `${a * b}/${a + b}`, a: par ? `${a + b}${U('N/m')}` : ftex(frac(a * b, a + b)) + U('N/m') }; }),
    T('vib.zeta', '12110', 70, card('damping'), () => { const w = pick([5, 10, 20]), m = pick([1, 2, 5]), z = pick([0.05, 0.1, 0.2, 0.25, 0.5]);
      return { look: '臨界減衰係数との比', how: '$\\zeta=\\dfrac c{2\\sqrt{mk}}$', step: `$2\\sqrt{${m}\\times${m * w * w}}=${2 * m * w}$`, q: `m=${m},\\ c=${+(2 * z * m * w).toFixed(4)},\\ k=${m * w * w}\\ \\text{（SI 単位）}`, ask: '減衰比を求めよ', ans: `${z}`, a: `${z}` }; }),
    T('vib.reson', '12210', 90, card('resonance'), () => { const r = pick([0.5, 2, 3, 4]);
      return { look: '減衰なしなら、振幅の倍率は $\\left|\\dfrac1{1-r^2}\\right|$', how: '$r=\\omega/\\omega_n$ を先に求める', step: `$r=${r}$`, q: `\\omega_n=20,\\ \\omega=${20 * r}${U('rad/s')},\\ \\zeta=0`, ask: '定常振幅は、静的なたわみの何倍か', ans: r === 0.5 ? '4/3' : `1/${r * r - 1}`, a: r === 0.5 ? '\\dfrac43' : `\\dfrac1{${r * r - 1}}` }; }),
  ],
  fluid: [
    T('fluid.hydro', '11000', 25, card('hydrostatic'), () => { const h = pick([2, 5, 10, 20, 50]);
      return { look: '$p=\\rho gh$', how: '水は $1000\\,\\mathrm{kg/m^3}$', step: `$1000\\times9.81\\times${h}$`, q: `h=${h}${U('m')},\\ g=9.81${U('m/s^2')}`, ask: '水深 $h$ のゲージ圧 [kPa] を求めよ', ...near(9.81 * h, 'kPa') }; }),
    T('fluid.cont', '11000', 30, card('bernoulli'), () => { const k = pick([2, 3, 4]), v = pick([1, 1.5, 2, 3]);
      return { look: '断面積 × 流速 が一定', how: '直径の比の2乗が効く', step: `$${k}^2=${k * k}$ 倍`, q: `D_1/D_2=${k},\\ V_1=${v}${U('m/s')}`, ask: '細い部分の流速 $V_2$ [m/s] を求めよ', ans: `${v * k * k}`, a: `${v * k * k}${U('m/s')}` }; }),
    T('fluid.torr', '12010', 60, card('bernoulli'), () => { const h = pick([0.5, 1, 2, 3, 5]);
      return { look: '水面と出口にベルヌーイの定理', how: '$V=\\sqrt{2gh}$', step: `$\\sqrt{2\\times9.81\\times${h}}$`, q: `h=${h}${U('m')}`, ask: 'タンクの穴から出る水の速さ [m/s] を求めよ（損失なし、$g=9.81$）', ...near(Math.sqrt(2 * 9.81 * h), 'm/s') }; }),
    T('fluid.loss', '23120', 130, card('pipe-loss'), () => { const f = pick([0.02, 0.025, 0.03]), L = pick([10, 50, 100]), D = pick([25, 50, 100]), V = pick([1, 2, 3]);
      return { look: '$\\Delta p=f\\dfrac LD\\cdot\\dfrac{\\rho V^2}2$', how: '動圧 → $L/D$ の順に計算する', step: `動圧 $${500 * V * V}${U('Pa')}$、$L/D=${L * 1000 / D}$`, q: `f=${f},\\ L=${L}${U('m')},\\ D=${D}${U('mm')},\\ V=${V}${U('m/s')}`, ask: '水（$1000\\,\\mathrm{kg/m^3}$）が流れる円管の圧力損失 [kPa] を求めよ（$f$ はダルシーの管摩擦係数）', ...near(f * L * 1e3 / D * 500 * V * V / 1e3, 'kPa') }; }),
    T('fluid.drag', '22120', 110, card('drag'), () => { const C = pick([0.3, 0.5, 1, 1.2]), S = pick([0.5, 1, 2]), V = pick([10, 20, 30]);
      return { look: '動圧 × 面積 × 係数', how: '$D=C_D\\frac12\\rho V^2S$', step: `動圧 $${0.6 * V * V}${U('Pa')}$`, q: `C_D=${C},\\ S=${S}${U('m^2')},\\ V=${V}${U('m/s')},\\ \\rho=1.2${U('kg/m^3')}`, ask: '空気抵抗 [N] を求めよ', ...near(C * S * 0.6 * V * V, 'N') }; }),
  ],
  heat: [
    T('heat.wall', '12010', 55, card('thermal-r'), () => { const l = pick([0.04, 0.15, 1, 1.6, 16, 50]), t = pick([10, 20, 50, 100]), dT = pick([10, 20, 40]);
      return { look: 'フーリエの法則', how: '$q=\\lambda\\dfrac{\\Delta T}L$', step: `$${l}\\times${dT}/${t / 1000}$`, q: `\\lambda=${l}${U('W/(m\\,K)')},\\ L=${t}${U('mm')},\\ \\Delta T=${dT}${U('K')}`, ask: '平板の熱流束 [W/m²] を求めよ', ...near(l * dT / t * 1e3, 'W/m^2') }; }),
    T('heat.sens', '12010', 50, card('hx', 'first-law'), () => { const m = pick([0.5, 1, 2, 3]), dT = pick([5, 10, 20, 30]);
      return { look: '流量 × 比熱 × 温度差', how: '水の比熱は $4.19\\,\\mathrm{kJ/(kg\\,K)}$', step: `$${m}\\times4.19\\times${dT}$`, q: `\\dot m=${m}${U('kg/s')},\\ \\Delta T=${dT}${U('K')}`, ask: '水（比熱 $4.19\\,\\mathrm{kJ/(kg\\,K)}$）の温度を $\\Delta T$ 上げるのに必要な熱 [kW] を求めよ', ...near(4.19 * m * dT, 'kW') }; }),
    T('heat.series', '23120', 120, card('thermal-r'), () => { const a = pick([5, 10, 20]), b = pick([100, 500, 1000]), L = pick([5, 10, 20]), l = pick([0.2, 1, 16, 50]);
      return { look: '3つの熱抵抗を直列に足す', how: '$\\dfrac1K=\\dfrac1{h_1}+\\dfrac L\\lambda+\\dfrac1{h_2}$', step: `$${1 / a}+${+(L / 1e3 / l).toPrecision(3)}+${1 / b}$`, q: `h_1=${a},\\ h_2=${b}${U('W/(m^2K)')},\\ L=${L}${U('mm')},\\ \\lambda=${l}${U('W/(m\\,K)')}`, ask: '厚さ $L$ の平板をはさむ2つの流体の間の熱通過率 [W/(m²·K)] を求めよ', ...near(1 / (1 / a + L / 1e3 / l + 1 / b), 'W/(m^2K)') }; }),
    T('heat.lmtd', '23130', 150, card('hx'), () => { const c = pick([20, 30, 40]), d = pick([5, 10, 15]), a = c + pick([10, 20, 30]);
      return { look: '両端の温度差から平均を作る', how: '$\\dfrac{\\Delta T_1-\\Delta T_2}{\\ln(\\Delta T_1/\\Delta T_2)}$', step: `$\\dfrac{${a - d}}{\\ln(${a}/${d})}$`, q: `\\Delta T_1=${a},\\ \\Delta T_2=${d}${U('K')}`, ask: '対数平均温度差 [K] を求めよ', ...near((a - d) / Math.log(a / d), 'K') }; }),
    T('heat.carnot', '11000', 35, card('cycle'), () => { const H = pick([600, 800, 1000, 1200, 1500]), L = 300;
      return { look: '絶対温度だけで決まる上限', how: '$1-T_L/T_H$', step: `$1-${L}/${H}$`, q: `T_H=${H},\\ T_L=${L}${U('K')}`, ask: 'カルノーサイクルの熱効率を求めよ（小数か分数で）', ans: `1-${L}/${H}`, a: `${+(1 - L / H).toFixed(4)}` }; }),
  ],
};
export { GEN, formOK };   // テスト（tests/drill_templates.test.mjs）用
const HINT_LABELS = ['着眼点', '技法', '変形の方向'];
export const TOPICS = [
  { id: 'unit', name: '単位と桁', sub: 'MPa・rpm・流量・レイノルズ数', icon: 'SI' },
  { id: 'axial', name: '引張・応力', sub: '伸び・熱応力・主応力', icon: 'σ' },
  { id: 'beam', name: 'はり', sub: '断面・モーメント・たわみ', icon: 'EI' },
  { id: 'rot', name: '回転と動力', sub: '歯車・トルク・ねじり', icon: 'ω' },
  { id: 'vib', name: '振動', sub: '固有振動数・減衰比・共振', icon: 'ζ' },
  { id: 'fluid', name: '流体', sub: '圧力・流速・損失・抗力', icon: 'ρV²' },
  { id: 'heat', name: '熱', sub: '熱伝導・熱通過・熱交換', icon: 'q' },
  { id: 'mix', name: 'ミックス', sub: 'すべての分野から', icon: '∗' },
];
// ---------------------------------------------------------------- 計算帯（第5.3節）
// 上から順に判定する。level は画面に出す既存の段階、label はその名前（js/catalog.js の LEVELS：0 基礎・1 標準・2 入試基礎・3 入試標準）
export const BANDS = [
  { id: 'advanced', name: '発展', level: 3, label: LEVELS[3], desc: '技法を重ね、定義域・区間・場合分けなどの条件も処理する計算（目安200秒以上）' },
  { id: 'applied', name: '応用', level: 2, label: LEVELS[2], desc: '2つの技法や条件を組み合わせる計算（目安100〜200秒）' },
  { id: 'standard', name: '標準', level: 1, label: LEVELS[1], desc: '書き換えを重ねる計算（目安50〜100秒）' },
  { id: 'basic', name: '基礎', level: 0, label: LEVELS[0], desc: '公式を1〜2回使う短い計算（目安45秒まで）' },
];
// v0.68.0：負荷（5軸の合計）で決める。最大の軸だけで決めると、1軸だけ高い短い問題が上の帯に入り、
//   帯どうしで手順の長さ・時間が重なっていた（docs/calculation-improvement-plan.md の「v0.68.0 の見直し」）
//   発展：合計 11 以上で、変形・発想・精度・技巧性のどれかが 3（v0.70.0）／ 応用：合計 7〜10 ／ 標準：合計 4〜6 ／ 基礎：合計 3 以下
//     発展は「長いだけ」でなく、見通しのきかない変形・新しい文字・条件で答えが変わる・技法の組み合わせのどれかを最大にもつ
export const LOAD = { standard: 4, applied: 7, advanced: 11 };
export const loadOf = (axes) => ['V', 'T', 'I', 'P', 'K'].reduce((a, k) => a + axes[k], 0);
export function bandOf(axes) {
  const L = loadOf(axes);
  if (L >= LOAD.advanced && Math.max(axes.T, axes.I, axes.P, axes.K) === 3) return BANDS[0];
  if (L >= LOAD.applied) return BANDS[1];
  if (L >= LOAD.standard) return BANDS[2];
  return BANDS[3];
}
// 帯ごとの目安の秒数の範囲（テストで守る）：帯が上がれば手順と時間がはっきり増えるように
export const SEC_RANGE = { 0: [15, 45], 1: [50, 100], 2: [100, 200], 3: [200, 480] };

export const TEMPLATES = Object.entries(GEN).flatMap(([topic, list]) => list.map(t => ({ ...t, topic })));
const BY_ID = new Map(TEMPLATES.map(t => [t.id, t]));
export const templateById = (id) => BY_ID.get(id) || null;
const newSeed = () => Math.floor(Math.random() * 4294967296);

// テンプレート ID と種から問題を作る（同じ ID・種なら同じ問題）。答えが採点の書式として読めなければ null
export function makeFromTemplate(id, seed) {
  const tpl = BY_ID.get(id);
  if (!tpl) return null;
  const saved = rand;
  rand = rngFrom(seed);
  let p;
  try { p = tpl.gen(); } finally { rand = saved; }
  try {
    const spec = parseSpec(p.ans);
    // 答えが1つの欄として読めること（先頭の「(数)」を小問の番号と読まれて係数が消えるのを防ぐ。v0.58.2）
    if (spec.parts.length !== 1 || spec.parts[0].n !== '' || spec.parts[0].fields.length !== 1) return null;
    const f = spec.parts[0].fields[0];
    if (checkField(f, { mode: 'plain', text: f.kind === 'expr' ? f.value.src : f.src }).ok !== true) return null;
    return { ...p, id, seed: seed >>> 0, topic: tpl.topic, field: f, tech: tpl.tech };
  } catch { return null; }
}

// 出題するテンプレートの範囲（v0.65.0）：分野（'mix' は全分野）・計算帯（既存の段階 0〜3。null はすべて）・解法カード
//   tech を指定したとき（集中練習）は分野を問わず、そのカードを req か short にもつテンプレート
export const BAND_MIN = 3;   // 計算帯で選ぶとき、テンプレートがこれより少ない分野は選べない
export function poolFor(topic, { band = null, tech = null } = {}) {
  return TEMPLATES.filter(t => (tech ? [...t.tech.req, ...t.tech.short].includes(tech) : topic === 'mix' || t.topic === topic)
    && (band == null || bandOf(t.axes).level === band));
}

export function makeProblem(topic, opts = {}) {
  const pool = poolFor(topic, { band: opts.band, tech: opts.tech });
  if (!pool.length) throw new Error('この条件の問題がありません');
  // ミックス（絞り込みなし）は、分野を先に選んでから（分野ごとのテンプレート数の差で偏らないように）。それ以外はテンプレートから
  const choose = () => (topic === 'mix' && opts.band == null && !opts.tech ? pick(GEN[pick(Object.keys(GEN))]) : pick(pool));
  for (let tries = 0; tries < 20; tries++) {
    const p = makeFromTemplate(choose().id, newSeed());
    if (p) return p;
  }
  throw new Error('問題を作れませんでした');
}

// 「因数分解せよ」は積の形、「展開せよ」は和の形で答えているか
function formOK(text, form) {
  if (!form) return true;
  let ast;
  try { ast = parse(text.replace(/^[^=]*=(?!=)/, '')); } catch { return true; }
  while (ast.t === 'neg') ast = ast.a;
  if (form === 'factor') return ast.t === 'bin' && (ast.op === '*' || ast.op === '^');
  if (form === 'expand') {
    const noProd = (a) => a.t === 'num' || a.t === 'var' || (a.t === 'bin' && a.op === '^' && a.a.t === 'var') || (a.t === 'neg' && noProd(a.a)) ||
      // 先頭の係数が負（-2x^3）は「(-2)・x^3」と読まれるので、負の数も係数として認める（v0.70.0）
      (a.t === 'bin' && a.op === '*' && (a.a.t === 'num' || (a.a.t === 'neg' && a.a.a.t === 'num') || a.a.t === 'var' || a.a.t === 'bin' && a.a.op === '^') && (a.b.t === 'var' || a.b.t === 'bin' && a.b.op === '^' && a.b.a.t === 'var' || a.b.t === 'num'));
    const terms = (a) => a.t === 'bin' && (a.op === '+' || a.op === '-') ? [...terms(a.a), ...terms(a.b)] : [a];
    return terms(ast).every(noProd);
  }
  return true;
}

// ---------------------------------------------------------------- 画面
const KEYS = ['^', '(', ')', '/', '√', 'π', '.', '-', '*', 'ln'];

// 自己ベストの鍵：計算帯を選んだときは「分野@段階」（出題の範囲が違うので分ける。v0.65.0）。集中練習は自己ベストを付けない
//   v0.69.0 で混合・実戦のモードを外した。以前の実戦の自己ベスト（「…:D」）と state.drill.mode は消さずに残し、読まない
export const bestKey = (topic, band) => (band == null ? topic : `${topic}@${band}`);

export function renderDrillHome(view, ctx, arg = '') {
  const st = ctx.state.drill || (ctx.state.drill = { size: 10, best: {} });
  // 解法カードからの集中練習：#drill=tech:<カードID>（v0.65.0）
  if (arg.startsWith('tech:')) {
    const tech = arg.slice(5);
    if (poolFor(null, { tech }).length) return runDrill(view, ctx, 'mix', { tech });
    ctx.toast('この解法カードの計算問題はまだありません');
  }
  const band = Number.isInteger(st.band) && BANDS.some(b => b.level === st.band) ? st.band : null;
  // 選べる計算帯：全体でテンプレートが BAND_MIN 以上あるもの（易しい順）
  const bands = [...BANDS].reverse().filter(b => poolFor('mix', { band: b.level }).length >= BAND_MIN);
  view.innerHTML = `
    <div class="fade-in">
      <div class="kicker">計算トレーニング</div>
      <h1>計算</h1>
      <p class="sub">その場で作る計算問題を、入力して自動採点します。正確さを優先して、慣れたら速さも。</p>
      ${nextHTML(ctx, st.log)}
      <h2 class="dstep"><span aria-hidden="true">1</span>難しさ</h2>
      <div class="segment dband" role="group" aria-label="難しさ"><button data-b="" class="${band == null ? 'on' : ''}" aria-pressed="${band == null}">すべて</button>${bands.map(b => `<button data-b="${b.level}" class="${band === b.level ? 'on' : ''}" aria-pressed="${band === b.level}">${b.label}</button>`).join('')}</div>
      <p class="muted small dband-note">${band == null ? `${bands.map(b => b.label).join('・')}をまぜて出します。難しさを選ぶと、どういう計算か、目安の秒数が出ます。` : `「${LEVELS[band]}」の問題だけを出します（${BANDS.find(b => b.level === band).desc}）。問題の種類が${BAND_MIN}つ未満の分野は選べません。`}</p>
      <h2 class="dstep"><span aria-hidden="true">2</span>分野を選んで始める</h2>
      <p class="muted small dset-note">1問ごとに記録し、分野と難しさの組み合わせごとに自己ベストを付けます。ヒントは3段まで開けて、そのあと答えを見られます。</p>
      <div class="toolbar"><span class="muted">1セット</span>
        <select id="dsize" aria-label="1セットの問題数">${[5, 10, 20].map(n => `<option value="${n}" ${n === st.size ? 'selected' : ''}>${n}問</option>`).join('')}</select></div>
      <div class="drill-grid">${(band == null ? TOPICS : [...TOPICS].sort((x, y) => (poolFor(y.id, { band }).length >= BAND_MIN) - (poolFor(x.id, { band }).length >= BAND_MIN))).map(t => {   // 計算帯を選んだときは選べる分野を先に
        const b = (st.best || {})[bestKey(t.id, band)];
        const nT = band == null ? Infinity : poolFor(t.id, { band }).length, off = nT < BAND_MIN;
        return `<button class="drill-card" data-t="${t.id}" ${off ? 'disabled aria-disabled="true"' : ''}>
          <span class="dicon">${t.icon}</span>
          <b>${t.name}</b><span>${t.sub}</span>
          <small>${off ? (nT ? `この難しさは${nT}種類だけ` : 'この難しさの問題はまだありません') : b ? `ベスト ${b.ok}/${b.n}・${fmtTime(b.ms)}` : 'まだ記録なし'}</small>
        </button>`;
      }).join('')}</div>
      ${feelHTML(ctx, st.log)}
    </div>`;
  view.querySelectorAll('.dfeel b, .dnext b').forEach(el => ctx.math(el));   // カード名に数式があるとき
  view.querySelector('#dsize').addEventListener('change', (e) => { (ctx.state.drill || (ctx.state.drill = { size: 10, best: {} })).size = +e.target.value; ctx.save(); });
  view.querySelectorAll('.dband button').forEach(b => b.addEventListener('click', () => {
    const d = ctx.state.drill || (ctx.state.drill = { size: 10, best: {} });
    if (b.dataset.b === '') delete d.band; else d.band = +b.dataset.b;
    ctx.save();
    keepScroll(() => renderDrillHome(view, ctx));
  }));
  view.querySelectorAll('.drill-card:not([disabled])').forEach(b => b.addEventListener('click', () => runDrill(view, ctx, b.dataset.t, { band })));
}

function fmtTime(ms) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`; }

// ---------------------------------------------------------------- 計算の手応え（v0.67.0。js/drillfeel.js）
// 記録が数えられる解法カード：テンプレートの req・short。問題ごとの指定（cards。int.classic）があるテンプレートは、種から問題を作り直して使う
let perProblemCards = null;
const feelCache = new Map();
function entryCards(e) {
  const tpl = templateById(e.d);
  if (!tpl) return [];
  if (!perProblemCards) perProblemCards = new Set(TEMPLATES.filter(t => (makeFromTemplate(t.id, 1) || {}).cards).map(t => t.id));
  if (!perProblemCards.has(tpl.id)) return [...tpl.tech.req, ...tpl.tech.short];
  const k = `${e.d}|${e.s}`;
  if (!feelCache.has(k)) { const p = Number.isInteger(e.s) ? makeFromTemplate(e.d, e.s) : null; feelCache.set(k, p && p.cards ? p.cards : [...tpl.tech.req, ...tpl.tech.short]); }
  return feelCache.get(k);
}
export function drillFeel(log, now = Date.now()) {
  return cardFeel(log, { now, cardsOf: entryCards, secOf: (id) => (templateById(id) || {}).sec || null });
}
export { feelText, FEEL_LABELS };

// 切り替えで描き直しても、スクロール位置を保つ（v0.68.0）
function keepScroll(fn) { const y = window.scrollY; fn(); window.scrollTo(0, y); }

// 次の一手（v0.68.0）：手応えの「復習どき」「練習中」のうち先頭の1つを、計算トップの上に出す
function nextHTML(ctx, log) {
  const f = drillFeel(log).find(x => x.status === 'review' || x.status === 'practice');
  if (!f) return '';
  const name = (ctx.techName && ctx.techName(f.card)) || f.card;
  return `<div class="dnext"><div><span class="chip dfeel-st st-${f.status}">${FEEL_LABELS[f.status]}</span> <b>次の一手：${ctx.esc(name)}</b>
    <div class="muted small">${feelText(f)}。この解法だけを集中して練習できます。</div></div>
    <a class="btn primary small" href="#drill=tech:${ctx.esc(f.card)}">集中練習</a></div>`;
}

// 計算トップの「計算の手応え」：解法カードごと。カードのページ（問題バンクの問題が並ぶ）と集中練習へ
function feelHTML(ctx, log) {
  const fs = drillFeel(log);
  if (!fs.length) return '';
  const row = (f) => {
    const name = (ctx.techName && ctx.techName(f.card)) || f.card;
    return `<li class="dfeel-row"><div class="dfeel-main"><span class="chip dfeel-st st-${f.status}">${FEEL_LABELS[f.status]}</span> <b>${ctx.esc(name)}</b>
      <div class="muted small">${feelText(f)}</div></div>
      <div class="dfeel-go"><a class="btn small" href="#tech=${ctx.esc(f.card)}">カード</a><a class="btn small" href="#drill=tech:${ctx.esc(f.card)}">集中練習</a></div></li>`;
  };
  const head = fs.slice(0, 6), rest = fs.slice(6);
  return `<h2 class="dfeel-h">計算の手応え</h2>
    <p class="muted small">解法ごとに、直近${FEEL.window}回の計算の記録から出した目安です（解法カードの習熟の判定とは別の物差し）。記録が${FEEL.minN}回たまるまでは「記録が少ない」と出ます。カードには、その解法を使う問題集の問題が並んでいます。</p>
    <ul class="dfeel">${head.map(row).join('')}</ul>
    ${rest.length ? `<details class="dfeel-more"><summary>ほかの${rest.length}つの解法</summary><ul class="dfeel">${rest.map(row).join('')}</ul></details>` : ''}`;
}

// opts：{ band }（計算帯）・{ tech }（解法カードの集中練習。記録に md:'B'）
function runDrill(view, ctx, topic, opts = {}) {
  const focusMode = !!opts.tech;
  // state.drill は同期・別のタブとの合わせで別のオブジェクトに置き換わることがあるので、書くときに取り直す（v0.60.0）
  const drillState = () => ctx.state.drill || (ctx.state.drill = { size: 10, best: {} });
  const n = drillState().size || 10;
  const probs = [];
  for (let i = 0; i < n; i++) probs.push(makeProblem(topic, opts));
  const focus = opts.tech ? (ctx.techName && ctx.techName(opts.tech)) || opts.tech : null;
  // 集中練習は、終えたら（やめたら）カードへ戻る
  const leave = () => { ctx.setImmersive(false); if (opts.tech) ctx.go(`#tech=${opts.tech}`); else renderDrillHome(view, ctx); };
  const res = [], rows = [];   // rows：結果画面の1問ごとの行（v0.68.0）
  const t0 = Date.now();
  let i = 0;
  ctx.setImmersive(true);
  const T = TOPICS.find(t => t.id === topic);
  const title = focus ? `集中練習：${ctx.esc(focus)}` : `${T.name}${opts.band == null ? '' : `・${LEVELS[opts.band]}`}`;

  function show() {
    const p = probs[i];
    const shownAt = Date.now();
    view.innerHTML = `
      <div class="fade-in drill">
        <div class="player-top"><button class="icon-btn" id="dquit" aria-label="やめる">×</button>
          <div class="progress"><div style="width:${Math.round(i / n * 100)}%"></div></div>
          <span class="count">${i + 1} / ${n}</span></div>
        <div class="kicker">${title}</div>
        <div class="dmeta"><span class="chip dlv lv-${bandOf(templateById(p.id).axes).level}">${bandOf(templateById(p.id).axes).label}</span><span class="muted small">目安 ${templateById(p.id).sec}秒</span></div>
        <div class="dq"><div class="dask">${p.ask.replace(/\$([^$]+)\$/g, (_, m) => `<span class="m">$${m}$</span>`)}</div><div class="dexpr" id="dexpr"></div></div>
        <div class="dhints" id="dh"></div>
        <div class="answer-row"><input class="answer-input" id="dans" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="${p.form === 'factor' ? '例：(x+1)(2x-3)' : p.form === 'expand' ? '例：x^3+2x^2-x+5' : p.topic === 'seq' ? '例：n(n+1)/2' : '答えを入力'}"></div>
        <div class="preview" id="dpv"></div>
        <div class="keypad" id="dkp">${KEYS.map(k => `<button type="button" data-k="${k}">${k}</button>`).join('')}</div>
        <div class="btn-row"><button class="btn" id="dhint" aria-describedby="dhintnote">ヒント 1/3</button><button class="btn primary" id="dgo">判定</button></div>
        <p class="muted small dhint-note" id="dhintnote">ヒントを開いて正解しても記録に残ります（段数つき）。3段のあとは答えを見られます（不正解として記録）。</p>
        <div id="dfb"></div>
      </div>`;
    // 条件は「,」で区切って1つずつ描く（狭い画面では折り返す。1本の式だと右端で切れ、残りの条件に気づけない）
    view.querySelector('#dexpr').replaceChildren(...p.q.split(',\\ ').map((x, i, a) => { const e = document.createElement('span'); ctx.tex(e, x + (i < a.length - 1 ? ',' : ''), false); return e; }));
    ctx.math(view.querySelector('.dask'));
    const inp = view.querySelector('#dans'), pv = view.querySelector('#dpv');
    inp.focus({ preventScroll: true });
    inp.addEventListener('input', () => {
      const v = inp.value.trim();
      if (!v) { pv.textContent = ''; return; }
      try { ctx.tex(pv, toTeX(parse(v.replace(/^[^=]*=(?!=)/, '')))); pv.className = 'preview'; } catch { pv.textContent = '…'; pv.className = 'preview err'; }
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); view.querySelector('#dgo')?.click(); } });
    view.querySelectorAll('#dkp button').forEach(b => {
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        const k = b.dataset.k, ins = { sin: 'sin(', cos: 'cos(', ln: 'ln(', '√': 'sqrt(' }[k] ?? k;
        const s = inp.selectionStart ?? inp.value.length, e2 = inp.selectionEnd ?? s;
        inp.value = inp.value.slice(0, s) + ins + inp.value.slice(e2);
        inp.focus(); inp.setSelectionRange(s + ins.length, s + ins.length);
        inp.dispatchEvent(new Event('input'));
      });
    });
    view.querySelector('#dquit').addEventListener('click', leave);

    // 4段のヒント（v0.62.0）：1 着眼点 → 2 技法 → 3 変形の方向 → 4 答え。開いた段数を記録する（4 は答えを見たので不正解）
    let hOpen = 0;
    const hintBtn = view.querySelector('#dhint');
    if (hintBtn) hintBtn.addEventListener('click', () => {
      if (hOpen === 3) { hOpen = 4; settle(false, '', true); return; }
      hOpen++;
      const box = document.createElement('div');
      box.className = 'dhint fade-in';
      // 解法カード：問題ごとの指定（cards。int.classic の6問）があればそれ、なければテンプレートの req・short・alt
      const cards = hOpen === 2 && ctx.techName ? (p.cards || [...p.tech.req, ...p.tech.short, ...p.tech.alt]).map(ctx.techName).filter(Boolean) : [];
      box.innerHTML = `<span class="dhint-l">${HINT_LABELS[hOpen - 1]}</span><div>${ctx.esc([p.look, p.how, p.step][hOpen - 1])}${cards.length ? `<div class="dhint-cards"><span class="muted small">解法カード</span>${cards.map(c => `<span class="chip tech">${ctx.esc(c)}</span>`).join('')}</div>` : ''}</div>`;
      view.querySelector('#dh').appendChild(box);
      ctx.math(box);
      // 3段まではヒント。4回目は答えを見る（不正解として記録する）ことを、押す前にボタンで示す
      hintBtn.textContent = hOpen === 3 ? '答えを見る（不正解として記録）' : `ヒント ${hOpen + 1}/3`;
      hintBtn.classList.toggle('dshow', hOpen === 3);
      inp.focus({ preventScroll: true });
    });

    // 判定のあと・答えを見たあと（viewed）：記録して、結果と「次へ」を出す
    function settle(ok, note, viewed = false) {
      res.push(ok);
      rows.push({ p, ok, h: hOpen, ms: Date.now() - shownAt, viewed });
      // 1問ごとの記録（v0.60.0）：テンプレートID・種で問題を作り直せる。時間は1時間で頭打ち（開いたまま離れた場合）。h は開いたヒントの段数（v0.62.0）
      const now = Date.now();
      addDrillLog(drillState(), { d: p.id, s: p.seed, t: now, ok: ok ? 1 : 0, ms: Math.min(now - shownAt, 3600000), ...(note ? { f: 1 } : {}), ...(hOpen ? { h: hOpen } : {}), ...(focusMode ? { md: 'B' } : {}) });
      ctx.save();
      if (!viewed) ctx.play(ok ? 'correct' : 'wrong');
      inp.readOnly = true;
      view.querySelector('#dgo').remove();
      if (hintBtn) hintBtn.remove();
      const fb = view.querySelector('#dfb');
      const head = viewed ? '答えを見ました' : ok ? (hOpen ? `正解（ヒント ${hOpen}段）` : '正解') : '違います';
      fb.innerHTML = `<div class="result ${ok ? 'ok' : 'ng'} fade-in"><span class="mark">${ok ? ctx.ICON.ok : ctx.ICON.ng}</span><div>${head}${note ? `<small>${note}</small>` : ''}${viewed ? '<small>不正解として記録しました。次に出たときは、ヒントの段を少なくして解いてみよう。</small>' : ''}</div></div>
        ${ok ? '' : `<div class="solution"><div class="title">答</div><div class="dans" id="dkey"></div></div>`}
        <button class="btn primary block" id="dnext" style="margin-top:12px">${i + 1 < n ? '次へ' : '結果を見る'}</button>`;
      if (!ok) ctx.tex(fb.querySelector('#dkey'), p.a, true);
      const next = () => { i++; i < n ? show() : finish(); };
      fb.querySelector('#dnext').addEventListener('click', next);
      if (ok) setTimeout(() => { if (document.body.contains(fb) && fb.querySelector('#dnext')) next(); }, 650);
    }

    view.querySelector('#dgo').addEventListener('click', () => {
      const v = inp.value.trim();
      if (!v) return;
      const r = checkField(p.field, { mode: 'plain', text: v });
      if (r.syntax) { view.querySelector('#dfb').innerHTML = `<div class="inline-err">${ctx.esc(r.error || '書き方を確かめてください')}</div>`; return; }
      let ok = r.ok === true, note = '';
      if (ok && !formOK(v, p.form)) { ok = false; note = p.form === 'factor' ? '値は合っていますが、因数分解した形（積の形）で答えます。' : '値は合っていますが、展開した形（和の形）で答えます。'; }
      settle(ok, note);
    });
  }

  // 間違えた問題の解法（v0.67.0）：カードへのリンク。カードには、その解法を使う問題集の問題が並ぶ（問題バンクへの橋渡し）
  function missHTML() {
    const ids = [];
    res.forEach((ok, k) => {
      if (ok) return;
      const p = probs[k], c = (p.cards || [...p.tech.req, ...p.tech.short])[0];
      if (c && !ids.includes(c) && c !== opts.tech) ids.push(c);
    });
    if (!ids.length) return '';
    return `<div class="dmiss"><p class="small" style="margin:0 0 6px"><b>間違えた問題の解法</b>：カードで考え方と、この解法を使う問題集の問題を見られます。</p>
      <div class="dmiss-cards">${ids.slice(0, 4).map(c => `<a class="chip tech" href="#tech=${ctx.esc(c)}">${ctx.esc((ctx.techName && ctx.techName(c)) || c)}</a>`).join('')}</div></div>`;
  }

  function finish() {
    const ms = Date.now() - t0, ok = res.filter(Boolean).length;
    const st = drillState();
    st.best = st.best || {};
    // 自己ベスト：集中練習では付けない。計算帯を選んだときは「分野@段階」に付ける
    const key = bestKey(topic, opts.band), noBest = focusMode, prev = noBest ? null : st.best[key];
    const better = !noBest && (!prev || ok / n > prev.ok / prev.n || (ok / n === prev.ok / prev.n && ms < prev.ms));
    if (better) st.best[key] = { ok, n, ms, at: Date.now() };
    ctx.save();
    ctx.play('finish');
    view.innerHTML = `
      <div class="fade-in">
        <div class="kicker">${title}</div>
        <h1>${ok} / ${n} 正解</h1>
        <div class="stat-row">
          <div class="stat"><b>${Math.round(ok / n * 100)}%</b><span>正答率</span></div>
          <div class="stat"><b>${fmtTime(ms)}</b><span>かかった時間</span></div>
          <div class="stat"><b>${Math.round(ms / Math.max(1, res.length) / 1000)}秒</b><span>1問あたり</span></div>
        </div>
        <p class="muted small dsum">${res.length}問の記録を残しました。${noBest ? '集中練習では自己ベストを付けません。' : better ? (prev ? '<b>自己ベストを更新しました。</b>' : 'この組み合わせの最初の記録を、自己ベストにしました。') : prev ? `自己ベストは ${prev.ok}/${prev.n}・${fmtTime(prev.ms)}（更新なし）。` : ''}手応えは、計算トップの「計算の手応え」に反映されます。</p>
        <ol class="drows">${rows.map((r, k) => `<li class="${r.ok ? 'ok' : 'ng'}"><span class="dr-mark" aria-label="${r.ok ? '正解' : '不正解'}">${r.ok ? '○' : '×'}</span><span class="dr-q" data-k="${k}"></span><span class="dr-meta"><span class="chip dlv lv-${bandOf(templateById(r.p.id).axes).level}">${bandOf(templateById(r.p.id).axes).label}</span> ${Math.round(r.ms / 1000)}秒${r.viewed ? '・答えを見た' : r.h ? `・ヒント${r.h}段` : ''}</span></li>`).join('')}</ol>
        ${missHTML()}
        <div class="btn-row"><button class="btn" id="dagain">もう一度</button><button class="btn primary" id="dhome">${opts.tech ? 'カードに戻る' : '計算トップへ'}</button></div>
      </div>`;
    ctx.setImmersive(false);
    if (view.querySelector('.dmiss')) ctx.math(view.querySelector('.dmiss'));
    view.querySelectorAll('.dr-q').forEach(el => ctx.tex(el, rows[+el.dataset.k].p.q, false));
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    ctx.birdSay(pick(ok === n
      ? ['全問正解！ 計算が安定してきました。', 'パーフェクト！ 手が覚えてきましたね。', '全問正解です。次は時間を少し縮めてみよう。']
      : ok >= n * 0.7
        ? ['いい調子です。間違えた形を、次はゆっくり確かめよう。', 'あと少しで全問正解！ 間違えた1問を見直そう。', 'だいぶ安定してきました。ミスの形をメモしておくと減らせます。']
        : ['計算はまず正確さから。符号と係数を1つずつ確認しよう。', '焦らなくて大丈夫。途中式を1行ずつ書くとミスが減ります。', 'ゆっくりでいいので、まずは全部合わせることを目指そう。']), { sound: false });
    view.querySelector('#dagain').addEventListener('click', () => runDrill(view, ctx, topic, opts));
    view.querySelector('#dhome').addEventListener('click', leave);
  }
  show();
}
