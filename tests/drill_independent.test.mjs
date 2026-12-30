// 計算トレーニングの答えを、テンプレートの式を使わずに確かめる
//   画面に出る問題文（q・ask）の数だけを読み、SI 単位にそろえてから、つり合い・積分・エネルギー・特性方程式などの元の法則で解き直す。
//   答え・答えの表示・ヒント3の式の値を、その結果と比べる。1 桁ずれた答えを不正解にすることも見る。
//   テンプレートを足したら、ここに解き方を足すこと（無いと落ちる）
import { TEMPLATES, makeFromTemplate } from '../js/drill.js';
import { checkField } from '../js/answer.js';

let bad = 0, n = 0; const say = (m) => { bad++; if (bad <= 40) console.log('✗ ' + m); };
const PI = Math.PI, g = 9.81;
// ---- TeX の数式 → 数（ふつうの優先順位で読む。文字が残る式は null）
function texValue(s) {
  let t = s.replace(/\\,?\\mathrm\{[^{}]*\}/g, '').replace(/\\,/g, '').replace(/\\left|\\right/g, '');
  t = t.replace(/\\d?frac\\pi(\d)/g, '((PI)/($1))').replace(/\\d?frac1\{/g, '\\dfrac{1}{').replace(/\\d?frac(\d)(\d)/g, '(($1)/($2))').replace(/\\times/g, '*').replace(/\\div/g, '/').replace(/(\d)\\pi/g, '$1*PI').replace(/\\pi/g, 'PI').replace(/\\ln/g, 'LN');
  for (let i = 0; i < 9; i++) t = t.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))').replace(/\\sqrt\{([^{}]*)\}/g, 'SQ($1)').replace(/\^\{([^{}]*)\}/g, '**($1)');
  t = t.replace(/\^/g, '**').replace(/\s/g, '').replace(/(\d)(SQ|LN)/g, '$1*$2');
  if (!t || !/^[\d.+\-*/()]+$/.test(t.replace(/PI|SQ|LN/g, ''))) return null;
  return Function('PI', 'SQ', 'LN', `return ${t}`)(PI, Math.sqrt, Math.log);
}
// ---- 問題文を読む：「名前=値 単位」→ SI の値。書かれている単位で換算する（同じ単位を後ろにまとめて書いた式は、後ろの単位を使う）
const SI = { kN: 1e3, N: 1, mm: 1e-3, m: 1, MPa: 1e6, GPa: 1e9, rpm: 2 * PI / 60, 'rad/s': 1, 'm/s': 1, 'km/h': 1000 / 3600, 'L/min': 1e-3 / 60, 'm^2/s': 1, 'm^2': 1, '/K': 1, K: 1, kW: 1e3, 'N\\,m': 1, kg: 1, 'kg/s': 1, 'N/m': 1, 'kg/m^3': 1, 'm/s^2': 1, 'W/(m\\,K)': 1, 'W/(m^2K)': 1 };
function read(q) {
  const out = {}; let unit = null;
  for (const part of q.split(',\\ ').reverse()) {
    const u = part.match(/\\,\\mathrm\{((?:[^{}])*)\}/); if (u) { unit = u[1]; if (!(unit in SI)) throw new Error('知らない単位 ' + unit); }
    const body = part.replace(/\\,\\mathrm\{[^{}]*\}/, '').replace(/\\ ?\\?text\{[^{}]*\}/g, ''), eq = body.lastIndexOf('='), name = eq < 0 ? '' : body.slice(0, eq), k = unit ? SI[unit] : 1;
    const bare = !u && /^(C_D|f|z_\d|\\zeta|D_1\/D_2)$/.test(name) || /SI 単位/.test(q);   // 単位の無い量
    if (eq < 0 && /\\times/.test(body)) { const [b, h] = body.split('\\times').map(Number); out.b = b * k; out.h = h * k; } else out[name] = texValue(body.slice(eq + 1)) * (bare ? 1 : k);
  }
  return out;
}
// ---- 道具
const integ = (f, a, b, m = 400) => { const h = (b - a) / m; let s = f(a) + f(b); for (let i = 1; i < m; i++) s += f(a + i * h) * (i % 2 ? 4 : 2); return s * h / 3; };
const root = (f, a, b) => { let fa = f(a); for (let i = 0; i < 100; i++) { const c = (a + b) / 2, fc = f(c); if ((fc > 0) === (fa > 0)) { a = c; fa = fc; } else b = c; } return (a + b) / 2; };
const Irect = (b, h) => integ(y => b * y * y, -h / 2, h / 2);                     // 図心まわりの帯の和
const near2 = (a, b, tol) => Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-300);
// はりを両端から積分する：曲げモーメント M(x) → たわみ角・たわみ（台形則。両端のたわみが 0 になるように傾きを決める）
function sagSimple(M, L, EI, m = 2000) { const h = L / m; let th = 0, y = 0, ys = [0]; for (let i = 0; i < m; i++) { const k0 = -M(i * h) / EI, k1 = -M((i + 1) * h) / EI; y += th * h + (2 * k0 + k1) * h * h / 6; th += (k0 + k1) * h / 2; ys.push(y); } return Math.max(...ys.map((v, i) => v - y * i / m)); }

// ---- 解き方：d = 読みとった値（SI）、返すのは問いの単位の答え。step はヒント3の各式の値（画面の単位）
const S = {
  'unit.mpa': d => { const v = d.F / (d.b * d.h) / 1e6; return { v, step: [v] }; },
  'unit.rpm': d => { const T = 2 * PI / d.n, v = 2 * PI / T; return { v, step: [v] }; },
  'unit.kmh': (d, q) => { const v = parseFloat(q) * 1000 / 3600; return { v, step: [v] }; },
  'unit.flow': d => { const A = integ(r => 2 * PI * r, 0, d.d / 2); return { v: d.Q / A, step: [A] }; },
  'unit.re': d => { const rho = 1000, mu = d['\\nu'] * rho, v = rho * d.V ** 2 / (mu * d.V / d.D); return { v, step: [v] }; },   // 慣性力 ÷ 粘性力
  'axial.elong': d => { const k = d.E * 1 / d.L, v = d['\\sigma'] * 1 / k * 1e3; return { v, step: [v] }; },                       // 断面積 1 m² の棒をばねと見る
  'axial.thermal': d => { const free = d['\\alpha'] * d['\\Delta T'], s = root(x => free - x / d.E, 0, 1e10) / 1e6; return { v: s, step: [s] }; },
  'axial.dia': d => { const v = root(x => d.P / integ(r => 2 * PI * r, 0, x / 2) - d['\\sigma_a'], 1e-4, 1) * 1e3; return { v, step: [d.P / d['\\sigma_a'] * 1e6] }; },
  'axial.mohr': d => { const sx = d['\\sigma_x'] / 1e6, sy = d['\\sigma_y'] / 1e6, t = d['\\tau_{xy}'] / 1e6, f = a => sx * Math.cos(a) ** 2 + sy * Math.sin(a) ** 2 + 2 * t * Math.sin(a) * Math.cos(a);   // 面を回して最大を探す
    let a = 0; for (let i = 0; i < 3600; i++) if (f(i * PI / 3600) > f(a)) a = i * PI / 3600; const v = f(root(x => f(x + 1e-5) - f(x - 1e-5), a - 1e-3, a + 1e-3)); return { v, step: [(sx + sy) / 2, v - (sx + sy) / 2] }; },
  'beam.I': d => { const v = Irect(d.b, d.h) * 1e8; return { v, step: [v] }; },
  'beam.moment': d => { const R = root(r => r * d.L - d.P * (d.L - d.a), 0, d.P); let v = 0; for (let i = 0; i <= 1200; i++) { const x = d.L * i / 1200; v = Math.max(v, R * x - (x > d.a ? d.P * (x - d.a) : 0)); } return { v: v / 1e3, step: [R / 1e3] }; },
  'beam.stress': d => { const M = d.P * d.L, e = M / Irect(d.b, d.h) * d.h / 2; return { v: e / 1e6, step: [M * 1e3] }; },
  'beam.defl': (d, q, ask) => { if (!/両端支持/.test(ask) || !/中央/.test(ask)) throw new Error('支え方と荷重の位置が問題文に無い'); const I = Irect(d.b, d.h); return { v: sagSimple(x => d.P / 2 * Math.min(x, d.L - x), d.L, d.E * I) * 1e3, step: [I * 1e12] }; },
  'beam.scale': (d, q, ask) => { const k = +q.match(/\\times(\d)/)[1], w = q.match(/はりの(..?)\}/)[1], out = /応力/.test(ask);
    const f = (b, h, L) => out ? 1e3 * L / 4 / Irect(b, h) * h / 2 : sagSimple(x => 500 * Math.min(x, L - x), L, 2e11 * Irect(b, h)); const v = f(w === '幅' ? 0.03 * k : 0.03, w === '高さ' ? 0.05 * k : 0.05, w === '長さ' ? k : 1) / f(0.03, 0.05, 1); return { v, step: [k, Math.round(Math.log(v) / Math.log(k))] }; },
  'rot.gear': d => { const pitch = 0.01, V = d.n_1 / (2 * PI) * d.z_1 * pitch, v = V / (d.z_2 * pitch) * 60; return { v, step: [v] }; },    // ピッチ円の周速が等しい
  'rot.torque': d => { const rev = d.n / (2 * PI), v = d.P / rev / (2 * PI); return { v, step: [d.n] }; },                          // 1 回転の仕事 = 2πT
  'rot.tau': d => { const J = integ(r => 2 * PI * r ** 3, 0, d.d / 2); return { v: d.T / J * d.d / 2 / 1e6, step: [d.T * 1e3] }; },
  'rot.wheel': d => { const s = d.m / (PI * d.R ** 2), E = integ(r => s * 2 * PI * r * (d.n * r) ** 2 / 2, 0, d.R); return { v: E / 1e3, step: [integ(r => s * 2 * PI * r ** 3, 0, d.R)] }; },
  'vib.wn': d => { const v = root(w => d.k - d.m * w * w, 0, 1e4); return { v, step: [v] }; },
  'vib.keq': (d, q, ask) => { const a = d.k_1, b = d.k_2, v = /並列/.test(ask) ? a * 1 + b * 1 : 1 / (1 / a + 1 / b); return { v, step: [v] }; },
  'vib.zeta': d => { const re = -d.c / (2 * d.m), im = Math.sqrt(d.k / d.m - re * re); return { v: -re / Math.hypot(re, im), step: [root(c => c * c - 4 * d.m * d.k, 0, 1e5)] }; },   // 特性根の向き
  'vib.reson': d => { const w = d['\\omega'], wn = d['\\omega_n'], m = 1, k = m * wn * wn, F = 1, X = F / (k - m * w * w); return { v: Math.abs(X) / (F / k), step: [w / wn] }; },
  'fluid.hydro': d => { const v = integ(() => 1000 * d.g, 0, d.h) / 1e3; return { v, step: [v * 1e3] }; },
  'fluid.cont': d => { const k = d['D_1/D_2'], A = x => PI / 4 * x * x; return { v: d.V_1 * A(k) / A(1), step: [k * k] }; },
  'fluid.torr': d => { const v = root(x => g * d.h - x * x / 2, 0, 100); return { v, step: [v] }; },
  'fluid.loss': d => { const tau = d.f / 4 * 1000 * d.V ** 2 / 2, v = tau * PI * d.D * d.L / (PI / 4 * d.D ** 2); return { v: v / 1e3, step: [1000 * d.V ** 2 / 2, d.L / d.D] }; },                // 壁のせん断力と圧力のつり合い
  'fluid.drag': d => { const q = d['\\rho'] * d.V ** 2 / 2; return { v: q * d.S * d.C_D, step: [q] }; },
  'heat.wall': d => { const v = d['\\lambda'] * d['\\Delta T'] / d.L; return { v, step: [v] }; },
  'heat.sens': d => { const v = d['\\dot m'] * integ(() => 4.19, 0, d['\\Delta T']); return { v, step: [v] }; },
  'heat.series': d => { const T = q => 1 - q / d.h_1 - q * d.L / d['\\lambda'] - q / d.h_2, v = root(T, 0, 1e4); return { v, step: [1 / v] }; },            // 温度差 1 K で、温度の合計が合う熱流束
  'heat.lmtd': d => { const a = d['\\Delta T_1'], b = d['\\Delta T_2'], v = integ(x => a * (b / a) ** x, 0, 1); return { v, step: [v] }; },                  // 温度差が指数で変わる面の平均
  'heat.carnot': d => { const Qh = 1, s = Qh / d.T_H, Ql = s * d.T_L, v = (Qh - Ql) / Qh; return { v, step: [v] }; },                                    // エントロピーが釣り合う
};

for (const t of TEMPLATES) {
  if (!S[t.id]) { say(`${t.id}：独立な解き方が無い`); continue; }
  const seen = new Set(); let c = 0;
  for (let s = 1; s <= 1500; s++) {
    const p = makeFromTemplate(t.id, s); if (!p) { say(`${t.id} 種 ${s}：作れない`); continue; }
    const key = p.q + p.ask; if (seen.has(key)) continue; seen.add(key); n++;
    let r; try { r = S[t.id](read(p.q), p.q, p.ask); } catch (e) { say(`${t.id}：${e.message}（${p.q}）`); break; }
    const v = p.field.value.fn({}), tol = p.field.tol, W = `${t.id}（${p.q}）`, no = bad;
    if (!near2(v, r.v, tol ? 6e-4 : 1e-6)) say(`${W}：答え ${v}、解き直し ${r.v}`);
    if (!near2(texValue(p.a), r.v, 6e-3)) say(`${W}：表示 ${p.a}、解き直し ${r.v}`);
    const judge = (x) => checkField(p.field, { mode: 'plain', text: String(x) }).ok;
    if (tol && judge(+r.v.toPrecision(3)) !== true) say(`${W}：有効数字3桁の答え ${r.v.toPrecision(3)} が不正解になる`);
    for (const k of [10, 0.1, 1000, 2, 0.5, 1.05]) if (judge(+(r.v * k).toPrecision(6)) === true) say(`${W}：${k} 倍の答えが正解になる`);
    if (/\d\.\d{7,}/.test([p.q, p.a, p.ask, p.look, p.how, p.step].join(' '))) say(`${W}：丸めの残りが表示に出ている：${p.step} / ${p.a}`);
    const M = [...p.step.matchAll(/\$([^$]+)\$/g)].map(m => m[1].split('=').map(texValue).filter(x => x !== null));
    if (M.length !== r.step.length) say(`${W}：ヒントの式の数 ${M.length}（${p.step}）`);
    else M.forEach((xs, i) => { if (!xs.length) say(`${W}：ヒントの式を読めない ${p.step}`); for (const x of xs) if (!near2(x, r.step[i], 6e-3)) say(`${W}：ヒント ${p.step} の値 ${x}、解き直し ${r.step[i]}`); });
    if (bad > no && ++c >= 2) break;   // 同じ型の誤りは2つまで
  }
}
for (const id in S) if (!TEMPLATES.some(t => t.id === id)) say(`${id}：テンプレートが無い`);
console.log(`計算トレーニングの独立な検算：${TEMPLATES.length}種類・${n}問${bad ? `、${bad} 件合わない` : ' OK'}`); process.exitCode = bad ? 1 : 0;
