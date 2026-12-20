// 計算の手応え（v0.67.0。docs/calculation-improvement-plan.md 第11章・ステップ10）
// 計算トレーニングの記録 state.drill.log から、解法カードごとの「手応え」を出す。依存の無い純粋な関数だけ（テストしやすいように）。
//
// ・数えるのは、そのカードを使う問題の直近 FEEL.window 回。カードは、テンプレートの req・short（問題ごとの指定 cards があればそれ）。
// ・見るもの：独力の正解（ヒントを開かずに正解）の割合・目安の秒数に対する時間の比（独力の正解だけの中央値）・
//   ヒントを開いた割合。
// ・v0.69.0 で混合（md:'C'）・実戦（md:'D'）のモードを外した。それらの古い記録も、ふつうの1回として数える。
//   混合の解法の選択（pk・pc）は、もう増えないので見ない（古い選択の誤りで、いつまでも「手応えあり」にならないのを避ける）。
// ・言葉は断定しない：記録なし／記録が少ない／練習中／手応えあり／復習どき。
//   習熟の判定（js/mastery.js の 未学習・学習中・要復習・習得。記述問題の自己採点が土台）とは別の物差しなので、言葉も分ける。
// ・しきい値は案（記録がたまったら見直す）。

export const FILE_VERSION = '0.1.0';

export const FEEL = {
  window: 10,      // 直近何回を見るか
  minN: 5,         // これより少なければ「記録が少ない」
  solo: 0.8,       // 独力の正解の割合
  time: 1.5,       // 目安の秒数に対する時間の比（中央値）
  hint: 0.2,       // ヒントを開いた割合
  staleDays: 14,   // 手応えがあっても、これだけ空いたら「復習どき」
};
export const FEEL_LABELS = { none: '記録なし', few: '記録が少ない', practice: '練習中', good: '手応えあり', review: '復習どき' };
// 並べる順：復習どき → 練習中 → 記録が少ない → 手応えあり
export const FEEL_ORDER = { review: 0, practice: 1, few: 2, good: 3, none: 4 };

const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// log：drill.log。opts.cardsOf(entry) → その記録が数えられるカード ID の並び。opts.secOf(templateId) → 目安の秒数（無ければ null）
export function cardFeel(log, { now = Date.now(), cardsOf, secOf } = {}) {
  const by = new Map();
  for (const e of Array.isArray(log) ? log : []) {
    if (!e || typeof e.d !== 'string' || !Number.isFinite(e.t)) continue;
    for (const c of cardsOf(e) || []) {
      if (!by.has(c)) by.set(c, []);
      by.get(c).push(e);
    }
  }
  const out = [];
  for (const [card, all] of by) {
    const es = [...all].sort((a, b) => a.t - b.t);
    const win = es.slice(-FEEL.window);
    const solo = win.filter(e => e.ok === 1 && !e.h);
    const ratios = solo.map(e => { const sec = secOf(e.d); return sec ? e.ms / (sec * 1000) : null; }).filter(r => r != null && Number.isFinite(r));
    const f = {
      card,
      n: es.length,
      w: win.length,
      soloN: solo.length,
      soloRate: win.length ? solo.length / win.length : 0,
      timeRatio: median(ratios),
      hintRate: win.length ? win.filter(e => e.h >= 1).length / win.length : 0,
      last: es.length ? es.at(-1).t : null,
    };
    f.days = f.last == null ? null : (now - f.last) / 86400000;
    const last3 = es.slice(-3);
    f.recentMiss = last3.length === 3 && last3.filter(e => e.ok !== 1).length >= 2;
    const meets = f.soloRate >= FEEL.solo && f.timeRatio != null && f.timeRatio <= FEEL.time && f.hintRate <= FEEL.hint
      && !f.recentMiss;
    f.status = f.n < FEEL.minN ? 'few' : meets ? (f.days >= FEEL.staleDays ? 'review' : 'good') : 'practice';
    out.push(f);
  }
  return out.sort((a, b) => FEEL_ORDER[a.status] - FEEL_ORDER[b.status] || b.last - a.last);
}

// 1行の要約（数字だけ。判断の言葉は status の方で出す）
export function feelText(f) {
  const parts = [`独力の正解 ${f.soloN}/${f.w}`];
  if (f.timeRatio != null) parts.push(`時間 ${f.timeRatio.toFixed(1)}倍`);
  parts.push(`ヒント ${Math.round(f.hintRate * 100)}%`);
  return parts.join('・');
}
