// 学習記録（state.log）の集計（Phase 7・計画 v3 §6.7・§6.8）。DOM を使わない純粋な関数だけ。
// 記録の形も意味も変えない。画面（app.js の定着度）と点検ツール（tools/log_stats.mjs）が同じ関数を使う。
import { dayKey } from './scheduler.js';
export const FILE_VERSION = '0.1.0';

export const RESULTS = ['full', 'part', 'none'];
export const RESULT_NAME = { full: '完答', part: '一部', none: '解けず' };

// 1回の記録の結果（§6.7.2）：sg があれば sg、無ければ g（3以上＝完答、2＝一部、1以下＝解けず）。
// CSV の書き出し（○△×）と同じ規則
export function resultOf(l) {
  if (l && (l.sg === 'full' || l.sg === 'part' || l.sg === 'none')) return l.sg;
  const g = l ? Number(l.g) : 0;
  return g >= 3 ? 'full' : g === 2 ? 'part' : 'none';
}

// 問題ごとのいちばん新しい記録（t が最大。同じ t なら配列の後ろ）
export function latestByProblem(log) {
  const m = new Map();
  for (const l of log || []) {
    if (!l || typeof l.p !== 'string') continue;
    const o = m.get(l.p);
    if (!o || !(l.t < o.t)) m.set(l.p, l);
  }
  return m;
}

// 4つの数（§6.1-2）：ids（数える問題の ID の一覧）について、最後の結果で 完答・一部・解けず、記録の無いものは未着手。
// solved（state.problems）に入っているのに記録（log）が無い問題は other（結果が分からない）に数える。合計は ids の数
export function fourCounts(log, ids, solved = {}) {
  const last = latestByProblem(log);
  const c = { full: 0, part: 0, none: 0, fresh: 0, other: 0, total: 0 };
  for (const id of ids) {
    c.total++;
    const l = last.get(id);
    if (l) c[resultOf(l)]++;
    else if (solved && solved[id]) c.other++;
    else c.fresh++;
  }
  return c;
}

// 日ごとの履歴（§6.8）。新しい日が先。
//   n：その日の記録の件数（延べ。ホームの「今日 n / 8問」の n と同じ）
//   problems：その日に解いた問題（最初に解いた順）。results はその日の結果の流れ、last はその日の最後の結果
//   full・part・none：問題ごとのその日の最後の結果で数える（3つを足すと問題数）
export function dayHistory(log, keyOf = dayKey) {
  const days = new Map();
  const sorted = (log || []).filter(l => l && typeof l.p === 'string' && Number.isFinite(l.t)).map((l, i) => [l, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(x => x[0]);
  for (const l of sorted) {
    const k = keyOf(l.t);
    let d = days.get(k);
    if (!d) { d = { day: k, n: 0, byP: new Map() }; days.set(k, d); }
    d.n++;
    let p = d.byP.get(l.p);
    if (!p) { p = { p: l.p, results: [], logs: [] }; d.byP.set(l.p, p); }
    p.results.push(resultOf(l)); p.logs.push(l);
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)).map(d => {
    const problems = [...d.byP.values()].map(p => ({ ...p, last: p.results[p.results.length - 1] }));
    const c = { full: 0, part: 0, none: 0 };
    for (const p of problems) c[p.last]++;
    return { day: d.day, n: d.n, count: problems.length, ...c, problems };
  });
}

// 点検用の集計（tools/log_stats.mjs）：記録の分布（§6.7.4）。isBank(id) で入試問題かどうかを分ける
export function logStats(log, { isBank = () => true } = {}) {
  const s = {
    total: 0, bank: 0, builtin: 0, tech: 0, noSg: { bank: 0, builtin: 0 },
    g2: { full: 0, part: 0, none: 0, noSg: 0 }, bySgG: {}, byMd: {}, disp: { records: 0, items: 0 }, results: { full: 0, part: 0, none: 0 },
  };
  for (const l of log || []) {
    if (!l || typeof l.p !== 'string') continue;
    s.total++;
    const bank = isBank(l.p);
    if (bank) s.bank++; else s.builtin++;
    if (l.k === 't') s.tech++;
    const hasSg = l.sg === 'full' || l.sg === 'part' || l.sg === 'none';
    if (!hasSg) s.noSg[bank ? 'bank' : 'builtin']++;
    if (Number(l.g) === 2) { if (hasSg) s.g2[l.sg]++; else s.g2.noSg++; }
    const key = `${hasSg ? l.sg : '-'}/${l.g}`;
    s.bySgG[key] = (s.bySgG[key] || 0) + 1;
    if (bank) {
      const md = typeof l.md === 'string' ? l.md : '-';
      const m = s.byMd[md] || (s.byMd[md] = { n: 0, full: 0, part: 0, none: 0 });
      m.n++; m[resultOf(l)]++;
    }
    if (Array.isArray(l.disp) && l.disp.length) { s.disp.records++; s.disp.items += l.disp.length; }
    s.results[resultOf(l)]++;
  }
  return s;
}
