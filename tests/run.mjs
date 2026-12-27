// ARCHIMEDA の検査をまとめて実行する（GitHub Actions でも同じもの）
//   node tests/run.mjs          計算・問題・データ
//   node tests/run.mjs --e2e    ブラウザでの通し操作も（Playwright が必要）
// どれか1つでも失敗したら終了コード 1。
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), py = process.env.PYTHON || 'python3', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archimeda-')), dist = path.join(tmp, 'dist');
const steps = [
  ['実験室の計算と、理論解・文献値の照合', 'node', ['tests/lab_solvers.test.mjs']],
  ['実験室と問題のつながり（条件・答え・予想の問題・モデルの保存とリンク）', 'node', ['tests/lab_links.test.mjs']],
  ['問題の原稿（content/source）と content/ が同じ', py, ['tools/build_content.py', '--check']],
  ['問題の検算（解説とは別の計算が、アプリの採点で正解になる）', 'node', ['tests/content_check.mjs']],
  ['入力用の答えが読める・正解を入れると正解になる', 'node', ['tools/check_answers.mjs', 'data']],
  ['選択式の選択肢が、入力用の答えと合っている', 'node', ['tools/make_choices.mjs', 'content', '--check']],
  ['data/ が content/ と合っている', py, ['-c', `import sys,filecmp; sys.path.insert(0,'tools'); import build_app_data as B; from pathlib import Path
t=Path(${JSON.stringify(path.join(tmp, 'data'))}); B.build('content', t); a={p.relative_to(t).as_posix() for p in t.rglob('*.json')}; b={p.relative_to('data').as_posix() for p in Path('data').rglob('*.json')}
bad=sorted(a^b)+[f for f in a&b if not filecmp.cmp(t/f, Path('data')/f, shallow=False)]
print('違うファイル', bad); sys.exit(1 if bad else 0)`]],
  ['解法カードの参照先', py, ['tools/audit_techniques.py']],
  ['すべての数式を KaTeX で描画できる', 'node', ['tools/check_katex.cjs']],
  ['計算トレーニングのテンプレート', 'node', ['tests/drill_templates.test.mjs']],
  ['計算トレーニングの答え・ヒントの式（問題文の数だけから、別の解き方で）', 'node', ['tests/drill_independent.test.mjs']],
  ['自動採点', 'node', ['tests/answer.test.mjs']],
  ['解法の習熟度', 'node', ['tests/mastery.test.mjs']],
  ['学習記録の保存・点検・バックアップ', 'node', ['tests/store.test.mjs']],
  ['学習記録の保全の境界条件', 'node', ['tests/store_edge.test.mjs']],
  ['グラフの標本の取り方', 'node', ['tests/graph_sampling.test.mjs']],
  ['複素数平面・ベクトルの式', 'node', ['tests/plane.test.mjs']],
  ['ホーム画面アプリのはね返り止め', 'node', ['tests/page_bounce.test.mjs']],
  ['CSS の変数に定義の無いものが無い', 'node', ['tools/css_unused.mjs', '--check']],
  ['配信用の dist/（必要なファイルだけ・版が揃う・CSP）', py, ['tools/build_dist.py', dist]],
];
if (process.argv.includes('--e2e')) steps.push(['ブラウザでの通し操作（配信用の dist/ を CSP つきで）', 'node', ['tests/e2e_lab.mjs', dist]]);
let failed = 0;
for (const [name, cmd, args] of steps) {
  const t0 = Date.now(), r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }), ok = r.status === 0;
  console.log(`${ok ? '✓' : '✗'} ${name}（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  if (!ok) { failed++; console.log(((r.stdout || '') + (r.stderr || '')).split('\n').filter(l => l.trim()).slice(-25).map(l => '    ' + l).join('\n') || `    ${r.error || r.status}`); }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} 件失敗しました` : '\nすべて通りました'); process.exitCode = failed ? 1 : 0;
