// 計算トレーニング：どのテンプレートも問題を作れる・答えの表示（TeX）の数値が採点の答えと合う・帯と目安の時間が合う・解法カードが実在する
import fs from 'fs';
import { TEMPLATES, makeFromTemplate, bandOf, SEC_RANGE, TOPICS, poolFor, BANDS, BAND_MIN } from '../js/drill.js';
import { checkField } from '../js/answer.js';
import { createRequire } from 'module';
const katex = createRequire(import.meta.url)('../vendor/katex.min.js');
const cards = new Set(JSON.parse(fs.readFileSync('content/techniques.json', 'utf8')).techniques.map(t => t.id));
let bad = 0; const say = (m) => { bad++; console.log('✗ ' + m); };
for (const t of TEMPLATES) {
  let nul = 0; const b = bandOf(t.axes).level, [lo, hi] = SEC_RANGE[b];
  if (t.sec < lo || t.sec > hi) say(`${t.id}：目安 ${t.sec} 秒が、帯 ${b} の範囲 ${lo}〜${hi} の外`);
  for (const c of [...t.tech.req, ...t.tech.short]) if (!cards.has(c)) say(`${t.id}：解法カード ${c} が無い`);
  for (let s = 1; s <= 120; s++) {
    const p = makeFromTemplate(t.id, s); if (!p) { nul++; continue; }
    const v = p.field.value.fn({}), shown = p.a.replace(/\\,\\mathrm\{.*$/, '').replace(/\\dfrac\{?(-?[\d.]+)\}?\{?([\d.]+)\}?/, '($1)/($2)').replace(/\\times10\^\{(-?\d+)\}/, '*10^($1)');
    if (!Number.isFinite(v)) { say(`${t.id} 種 ${s}：答えが数でない`); break; }
    if (checkField({ ...p.field, tol: 0.006 }, { mode: 'plain', text: shown }).ok !== true) { say(`${t.id} 種 ${s}：表示 ${p.a} と答え ${v} が合わない`); break; }
    try { for (const x of [p.q, p.a, ...[p.ask, p.look, p.how, p.step].flatMap(z => [...z.matchAll(/\$([^$]+)\$/g)].map(m => m[1]))]) katex.renderToString(x, { throwOnError: true, strict: false }); } catch (e) { say(`${t.id}：KaTeX ${e.message}`); break; }
  }
  if (nul) say(`${t.id}：作れない種が ${nul} 個`);
}
for (const b of BANDS) console.log(`${b.label} ${poolFor('mix', { band: b.level }).length}種類`);
for (const t of TOPICS) if (poolFor(t.id).length < BAND_MIN) say(`${t.name} が少ない`);
console.log(`テンプレート ${TEMPLATES.length}種類${bad ? `、誤り ${bad}` : ' OK'}`); process.exitCode = bad ? 1 : 0;
