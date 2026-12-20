// 問題の検算：原稿に書いた「解説とは別の計算」の値・式が、入力用の答えの欄とそれぞれ合うか（アプリの採点と同じ関数で）
//   文字式は乱数の代入で、近似値（≈）は丸めた桁の誤差まで（相対 0.6%。許容誤差いっぱいの 2% では、誤りを見逃すため）
import fs from 'fs';
import { parseSpec, checkField } from '../js/answer.js';
const C = JSON.parse(fs.readFileSync('content/quality/check.json', 'utf8'));
let bad = 0, n = 0, probs = 0;
for (const f of fs.readdirSync('content/problems')) for (const p of JSON.parse(fs.readFileSync(`content/problems/${f}`, 'utf8'))) {
  probs++;
  const say = (m) => { bad++; console.log(`✗ ${p.id} ${m}`); };
  let spec; try { spec = parseSpec(p.grading.spec); } catch (e) { say('入力用の答えが読めない：' + e.message); continue; }
  const fs0 = spec.parts.flatMap(q => q.fields.map(x => ({ ...x, n: q.n })));
  const items = (p.statement.tex.match(/\\item/g) || []).length;
  if (items && new Set(spec.parts.map(q => q.n)).size !== items) say(`小問の数 ${items} と、答えの小問の数が違う`);
  if (fs0.length !== (C[p.id] || []).length) { say(`欄 ${fs0.length} と検算 ${(C[p.id] || []).length} の数が違う`); continue; }
  fs0.forEach((x, i) => {
    n++;
    const t = C[p.id][i], num = /^-?[\d.]+(e[+-]?\d+)?$/.test(t) ? +t : null;
    if (x.tol && num !== null) { const v = x.value.fn({}); if (Math.abs(v - num) > 0.006 * Math.abs(num)) say(`(${x.n}) 答え ${v} と検算 ${num} が ${(100 * Math.abs(v / num - 1)).toFixed(2)}% 違う`); return; }
    const y = x.tol ? { ...x, tol: null } : x, r = checkField(y, { mode: 'plain', text: num !== null ? String(+num.toPrecision(12)) : t });
    if (r.ok !== true) say(`(${x.n}) 答え「${x.src}」と検算「${t}」が合わない ${r.error || ''}`);
  });
}
console.log(`${probs}問・${n}欄を検算${bad ? `、${bad} 件合わない` : '、すべて一致'}`);
process.exitCode = bad ? 1 : 0;
