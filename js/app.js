import { parse, toTeX, relationToTeX, equivalent, sameNumberSet } from './parser.js';
import { Graph, COLORS } from './graph.js';
import { Graph3D } from './graph3d.js';
// 版の確認用（古いファイルに FILE_VERSION が無くても読み込みが止まらないよう名前空間で取り込む）
import * as M_G3 from './graph3d.js';
import * as M_CONTENT from './content.js';
import * as M_SCHED from './scheduler.js';
import * as M_GRAPH from './graph.js';
import * as M_PLANE from './plane.js';
import * as M_PARSER from './parser.js';
import * as M_CAT from './catalog.js';
import * as M_MAST from './mastery.js';
import * as M_ANS from './answer.js';
import * as M_UI from './ui.js';
import * as M_DRILL from './drill.js';
import * as M_STORE from './store.js';
import { freshState, createStore, audit, repair, makeBackup, readBackup, restoreState, counts, mergeState, BROKEN_PREFIX } from './store.js';
import { parseSpec, checkField, fieldHint, fieldUnit, fieldTeX, condTeX, exprTeX } from './answer.js';
import { ICON, play, setSound, applyTheme, stopPageBounce, BIRD_SVG, BIRD_NAME, birdMessage } from './ui.js';
import { renderDrillHome } from './drill.js';
import { bigOps, formatSolution, solutionSections } from './solution.js';
import * as M_REC from './records.js';
import { resultOf, latestByProblem, fourCounts, dayHistory, RESULT_NAME } from './records.js';
import * as M_SOL from './solution.js';
import { LABS } from './lab/registry.js';
import { CARDS, cardById, problemById, unitById, subjectById } from './content.js';
import { review, retrievability, dayKey } from './scheduler.js';
import {
  LEVELS, FIELDS, ENTRIES, META, fieldByKey, entryById, loadCatalog, ensureBodies, getBody,
  subjectsWithFields, pool, pickPractice, pickReview, dueEntries, nextReviewTime, pickToday, similarTo, loadTechniques,
} from './catalog.js';
import { techMastery, techCandidates, masterChecklist, makeCtx, transferTargets, transferWhy, MASTER, STATUS, TRANSFER, TRANSFER_KIND } from './mastery.js';
import { currentView, archivedOf, logTag, statTag, currentStat, isCurrentLog } from './revisions.js';

const VERSION = '0.1.0';
const KEY = 'archimeda.v2';
let sync = null, syncApplying = false, syncStatus = null;   // アカウントと同期（initSync で用意）
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

// ---------- 保存（v0.23：読み書き・移行・控えは js/store.js） ----------
//   読めない記録は上書きせずに退避、保存に失敗したら前の記録のまま、別のタブの保存とは合わせてから保存する。
// localStorage そのものを使えない環境（一部のプライベートモード・保存を禁止した設定）だけ、この画面の中だけで動く。
//   getItem の一時的な失敗はここでは判定しない（store.js が「読めない」として扱い、保存のときに読み直す）
let LS, noStorage = false;
try { LS = window.localStorage; if (!LS) throw new Error('no localStorage'); } catch {
  noStorage = true;
  const m = new Map();
  LS = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
const store = createStore(LS, { app: VERSION });
const boot = store.load();
let state = boot.state;
// 設定・選んだ分野などが変わった時刻（端末どうしで食い違ったら新しい方を採る）
let lwwSig = null;
let saveWarned = false;
let persistAsked = false;
const SAVE_MSG = {
  quota: 'この端末の保存領域がいっぱいで、記録を保存できませんでした（前に保存した記録は残っています）。設定から書き出しておいてください。',
  write: 'この端末に記録を書き込めませんでした（前に保存した記録は残っています）。設定から書き出しておいてください。',
  read: 'この端末に保存した記録を読めないため、上書きしないよう保存を止めています。しばらくしてから再読み込みしてください。',
  verify: '記録を保存できたか確かめられませんでした。設定から書き出しておいてください。',
  verify_read: '記録を保存できたか確かめられませんでした。設定から書き出しておいてください。',
  conflict: 'ほかの画面と同時に保存が重なりました。この画面の記録は残っています。もう一度操作すると保存します。',
  invalid: '記録の形が正しくないため、保存を止めました（前に保存した記録は残っています）。設定から書き出しておいてください。',
  broken: '読めなかった記録を退避できなかったため、この端末への保存を止めています。設定から書き出しておいてください。',
  migrate: '記録を新しい形に移せなかったため、元の記録を守るよう保存を止めています。アプリを更新してから再読み込みしてください。',
  newer: '新しい版の ARCHIMEDA で保存された記録なので、この版では保存しません（元の記録はそのまま）。ページを再読み込みしてアプリを更新してください。',
  serialize: '記録を保存できませんでした。設定から書き出しておいてください。',
};
const BIG = 3e6;   // 保存している記録がこの文字数を超えたら1回知らせる（localStorage は多くのブラウザで約500万文字）
let bigWarned = false;
const lwwOf = (st) => JSON.stringify([st.settings, st.practice, st.graphExprs, st.graph3Exprs, st.graphCExprs, st.graphVExprs]);
// 今の版の記録（v0.70.14。js/revisions.js）：本質的に改題した問題の、改題前の記録を除いた見かけの記録。
//   読む（集計・推薦・習熟度・復習の選び方）ときは cur()、書くときは state 本体。保存はしない。
//   state を書きかえたら save() が viewRev を進めるので、次の cur() で作り直す。
let viewRev = 0, viewMemo = null;
function cur() {
  if (viewMemo && viewMemo.st === state && viewMemo.rev === viewRev && viewMemo.n === state.log.length && viewMemo.size === entryById.size) return viewMemo.v;
  const v = currentView(state, entryById);
  viewMemo = { st: state, rev: viewRev, n: state.log.length, size: entryById.size, v };
  return v;
}
function save() {
  viewRev++;
  const sig = lwwOf(state);
  if (lwwSig !== null && sig !== lwwSig) state.settingsAt = Date.now();
  lwwSig = sig;
  const r = store.save(state);
  // 別のタブが先に保存していた：その記録と合わせた結果を、この画面の記録にも入れる（同じオブジェクトのまま）
  if (r.merged) {
    for (const k of Object.keys(state)) if (!(k in r.merged)) delete state[k];
    for (const k of Object.keys(r.merged)) state[k] = r.merged[k];
    lwwSig = lwwOf(state);   // ほかのタブで変えた設定を、この画面で変えたことにしない
  }
  if (!r.ok && !saveWarned) {   // 黙って失うと気づけないので、1回だけ知らせる
    saveWarned = true; setTimeout(() => toast(SAVE_MSG[r.reason] || SAVE_MSG.serialize), 0);
  }
  if (r.ok) saveWarned = false;
  if (r.ok && r.size > BIG && !bigWarned) { bigWarned = true; setTimeout(() => toast('保存している学習記録が大きくなり、この端末の保存領域の上限に近づいています。設定から書き出しておいてください。'), 0); }
  if (sync && !syncApplying) sync.schedule();
  return r.ok;
}

// ---------- アカウントと同期（js/sync.js を読めないときは、この機能なしで動く）
function initSync() {
  import('./sync.js').then((M) => {
    if (M.FILE_VERSION !== VERSION) showBanner(`<b>古いファイルが混ざっています（v${VERSION}）</b>js/sync.js が更新されていません。リポジトリにzipの中身をすべて上書きアップロードしてください。`);
    if (!M.enabled()) return;
    sync = M.createSync({
      getState: () => state,
      applyState: (merged) => {
        syncApplying = true;
        // 通信している間にこの端末で解いた分を落とさないよう、今の記録ともう一度合わせてから入れる
        merged = mergeState(state, merged);
        for (const k of Object.keys(merged)) state[k] = merged[k];
        save();
        syncApplying = false;
        // 解いている途中でなければ、画面を描き直して新しい記録を見せる
        const tab = (location.hash || '#today').slice(1).split('=')[0];
        if (!session && ['today', 'map', 'settings'].includes(tab) && !document.activeElement?.matches('input, textarea')) route();
      },
      onStatus: (s) => { syncStatus = s; const el = $('#acct'); if (el) drawAccount(); },
    });
    syncStatus = sync.status();
    if ((location.hash || '').startsWith('#settings')) renderSettings();
    if (sync.loggedIn()) sync.syncNow({ auto: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sync.syncNow({ auto: true }); });
    window.addEventListener('online', () => sync.syncNow({ auto: true }));
  }).catch(() => { /* 同期なし */ });
}
// ログイン直後：端末とアカウントの両方に記録があるときだけ、合わせるかを聞く（共用の端末で他人の記録が混ざらないように）
async function firstSyncAfterLogin() {
  let remote = null;
  try { remote = await sync.peek(); } catch { /* 取れなければいつもの同期に任せる */ }
  if (remote && remote.n && hasRecords(state)) {
    const ln = state.log.length, last = remote.last ? new Date(remote.last).toLocaleDateString('ja-JP') : '';
    const k = await choose({ title: 'この端末の記録をアカウントに合わせますか？',
      body: `この端末に解答の記録が ${ln}件、アカウントに ${remote.n}件（最後は ${esc(last)}）あります。`,
      options: [{ key: 'merge', label: '合わせる（両方の記録を残す）', cls: 'primary' },
        { key: 'remote', label: 'アカウントの記録だけを使う（この端末の分は書き出してから消す）' }] });
    if (k === 'remote') {
      download(`archimeda-この端末の記録-${dayKey()}.json`, JSON.stringify(makeBackup(state, VERSION), null, 1), 'application/json');
      // 端末の記録を空にしてから同期すると、アカウントの記録だけになる（設定は端末のまま）
      //   fence：ほかのタブに残っている古い記録が、あとで持ち込まれないようにする
      const next = { ...freshState(), settings: state.settings, practice: state.practice, settingsAt: state.settingsAt, graphExprs: state.graphExprs, graph3Exprs: state.graph3Exprs, graphCExprs: state.graphCExprs, graphVExprs: state.graphVExprs };
      const r = store.replace(state, next, null, { fence: true });
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（切り替えていません）`); await sync.logout(); return; }
      state = r.state; lwwSig = null; session = null;
      await sync.syncNow(); toast('アカウントの記録に切り替えました'); route(); return;
    }
    if (!k) { await sync.logout(); toast('ログインを取りやめました'); return; }
  }
  await sync.syncNow(); toast('ログインしました'); route();
}
function drawAccount() {
  const box = $('#acct');
  if (!box) return;
  if (!sync) { box.innerHTML = '<p class="muted" style="margin:0">この版では同期を使えません。</p>'; return; }
  const s = syncStatus || sync.status();
  if (!sync.loggedIn()) {
    box.innerHTML = `
      <p style="margin:0 0 10px">ログインすると、学習記録を複数の端末で使え、サーバーにも保存されます。ログインしなくても、今まで通りこの端末だけで使えます。</p>
      <div id="acct-step1">
        <input class="field-in" type="email" id="acct-email" placeholder="メールアドレス" autocomplete="email" inputmode="email">
        <button class="btn primary block" id="acct-send" style="margin-top:8px">ログイン用のコードを送る</button>
      </div>
      <div id="acct-step2" hidden>
        <p class="muted" style="margin:0 0 6px"><span id="acct-to"></span> に届いたコード（数字）を入れてください（届くまで1分ほどかかることがあります）。</p>
        <input class="field-in code" type="text" id="acct-code" placeholder="123456" inputmode="numeric" autocomplete="one-time-code" maxlength="10">
        <button class="btn primary block" id="acct-verify" style="margin-top:8px">ログイン</button>
        <button class="linkbtn" id="acct-back" style="margin-top:6px">メールアドレスを入れ直す</button>
      </div>
      <p class="acct-err" id="acct-err">${s.error ? esc(s.error) : ''}</p>
      <p class="muted small" style="margin:6px 0 0">保存するのはメールアドレスと学習記録だけです。<a href="privacy.html">プライバシーポリシー</a>・<a href="terms.html">利用規約</a></p>`;
    const err = (m) => { $('#acct-err').textContent = m || ''; };
    $('#acct-send').addEventListener('click', async (ev) => {
      const email = $('#acct-email').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err('メールアドレスを確かめてください。'); return; }
      ev.target.disabled = true; err('');
      try {
        await sync.sendCode(email);
        $('#acct-step1').hidden = true; $('#acct-step2').hidden = false; $('#acct-to').textContent = email;
        $('#acct-code').focus();
      } catch (e) { err(e.message); }
      ev.target.disabled = false;
    });
    $('#acct-email').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('#acct-send').click(); });
    $('#acct-code').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('#acct-verify').click(); });
    $('#acct-back').addEventListener('click', () => { $('#acct-step1').hidden = false; $('#acct-step2').hidden = true; err(''); });
    $('#acct-verify').addEventListener('click', async (ev) => {
      ev.target.disabled = true; err('');
      try {
        await sync.verify($('#acct-email').value.trim(), $('#acct-code').value, { autoSync: false });
        await firstSyncAfterLogin();
        drawAccount();
      } catch (e) { err(e.message); ev.target.disabled = false; }
    });
    return;
  }
  const when = s.lastSync ? new Date(s.lastSync).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだ';
  const label = { syncing: '同期しています…', ok: `最後の同期：${when}`, idle: `最後の同期：${when}`, offline: `オフラインのため同期待ち（最後の同期：${when}）`, error: '同期できませんでした' }[s.status] || '';
  box.innerHTML = `
    <div class="setting" style="padding-top:0"><span><b>${esc(s.email || '')}</b><br><span class="muted small" id="acct-state">${esc(label)}</span></span>
      <button class="btn" id="acct-now" ${s.status === 'syncing' ? 'disabled' : ''}>今すぐ同期</button></div>
    ${s.error && s.status !== 'offline' ? `<p class="acct-err">${esc(s.error)}${s.halted ? '<br>同じ失敗を繰り返さないよう、自動の同期を止めています。対処したら「今すぐ同期」を押してください。' : ''}</p>` : ''}
    <p class="muted small" style="margin:8px 0">この端末の記録とサーバーの記録は、解答の記録を足し合わせ、復習の予定は新しい方を使って合わせます。</p>
    <div class="btn-row" style="margin-top:4px"><button class="btn ghost" id="acct-out">ログアウト</button><button class="btn ghost danger" id="acct-del">退会する</button></div>
    <p class="muted small" style="margin:6px 0 0"><a href="privacy.html">プライバシーポリシー</a>・<a href="terms.html">利用規約</a></p>`;
  $('#acct-now').addEventListener('click', () => sync.syncNow());
  $('#acct-out').addEventListener('click', async () => {
    const k = await choose({ title: 'ログアウト', body: 'サーバーの記録はそのまま残ります。この端末の記録をどうしますか？（家族や学校の共用の端末なら、消すのがおすすめです）',
      options: [{ key: 'keep', label: 'この端末の記録は残してログアウト', cls: 'primary' }, { key: 'wipe', label: 'この端末の記録も消してログアウト' }] });
    if (!k) return;
    const synced = await sync.syncNow();
    // 消す前に、サーバーに送れたことを確かめる（送れていない記録を消さない）
    if (k === 'wipe' && !synced) { toast('サーバーと同期できなかったため、この端末の記録は消していません（ログアウトもしていません）'); drawAccount(); return; }
    await sync.logout();
    if (k === 'wipe') {
      const r = store.replace(state, { ...freshState(), settings: state.settings }, null, { fence: true });
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（この端末の記録は消していません）`); route(); return; }
      state = r.state; lwwSig = null; session = null; clearSavedSession();
    }
    toast(k === 'wipe' ? 'ログアウトし、この端末の記録を消しました' : 'ログアウトしました'); route();
  });
  $('#acct-del').addEventListener('click', async () => {
    if (!confirm('退会すると、アカウントとサーバーに保存した学習記録がすべて消えます（この端末の記録は残ります）。元に戻せません。')) return;
    try { await sync.deleteAccount(); toast('退会しました'); } catch (e) { toast(e.message); }
    drawAccount();
  });
}

// ---------- 表示ユーティリティ ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
function math(el) {
  if (!window.renderMathInElement) { setTimeout(() => math(el), 60); return; }
  window.renderMathInElement(el, {
    delimiters: [
      { left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false },
    ],
    throwOnError: false,
  });
}
function tex(el, src, display = false) {
  if (!window.katex) { el.textContent = src; return; }
  window.katex.render(src, el, { throwOnError: false, displayMode: display });
}
function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('show'), 1800);
}
function relTime(t) {
  const d = (t - Date.now()) / 86400000;
  if (d <= 0) return '今';
  if (d < 1 / 24) return `${Math.max(1, Math.round(d * 1440))}分後`;
  if (d < 1) return `${Math.round(d * 24)}時間後`;
  return `${Math.round(d)}日後`;
}

const view = $('#view');

// 問題数の表記（計画 v3 §3.4）。「問題数」は出題できる全部（入試問題＋内蔵の練習問題）。内訳が要る所ではこれを使う
function countLabel() {
  const bank = ENTRIES.filter(e => e.kind === 'bank').length, builtin = ENTRIES.length - bank, n = (x) => x.toLocaleString('ja-JP');
  return builtin && bank ? `${n(ENTRIES.length)}問（演習問題 ${n(bank)}・内蔵の練習問題 ${n(builtin)}）` : `${n(ENTRIES.length)}問`;
}

// 切り替えのボタン（難易度・自信・自己採点・想起・テーマ・選択肢など）は、見た目の「選んだ状態」（class="on"）と
// aria-pressed を常にそろえる。各画面のコードは今のまま class だけを変え、ここで一か所で読み上げ用の状態に写す
const PRESSABLE = '.toggles > button, .segment > button, .seg3 > button, .feel > button, button.choice, button.subj';
function syncPressed(el) {
  if (!(el instanceof Element)) return;
  const set = (b) => { const v = String(b.classList.contains('on')); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); };
  if (el.matches(PRESSABLE)) set(el);
  el.querySelectorAll(PRESSABLE).forEach(set);
}
syncPressed(document.body);
new MutationObserver((muts) => {
  for (const m of muts) {
    if (m.type === 'attributes') syncPressed(m.target);
    else m.addedNodes.forEach(syncPressed);
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

let activeGraphs = [];
function clearGraphs() { activeGraphs.forEach(g => g.destroy()); activeGraphs = []; }

// グラフ部品（ツールボタンとスライダー付き）
function mountGraph(host, exprs, { view: bounds, sliders, sketch = false, hidden = false, height, three = false, mode } = {}) {
  if (height) host.style.height = height + 'px';
  let g;
  try { g = three ? new Graph3D(host) : new Graph(host, { mode }); }
  catch (e) { host.innerHTML = `<p class="graph-error">グラフを表示できませんでした：${esc(e.message)}</p>`; throw e; }
  activeGraphs.push(g);
  g.setExpressions(exprs.map((src, i) => ({ src, color: COLORS[i % COLORS.length] })));
  if (bounds) g.setView(bounds);
  if (hidden) g.setRevealed(false);
  if (sketch) g.setSketchMode(true);
  const tools = document.createElement('div');
  tools.className = 'graph-tools';
  tools.innerHTML = `
    <button data-z="in" aria-label="拡大">＋</button>
    <button data-z="out" aria-label="縮小">−</button>
    <button data-z="home" aria-label="表示を戻す"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7 M6 10v10h12V10"/></svg></button>`;
  host.appendChild(tools);
  tools.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.z === 'in') g.zoomBy(1.4);
    if (b.dataset.z === 'out') g.zoomBy(1 / 1.4);
    if (b.dataset.z === 'home') g.resetView();
  });
  if (sliders) renderSliders(sliders, g);
  return g;
}

function renderSliders(box, g, onChange = null) {
  const names = g.paramNames();
  box.innerHTML = names.map(n => {
    const v = g.params[n];
    return `<div class="slider" data-p="${esc(n)}">
      <span class="name">${esc(n)}</span>
      <input type="range" min="-10" max="10" step="0.05" value="${v}" aria-label="${esc(n)} の値">
      <input type="number" step="0.1" value="${+v.toFixed(2)}" aria-label="${esc(n)} の値">
    </div>`;
  }).join('');
  $$('.slider', box).forEach(row => {
    const n = row.dataset.p;
    const [range, num] = $$('input', row);
    range.addEventListener('input', () => { g.setParam(n, +range.value); num.value = (+range.value).toFixed(2); onChange && refreshNotes(); });
    num.addEventListener('change', () => {
      const v = parseFloat(num.value); if (!Number.isFinite(v)) return;
      if (v > +range.max) range.max = Math.ceil(v); if (v < +range.min) range.min = Math.floor(v);
      range.value = v; g.setParam(n, v); onChange && refreshNotes();
    });
  });
  // スライダーを動かしたら、値だけ表示する式（内積など）も更新
  function refreshNotes() {
    const list = box.parentElement && box.parentElement.querySelector('.expr-list');
    if (!list || !g.noteOf) return;
    $$('.expr', list).forEach((row, i) => {
      const err = row.nextElementSibling;
      if (err && err.classList.contains('note')) err.textContent = g.noteOf(g.items[i]) || '';
    });
  }
}

// ---------- ルーティング ----------
let session = null; // { steps, i, results: [], extra }
// 中断した演習：端末の中だけに保存（同期はしない）。答え終えた問題の次から再開する
const SKEY = 'archimeda.session.v1';
function saveSession() {
  if (!session) return;
  const cur = session.steps[session.i];
  const answered = cur && session.results.length && session.results[session.results.length - 1].pid === cur.pid;
  const i = session.i + (answered ? 1 : 0);
  try {
    if (i >= session.steps.length) localStorage.removeItem(SKEY);
    else localStorage.setItem(SKEY, JSON.stringify({ steps: session.steps, i, results: session.results, cfg: session.cfg, t: Date.now() }));
  } catch { /* 保存できない環境では再開できないだけ */ }
}
function clearSavedSession() { try { localStorage.removeItem(SKEY); } catch { /* なし */ } }
function savedSession() {
  try {
    const d = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (!d || !Array.isArray(d.steps) || !Number.isInteger(d.i) || d.i >= d.steps.length) return null;
    if (Date.now() - d.t > 14 * 86400000) { clearSavedSession(); return null; }   // 2週間たったら捨てる
    const left = d.steps.slice(d.i).filter(st => st.kind !== 'problem' || entryById.has(st.pid));
    return left.some(st => st.kind === 'problem') ? d : null;
  } catch { return null; }
}

let ready = false;
let greeted = false;
let timer = null;
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
function route() {
  stopTimer();
  flushGraphSave();
  keepSearchScroll();   // 検索の画面を離れる：スクロール位置を archimeda.search.v1 に
  if (!ready) { view.innerHTML = '<p class="muted" style="padding:40px 4px">問題データを読み込んでいます…</p>'; return; }
  let tab = (location.hash || '#today').slice(1);
  let arg = '';
  if (tab.includes('=')) {
    // 壊れた % の並び（例：#search=%E0）で decodeURIComponent が例外を投げ、画面の振り分けが止まっていた（v0.56.0 で直す）。
    //   読めないときは引数なしで開いて知らせる（空間の断面は元の URL を自分で読む）
    const raw = tab.slice(tab.indexOf('=') + 1);
    tab = tab.slice(0, tab.indexOf('='));
    try { arg = decodeURIComponent(raw); } catch { arg = ''; if (tab !== 'lab') toast('リンクの一部を読めませんでした（% の並びが壊れています）'); }
  }
  // 共有リンク：#set=<問題セットID>、#ids=<問題ID,…>（開いたら「今日」に戻してから出題）
  if (tab === 'set' || tab === 'ids') {
    history.replaceState(null, '', '#today');
    if (tab === 'set') openCollection(arg); else openIds(arg.split(',').map(x => x.trim()).filter(Boolean));
    return;
  }
  $$('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === (['practice', 'search', 'techs', 'tech', 'sets'].includes(tab) ? 'today' : tab === 'graph' ? 'lab' : tab)));
  document.body.dataset.tab = tab;
  if (tab !== 'search') search = null;
  clearGraphs();
  document.body.classList.remove('immersive', 'kp-on');
  window.scrollTo(0, 0);
  $('#bird')?.classList.remove('talk'); // 画面を移ったら吹き出しは閉じる
  if (tab === 'graph') return renderGraphPage();
  if (tab === 'lab') return renderLabPage(arg);
  if (tab === 'map') return renderMap();
  if (tab === 'settings') return renderSettings();
  if (tab === 'practice') return renderPractice(arg);
  if (tab === 'sets') return renderSets();
  if (tab === 'search') return renderSearch(arg);
  if (tab === 'techs') return renderTechs(arg);
  if (tab === 'tech') return renderTech(arg);
  if (tab === 'drill') {
    // 解法カードの名前（手応え・集中練習の題・ヒント）を使うので、まだなら読み込む（v0.67.0）。
    //   集中練習は読み込んでから始める。計算トップは先に出し、読み込めたら出し直す（解いている途中は出し直さない）
    if (!TECH) {
      const h = location.hash;
      const p = loadTechniques().then(t => { TECH = t; }).catch(() => {});
      if (arg.startsWith('tech:')) { p.then(() => { if (location.hash === h) renderDrillHome(view, drillCtx, arg); }); return; }
      p.then(() => { if (location.hash === h && view.querySelector('.dfeel')) renderDrillHome(view, drillCtx, arg); });
    }
    return renderDrillHome(view, drillCtx, arg);
  }
  // 結果画面を見たあとに「今日」へ戻ったら、ホームを出す
  if (session && session.shown && !session.steps[session.i]) session = null;
  if (session) return renderStep();
  return renderToday();
}
window.addEventListener('hashchange', route);

// ---------- 解法カード（data/techniques.json）と解法の習熟（mastery.js） ----------
let TECH = null;   // 読みこみ後：{ groups, kinds, list, byId, byProblem, manual }
// カードの文章：エスケープして **強調** だけ太字に（数式は math() が描く）
const techText = (s) => esc(s || '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const techName = (id) => { const t = TECH && TECH.byId.get(id); return t ? t.name : id; };
// 解説の拡張項目（v0.61.0。content/techniques.json の formula・conditions・example・misuse・stage。どれも省略できる）
// 計算トレーニングの集中練習への入口（v0.65.0。このカードを req・short にもつテンプレートがあるときだけ）
function drillFocusHTML(t) {
  const n = M_DRILL.poolFor(null, { tech: t.id }).length;
  // 計算の手応え（v0.67.0）：このカードの直近の計算の記録（習熟の判定とは別の物差し）
  const f = n ? M_DRILL.drillFeel((state.drill || {}).log).find(x => x.card === t.id) : null;
  const feel = f ? `<p class="small" style="margin:0 0 8px">計算の手応え：<span class="chip dfeel-st st-${f.status}">${M_DRILL.FEEL_LABELS[f.status]}</span> <span class="muted">${M_DRILL.feelText(f)}</span></p>` : '';
  return n ? `<div class="tech-drill">${feel}<p class="small" style="margin:0 0 8px">この解法を使う計算問題を、その場で作って練習できます（${n}種類）。</p><a class="btn primary" href="#drill=tech:${esc(t.id)}">計算で集中練習</a></div>` : '';
}
const TECH_STAGE = ['意味がわかる', '手順どおりに使える', '自分で選んで使える', '組み合わせて使える'];
function techExtraHTML(t) {
  const out = [];
  if (t.formula) out.push(`<h2>公式</h2><div class="panel tech-formula"><p class="formula">${techText(t.formula)}</p>${(t.conditions || []).length ? `<p class="small tech-cond-h">使える条件</p><ul class="small tech-cond">${t.conditions.map(c => `<li>${techText(c)}</li>`).join('')}</ul>` : ''}</div>`);
  if (t.example) {
    const ex = t.example, steps = ex.steps || [];
    // 解き方と答えは閉じておく（先に自分で考えられるように）
    out.push(`<h2>典型例</h2><div class="panel tech-example"><p>${techText(ex.q)}</p><details><summary>解き方と答えを見る</summary>${steps.length ? `<ol class="small">${steps.map(x => `<li>${techText(x)}</li>`).join('')}</ol>` : ''}<p><b>答え</b>　${techText(ex.a)}</p></details></div>`);
  }
  if ((t.misuse || []).length) out.push(`<h2>よくある誤り</h2><ul class="tech-misuse">${t.misuse.map(x => `<li><p class="tech-wrong"><span class="tech-x" aria-label="誤り">✗</span> ${techText(x.wrong)}</p><p class="small tech-why">${techText(x.why)}</p></li>`).join('')}</ul>`);
  if (Number.isInteger(t.stage) && TECH_STAGE[t.stage]) out.push(`<p class="muted small">目標の段階：${TECH_STAGE[t.stage]}</p>`);
  return out.join('');
}
// 推薦の理由に入れる名前（数式を含む名前は $ を外して読める形に）
const plainName = (id) => techName(id).replace(/\$([^$]*)\$/g, (_, m) => m.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2').replace(/\\/g, ''));
const STATUS_CLS = { none: 'st-none', learning: 'st-learning', review: 'st-review', mastered: 'st-mastered' };
const statusChip = (m) => `<span class="chip st ${STATUS_CLS[m.status]}">${STATUS[m.status]}</span>`;
// 解法ごとの「文脈」（別の分野・組み合わせ・補助）。解法カードを読み込んだあと一度だけ作る
const CTX = new Map();
function ctxFor(t) { if (!CTX.has(t.id)) CTX.set(t.id, makeCtx(t, entryById, TECH.byProblem)); return CTX.get(t.id); }
function techM(t) { return techMastery(cur(), t, entryById, Date.now(), ctxFor(t)); }
function candidates() { return techCandidates(cur(), TECH.list, entryById, Date.now(), ctxFor); }

function techChipsHTML(pid) {
  const ts = TECH && TECH.byProblem.get(pid);
  if (!ts || !ts.length) return '';
  const src = TECH.manual.has(pid) ? '' : '<span class="muted small" title="問題のタグから自動で結びつけたもの">（自動）</span>';
  return `<div class="tech-chips"><span class="muted small">この問題の解法</span>${ts.map(x => `<a class="chip tech${x.main ? ' main' : ''}" href="#tech=${esc(x.id)}" title="${x.main ? '主な解法' : '補助的に使う解法'}">${techText(techName(x.id))}</a>`).join('')}${src}</div>`;
}
function techHitsHTML(q) {
  if (!TECH || !q) return '';
  const k = q.replace(/\s+/g, '');
  const hits = TECH.list.filter(t => t.name.replace(/\s+/g, '').includes(k) || k.includes(t.name.replace(/[（(].*$/, '').replace(/\s+/g, ''))).slice(0, 3);
  return hits.length ? `<div class="tech-hits">${hits.map(t => `<a class="tech-row" href="#tech=${esc(t.id)}"><b>解法</b><span>${techText(t.name)}</span><span class="muted small">${t.ids.length}問 ›</span></a>`).join('')}</div>` : '';
}
// 解法の問題から出題：選んだ難易度の中で、主な解法の問題を先に、未着手（やさしい順・頻出度の高い順）→ 久しぶりの順
function pickFromIds(ids, { levels = null, size = 8, main = null, pred = null } = {}) {
  const ls = levels && new Set(levels);
  const ms = main ? new Set(main) : null;
  return ids.map(id => entryById.get(id)).filter(e => e && (!ls || ls.has(e.lv)) && (!pred || pred(e)))
    .map(e => { const rec = cur().problems[e.id]; return { e, key: [rec ? 1 : 0, ms && !ms.has(e.id) ? 1 : 0, rec ? rec.last : e.lv, -(e.v || 2)] }; })
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2] || a.key[3] - b.key[3])
    .slice(0, size).map(x => ({ kind: 'problem', pid: x.e.id }));
}
async function withTech(fn) {
  if (!TECH) {
    view.innerHTML = '<p class="muted" style="padding:40px 4px">解法カードを読み込んでいます…</p>';
    try { TECH = await loadTechniques(); } catch (e) { view.innerHTML = `<p class="muted" style="padding:40px 4px">解法カードを読み込めませんでした（${esc(e.message)}）。</p>`; return; }
  }
  fn();
}

function renderTechs(q = '') {
  if (!TECH) return withTech(() => renderTechs(q));
  const k = q.trim();
  const match = (t) => !k || (t.name + t.summary).includes(k);
  const kindName = Object.fromEntries(TECH.kinds.map(x => [x.id, x.name]));
  view.innerHTML = `
    <div class="fade-in">
      <a class="back" href="#today">‹ 今日</a>
      <h1>解法から選ぶ</h1>
      <p class="sub">機械工学の解法・考え方 ${TECH.list.length}枚。カードには考え方の要点・使う場面・注意点と、その解法を使う問題があります。</p>
      <form class="search" id="tform" role="search"><input id="tq" type="search" placeholder="解法を探す（例：自由体図、モーメント、共振）" value="${esc(k)}" aria-label="解法を探す"><button class="btn">探す</button></form>
      ${TECH.groups.map(g => {
        const ts = TECH.list.filter(t => t.group === g.id && match(t));
        if (!ts.length) return '';
        return `<h2>${esc(g.name)}</h2><div class="tech-list">${ts.map(t => {
          const m = techM(t);
          return `<a class="tech-row" href="#tech=${esc(t.id)}"><span class="nm">${techText(t.name)}<span class="muted small kind">${esc(kindName[t.kind] || '')}</span></span><span class="small">${m.status === 'none' ? `<span class="muted">${t.ids.length}問</span>` : statusChip(m)}</span></a>`;
        }).join('')}</div>`;
      }).join('') || '<p class="muted">見つかりませんでした。</p>'}
    </div>`;
  math(view);
  $('#tform').addEventListener('submit', (ev) => { ev.preventDefault(); location.hash = '#techs=' + encodeURIComponent($('#tq').value.trim()); });
}

function renderTech(id) {
  if (!TECH) return withTech(() => renderTech(id));
  const t = TECH.byId.get(id);
  if (!t) { view.innerHTML = '<p class="muted" style="padding:40px 4px">その解法カードは見つかりません。</p><a class="btn" href="#techs">解法の一覧へ</a>'; return; }
  if (t.id !== id) { history.replaceState(null, '', '#tech=' + t.id); }   // 旧 ID は今の ID へ
  const pr = state.practice;
  const group = (TECH.groups.find(g => g.id === t.group) || {}).name || '';
  const kind = (TECH.kinds.find(k => k.id === t.kind) || {}).name || '';
  const unitNames = (t.units || []).map(u => ((TECH.units || []).find(x => x.id === u) || {}).name).filter(Boolean);
  const m = techM(t);
  const mainSet = new Set(t.main);
  const byLv = {};
  for (const pid of t.ids) { const e = entryById.get(pid); (byLv[e.lv] = byLv[e.lv] || []).push(e); }
  for (const lv in byLv) byLv[lv].sort((a, b) => mainSet.has(b.id) - mainSet.has(a.id));
  const link = (x) => { const u = TECH.byId.get(x); return u ? `<a class="chip tech" href="#tech=${esc(u.id)}">${techText(u.name)}</a>` : ''; };
  // 関係：前提（必須・推奨）、発展（この解法を前提にする解法）、別のアプローチ・組み合わせ（向きなし）、データ上よく一緒に結びつく解法
  const others = TECH.list.filter(u => u.id !== t.id);
  const next = others.filter(u => u.pre.includes(t.id) || u.rec.includes(t.id)).map(u => u.id);
  const alt = [...new Set([...t.alt, ...others.filter(u => u.alt.includes(t.id)).map(u => u.id)])];
  const rel = [...new Set([...t.rel, ...others.filter(u => u.rel.includes(t.id)).map(u => u.id)])].filter(x => !alt.includes(x) && !t.pre.includes(x) && !t.rec.includes(x) && !next.includes(x));
  const shown = new Set([...t.pre, ...t.rec, ...next, ...alt, ...rel]);
  const withData = t.with.filter(([x]) => !shown.has(x));
  const relRow = (label, ids, note = '') => ids.length ? `<dt>${label}</dt><dd class="chips">${ids.map(link).join('')}${note}</dd>` : '';
  const cx = ctxFor(t);
  const inLv = pickFromIds(t.ids, { levels: pr.levels, size: pr.size, main: t.main });
  // 違う文脈：その解法の問題が最も多い分野以外・他の解法と組み合わせる問題（データから判定できるものだけ）
  // 転用を確かめる問題：推薦（今日の演習）と同じ定義（mastery.js の transferTargets）
  const tSet = new Set(transferTargets(cur(), t, cx, m));
  const transfer = m.transfer.stage === 'none' ? pickFromIds([...tSet], { levels: pr.levels, size: pr.size }) : [];
  const due = new Set(dueEntries(cur()).map(e => e.id));
  const dueHere = t.ids.filter(x => due.has(x));
  const checks = masterChecklist(m);
  view.innerHTML = `
    <div class="fade-in tech-page">
      <a class="back" href="#techs">‹ 解法の一覧</a>
      <div class="kicker">${esc(group)}・${esc(kind)}${unitNames.length ? `<span class="tech-units">　${esc(unitNames.join('／'))}</span>` : ''}</div>
      <h1>${techText(t.name)}</h1>
      <p class="lead">${techText(t.summary)}</p>
      <dl class="tech-dl">
        <dt>核心</dt><dd>${techText(t.essence)}</dd>
        <dt>使う場面</dt><dd>${techText(t.when)}</dd>
        <dt>着眼点</dt><dd>${techText(t.cue)}</dd>
        ${t.caution ? `<dt>注意点</dt><dd>${techText(t.caution)}</dd>` : ''}
      </dl>
      ${techExtraHTML(t)}
      ${drillFocusHTML(t)}
      ${t.reviewed ? '' : '<p class="muted small">このカードの説明は、まだ人による確認を受けていません。</p>'}
      ${t.pre.length + t.rec.length + next.length + alt.length + rel.length + withData.length ? `
      <h2>解法の位置づけ</h2>
      <dl class="tech-dl rel">
        ${relRow('必須の前提', t.pre)}
        ${relRow('先に学ぶとよい', t.rec)}
        ${relRow('発展', next)}
        ${relRow('別のアプローチ', alt)}
        ${relRow('組み合わせて使う', rel)}
        ${relRow('同じ問題によく出る', withData.map(([x]) => x), '<span class="muted small">（結びつく問題の重なりから）</span>')}
      </dl>` : ''}
      <h2>あなたの習熟</h2>
      <div class="panel">
        <p style="margin:0">${statusChip(m)}　${m.n ? `${t.ids.length}問のうち ${m.n}問を解いた・最後に完答 ${m.full.length}問${m.score != null ? `・得意度 ${Math.round(m.score * 100)}` : ''}` : `${t.ids.length}問のうち、まだ1問も解いていません。`}</p>
        ${m.status === 'review' ? `<p class="small" style="margin:6px 0 0">${m.lapses.length ? `一度完答した問題を最近解けませんでした（${m.lapses.length}問）。` : m.twoMiss ? 'この解法の問題が2回続けて完答できませんでした。' : '完答できない問題が多くなっています。'}要点を読み直してから、もう一度解いてください。</p>` : ''}
        ${m.n ? recallBreakdownHTML(m) : ''}
        ${m.full.length ? transferHTML(m, cx) : ''}
        ${dueHere.length ? `<p class="muted small" style="margin:6px 0 0">復習の時期が来ている問題：${dueHere.length}問</p>` : ''}
        ${m.status !== 'none' && m.status !== 'mastered' ? `<details class="checks"><summary>「習得」までの基準</summary><ul>${checks.map(c => `<li class="${c.ok ? 'ok' : ''}">${c.ok ? '✓' : '・'} ${esc(c.label)}<span class="muted">（いま ${c.now}）</span></li>`).join('')}</ul></details>` : ''}
        <div class="btn-row">
          <button class="btn primary" id="tgo" ${inLv.length ? '' : 'disabled'}>この解法の問題を解く ${inLv.length}問</button>
          ${m.wrong.length ? `<button class="btn" id="twrong">完答できなかった問題 ${Math.min(m.wrong.length, 20)}問</button>` : ''}
          ${transfer.length ? `<button class="btn" id="ttransfer">違う文脈で使う ${transfer.length}問</button>` : ''}
        </div>
        <p class="muted small" style="margin:8px 0 0">ホームで選んでいる難易度（${pr.levels.filter(l => LEVELS[l]).map(l => LEVELS[l]).join('・') || 'なし'}）の中から、この解法を主に使う問題を、まだ解いていないものからやさしい順に出します。ここから解いた結果は「解法を知らされて解いた」として記録し、習得の判定では区別します。</p>
      </div>
      <h2>この解法を使う問題</h2>
      <p class="muted small" style="margin:-4px 0 6px">主に使う ${t.main.length}問・補助的に使う ${t.ids.length - t.main.length}問。${TECH.manual.size ? '' : '問題のタグから自動で結びつけています。'}</p>
      ${Object.keys(byLv).length ? Object.keys(byLv).map(Number).sort((a, b) => a - b).map(lv => {
        const es = byLv[lv];
        const solvedN = es.filter(e => cur().problems[e.id]).length;
        return `<details class="tech-lv">
          <summary><span class="chip lv${lv}">${LEVELS[lv]}</span> ${es.length}問<span class="muted small">（解いた ${solvedN}）</span><button class="btn small" data-lv="${lv}">解く</button></summary>
          <div class="results">${es.slice(0, 60).map(e => resRow(e, mainSet.has(e.id) ? '' : '補助')).join('')}</div>
          ${es.length > 60 ? `<p class="muted small">ほか ${es.length - 60}問（「解く」ではすべてから選びます）</p>` : ''}
        </details>`;
      }).join('') : '<p class="muted">この解法に結びついた問題はまだありません。</p>'}
    </div>`;
  math(view);
  const go = (steps) => { if (steps.length) startSession(steps.map(s => ({ ...s, why: `解法「${plainName(t.id)}」の練習` })), { tech: t.id, size: steps.length }); };
  $('#tgo').addEventListener('click', () => go(inLv));
  $('#twrong')?.addEventListener('click', () => go(m.wrong.slice(0, 20).map(pid => ({ kind: 'problem', pid }))));
  $('#ttransfer')?.addEventListener('click', () => { if (transfer.length) startSession(transfer.map(s => ({ ...s, why: transferWhy(cx, s.pid, plainName(t.id)) })), { tech: t.id, size: transfer.length }); });
  $$('.tech-lv summary .btn').forEach(b => b.addEventListener('click', (ev) => {
    ev.preventDefault();
    go(pickFromIds(t.ids, { levels: [+b.dataset.lv], size: pr.size, main: t.main }));
  }));
  $$('.tech-page .res-row').forEach(b => b.addEventListener('click', () => openIds([b.dataset.pid])));
}

// 想起の内訳（解法カード）。答えていない回は「未回答」として別に数える
function recallBreakdownHTML(m) {
  const rows = [
    ['解法を知らされずに完答', m.solo.length, '「浮かばなかった」と答えた問題を除く'],
    ['想起を確認（浮かんで完答）', m.recalled.length, '本人の回答'],
    ['浮かばなかったが完答', m.noRecall.length, '別の方法で解けた可能性'],
    ['浮かんだが完答できず', m.missed.length, '実行（計算・場合分け）で崩れた'],
    ['想起は未回答', m.unanswered.length, '成功にも失敗にも数えない'],
  ].filter(([, n]) => n);
  if (!rows.length) return '';
  return `<table class="recall-table">${rows.map(([l, n, note]) => `<tr><th>${l}</th><td>${n}問</td><td class="muted">${note}</td></tr>`).join('')}</table>`;
}
// 転用の段階と根拠（代理の指標であることを明記）
function transferHTML(m, cx) {
  const t = m.transfer;
  const kinds = t.kinds.map(k => TRANSFER_KIND[k]).join('・');
  const msg = {
    unavailable: 'この解法の収録問題は文脈が1種類なので、転用は判定できません（習得の条件から外しています）。',
    none: '違う2つの文脈の問題を、解法を知らされずに完答した記録がまだありません。力が足りないという意味ではなく、まだ確かめていないということです。',
    candidate: `違う文脈（${kinds}）の問題で完答しています。問題の分類からの判断で、その解法を実際に使ったかは確認していません。`,
    recalled: `違う文脈（${kinds}）の問題で完答し、その問題で解法が浮かんだという回答もあります。問題の分類と本人の回答からの判断です。`,
  }[t.stage];
  return `<p class="small" style="margin:6px 0 0"><b>違う文脈：${TRANSFER[t.stage]}</b>　${msg}</p>${m.retention === 'unknown' && m.full.length ? '<p class="small muted" style="margin:4px 0 0">今も覚えているか：問題ごとの復習の記録がない古い記録だけなので、確認できません（習得の条件を満たしません）。</p>' : ''}`;
}

// 定着度の「次にやること」：記録から当てはまる規則を上から3つまで。各規則の根拠をそのまま文にする
let NEXT_ACTS = [];
function nextActions() {
  const acts = [];
  const n = cur().log.length;
  if (n < 10) return [{ text: `まだ判定に使える記録が少ないため（${n}回）、得意・苦手や解法の習熟は保留しています。あと${10 - n}問ほど解くと判定が始まります。`, label: '今日の演習へ', href: '#today' }];
  const now = Date.now(), cut = now - 14 * 86400000;
  const recent = cur().log.filter(l => l.t >= cut), before = cur().log.filter(l => l.t < cut);
  const rate = (ls) => ls.filter(l => l.g >= 3).length / ls.length;
  const lastOf = new Map(); for (const l of cur().log) lastOf.set(l.p, l);
  if (recent.length >= 10 && before.length >= 10 && rate(recent) - rate(before) <= -0.15) {
    const ids = [...lastOf.values()].filter(l => l.t >= cut && l.g < 3 && entryById.has(l.p)).map(l => l.p).slice(-8);
    if (ids.length) acts.push({ text: `直近2週間の完答率（${Math.round(rate(recent) * 100)}%）が、それ以前（${Math.round(rate(before) * 100)}%）より下がっています。`, label: `最近完答できなかった問題を解き直す ${ids.length}問`, steps: ids.map(pid => ({ kind: 'problem', pid, why: '最近完答できなかった問題の解き直し' })) });
  }
  const due = dueEntries(cur()).length;
  if (due > 2 * state.practice.size) acts.push({ text: `復習の時期が来た問題が ${due}問たまっています。今日の演習では新しい問題の枠を残すため、一部しか出しません。`, label: '復習だけ解く', review: true });
  if (TECH) {
    const cand = candidates();
    const rv = cand.review[0];
    if (rv) {
      const steps = pickFromIds(rv.main, { size: state.practice.size, main: rv.main }).map(s => ({ ...s, why: `要復習の解法「${plainName(rv.id)}」の問題` }));
      acts.push({ text: `解法「${techName(rv.id)}」が要復習です（${STATUS_REASON(cand.ms.get(rv.id))}）。`, label: 'この解法の問題をやさしい順に', steps, tech: rv.id, card: rv.id });
    }
    const tr = cand.transfer.find(t => cand.ms.get(t.id).full.length >= 3);
    if (tr) acts.push({ text: `解法「${techName(tr.id)}」は ${cand.ms.get(tr.id).full.length}問完答していますが、転用（違う文脈の問題で、解法を知らされずに完答）はまだ確認できていません。今日の演習で、そうした問題を混ぜて出します。`, label: '今日の演習へ', href: '#today', card: tr.id });
    const nr = TECH.list.find(t => cand.ms.get(t.id).noRecall.length >= 2);
    if (nr) acts.push({ text: `解法「${techName(nr.id)}」は、解けても解法が浮かばなかった問題が ${cand.ms.get(nr.id).noRecall.length}問あります。カードの「着眼点」を読んでおくと、問題を見たときに浮かびやすくなります。`, label: '解法カードを開く', href: '#tech=' + nr.id });
    const fr = cand.fresh[0];
    if (fr && !acts.length) acts.push({ text: `まだ学んでいない解法のうち「${techName(fr.id)}」から始めるのがおすすめです（必須の前提を学び始めていて、問題が多い解法）。`, label: '解法カードを開く', href: '#tech=' + fr.id });
  }
  if (!acts.length) acts.push({ text: '今のところ、特に手当てが必要な点は見つかっていません。今日の演習を続けてください。', label: '今日の演習へ', href: '#today' });
  return acts.slice(0, 3);
}
function STATUS_REASON(m) {
  return m.lapses.length ? '一度完答した問題を最近解けなかった' : m.twoMiss ? '2回続けて完答できなかった' : '完答できない問題が多い';
}
function nextActionsHTML() {
  if (!NEXT_ACTS.length) return '';
  return `<div class="next-acts"><h2 style="margin-top:0">次にやること</h2>${NEXT_ACTS.map((a, i) => `<div class="next-act"><p>${techText(a.text)}</p>${a.href ? `<a class="btn small" href="${esc(a.href)}">${esc(a.label)}</a>` : `<button class="btn small primary" data-act="${i}">${esc(a.label)}</button>`}${a.card ? ` <a class="small" href="#tech=${esc(a.card)}">解法カード ›</a>` : ''}</div>`).join('')}</div>`;
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('.next-act [data-act]');
  if (!b) return;
  const a = NEXT_ACTS[+b.dataset.act];
  if (!a) return;
  if (a.review) { const steps = pickReview(cur(), { size: state.practice.size }); if (steps.length) startSession(steps, { review: true, size: state.practice.size }); return; }
  if (a.steps && a.steps.length) startSession(a.steps, a.tech ? { tech: a.tech, size: a.steps.length } : { size: a.steps.length });
});

// 定着度：解法の習熟（状態ごとの数・分類ごと・要復習の解法・次に学ぶとよい解法）
function techStrengthHTML() {
  if (!TECH) return '';
  const cand = candidates();
  const cnt = { mastered: 0, learning: 0, review: 0, none: 0 };
  for (const m of cand.ms.values()) cnt[m.status]++;
  const touched = TECH.list.length - cnt.none;
  const row = (t, extra = '') => `<a class="tech-row" href="#tech=${esc(t.id)}"><span class="nm">${techText(t.name)}</span><span class="small">${extra}</span></a>`;
  return `
    <h2>解法の習熟</h2>
    <div class="panel">
      ${touched ? `
      <div class="st-counts">${['mastered', 'learning', 'review', 'none'].map(k => `<div class="${STATUS_CLS[k]}"><b>${cnt[k]}</b><span>${STATUS[k]}</span></div>`).join('')}</div>
      <details class="checks st-groups"><summary>分類ごとの内訳</summary><table class="st-table"><thead><tr><th></th><th>習得</th><th>学習中</th><th>要復習</th><th>未学習</th></tr></thead><tbody>
        ${TECH.groups.map(g => { const ts = TECH.list.filter(t => t.group === g.id); const c = { mastered: 0, learning: 0, review: 0, none: 0 }; ts.forEach(t => c[cand.ms.get(t.id).status]++); return `<tr><th>${esc(g.name)}</th>${['mastered', 'learning', 'review', 'none'].map(k => `<td class="${c[k] && k !== 'none' ? STATUS_CLS[k] : 'muted'}">${c[k]}</td>`).join('')}</tr>`; }).join('')}
      </tbody></table></details>
      ${cand.review.length ? `<h3>要復習の解法</h3><div class="tech-list">${cand.review.slice(0, 5).map(t => row(t, statusChip(cand.ms.get(t.id)))).join('')}</div>` : ''}
      ${cand.fresh.length ? `<h3>次に学ぶとよい解法</h3><p class="muted small" style="margin:0 0 4px">まだ学んでいない解法のうち、必須の前提を学び始めているもの（問題の多い順）。</p><div class="tech-list">${cand.fresh.slice(0, 3).map(t => row(t, `<span class="muted">${t.main.length}問</span>`)).join('')}</div>` : ''}
      ` : `<p class="muted" style="margin:0">解いた問題に結びつく解法ごとに、未学習・学習中・要復習・習得を判定します。</p>`}
      <details class="checks"><summary>判定の基準</summary><ul>
        <li><b>習得</b>：完答 ${MASTER.full}問以上・解法を知らされずに完答 ${MASTER.solo}問以上（「浮かばなかった」と答えた問題を除く）・転用（違う2つの文脈で知らされずに完答）・3日以上あけて同じ問題をもう一度完答・得意度 ${Math.round(MASTER.score * 100)} 以上・完答した問題のどれかがまだ解き直しの時期になっていない（問題ごとの復習の記録がない古い記録だけでは確認できないので満たしません）。想起の質問に答えていない回は、想起の成功にも失敗にも数えません</li>
        <li><b>転用</b>の「違う文脈」は、問題データから分かる代理の指標（その解法の主な分野以外の問題か、ほかの解法も結びつく問題か）で、その解法を実際に使ったことを確かめたものではありません。「異なる文脈の問題で完答」は、応用力が身についたという判定ではありません</li>
        <li><b>要復習</b>：3問以上解いて得意度 50 未満、一度完答した問題を直近30日に解けなかった、または最後の2回が続けて完答でない</li>
        <li><b>学習中</b>：解いたことがあり、上のどちらでもない</li>
      </ul><p class="muted small">問題ごとの復習（いつもう一度解くか）は、これとは別に問題ごとの記録で決めています。</p></details>
      <a class="btn ghost block" href="#techs" style="margin-top:10px">解法の一覧へ</a>
    </div>`;
}

// ---------- 今日 ----------
function levelToolbar(pr, onChange) {
  return {
    html: `<div class="toolbar">
        <div class="toggles" id="lv">${Object.entries(LEVELS).map(([k, v]) => `<button class="tog lv${k} ${pr.levels.includes(+k) ? 'on' : ''}" data-l="${k}">${v}</button>`).join('')}</div>
        <select id="tsize" aria-label="問題数">${[4, 6, 8, 10, 15, 20].map(k => `<option value="${k}" ${k === pr.size ? 'selected' : ''}>${k}問</option>`).join('')}</select>
      </div>`,
    bind() {
      $$('#lv .tog').forEach(b => b.addEventListener('click', () => {
        const k = +b.dataset.l, set = new Set(pr.levels.filter(l => LEVELS[l]));
        if (set.has(k) && set.size === 1) { toast('難易度は1つ以上選んでください'); return; }
        set.has(k) ? set.delete(k) : set.add(k);
        pr.levels = [...set].sort((x, y) => x - y); save(); onChange();
      }));
      $('#tsize').addEventListener('change', (e) => { pr.size = +e.target.value; save(); onChange(); });
    },
  };
}

// 今日の演習：復習（scheduler）＋解法の習熟（mastery.js）＋苦手分野＋新しい問題。解法カードを読み込む前は解法の部分なし
function todayPlan(pr, weak) {
  const tech = TECH ? { ...candidates(), name: plainName, transferWhy: (id, pid) => transferWhy(ctxFor(TECH.byId.get(id)), pid, plainName(id)) } : null;
  return pickToday(cur(), { levels: pr.levels.slice(), size: pr.size, weak: weak ? weak.f.key : null, weakName: weak ? weak.f.name : '', tech });
}
function planSummary(plan) {
  const c = plan.count;
  return [c.due ? `復習 ${c.due}問` : '', c.tech ? `要復習の解法 ${c.tech}問` : '', c.new ? `新しい解法 ${c.new}問` : '',
    c.transfer ? `違う文脈の問題 ${c.transfer}問` : '', c.weak ? `苦手分野 ${c.weak}問` : '', c.fresh ? `新しい問題 ${c.fresh}問` : ''].filter(Boolean).join('・')
    + (plan.short ? `（${plan.short.text}）` : '');
}
// 科目の表示名
const subjLabel = (name) => name;
// 選んだ難易度の要約：続いていれば「基礎〜演習」、全部なら「全難易度」
function levelsLabel(levels) {
  const ls = levels.filter(k => LEVELS[k]).sort((x, y) => x - y);   // 記録には、このアプリに無い難易度の番号（5）が入っていることがある
  if (ls.length === Object.keys(LEVELS).length) return '全難易度';
  if (ls.length === 1) return LEVELS[ls[0]];
  const run = ls.every((v, i) => !i || v === ls[i - 1] + 1);
  return run ? `${LEVELS[ls[0]]}〜${LEVELS[ls.at(-1)]}` : ls.map(k => LEVELS[k]).join('・');
}

// 出題の設定（難易度・問題数）を下から出すシートで変える。保存先は今と同じ practice.levels・practice.size
function openLevelSheet(onChange) {
  const pr = state.practice;
  const opener = document.activeElement;
  const el = document.createElement('div');
  el.className = 'c-sheet';
  el.innerHTML = `<div class="c-sheet__box" role="dialog" aria-modal="true" aria-labelledby="lvsheet-t">
    <div class="sheet-head"><b id="lvsheet-t">出題の設定</b><button class="c-btn c-btn--ghost" id="lvdone">閉じる</button></div>
    <div class="sheet-body" id="lvsheet"></div></div>`;
  document.body.appendChild(el);
  const draw = () => {
    const bar = levelToolbar(pr, () => { draw(); onChange(); });
    $('#lvsheet').innerHTML = `<p class="sheet-label">難易度（複数選べます）</p>${bar.html}
      <p class="sheet-note">今日の演習・全分野ランダム・分野から選ぶ演習に使います。いまの範囲：<b>${levelsLabel(pr.levels)}・${pr.size}問</b>（${pool({ levels: pr.levels }).length}問から）</p>`;
    bar.bind();
  };
  draw();
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); if (opener && document.contains(opener)) opener.focus(); else $('#lvopen')?.focus(); };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  el.addEventListener('click', (ev) => { if (ev.target === el) close(); });
  $('#lvdone', el).addEventListener('click', close);
  $('#lv button', el)?.focus();
}

function renderToday() {
  const pr = state.practice;
  const due = dueEntries(cur()).length;
  const marked = markedIds();
  const today = dayKey();
  const doneN = state.log.filter(l => dayKey(l.t) === today).length;
  const goal = pr.size;
  const resume = savedSession();
  const weak = weakestField();
  // 今日の演習の中身をここで決め、ボタンの説明と実際の出題を一致させる
  if (!TECH) loadTechniques().then(t => { TECH = t; if ((location.hash || '#today') === '#today' && !session) renderToday(); }).catch(() => {});
  const plan = todayPlan(pr, weak);
  const firstRun = !state.log.length && !resume;   // 初めて：説明と「まず8問」だけを大きく出す
  const planText = planSummary(plan);
  const solved = (list) => list.filter(e => cur().problems[e.id]).length;
  const row = (attrs, title, desc = '', count = '') => `<button class="c-row" ${attrs}><span class="c-row__body"><span class="c-row__title">${title}</span>${desc ? `<span class="c-row__desc">${desc}</span>` : ''}</span>${count ? `<span class="c-row__count">${count}</span>` : ''}<span class="c-row__chev" aria-hidden="true">›</span></button>`;
  // 今日の演習のカード。初めての人は「まず8問」が主役なので、問題を探すの下に置く（最初の画面で吹き出しに隠れないように）
  const todayCard = `
      <section class="today-card${firstRun ? ' is-sub' : ''}" aria-label="今日の演習">
        <button class="${firstRun ? 'hero alt' : 'hero'}" id="todaygo" ${plan.steps.length ? '' : 'disabled'}>
          <b>今日の演習を始める</b>
          <span>${planText || '今は出題できる問題がありません'}。分野を混ぜて出すので、どの解法を使うかを見抜く練習になります。</span>
        </button>
        <button class="lv-summary" id="lvopen" aria-haspopup="dialog"><span>出題の設定：<b>${levelsLabel(pr.levels)}・${pr.size}問</b></span><span class="lv-summary__go">変更 ›</span></button>
      </section>
`;
  view.innerHTML = `
    <div class="fade-in home">
      <h1 class="home-h1">今日</h1>
      ${firstRun ? '' : `<div class="goal" aria-label="今日の進み具合">
        <span>今日 <b>${doneN}</b> / ${goal}問${doneN >= goal ? '　目標達成' : ''}${due ? `<span class="goal-due">・復習待ち ${due}問</span>` : ''}</span>
        <span class="bar"><div style="width:${Math.min(100, Math.round(doneN / Math.max(1, goal) * 100))}%"></div></span>
      </div>`}
      ${firstRun ? `<div class="panel first-run">
        <p style="margin:0;line-height:1.8"><b>ARCHIMEDA は、機械工学の問題を解き、同じ条件のモデルを実験室で動かして確かめるアプリです。</b>解いた結果から、問題ごとに解き直す時期と、解法ごとの身につき具合を記録し、次に解く問題を選びます。</p>
        <button class="hero" id="firstgo" style="margin-top:12px"><b>まず8問解いてみる</b><span>基礎〜標準の問題を、分野を混ぜて出します。紙と鉛筆を用意してください。</span></button>
        <p class="muted small" style="margin:8px 0 0">慣れてきたら、「出題の設定」で難易度と問題数を変えられます。解法の一覧は「解法から選ぶ」から見られます。</p>
      </div>` : ''}
      ${firstRun ? '' : todayCard}
      ${resume ? `<div class="resume-row">
        <button class="c-row resume" id="resume"><span class="c-row__body"><span class="c-row__title">前回の続き</span><span class="c-row__desc">全${resume.steps.length}問の ${resume.i + 1}問目から再開します</span></span><span class="c-row__chev" aria-hidden="true">›</span></button>
        <button class="linkbtn" id="dropresume">続きを破棄</button>
      </div>` : ''}
      ${firstRun ? '' : `<div class="c-list home-list">
        ${due ? row('id="review"', `復習待ち ${due}問`, '解き直す時期が来た問題だけを解く') : `<div class="c-row is-empty"><span class="c-row__body"><span class="c-row__title">復習待ちはありません</span></span></div>`}
        ${weak ? row('id="weakgo"', `苦手な分野：${esc(weak.f.name)}`, `得意度 ${Math.round(weak.score * 100)}・${weak.n}問の結果${weak.n < 10 ? '・暫定' : ''}。この分野だけ演習する`) : ''}
      </div>`}
      <form class="search home-search" id="sform" role="search">
        <input type="search" id="sq" placeholder="問題を探す（番号・語。例：座屈、S-BEA-002）" enterkeyhint="search" autocomplete="off" aria-label="問題を探す">
        <button class="btn" type="submit">検索</button>
      </form>
      ${firstRun ? todayCard : ''}
      <div class="c-section"><h2 class="c-section__title">分野から選ぶ</h2><a class="c-section__more" href="#practice" id="pick">組み合わせて選ぶ ›</a></div>
      <div class="subj-grid">${subjectsWithFields().map(sub => {
        const list = pool({ fields: sub.fields.map(f => f.key), levels: pr.levels }), d = solved(list);
        return `<a class="subj-cell" href="#practice=${encodeURIComponent(sub.name)}" data-s="${esc(sub.name)}">
          <b>${esc(subjLabel(sub.name))}</b><span class="ct">${d} / ${list.length}</span>
          <span class="bar"><div style="width:${list.length ? Math.round(d / list.length * 100) : 0}%"></div></span></a>`;
      }).join('')}</div>
      <div class="c-list home-list" style="margin-top:12px">
        <a class="c-row" href="#techs" id="techlink"><span class="c-row__body"><span class="c-row__title">解法から選ぶ</span><span class="c-row__desc">考え方の型${TECH ? ` ${TECH.list.length}枚` : ''}と、身につき具合</span></span><span class="c-row__chev" aria-hidden="true">›</span></a>
      </div>
      <div class="c-section"><h2 class="c-section__title">その他</h2></div>
      <div class="c-list home-list">
        ${marked.length ? row('id="bmset"', `★ ブックマーク ${marked.length}問`) : ''}
        <a class="c-row" href="#sets" id="setslink"><span class="c-row__body"><span class="c-row__title">問題セット</span><span class="c-row__desc" id="setsdesc">決まった問題を順に解く</span></span><span class="c-row__chev" aria-hidden="true">›</span></a>
        ${row('id="random"', '全分野ランダム', `${levelsLabel(pr.levels)}から${pr.size}問`)}
      </div>
      <details class="howto">
        <summary>このアプリの学び方</summary>
        <ol style="margin:0;padding-left:1.2em">
          <li><strong>紙に解いてから答え合わせ。</strong>解説を読む前に自力で考える方が、記憶に残ります。</li>
          <li><strong>ヒントは答えを出さない。</strong>詰まったら「考え方」だけを見られます。</li>
          <li><strong>答え合わせの前に自信度を選ぶ。</strong>「わかったつもり」とのズレを定着度ページで見られます。</li>
          <li><strong>忘れかけた頃に復習。</strong>解けなかった問題・自信なく正解した問題ほど早く、解けた問題は間をあけて復習に出します。</li>
        </ol>
      </details>
    </div>`;
  if (!greeted) { greeted = true; setTimeout(() => birdSay(birdMessage('greet'), { sound: false }), 700); }
  const go = (fields) => {
    const cfg = { fields, levels: pr.levels.slice(), size: pr.size };
    const st = pickPractice(cur(), cfg);
    if (st.length) startSession(st, cfg); else toast('この条件の問題はありません');
  };
  $('#random').addEventListener('click', () => go(null));
  $('#todaygo').addEventListener('click', () => {
    if (plan.steps.length) startSession(plan.steps, { today: true, levels: pr.levels.slice(), size: pr.size }); else toast('今は出題できる問題がありません');
  });
  $('#lvopen').addEventListener('click', () => openLevelSheet(renderToday));
  $('#resume')?.addEventListener('click', () => resumeSession(resume));
  $('#firstgo')?.addEventListener('click', () => {
    const steps = pickPractice(cur(), { levels: [0, 1], size: 8 }).map(s => ({ ...s, why: 'はじめての演習（基礎〜標準）' }));
    if (steps.length) startSession(steps, { levels: [0, 1], size: 8 });
  });
  $('#dropresume')?.addEventListener('click', () => { if (confirm('中断した演習の続きを破棄しますか？（解いた記録は残ります）')) { clearSavedSession(); renderToday(); } });
  $('#weakgo')?.addEventListener('click', () => go([weak.f.key]));
  $('#sform').addEventListener('submit', (ev) => { ev.preventDefault(); const q = $('#sq').value.trim(); location.hash = '#search=' + encodeURIComponent(q); });
  $('#review')?.addEventListener('click', () => {
    const st = pickReview(cur(), { size: pr.size });
    if (st.length) startSession(st, { review: true, size: pr.size });
  });
  // ブックマーク：混ぜて最大30問（交互練習になるように、付けた順ではなく混ぜる）
  $('#bmset')?.addEventListener('click', () => openIds(shuffle(marked).slice(0, 30)));
  // 問題セットの行：セットの数と、途中まで解いたセットの数
  if (M_CAT.loadCollections) M_CAT.loadCollections().then(cols => {
    const d = $('#setsdesc'); if (!d || !cols.length) return;
    const going = cols.filter(c => { const k = M_CAT.collectionProgress(cur(), c); return k > 0 && k < c.items.length; }).length;
    d.textContent = `${cols.length}セット${going ? `・続きから ${going}セット` : ''}`;
  }).catch(() => {});
}

// 問題セットの一覧（#sets）。ホームから1つ深い所に移した（中身・共有リンク #set= の動きは今のまま）
function renderSets() {
  view.innerHTML = `<div class="fade-in">
    <a class="back-link" href="#today">‹ 今日</a>
    <h1>問題セット</h1>
    <p class="sub">決まった問題を順に解きます。途中でやめても、次は続きから出します。</p>
    <div id="sets"><p class="muted">読み込んでいます…</p></div>
  </div>`;
  drawSets();
}

// ---------- 問題セット・共有リンク・検索 ----------
const shareURL = (frag) => location.href.split('#')[0] + '#' + frag;
async function copyLink(url) {
  try { await navigator.clipboard.writeText(url); toast('リンクをコピーしました'); }
  catch { toast(url); }
}
async function drawSets() {
  const box = $('#sets');
  if (!box || !M_CAT.loadCollections) return;
  const cols = await M_CAT.loadCollections();
  if (!cols.length || !document.body.contains(box)) return;
  box.innerHTML = `${cols.map(c => {
    const done = M_CAT.collectionProgress(cur(), c), n = c.items.length;
    return `<div class="set-card">
      <button class="set-main" data-set="${esc(c.id)}">
        <span class="set-head"><b>${esc(c.title)}</b><span class="ct">${done} / ${n}問</span></span>
        ${c.description ? `<span class="muted set-desc">${esc(c.description)}</span>` : ''}
        <span class="bar"><div style="width:${Math.round(done / n * 100)}%"></div></span>
      </button>
      <div class="set-foot"><span class="set-go">${done >= n ? 'もう一周 ›' : done ? '続きから ›' : '始める ›'}</span><button class="linkbtn" data-share="${esc(c.id)}">リンクをコピー</button></div>
    </div>`;
  }).join('')}`;
  $$('[data-set]', box).forEach(b => b.addEventListener('click', () => openCollection(b.dataset.set)));
  $$('.set-go', box).forEach(x => x.addEventListener('click', () => openCollection(x.closest('.set-card').querySelector('[data-set]').dataset.set)));
  $$('[data-share]', box).forEach(b => b.addEventListener('click', () => copyLink(shareURL('set=' + b.dataset.share))));
}
async function openCollection(id) {
  const col = (await M_CAT.loadCollections()).find(c => c.id === id);
  if (!col) { toast('この問題セットは見つかりません'); route(); return; }
  const steps = M_CAT.pickCollection(cur(), col, state.practice.size);
  startSession(steps, { collection: id, size: state.practice.size });
}
function openIds(ids, extra = null) {
  const ok = ids.filter(id => entryById.has(id)).slice(0, 50);
  if (!ok.length) { toast('リンクの問題が見つかりません'); route(); return; }
  startSession(ok.map(pid => ({ kind: 'problem', pid })), { ids: ok, size: ok.length, ...(extra || {}) });
}

// ---------- 検索（Phase 6・計画 v3 §5） ----------
// 検索の状態（語・科目・分野・難易度・学習状態・並べ方・表示件数・スクロール位置）は sessionStorage の archimeda.search.v1 に1つで持つ。
// そのタブのあいだだけ残り、学習記録（archimeda.v2）の practice には書かない（practice の sfilter・sort が残っていても読まない）。
// 戻すのは、保存した語と URL の語が同じときだけ（共有 URL・別の語・別のタブは初期値）
const SSKEY = 'archimeda.search.v1';
const SHOWN0 = 30;
// 並べ方（関連度＝検索の順。同じ値どうしは関連度の順のまま。語が空のときは分野・難易度・番号の順）
const SORTS = { rel: '関連度', freq: '頻出度', easy: 'やさしい', hard: '難しい' };
// 学習状態：未着手・要復習（最後の記録の g < 3＝ヒントあり・自信なしで正解・選び直し・一部・解けず）・復習待ち・ブックマーク
const SFILTERS = { all: 'すべて', fresh: '未着手', wrong: '要復習（ヒント・自信なしを含む）', due: '復習待ち', marked: 'ブックマーク' };
const SFILTER_SHORT = { fresh: '未着手', wrong: '要復習', due: '復習待ち', marked: 'ブックマーク' };
const ALL_LEVELS = () => Object.keys(LEVELS).map(Number);
const searchInit = (q) => ({ q, subjects: [], fields: [], levels: ALL_LEVELS(), status: 'all', sort: 'rel', shown: SHOWN0, scrollY: 0 });
function readSearch() { try { const d = JSON.parse(sessionStorage.getItem(SSKEY) || 'null'); return d && typeof d === 'object' ? d : null; } catch { return null; } }
function writeSearch(st) { try { sessionStorage.setItem(SSKEY, JSON.stringify(st)); } catch { /* 保存できない環境では戻せないだけ */ } }
// 保存した状態を点検して使う（知らない値は初期値に）
function searchStateFor(q) {
  const d = readSearch(), st = searchInit(q);
  if (!d || d.q !== q) return st;
  const subs = new Set(subjectsWithFields().map(x => x.name));
  if (Array.isArray(d.subjects)) st.subjects = d.subjects.filter(x => subs.has(x));
  if (Array.isArray(d.fields)) st.fields = d.fields.filter(k => fieldByKey[k]);
  if (Array.isArray(d.levels)) { const ls = d.levels.map(Number).filter(k => LEVELS[k]); if (ls.length) st.levels = [...new Set(ls)].sort((a, b) => a - b); }
  if (SFILTERS[d.status]) st.status = d.status;
  if (SORTS[d.sort]) st.sort = d.sort;
  if (Number.isInteger(d.shown) && d.shown >= SHOWN0) st.shown = Math.min(d.shown, 6000);
  if (Number.isFinite(d.scrollY) && d.scrollY > 0) st.scrollY = d.scrollY;
  return st;
}
let search = null;   // 表示している検索の状態（#search の画面のあいだだけ）
// 画面を離れる・閉じるとき：スクロール位置を書く
function keepSearchScroll() { if (search && document.body.dataset.tab === 'search' && $('#sres .results')) { search.scrollY = Math.round(window.scrollY); writeSearch(search); } }
window.addEventListener('pagehide', keepSearchScroll);
const allLevels = (st) => st.levels.length === ALL_LEVELS().length;
function filterResults(res, st) {
  // 科目ごとに：その科目の分野を選んでいれば選んだ分野だけ、選んでいなければ科目の全分野
  if (st.subjects.length || st.fields.length) {
    const fs = new Set(st.fields), withF = new Set(st.fields.map(k => fieldByKey[k].subject)), ss = new Set(st.subjects);
    res = res.filter(e => { const sub = (fieldByKey[e.f] || {}).subject; return withF.has(sub) ? fs.has(e.f) : ss.has(sub); });
  }
  const k = st.status;
  if (k === 'all') return res;
  if (k === 'fresh') return res.filter(e => !cur().problems[e.id]);
  if (k === 'marked') return res.filter(e => isMarked(e.id));
  if (k === 'due') { const d = new Set(dueEntries(cur()).map(e => e.id)); return res.filter(e => d.has(e.id)); }
  const last = new Map(); for (const l of cur().log) last.set(l.p, l);
  return res.filter(e => { const l = last.get(e.id); return l && l.g < 3; });
}
function sortResults(res, st) {
  const v = (e) => (e && e.v) || 2;
  const cmp = { freq: (a, b) => v(b) - v(a) || a.lv - b.lv, easy: (a, b) => a.lv - b.lv || v(b) - v(a), hard: (a, b) => b.lv - a.lv || v(b) - v(a) }[st.sort];
  return cmp ? res.map((e, i) => [e, i]).sort((a, b) => cmp(a[0], b[0]) || a[1] - b[1]).map(x => x[0]) : res;
}
// 付いている条件（チップ）。× で1つずつ外せる
function searchChips(st) {
  const out = [];
  for (const sub of st.subjects) if (!st.fields.some(k => fieldByKey[k].subject === sub)) out.push({ k: 's:' + sub, label: subjLabel(sub) });
  for (const k of st.fields) out.push({ k: 'f:' + k, label: fieldByKey[k].name });
  if (!allLevels(st)) out.push({ k: 'lv', label: levelsLabel(st.levels) });
  if (st.status !== 'all') out.push({ k: 'st', label: SFILTER_SHORT[st.status] });
  if (st.sort !== 'rel') out.push({ k: 'so', label: SORTS[st.sort] + '順' });
  return out;
}
function dropChip(st, k) {
  if (k.startsWith('s:')) st.subjects = st.subjects.filter(x => x !== k.slice(2));
  else if (k.startsWith('f:')) st.fields = st.fields.filter(x => x !== k.slice(2));   // 分野を外すと、その科目の全分野に戻る
  else if (k === 'lv') st.levels = ALL_LEVELS();
  else if (k === 'st') st.status = 'all';
  else if (k === 'so') st.sort = 'rel';
}
const BANK = () => ENTRIES.filter(e => e.kind === 'bank');
// 語が空のときの一覧の順：分野の順 → 難易度 → 番号
function listOrder(res) {
  const fi = new Map(FIELDS.map((f, i) => [f.key, i]));
  return res.slice().sort((a, b) => (fi.get(a.f) ?? 99) - (fi.get(b.f) ?? 99) || a.lv - b.lv || a.id.localeCompare(b.id, 'en', { numeric: true }));
}
function resRow(e, note = '') {
  const f = fieldByKey[e.f] || {};
  const st = cur().problems[e.id] ? '<span class="r-st ok">✓ 済</span>' : '';
  const bm = isMarked(e.id) ? '<span class="r-st bm" aria-label="ブックマーク">★</span>' : '';
  return `<button class="res-row" data-pid="${esc(e.id)}">
        <span class="nm">${e.th || esc(e.id)}${note ? `<span class="muted small note">${esc(note)}</span>` : ''}</span>
        <span class="r-meta"><span class="rid">${esc(e.id)}</span><span>${esc(subjLabel(f.subject || ''))}・${esc(f.name || '')}</span>${lvDots(e.lv)}${valueChip(e)}${st}${bm}</span>
      </button>`;
}
const lvDots = (lv) => `<span class="chip lv${lv} r-lv" title="難易度">${LEVELS[lv]}</span>`;
async function renderSearch(q) {
  search = searchStateFor(q);
  writeSearch(search);
  const restoreY = search.scrollY;
  view.innerHTML = `<div class="fade-in search-page">
    <div class="s-head">
      <form class="search" id="sform" role="search">
        <input type="search" id="sq" value="${esc(q)}" placeholder="例：漸化式 確率、回転体、III-DIF-374" enterkeyhint="search" autocomplete="off" aria-label="検索の言葉">
        <button class="btn" type="submit">検索</button>
      </form>
      <div class="s-filters" id="sfil"></div>
    </div>
    <div id="sres"><p class="muted">探しています…</p></div>
  </div>`;
  $('#sform').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = $('#sq').value.trim();
    // 語を変えて探し直すときは、付けた条件をそのまま使う（件数とスクロールは初めから）
    writeSearch({ ...search, q: v, shown: SHOWN0, scrollY: 0 });
    if (v === q) { search = searchStateFor(q); window.scrollTo(0, 0); drawSearch(); return; }
    search = null;   // 画面を移るときに古い状態でスクロール位置を書き戻さない
    location.hash = '#search=' + encodeURIComponent(v);
  });
  await drawSearch({ restoreY });
}
// 条件を変えたとき：件数とスクロールを初めに戻して描き直す
function searchChanged() { search.shown = SHOWN0; search.scrollY = 0; writeSearch(search); window.scrollTo(0, 0); drawSearch(); }
async function drawSearch({ restoreY = 0 } = {}) {
  const st = search, q = st.q, box = $('#sres');
  if (!box) return;
  const chips = searchChips(st);
  $('#sfil').innerHTML = `<button class="c-btn c-btn--secondary s-open" id="sopen" aria-haspopup="dialog">絞り込み${chips.length ? ` <b class="s-n">${chips.length}</b>` : ''}</button>
    ${chips.map(c => `<button class="s-chip" data-chip="${esc(c.k)}" aria-label="${esc(c.label)} を外す">${esc(c.label)}<span aria-hidden="true">×</span></button>`).join('')}
    ${chips.length ? '<button class="linkbtn s-clear" id="sclear">すべて解除</button>' : ''}`;
  $('#sopen').addEventListener('click', () => openSearchSheet());
  $$('[data-chip]').forEach(b => b.addEventListener('click', () => { dropChip(st, b.dataset.chip); searchChanged(); }));
  $('#sclear')?.addEventListener('click', () => { Object.assign(st, searchInit(q)); searchChanged(); });
  let res, hiddenByLevel = 0;
  if (q) {
    try { res = await M_CAT.searchProblems(q, { levels: allLevels(st) ? null : st.levels }); }
    catch (e) { box.innerHTML = `<p class="muted">検索の索引を読めませんでした（${esc(e.message)}）。</p>`; return; }
    hiddenByLevel = res.hiddenByLevel || 0;
  } else {
    const ls = new Set(st.levels);
    res = listOrder(BANK().filter(e => ls.has(e.lv)));
  }
  if (search !== st) return;   // 描いているあいだに別の検索に移った
  dataWarn();
  const found = res.length;
  const exact = q ? M_CAT.exactIdHit(q) : null;
  res = sortResults(filterResults(res, st), st);
  // 問題番号がそのまま一致した問題は，並べ方・絞り込みにかかわらず先頭に出す
  if (exact) res = [exact, ...res.filter(e => e !== exact)];
  const total = BANK().length.toLocaleString('ja-JP');
  const narrowed = chips.length || q;
  const freshN = res.filter(e => !cur().problems[e.id]).length;
  const head = `<p class="s-count">問題 ${total}問${narrowed ? `から <b>${res.length.toLocaleString('ja-JP')}問</b>` : ''}${res.length && st.status !== 'fresh' ? `（未着手 ${freshN.toLocaleString('ja-JP')}問）` : ''}</p>`;
  const exactRow = exact ? `<button class="c-row s-exact" id="sexact" data-pid="${esc(exact.id)}"><span class="c-row__body"><span class="c-row__title">${esc(exact.id)} を開く</span><span class="c-row__desc">${exact.th || ''}</span></span><span class="c-row__chev" aria-hidden="true">›</span></button>` : '';
  const hiddenNote = hiddenByLevel ? `<p class="s-note">選んでいない難易度に、ほかに ${hiddenByLevel}問あります（「絞り込み」の難易度で広げられます）。</p>` : '';
  if (!res.length) {
    box.innerHTML = head + (found && narrowed ? `<p class="muted">この条件に合う問題はありません。条件を外してみてください。</p>`
      : hiddenByLevel ? `<p class="muted">選んだ難易度では見つかりませんでした。ほかの難易度に ${hiddenByLevel}問あります。「絞り込み」の難易度で広げてください。</p>`
      : '<p class="muted">見つかりませんでした。言葉を短くしてみてください。</p>');
    return;
  }
  const size = state.practice.size;   // 演習の問題数だけは演習の設定を使う
  const fresh = res.filter(e => !cur().problems[e.id]);
  const pickIds = [...fresh, ...res.filter(e => cur().problems[e.id])].slice(0, size).map(e => e.id);
  const shown = Math.min(st.shown, res.length);
  box.innerHTML = `${head}${exactRow}${hiddenNote}${techHitsHTML(q)}
    <div class="results">${res.slice(0, shown).map(e => resRow(e)).join('')}</div>
    ${res.length > shown ? `<button class="btn ghost block" id="smore">さらに表示（残り ${(res.length - shown).toLocaleString('ja-JP')}問）</button>` : ''}
    <button class="linkbtn s-share" id="sshare">この検索のリンクをコピー</button>
    <div class="s-go"><button class="c-btn c-btn--primary c-btn--block" id="sgo">この条件で${pickIds.length}問を演習する</button></div>`;
  math(box);
  const from = { from: 'search', q };
  const leave = () => { st.scrollY = Math.round(window.scrollY); writeSearch(st); };
  $('#sgo').addEventListener('click', () => { leave(); startSession(pickIds.map(pid => ({ kind: 'problem', pid })), { ids: pickIds, size: pickIds.length, ...from }); });
  $('#sshare').addEventListener('click', () => copyLink(shareURL('search=' + encodeURIComponent(q))));
  $('#smore')?.addEventListener('click', () => { st.shown += 60; writeSearch(st); const y = window.scrollY; drawSearch().then(() => window.scrollTo(0, y)); });
  $$('.res-row, #sexact', box).forEach(b => b.addEventListener('click', () => { leave(); openIds([b.dataset.pid], from); }));
  // 戻ったとき：件数まで描いてから、位置を戻す（結果の高さを超えるときはいちばん下で止まる）
  if (restoreY) requestAnimationFrame(() => window.scrollTo(0, Math.min(restoreY, document.documentElement.scrollHeight - innerHeight)));
}
// 絞り込みのシート：科目 → 分野・難易度・学習状態・並べ方。押すたびに結果へ反映する
function openSearchSheet() {
  const st = search, opener = document.activeElement;
  const el = document.createElement('div');
  el.className = 'c-sheet';
  el.innerHTML = `<div class="c-sheet__box" role="dialog" aria-modal="true" aria-labelledby="ssheet-t">
    <div class="sheet-head"><b id="ssheet-t">絞り込み</b><button class="c-btn c-btn--ghost" id="ssdone">閉じる</button></div>
    <div class="sheet-body" id="ssheet"></div>
    <div class="sheet-foot"><button class="c-btn c-btn--ghost" id="ssclear">すべて解除</button><button class="c-btn c-btn--primary" id="ssshow">表示する</button></div></div>`;
  document.body.appendChild(el);
  document.body.classList.add('sheet-open');
  const subs = subjectsWithFields();
  const count = async () => {
    let res;
    if (st.q) { try { res = await M_CAT.searchProblems(st.q, { levels: allLevels(st) ? null : st.levels }); } catch { return; } }
    else { const ls = new Set(st.levels); res = BANK().filter(e => ls.has(e.lv)); }
    const n = filterResults(res, st).length;
    const b = $('#ssshow', el); if (b) b.textContent = `${n.toLocaleString('ja-JP')}問を表示`;
  };
  const draw = () => {
    const fieldsOf = subs.filter(x => st.subjects.includes(x.name));
    $('#ssheet', el).innerHTML = `
      <p class="sheet-label">科目</p>
      <div class="toggles s-subj">${subs.map(x => `<button class="tog ${(st.subjects.includes(x.name)) ? 'on' : ''}" data-ss="${esc(x.name)}" aria-pressed="${st.subjects.includes(x.name)}">${esc(subjLabel(x.name))}</button>`).join('')}</div>
      ${fieldsOf.length ? `<p class="sheet-label">分野（選ばなければ科目の全分野）</p><div class="toggles s-fld">${fieldsOf.flatMap(x => x.fields).map(f => `<button class="tog ${(st.fields.includes(f.key)) ? 'on' : ''}" data-sf="${esc(f.key)}" aria-pressed="${st.fields.includes(f.key)}">${esc(f.name)}</button>`).join('')}</div>` : ''}
      <p class="sheet-label">難易度</p>
      <div class="toggles s-lv">${Object.entries(LEVELS).map(([k, v]) => `<button class="tog ${(st.levels.includes(+k)) ? 'on' : ''}" data-sl="${k}" aria-pressed="${st.levels.includes(+k)}">${v}</button>`).join('')}</div>
      <p class="sheet-label">学習状態</p>
      <div class="toggles s-stat">${Object.entries(SFILTERS).map(([k, v]) => `<button class="tog ${(st.status === k) ? 'on' : ''}" data-sst="${k}" aria-pressed="${st.status === k}">${v}</button>`).join('')}</div>
      <p class="sheet-note">要復習：最後に解いたときに、ヒントを使った・自信なしで正解した・一部・解けずのどれかだった問題。</p>
      <p class="sheet-label">並べ方</p>
      <div class="toggles s-sort">${Object.entries(SORTS).map(([k, v]) => `<button class="tog ${(st.sort === k) ? 'on' : ''}" data-sso="${k}" aria-pressed="${st.sort === k}">${v}順</button>`).join('')}</div>`;
    const upd = () => { st.shown = SHOWN0; st.scrollY = 0; writeSearch(st); draw(); count(); };
    $$('[data-ss]', el).forEach(b => b.addEventListener('click', () => {
      const s = b.dataset.ss;
      if (st.subjects.includes(s)) { st.subjects = st.subjects.filter(x => x !== s); st.fields = st.fields.filter(k => fieldByKey[k].subject !== s); } else st.subjects.push(s);
      upd();
    }));
    $$('[data-sf]', el).forEach(b => b.addEventListener('click', () => { const k = b.dataset.sf; st.fields = st.fields.includes(k) ? st.fields.filter(x => x !== k) : [...st.fields, k]; upd(); }));
    $$('[data-sl]', el).forEach(b => b.addEventListener('click', () => {
      const k = +b.dataset.sl;
      if (st.levels.includes(k) && st.levels.length === 1) { toast('難易度は1つ以上選んでください'); return; }
      st.levels = (st.levels.includes(k) ? st.levels.filter(x => x !== k) : [...st.levels, k]).sort((a, b) => a - b); upd();
    }));
    $$('[data-sst]', el).forEach(b => b.addEventListener('click', () => { st.status = b.dataset.sst; upd(); }));
    $$('[data-sso]', el).forEach(b => b.addEventListener('click', () => { st.sort = b.dataset.sso; upd(); }));
  };
  draw(); count();
  const close = () => {
    el.remove(); document.body.classList.remove('sheet-open'); document.removeEventListener('keydown', onKey);
    if (search === st) { window.scrollTo(0, 0); drawSearch().then(() => { const o = $('#sopen'); if (o) o.focus(); else if (opener && document.contains(opener)) opener.focus(); }); }
  };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  el.addEventListener('click', (ev) => { if (ev.target === el) close(); });
  $('#ssdone', el).addEventListener('click', close);
  $('#ssshow', el).addEventListener('click', close);
  $('#ssclear', el).addEventListener('click', () => { Object.assign(st, searchInit(st.q)); writeSearch(st); draw(); count(); });
  $('[data-ss]', el)?.focus();
}

// 問題の本文を読み込めなかったとき：理由と「もう一度読み込む」「今日の学習へ戻る」（学習記録・中断した演習はそのまま）
function loadFailed(e, retry) {
  const offline = navigator.onLine === false;
  view.innerHTML = `<div class="panel load-failed fade-in" role="alert">
    <h2 style="margin-top:0">問題を読み込めませんでした</h2>
    <p class="sub">${offline ? 'オフラインのようです。電波のある場所で、もう一度読み込んでください。一度開いた問題は、オフラインでも開けます。' : '通信がうまくいきませんでした。少し待ってから、もう一度読み込んでください。'}</p>
    <p class="small muted">${esc(e && e.message || '')}</p>
    <button class="btn primary block" id="lretry">もう一度読み込む</button>
    <button class="btn ghost block" id="lback" style="margin-top:10px">今日の学習へ戻る</button>
  </div>`;
  $('#lretry').addEventListener('click', () => retry());
  $('#lback').addEventListener('click', () => { if (location.hash !== '#today') location.hash = '#today'; else route(); });
}

async function startSession(steps, cfg = null) {
  view.innerHTML = '<p class="muted" style="padding:40px 4px">問題を読み込んでいます…</p>';
  try { await ensureBodies(steps.map(s => s.pid).filter(Boolean)); dataWarn(); }
  catch (e) { return loadFailed(e, () => startSession(steps, cfg)); }
  session = { steps, i: 0, results: [], cfg };
  saveSession();
  if (!studyStart || Date.now() - lastActivity > 15 * 60000) { studyStart = Date.now(); breakNotified = 0; }
  lastActivity = Date.now();
  const hr = new Date().getHours();
  if (hr >= 0 && hr < 4) setTimeout(() => birdSay(birdMessage('late')), 800);
  if (location.hash !== '#today') location.hash = '#today'; else route();
}

async function resumeSession(d) {
  const steps = d.steps.slice(d.i).filter(st => st.kind !== 'problem' || entryById.has(st.pid));
  view.innerHTML = '<p class="muted" style="padding:40px 4px">問題を読み込んでいます…</p>';
  try { await ensureBodies(steps.map(s => s.pid).filter(Boolean)); dataWarn(); }
  catch (e) { return loadFailed(e, () => resumeSession(d)); }
  // 進み具合の表示を保つため、解き終えた分も steps に残して i から始める
  session = { steps: [...d.steps.slice(0, d.i), ...steps], i: d.i, results: Array.isArray(d.results) ? d.results : [], cfg: d.cfg || null };
  saveSession();
  studyStart = Date.now(); breakNotified = 0; lastActivity = Date.now();
  if (location.hash !== '#today') location.hash = '#today'; else route();
}

// ---------- セッション ----------
function renderStep() {
  document.body.classList.add('immersive');
  const step = session.steps[session.i];
  if (!step) { session.shown = true; clearSavedSession(); return renderSummary(); }
  if (step.kind === 'intro') return renderIntro(step);
  return renderProblem(step);
}

function topBar() {
  const done = session.i, total = session.steps.length;
  return `<div class="player-top">
    <button class="icon-btn" id="quit" aria-label="中断">×</button>
    <div class="progress"><div style="width:${Math.round(done / total * 100)}%"></div></div>
  </div>`;
}
// 演習の上の段（計画 v3 §4.1）：×・進み具合・n/N・⋯（ブックマーク・問題の図・グラフ・頻出度・採点方式・時間はメニューの中）。
// その下に、分野・難易度・目安の1行。★ を付けた問題は上の段に ★ を出す
function playerHead(e, { menu = '', clock = true } = {}) {
  const done = session.i, total = session.steps.length;
  const p = problemView(e);
  const marked = isMarked(e.id);
  return `<div class="player-top">
      <button class="icon-btn" id="quit" aria-label="中断">×</button>
      <div class="progress" role="progressbar" aria-label="進み具合" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><div style="width:${Math.round(done / total * 100)}%"></div></div>
      <span class="bm-star" data-bmi="${esc(e.id)}" ${marked ? '' : 'hidden'} aria-label="ブックマーク済み">★</span>
      <span class="count">${session.i + 1} / ${total}</span>
      <div class="pmenu">
        <button class="icon-btn" id="pmenu-btn" aria-haspopup="true" aria-expanded="false" aria-controls="pmenu" aria-label="その他（ブックマーク・問題の図・グラフ・時間）">⋯</button>
        <div class="pmenu-panel" id="pmenu" hidden>
          ${bmButton(e.id)}${menu}${graphButton()}
          ${e.kind === 'builtin' ? '' : valueChip(e)}
          ${p.kind === 'written' ? `<span class="chip plain">${gradingLabel(e, p)}</span>` : '<span class="chip plain">自動判定</span>'}
          ${clock ? '<span class="chip plain timer" id="clock" aria-label="経過時間">0:00</span>' : ''}
        </div>
      </div>
    </div>
    <p class="pmeta"><span class="chip">${esc(p.subject)}・${esc(p.fieldName)}</span><span class="sep" aria-hidden="true">・</span><span class="chip lv${p.level}">${p.levelName}</span>${p.minutes ? `<span class="sep" aria-hidden="true">・</span><span class="chip plain">目安 ${p.minutes}分</span>` : ''}</p>`;
}
function bindPlayerMenu() {
  const btn = $('#pmenu-btn'), panel = $('#pmenu');
  if (!btn) return;
  const set = (open) => { panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', (ev) => { ev.stopPropagation(); set(panel.hidden); if (!panel.hidden) panel.querySelector('button')?.focus(); });
  // 図・グラフを開いたらメニューは閉じる（ブックマークは押したことが見えるよう開いたまま）
  panel.addEventListener('click', (ev) => { if (ev.target.closest('[data-graph-sheet], [data-fig-sheet]:not(.locked)')) set(false); });
  const onDoc = (ev) => { if (!document.body.contains(btn)) { document.removeEventListener('click', onDoc); document.removeEventListener('keydown', onKey); return; } if (!panel.hidden && !panel.contains(ev.target)) set(false); };
  const onKey = (ev) => { if (ev.key === 'Escape' && !panel.hidden) { set(false); btn.focus(); } };
  document.addEventListener('click', onDoc);
  document.addEventListener('keydown', onKey);
}
// ---------- キーパッドの出し入れ（入力欄にフォーカスしているあいだだけ。そのあいだは下の固定バーを隠す）
// iOS ではキーボードが出ると position:fixed の要素がキーボードの裏に回ることがあるので、
// visualViewport の下端に合わせて置く（resize・scroll のたびに直す）。レイアウトの確定を1フレーム待ってから入力欄を見える所へ
let kpHideTimer = null;
function keypadPlace() {
  const kp = $('#kp');
  if (!kp || !document.body.classList.contains('kp-on')) return;
  const vv = window.visualViewport;
  const off = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
  kp.style.bottom = off + 'px';
  document.body.style.setProperty('--kp-h', Math.ceil(kp.getBoundingClientRect().height) + 'px');
}
function keypadShow(inp) {
  clearTimeout(kpHideTimer);
  if (!$('#kp')) return;
  document.body.classList.add('kp-on');
  keypadPlace();
  requestAnimationFrame(() => { keypadPlace(); if (document.activeElement === inp) inp.scrollIntoView({ block: 'nearest' }); });
}
function keypadHideSoon() {
  clearTimeout(kpHideTimer);
  // 別の入力欄へ移るときは閉じない（blur のすぐ後に次の focus が来る）
  kpHideTimer = setTimeout(() => { if (!document.activeElement || !document.activeElement.matches('#inputs input')) document.body.classList.remove('kp-on'); }, 120);
}
if (window.visualViewport) {
  visualViewport.addEventListener('resize', () => requestAnimationFrame(keypadPlace));
  visualViewport.addEventListener('scroll', () => requestAnimationFrame(keypadPlace));
}
// 下の固定バーの高さを --abar-h に写す（吹き出しをその上に出すため）
let abarObs = null;
function watchAnswerBar() {
  abarObs?.disconnect();
  const bar = $('#nbar') || $('#abar');   // 答え合わせのあとは「次へ」のバー
  if (!bar || !window.ResizeObserver) { document.body.style.setProperty('--abar-h', '0px'); return; }
  // 書き換えは次のフレームで（ResizeObserver の中で文書の style を変えると、WebKit が「ResizeObserver loop」を出すことがある）
  let raf = 0;
  abarObs = new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => document.body.style.setProperty('--abar-h', (bar.classList.contains('is-done') || !document.body.contains(bar) ? 0 : Math.ceil(bar.getBoundingClientRect().height)) + 'px'));
  });
  abarObs.observe(bar);
}
function bindQuit() {
  document.body.classList.remove('kp-on');
  watchAnswerBar();
  bindPlayerMenu();
  $('#quit').addEventListener('click', () => {
    if (session.results.length && !confirm('中断しますか？ここまでの結果は保存されています。ホームの「前回の続き」から再開できます。')) return;
    const back = searchBack(session.cfg);
    saveSession(); session = null;
    // 検索から始めた演習は検索へ戻る（条件・件数・スクロールは archimeda.search.v1 から）。それ以外はホーム
    if (back && location.hash !== back) location.hash = back; else route();
  });
}
function nextStep() { lastActivity = Date.now(); stopTimer(); session.i++; saveSession(); clearGraphs(); window.scrollTo(0, 0); renderStep(); }

function renderIntro(step) {
  const c = cardById[step.cid];
  view.innerHTML = `
    <div class="fade-in intro">
      ${topBar()}
      <div class="kicker">新しい解法 · ${esc(subjectById[unitById[c.unit].subject].name)} ${esc(unitById[c.unit].name)}</div>
      <h1>${rich(c.name)}</h1>
      <div class="panel" style="margin-top:14px">
        <div class="point">${rich(c.point)}</div>
        ${c.example ? `<div class="example"><span class="chip plain">例</span> ${rich(c.example)}</div>` : ''}
      </div>
      ${c.graph ? '<div id="ig"></div><div class="sliders" id="isl"></div>' : ''}
      <button class="btn primary block" id="go" style="margin-top:16px">この解法で問題を解く</button>
    </div>`;
  math(view);
  bindQuit();
  if (c.graph) mountGraph($('#ig'), c.graph, { sliders: $('#isl'), height: 240 });
  $('#go').addEventListener('click', nextStep);
}

const CONF = [{ id: 'low', label: '自信なし' }, { id: 'mid', label: 'たぶん' }, { id: 'high', label: '確実' }];
const FEEL = [
  { k: 1, label: '手が出ない' }, { k: 2, label: '苦戦' }, { k: 3, label: 'ふつう' }, { k: 4, label: 'ほぼ解けた' }, { k: 5, label: '余裕' },
];

// 答えの図（管理表の「答えの図」列）：図示せよ・軌跡・領域などの答えを，解説の中にグラフで描く
function answerFigureHTML(list) {
  return (Array.isArray(list) ? list : [list]).map(af => `<div class="afig"><div class="afig-title">${af.t ? `答えの図：${af.t}` : '答えの図'}</div>
    <div class="afig-host" data-af="${encodeURIComponent(JSON.stringify(af))}"></div>
    <div class="sliders afig-sl"></div>
    ${af.n ? `<p class="afig-note">${af.n}</p>` : ''}</div>`).join('') +
    '<p class="muted small afig-help">境界の実線は含む，破線は含まない。指でずらす・＋−で拡大縮小できます。</p>';
}
function mountAnswerFigures(root) {
  $$('.afig-host:not([data-on])', root).forEach((host) => {
    host.dataset.on = '1';
    let af; try { af = JSON.parse(decodeURIComponent(host.dataset.af)); } catch (e) { return; }
    const view = af.v ? { xmin: af.v[0], xmax: af.v[1], ymin: af.v[2], ymax: af.v[3], free: !!af.f } : undefined;
    try {
      const g = mountGraph(host, af.e, { view, three: af.m === '3d', mode: af.m === '3d' ? undefined : af.m === 'complex' ? 'complex' : 'xy' });
      const sl = host.parentElement.querySelector('.afig-sl');
      if (sl && g.paramNames && g.paramNames().length) renderSliders(sl, g);
    } catch (e) { /* 描けないときは mountGraph がメッセージを出す */ }
  });
}

// 用語の説明を解説の下に添える
const GLOSSARY = [
  ['断面二次極モーメント', 'ねじりに対する断面の抵抗を表す量 $I_p=\\int r^2\\,dA$。中実丸軸では $\\pi d^4/32$。'],
  ['断面二次モーメント', '曲げに対する断面の抵抗を表す量 $I=\\int y^2\\,dA$。長方形（幅 $b$・高さ $h$）では $bh^3/12$。高さの3乗で効く。'],
  ['断面係数', '$Z=I/y_{\\max}$。最大曲げ応力は $\\sigma_{\\max}=M/Z$。'],
  ['平面応力', '薄い板のように、板の面に垂直な応力を 0 とみなせる状態。'],
  ['ミーゼス応力', '多軸の応力状態を、同じせん断ひずみエネルギーをもつ1軸の引張応力に置きかえた値。延性材料の降伏の判定に使う。'],
  ['応力集中', '穴や切欠きなど形が急に変わる所で、局所的に応力が高くなること。'],
  ['細長比', '柱の長さを断面二次半径で割った値。大きいほど座屈しやすい。'],
  ['減衰比', '減衰係数を臨界減衰係数で割った値 $\\zeta=c/(2\\sqrt{mk})$。$\\zeta<1$ なら振動しながら減る。'],
  ['レイノルズ数', '慣性力と粘性力の比 $Re=\\rho UL/\\mu$。'],
  ['ヌセルト数', '対流熱伝達と、流体が静止していたときの熱伝導の比 $Nu=hL/\\lambda$（$\\lambda$ は流体の熱伝導率）。'],
  ['ビオ数', '固体の内部の熱抵抗と表面の熱抵抗の比 $Bi=hL/\\lambda$（$\\lambda$ は固体の熱伝導率）。小さいと内部の温度がほぼ一様。'],
  ['対数平均温度差', '熱交換器の両端の温度差 $\\Delta T_1,\\Delta T_2$ から作る平均 $\\dfrac{\\Delta T_1-\\Delta T_2}{\\ln(\\Delta T_1/\\Delta T_2)}$。'],
  ['瞬間中心', '平面運動する物体の、その瞬間に速度が 0 になる点。'],
  ['節点', '有限要素法で、要素どうしをつなぐ点。変位などの未知数を置く。'],
];
function glossaryHTML(text) {
  const found = GLOSSARY.filter(([w]) => text.includes(w)).slice(0, 4);
  if (!found.length) return '';
  return `<div class="glossary"><b>用語</b>${found.map(([w, d]) => `<p><strong>${w}</strong>：${d}</p>`).join('')}</div>`;
}

// ---------- かたつむり「ラセン」
let birdTimer = null;
function birdSay(msg, { sound = true, ms = 9000 } = {}) {
  let el = $('#bird');
  if (!el) return;
  const bub = $('#bird .bubble');
  bub.innerHTML = `<b>${BIRD_NAME}</b>${esc(msg).replace(/\n/g, '<br>')}`;
  el.classList.add('talk');
  if (sound && state.settings.sound !== false) play('bird');
  clearTimeout(birdTimer);
  birdTimer = setTimeout(() => el.classList.remove('talk'), ms);
}
function mountBird() {
  if ($('#bird') || state.settings.bird === false) return;
  const el = document.createElement('div');
  el.id = 'bird';
  el.innerHTML = `<div class="bubble" role="status"></div><button class="bird-btn" aria-label="${BIRD_NAME}に話しかける">${BIRD_SVG}</button>`;
  document.body.appendChild(el);
  $('.bird-btn', el).addEventListener('click', () => {
    if (el.classList.contains('talk')) { el.classList.remove('talk'); return; }
    birdSay(birdMessage('random'));
  });
  $('.bubble', el).addEventListener('click', () => el.classList.remove('talk'));
  // 吹き出しが出ているあいだは、ページの下の余白を吹き出しの高さだけ増やし、いちばん下の操作が吹き出しの下に隠れないようにする
  new MutationObserver(() => {
    const on = el.classList.contains('talk');
    document.body.classList.toggle('bird-talk', on);
    if (on) document.body.style.setProperty('--bird-h', Math.ceil($('.bubble', el).getBoundingClientRect().height + 16) + 'px');
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
}
let studyStart = null, breakNotified = 0, lastActivity = 0;
function birdCheckBreak() {
  if (!studyStart) return;
  const min = Math.floor((Date.now() - studyStart) / 60000);
  const step = min >= 50 ? 2 : min >= 25 ? 1 : 0;
  if (step > breakNotified) { breakNotified = step; birdSay(birdMessage('break', { min }), { ms: 12000 }); }
}

// 共通の問題ビュー（catalog.js が古いときは一覧の項目から作る：一部だけ更新された場合でも動くように）
function problemView(e) {
  if (M_CAT.getProblem) return M_CAT.getProblem(e.id);
  const f = fieldByKey[e.f] || {};
  return { id: e.id, kind: e.kind === 'bank' ? 'written' : 'interactive', subject: f.subject, fieldName: f.name,
    level: e.lv, levelName: LEVELS[e.lv], minutes: e.t || null, grading: e.in ? {} : null };
}
// 頻出度（難易度とは別。高・中・低。付いていない問題は中）
const VALUE_NAMES = { 1: '低', 2: '中', 3: '高' };
function valueChip(e) {
  const v = (e && e.v) || 2;
  return `<span class="chip val v${v}" title="頻出度：機械工学で繰り返し使われる考え方を扱う問題ほど高い">頻出度 ${VALUE_NAMES[v]}</span>`;
}
// この問題を出した理由（今日の演習・解法カード・類題）。理由のない演習（分野・検索など）では出さない
function whyHTML() {
  const st = session && session.steps[session.i];
  return st && st.why ? `<p class="why" title="出題の理由：${esc(st.why)}">${esc(st.why)}</p>` : '';
}
// ---------- ブックマーク：{ 問題ID: { on, t } }（外したときも on:false で残し、同期でよみがえらないようにする）
function isMarked(id) { const b = (state.bookmarks || {})[id]; return !!(b && b.on); }
function markedIds() {
  return Object.entries(state.bookmarks || {}).filter(([id, b]) => b && b.on && entryById.has(id)).sort((a, b) => b[1].t - a[1].t).map(([id]) => id);
}
function bmButton(id) {
  const on = isMarked(id);
  return `<button class="chip bm ${on ? 'on' : ''}" data-bm="${esc(id)}" aria-pressed="${on}" title="ブックマーク">${on ? '★' : '☆'}<span> ブックマーク</span></button>`;
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('[data-bm]');
  if (!b) return;
  const id = b.dataset.bm, on = !isMarked(id);
  state.bookmarks = { ...(state.bookmarks || {}), [id]: { on, t: Date.now() } };
  save(); play('tap');
  b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.firstChild.textContent = on ? '★' : '☆';
  $$(`[data-bmi="${CSS.escape(id)}"]`).forEach(x => { x.hidden = !on; });
  toast(on ? 'ブックマークしました' : 'ブックマークを外しました');
});

// ---------- 選択肢つきの確認（confirm の代わり。ボタンの文言で何が起きるかを書けるように）
// choose({ title, body, options: [{ key, label, cls }] }) → 押したボタンの key（閉じたら null）
function choose({ title, body, options }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'chooser';
    wrap.innerHTML = `<div class="chooser-box" role="dialog" aria-modal="true" aria-labelledby="ch-title">
        <h3 id="ch-title">${esc(title)}</h3>
        ${body ? `<p>${body}</p>` : ''}
        <div class="chooser-btns">${options.map(o => `<button class="btn block ${o.cls || ''}" data-k="${esc(o.key)}">${esc(o.label)}</button>`).join('')}
          <button class="btn ghost block" data-k="">キャンセル</button></div>
      </div>`;
    const done = (k) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(k || null); };
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) return done(null);
      const btn = e.target.closest('button[data-k]');
      if (btn) done(btn.dataset.k);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(wrap);
    wrap.querySelector('button')?.focus();
  });
}
const hasRecords = (st) => !!(st && ((st.log || []).length || Object.keys(st.pstat || {}).length));

// 解答の形式（設定）：input＝記述式（答えを入力して自動採点）・choice＝選択式・self＝自己採点（紙に解いて答え合わせ）
const ANSWER_MODES = [['input', '記述式'], ['choice', '選択式'], ['self', '自己採点']];
function answerMode() { return ['input', 'choice', 'self'].includes(state.settings.answer) ? state.settings.answer : 'input'; }
function gradingLabel(e, p) {
  const m = answerMode();
  if (m === 'self' || !p.grading) return '自己採点';
  if (m === 'choice' && e.ch) return '選択式';
  return '入力して採点';
}

function recordResult(pid, grade, extra) {
  // 初めて解いたとき：ブラウザに「この記録を勝手に消さないで」と頼む（対応していない環境では何もしない）
  if (!persistAsked) { persistAsked = true; try { navigator.storage?.persist?.(); } catch { /* なし */ } }
  const now = Date.now();
  // v0.70.14：改題した問題で旧版の復習状態しか無ければ、新しい問題として復習を始める（旧版の状態は続けない）。
  //   解いた回数 n は保存上は減らせない（同期サーバーが拒む）ので足していくが、画面では今の版の記録の数を出す（cur()）。
  //   解答の記録には問題の版 v を付ける（改題した問題では復習状態・解いた回数にも）
  const ent = entryById.get(pid);
  state.pstat[pid] = { ...review(currentStat(state.pstat[pid], ent), grade, now), ...statTag(ent) };
  state.problems[pid] = { last: now, n: ((state.problems[pid] || {}).n || 0) + 1, ...statTag(ent) };
  // 解法カードから始めた演習（解法を知らされて解いた）は k:'t' を付ける。解法の習得判定で区別する
  state.log.push({ p: pid, t: now, g: grade, ...extra, ...(session && session.cfg && session.cfg.tech ? { k: 't' } : {}), ...logTag(ent) });
  // v0.23：5000件での切り捨てをやめた（古い記録が消えていた）。保存できなくなったら save() が知らせる
  const today = dayKey(now);
  if (state.streak.last !== today) {
    const y = dayKey(now - 86400000);
    state.streak = { last: today, count: state.streak.last === y ? state.streak.count + 1 : 1 };
  }
  save();
  session.results.push({ pid, grade });
  saveSession();
  return state.log[state.log.length - 1];
}

function renderProblem(step) {
  const entry = entryById.get(step.pid);
  if (!entry) { nextStep(); return; }
  if (entry.kind === 'bank') return renderWritten(step, entry);
  const p = problemById[step.pid];
  const t0 = Date.now();
  const a = { hints: 0, conf: null, attempts: 0, choice: null, done: false, correct: false, firstCorrect: null, grade: null };
  const order = p.type === 'choice' ? shuffle(p.choices.map((_, i) => i)) : null;

  view.innerHTML = `
    <div class="fade-in">
      ${playerHead(entry, { clock: false })}
      ${whyHTML()}
      <div class="question">${rich(p.q)}</div>
      <div id="answer"></div>
      <div id="conf"></div>
      <div class="btn-row" id="actions"></div>
      <div class="hint-list" id="hints"></div>
      <div id="feedback"></div>
    </div>`;
  math($('.question'));
  bindQuit();

  const answerBox = $('#answer');
  let input = null, graph = null;

  if (p.type === 'choice') {
    answerBox.innerHTML = `<div class="choices">${order.map(i => `<button class="choice" data-i="${i}">${rich(p.choices[i])}</button>`).join('')}</div>`;
    math(answerBox);
    $$('.choice', answerBox).forEach(b => b.addEventListener('click', () => {
      if (a.done) return;
      a.choice = +b.dataset.i;
      $$('.choice', answerBox).forEach(x => x.classList.toggle('on', x === b));
      updateActions();
    }));
  } else if (p.type === 'sketch') {
    answerBox.innerHTML = `<div id="sg"></div><p class="muted" style="margin:6px 2px 0">1本指で描く・2本指で移動/拡大。描き直すときは「消す」。</p>`;
    graph = mountGraph($('#sg'), p.graph, { view: p.view, sketch: true, hidden: true, height: 300 });
  } else {
    answerBox.innerHTML = `
      <div class="answer-row">
        ${p.prefix ? `<span class="prefix">${esc(p.prefix)}</span>` : ''}
        <input class="answer-input" id="ans" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
          placeholder="${p.type === 'nums' ? '例: 1, -3' : p.type === 'num' ? '例: 14/3, e^2, pi/4' : '例: 3x^2 + 2x'}" aria-label="答え">
      </div>
      <div class="preview" id="pv"></div>
      <div class="keypad">${['^', '(', ')', '/', '√', 'π', 'e', 'sin', 'cos', 'log', ','].map(k => `<button type="button" data-k="${k}">${k}</button>`).join('')}</div>
      <div class="inline-err" id="ierr"></div>`;
    input = $('#ans');
    const pv = $('#pv');
    const preview = () => {
      $('#ierr').textContent = '';
      const v = input.value.trim();
      if (!v) { pv.textContent = ''; pv.className = 'preview'; updateActions(); return; }
      try {
        const parts = p.type === 'nums' ? v.split(/[,、，]/).filter(s => s.trim()) : [v];
        tex(pv, parts.map(s => s.includes('=') ? relationToTeX(s) : toTeX(parse(s))).join(',\\ '));
        pv.className = 'preview';
      } catch (e) { pv.textContent = e.message; pv.className = 'preview err'; }
      updateActions();
    };
    input.addEventListener('input', preview);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#judge')?.click(); });
    $$('.keypad button', answerBox).forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.k;
      const ins = ['sin', 'cos', 'log', '√'].includes(k) ? k + '(' : k;
      const s = input.selectionStart ?? input.value.length, e2 = input.selectionEnd ?? s;
      input.value = input.value.slice(0, s) + ins + input.value.slice(e2);
      input.focus();
      input.setSelectionRange(s + ins.length, s + ins.length);
      preview();
    }));
  }

  // 自信度（スケッチ以外）
  if (p.type !== 'sketch') {
    $('#conf').innerHTML = `<div class="label">答える前に：どのくらい自信がある？</div>
      <div class="segment conf">${CONF.map(c => `<button data-c="${c.id}">${ICON[c.id]}<span>${c.label}</span></button>`).join('')}</div>`;
    $$('#conf button').forEach(b => b.addEventListener('click', () => {
      if (a.done) return;
      a.conf = b.dataset.c;
      $$('#conf button').forEach(x => x.classList.toggle('on', x === b));
      updateActions();
    }));
  }

  function hasAnswer() {
    if (p.type === 'choice') return a.choice !== null;
    if (p.type === 'sketch') return true;
    return input && input.value.trim() !== '';
  }

  function updateActions() {
    const box = $('#actions');
    if (a.done) { box.innerHTML = ''; return; }
    const hintBtn = a.hints < p.hints.length ? `<button class="btn ghost" id="hint">ヒント ${a.hints}/${p.hints.length}</button>` : '';
    if (p.type === 'sketch') {
      box.innerHTML = `${hintBtn}<button class="btn" id="clear">消す</button><button class="btn primary" id="reveal">答え合わせ</button>`;
      $('#clear').addEventListener('click', () => graph.clearSketch());
      $('#reveal').addEventListener('click', revealSketch);
    } else {
      const ready = hasAnswer() && a.conf;
      box.innerHTML = `${hintBtn}<button class="btn primary" id="judge" ${ready ? '' : 'disabled'}>${a.attempts ? 'もう一度判定' : '判定'}</button>`;
      $('#judge').addEventListener('click', judge);
    }
    $('#hint')?.addEventListener('click', showHint);
  }

  function showHint() {
    if (a.hints >= p.hints.length) return;
    const h = document.createElement('div');
    h.className = 'hint fade-in';
    h.innerHTML = `<b>ヒント${a.hints + 1}</b>${rich(p.hints[a.hints])}`;
    $('#hints').appendChild(h);
    math(h);
    a.hints++;
    updateActions();
  }

  function judge() {
    let res;
    if (p.type === 'choice') res = { ok: a.choice === 0 };
    else if (p.type === 'nums') res = sameNumberSet(input.value, p.ans);
    else res = equivalent(input.value, p.ans, p.vars || {});
    if (res.error && !res.ok && p.type !== 'choice') {
      $('#ierr').textContent = res.error;
      if (/使えない|形が正しく|括弧|途中|空|必要/.test(res.error)) return; // 書式の誤りは試行に数えない
    }
    a.attempts++;
    if (a.firstCorrect === null) a.firstCorrect = res.ok;
    const fb = $('#feedback');
    if (res.ok) {
      a.correct = true;
      // 自信なしで正解したときは「ヒントあり」と同じ短い間隔（早めに復習）
      const grade = a.attempts > 1 || a.hints > 0 || a.conf === 'low' ? 2 : (a.conf === 'high' ? 4 : 3);
      finish(grade);
      play('correct');
      fb.innerHTML = `<div class="result ok fade-in"><span class="mark">${ICON.ok}</span><div>正解${a.hints ? `<small>ヒント${a.hints}つで到達</small>` : a.attempts > 1 ? '<small>2回目以降で正解</small>' : ''}</div></div>`;
      if (p.type === 'choice') markChoices();
      showSolution();
    } else {
      play('wrong');
      fb.innerHTML = `<div class="result ng fade-in"><span class="mark">${ICON.ng}</span><div>違うようです<small>どこで考え違いをしたか、もう一度確かめてみよう。</small></div></div>
        <div class="btn-row"><button class="btn" id="retry">もう一度考える</button><button class="btn" id="giveup">解答を見る</button></div>`;
      $('#retry').addEventListener('click', () => { fb.innerHTML = ''; if (input) { input.focus(); input.select(); } });
      $('#giveup').addEventListener('click', () => {
        finish(1);
        fb.innerHTML = `<div class="result ng"><span class="mark">${ICON.ng}</span><div>今回は解けず<small>近いうちにもう一度出題します。</small></div></div>`;
        if (p.type === 'choice') markChoices();
        showSolution(true);
      });
      if (p.type === 'choice') { a.choice = null; $$('.choice').forEach(x => x.classList.remove('on')); }
      updateActions();
    }
  }

  function markChoices() {
    $$('.choice').forEach(x => {
      const i = +x.dataset.i;
      if (i === 0) x.classList.add('right'); else if (x.classList.contains('on')) x.classList.add('wrong');
    });
  }

  function revealSketch() {
    graph.setRevealed(true);
    graph.setSketchMode(false);
    a.done = true;
    updateActions();
    const fb = $('#feedback');
    fb.innerHTML = `<div class="label">重ねて見比べよう。予想はどうだった？</div>
      <div class="segment" id="self">
        <button data-g="1">違っていた</button><button data-g="2">一部ずれていた</button><button data-g="3">ほぼ合っていた</button>
      </div>`;
    $$('#self button').forEach(b => b.addEventListener('click', () => {
      const g = Math.min(+b.dataset.g, a.hints ? 2 : 4);
      a.conf = null;
      finish(g, true);
      $$('#self button').forEach(x => { x.disabled = true; x.classList.toggle('on', x === b); });
      showSolution(false, true);
    }));
  }

  function finish(grade, sketch = false) {
    if (a.done && a.grade) return;
    a.done = true;
    a.grade = grade;
    const now = Date.now();
    for (const cid of p.cards) {
      const g = cid === p.cards[0] ? grade : (grade >= 3 ? 3 : null);
      if (g === null || (cid !== p.cards[0] && !state.cards[cid]?.reps)) continue;
      state.cards[cid] = review(state.cards[cid], g, now);
    }
    a.log = recordResult(p.id, grade, { h: a.hints, c: sketch ? null : a.conf, ok: sketch ? grade >= 3 : !!a.firstCorrect, min: Math.max(1, Math.round((now - t0) / 60000)) });
    updateActions();
    $$('#conf button').forEach(x => x.disabled = true);
    if (input) input.readOnly = true;
  }

  function showSolution(gaveUp = false, sketch = false) {
    const fb = $('#feedback');
    const box = document.createElement('div');
    box.className = 'fade-in';
    const names = p.cards.map(id => `<span class="chip plain">${rich(cardById[id].name)}</span>`).join('');
    const key = cardById[p.cards[0]];
    const canGraph = (p.graph || p.graph3) && !sketch;
    box.innerHTML = `
      <div class="solution">
        <div class="title">解答</div>
        <div>${rich(p.sol)}</div>
        <div class="methods">${names}</div>
        <div class="keypoint"><b>要点</b>${rich(key.point)}</div>
      </div>
      ${canGraph ? '<div class="btn-row"><button class="btn" id="showg">グラフで確かめる</button></div><div id="pg" style="margin-top:12px"></div><div class="sliders" id="psl"></div>' : ''}
      <div class="label">${gaveUp ? '次に同じ型を見たら、最初に何をする？' : 'この問題で最初に気づくべきことを1行で'}</div>
      <textarea class="explain" id="explain" placeholder="例：交点の x 座標を出して1/6公式"></textarea>
      <p class="muted" style="margin:6px 2px 0">自分の言葉で書くと、次に初見の問題で方針が立ちやすくなります（任意）。</p>
      <button class="btn primary block" id="next" style="margin-top:14px">${session.i + 1 < session.steps.length ? '次へ' : '結果を見る'}</button>`;
    fb.appendChild(box);
    math(box);
    $('#showg')?.addEventListener('click', (e) => {
      e.target.closest('.btn-row').remove();
      mountGraph($('#pg'), p.graph3 || p.graph, { view: p.view, sliders: $('#psl'), height: 300, three: !!p.graph3 });
    });
    $('#next').addEventListener('click', () => {
      const t = $('#explain').value.trim();
      if (t) {
        state.explains[p.id] = [...(state.explains[p.id] || []), { t: Date.now(), text: t, ...logTag(entryById.get(p.id)) }].slice(-5);
        if (a.log) a.log.note = t;
        save();
      }
      nextStep();
    });
  }

  updateActions();
  if (input) setTimeout(() => input.focus({ preventScroll: true }), 50);
}

// 問題管理表の問題：入力用の答えがあれば入力して自動採点、なければ紙に解いて自己採点
// 並びは左から 不正解 → 一部正解 → 完答（良い方が右）
const SELF = [
  { id: 'none', label: '不正解', icon: 'none' },
  { id: 'part', label: '一部正解', icon: 'part' },
  { id: 'full', label: '完答', icon: 'full' },
];
const CONF_ICON = { low: 'low', mid: 'mid', high: 'high' };
// キーパッド（計画 v3 §4.1）：6列×3段。よく使うものを上の段に。最後の枠は「または」。答えにギリシャ文字がある問題だけ4段目に足す
const KEYS = ['^', '(', ')', '/', '√', 'π', 'e', 'sin', 'cos', 'log', ',', '|', '<', '>', '≦', '≧', '±'];

function labelHTML(label) {
  if (!label) return '';
  // 添字（σ_1）と指数（m^2）を見やすく
  return esc(label).replace(/([A-Za-zα-ωΑ-Ω])_([A-Za-z0-9]+)/g, '$1<sub>$2</sub>').replace(/\^(-?\d+)/g, '<sup>$1</sup>');
}

// 改題した問題の注記（v0.70.14）：作り直す前の問題を解いた記録があるときだけ出す。記録は消していない
function archivedNote(e) {
  const ar = archivedOf(state, e);
  if (!ar) return '';
  const d = new Date(ar.since).toLocaleDateString('ja-JP');
  return `<p class="muted pen archived-note">この問題は ${esc(d)} に内容を作り直しました。作り直す前の問題（旧版）の解答の記録 ${ar.count}回は記録として残し、今の問題の正答率・復習・解法の習熟度には使っていません。</p>`;
}
function renderWritten(step, e) {
  const b = getBody(e.id);
  if (!b) { showBanner('<b>問題本文がありません</b>' + esc(e.id)); nextStep(); return; }
  let spec = null;
  try { spec = b.in ? parseSpec(b.in) : null; } catch (err) { spec = null; }
  const mode = answerMode();
  if (mode === 'self') spec = null;                       // 自己採点：入力用の答えがあっても使わない
  const useChoice = mode === 'choice' && !!spec && Array.isArray(b.ch) && b.ch.some(Boolean);
  const t0 = Date.now();
  currentFigure = b.fg ? { fg: b.fg, revealed: () => !!a.revealed } : null;
  const a = { conf: null, hint: false, revealed: false, sg: null, feel: null, log: null, min: null, attempts: 0, results: null, firstAllOk: null, disputes: [] };
  // 入力欄の状態：fields[k] = { f, part, mode: 'plain'|'cases', text, rows }
  const fields = [];
  if (spec) spec.parts.forEach((p, pi) => p.fields.forEach(f => fields.push({ f, part: p.n, pi, mode: 'plain', text: '', rows: [{ cond: '', val: '' }, { cond: '', val: '' }] })));
  // 選択式：選択肢のある欄はボタンで選ぶ（b.ch[k] の先頭が正解。並びは毎回混ぜる）。選択肢のない欄は入力のまま
  if (useChoice) fields.forEach((x, k) => {
    const opts = b.ch[k];
    if (opts && x.f.kind !== 'self') { x.mode = 'choice'; x.opts = opts; x.order = shuffle(opts.map((_, i) => i)); x.pick = null; }
  });
  const typedFields = fields.filter(x => x.f.kind !== 'self' && x.mode !== 'choice');
  const inputNote = mode === 'choice' && spec && !useChoice ? '<p class="muted pen">この問題には選択肢がないので、答えを入力します。</p>' : '';
  const autoFields = fields.filter(x => x.f.kind !== 'self');
  const selfParts = spec ? [...new Set(fields.filter(x => x.f.kind === 'self').map(x => x.part))] : [];
  let focused = null;

  view.innerHTML = `
    <div class="fade-in written">
      ${playerHead(e, { menu: b.fg ? figButton(b.fg) : '' })}
      ${whyHTML()}
      ${archivedNote(e)}
      <div class="question qhtml">${bigOps(b.q)}</div>
      ${spec ? inputNote + '<div id="inputs" class="inputs"></div>' : '<p class="muted pen">この問題は紙に解いてから、答え合わせで自己採点します。</p>'}
      <div class="hint-list" id="hints"></div>
      <div class="answer-bar" id="abar">
        <div id="conf"><div class="label">${spec ? '判定の前に' : '答え合わせの前に'}：どのくらい自信がある？</div>
          <div class="segment conf">${CONF.map(c => `<button data-c="${c.id}">${ICON[CONF_ICON[c.id]]}<span>${c.label}</span></button>`).join('')}</div></div>
        <div class="btn-row" id="actions"></div>
      </div>
      <div id="feedback"></div>
      <div class="pid muted">${esc(e.id)}</div>
    </div>`;
  math($('.question'));
  bindQuit();
  const clock = $('#clock');
  const tick = () => {
    const sec = Math.floor((Date.now() - t0) / 1000);
    clock.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    if (e.t && sec > e.t * 60) clock.classList.add('over');
    birdCheckBreak();
  };
  timer = setInterval(tick, 1000);

  // ---------- 入力欄
  function drawInputs() {
    if (!spec) return;
    const box = $('#inputs');
    const byPart = {};
    fields.forEach((x, k) => { (byPart[x.part] = byPart[x.part] || []).push(k); });
    box.innerHTML = Object.entries(byPart).map(([n, ks]) => `
      <div class="part">
        ${n ? `<div class="pn">(${esc(n)})</div>` : ''}
        <div class="pf">${ks.map(k => fieldHTML(k)).join('')}</div>
      </div>`).join('') + (typedFields.length ? `<div class="keypad sticky" id="kp" role="group" aria-label="記号の入力">${KEYS.map(k => `<button type="button" data-k="${esc(k)}">${esc(k)}</button>`).join('')}${extraKeys()}</div>` : '');
    math(box);
    bindInputs();
  }
  function extraKeys() {
    const letters = new Set();
    for (const x of typedFields) for (const ch of (x.f.src || '').match(/[α-ω]/g) || []) if (!KEYS.includes(ch)) letters.add(ch);   // π は KEYS にあるので重ねない
    return '<button type="button" data-k="または" class="wide">または</button>' + [...letters].map(k => `<button type="button" data-k="${k}" class="greek">${k}</button>`).join('');
  }
  function fieldHTML(k) {
    const x = fields[k], f = x.f;
    const res = a.results && a.results[k];
    const mark = res ? (res.ok === true ? `<span class="fmark ok">${ICON.ok}</span>` : res.ok === false ? `<span class="fmark ng">${ICON.ng}</span>` : '') : '';
    const lab = f.label ? `<span class="flabel">${labelHTML(f.label)}</span>` : '';
    if (f.kind === 'self') {
      return `<div class="field self">${lab}<span class="selfnote">${ICON.self} ${esc(f.sub === '証明' ? '証明' : f.sub === '図示' ? '図示' : '記述')}：紙に書いて、答え合わせで自己採点</span></div>`;
    }
    if (x.mode === 'choice') {
      const done = !!res || a.revealed;
      return `<div class="field pick ${res ? (res.ok ? 'is-ok' : 'is-ng') : ''}" data-k="${k}">
        ${lab || mark ? `<div class="frow">${lab}${mark}</div>` : ''}
        <div class="choices opts">${x.order.map(i => {
          const cls = done ? (i === 0 ? 'right' : i === x.pick ? 'wrong' : '') : (i === x.pick ? 'on' : '');
          return `<button class="choice ${cls}" data-k="${k}" data-i="${i}" ${done ? 'disabled' : ''}>$\\displaystyle ${esc(x.opts[i])}$</button>`;
        }).join('')}</div>
      </div>`;
    }
    const canCases = f.kind === 'cases';   // 場合分けの欄だけ
    const unit = fieldUnit(f);
    const locked = a.revealed || (res && res.ok === true);
    if (x.mode === 'cases') {
      return `<div class="field cases ${res ? (res.ok ? 'is-ok' : 'is-ng') : ''}" data-k="${k}">
        <div class="frow">${lab}<span class="muted">場合分け</span>${mark}${canCases && !locked ? `<button class="mini" data-act="plain" data-k="${k}">場合分けをやめる</button>` : ''}</div>
        ${x.rows.map((r, i) => `<div class="caserow">
          <input class="answer-input cond" data-k="${k}" data-row="${i}" data-part="cond" value="${esc(r.cond)}" placeholder="条件　例：a<0" ${locked ? 'readonly' : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
          <span class="arrow">→</span>
          <input class="answer-input val" data-k="${k}" data-row="${i}" data-part="val" value="${esc(r.val)}" placeholder="値" ${locked ? 'readonly' : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
          ${!locked && x.rows.length > 1 ? `<button class="mini del" data-act="delrow" data-k="${k}" data-row="${i}" aria-label="この場合を消す">×</button>` : ''}
        </div>`).join('')}
        ${!locked ? `<button class="mini add" data-act="addrow" data-k="${k}">＋ 場合を追加</button>` : ''}
        ${res && res.error ? `<div class="inline-err">${esc(res.error)}</div>` : ''}
      </div>`;
    }
    return `<div class="field ${res ? (res.ok ? 'is-ok' : 'is-ng') : ''}" data-k="${k}">
      <div class="answer-row">
        ${lab}
        <input class="answer-input" data-k="${k}" value="${esc(x.text)}" placeholder="${esc(fieldHint(f) || (f.kind === 'expr' ? '答えを入力' : ''))}" ${locked ? 'readonly' : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" inputmode="text">
        ${unit ? `<span class="unit">${esc(unit)}</span>` : ''}
        ${mark}
      </div>
      <div class="preview" data-pv="${k}"></div>
      ${canCases && !locked ? `<button class="mini" data-act="cases" data-k="${k}">${ICON.cases} 場合分けする</button>` : ''}
      ${res && res.error ? `<div class="inline-err">${esc(res.error)}</div>` : ''}
    </div>`;
  }
  function preview(k) {
    const x = fields[k], pv = $(`[data-pv="${k}"]`);
    if (!pv) return;
    const v = x.text.trim();
    if (!v || /^-?\d+(\.\d+)?$/.test(v)) { pv.textContent = ''; return; }
    try {
      const t = x.f.kind === 'range' ? condTeX(v) : x.f.kind === 'set' ? v.split(/[,，、]/).map(s => exprTeX(s.trim()) ?? s).join(',\\ ') : (exprTeX(v.replace(/^[^=<>]*=(?!=)/, '')) ?? null);
      if (t == null) throw new Error();
      tex(pv, t); pv.className = 'preview';
    } catch { pv.textContent = '…'; pv.className = 'preview err'; }
  }
  function bindInputs() {
    $$('#inputs .choice').forEach(btn => btn.addEventListener('click', () => {
      const x = fields[+btn.dataset.k];
      if (a.results || a.revealed) return;
      x.pick = +btn.dataset.i;
      $$(`#inputs .choice[data-k="${btn.dataset.k}"]`).forEach(o => o.classList.toggle('on', o === btn));
      play('tap');
      actions();
    }));
    $$('#inputs input').forEach(inp => {
      const k = +inp.dataset.k, x = fields[k];
      inp.addEventListener('focus', () => { focused = inp; keypadShow(inp); });
      inp.addEventListener('blur', () => keypadHideSoon());
      inp.addEventListener('input', () => {
        if (inp.dataset.row != null) x.rows[+inp.dataset.row][inp.dataset.part] = inp.value;
        else { x.text = inp.value; preview(k); }
        if (a.results && a.results[k]) { a.results[k] = null; }
        actions();
      });
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#judge')?.click(); } });
      if (inp.dataset.row == null) preview(k);
    });
    $$('#inputs [data-act]').forEach(btn => btn.addEventListener('click', () => {
      const k = +btn.dataset.k, x = fields[k];
      if (btn.dataset.act === 'cases') { x.mode = 'cases'; if (x.text) x.rows[0].val = x.text; }
      if (btn.dataset.act === 'plain') x.mode = 'plain';
      if (btn.dataset.act === 'addrow') x.rows.push({ cond: '', val: '' });
      if (btn.dataset.act === 'delrow') x.rows.splice(+btn.dataset.row, 1);
      if (a.results) a.results[k] = null;
      drawInputs(); actions();
      const target = $(`#inputs [data-k="${k}"] input:not([readonly])`); target && target.focus();
    }));
    // キーを押してもフォーカスを入力欄に残す（キーパッドが閉じないように）
    $$('#kp button').forEach(btn => { btn.addEventListener('mousedown', (ev) => ev.preventDefault()); btn.addEventListener('pointerdown', (ev) => ev.preventDefault()); });
    $$('#kp button').forEach(btn => btn.addEventListener('click', () => {
      const inp = focused && document.body.contains(focused) ? focused : $('#inputs input:not([readonly])');
      if (!inp || inp.readOnly) return;
      const key = btn.dataset.k;
      const ins = { 'sin': 'sin(', 'cos': 'cos(', 'log': 'log(', '√': 'sqrt(', '≦': '<=', '≧': '>=', 'または': ' または ' }[key] ?? key;
      const st = inp.selectionStart ?? inp.value.length, en = inp.selectionEnd ?? st;
      inp.value = inp.value.slice(0, st) + ins + inp.value.slice(en);
      inp.focus(); inp.setSelectionRange(st + ins.length, st + ins.length);
      inp.dispatchEvent(new Event('input'));
    }));
  }

  $$('#conf button').forEach(btn => btn.addEventListener('click', () => {
    if (a.revealed || a.attempts) return;
    a.conf = btn.dataset.c;
    $$('#conf button').forEach(x => x.classList.toggle('on', x === btn));
    play('tap');
    actions();
  }));

  function filled() {
    return autoFields.every(x => x.mode === 'choice' ? x.pick !== null : x.mode === 'cases' ? x.rows.some(r => r.cond.trim() && r.val.trim()) : x.text.trim());
  }
  function actions() {
    const box = $('#actions');
    $('#abar')?.classList.toggle('is-done', !!a.revealed);
    if (a.revealed) { box.innerHTML = ''; return; }
    const hintBtn = b.k && !a.hint ? `<button class="btn ghost" id="hint">${ICON.hint} ヒント：考え方</button>` : '';
    if (!spec) {
      box.innerHTML = `${hintBtn}<button class="btn primary" id="reveal" ${a.conf ? '' : 'disabled'}>答え合わせ</button>`;
      $('#reveal').addEventListener('click', () => reveal());
    } else {
      const ready = a.conf && filled();
      box.innerHTML = `${hintBtn}<button class="btn primary" id="judge" ${ready ? '' : 'disabled'}>${a.attempts ? 'もう一度判定' : '判定'}</button>
        ${a.attempts ? '<button class="btn" id="giveup">答えを見る</button>' : ''}`;
      $('#judge').addEventListener('click', judge);
      $('#giveup')?.addEventListener('click', () => reveal());
    }
    $('#hint')?.addEventListener('click', () => {
      a.hint = true;
      const h = document.createElement('div');
      h.className = 'hint fade-in';
      h.innerHTML = `<b>考え方</b>${b.k}`;
      $('#hints').appendChild(h);
      math(h);
      actions();
    });
  }

  function checkOne(x) {
    if (x.f.kind === 'self') return { ok: null };
    if (x.mode === 'choice') return { ok: x.pick === 0, choice: true };
    return checkField(x.f, x.mode === 'cases' ? { mode: 'cases', rows: x.rows } : { mode: 'plain', text: x.text });
  }
  function judge() {
    const res = fields.map(checkOne);
    // 書き方の誤りだけなら、試行に数えずに知らせる
    if (res.some(r => r.syntax)) {
      a.results = res.map(r => r.syntax ? r : null);
      drawInputs(); actions(); play('wrong');
      return;
    }
    a.attempts++;
    a.results = res;
    const auto = res.filter(r => r.ok !== null);
    const allOk = auto.every(r => r.ok);
    if (a.firstAllOk === null) a.firstAllOk = allOk;
    drawInputs();
    if (allOk) { play('correct'); reveal(); return; }
    play('wrong');
    if (useChoice) { reveal(); return; }                    // 選択式はやり直しなし（当てずっぽうで正解にならないように）
    const fb = $('#feedback');
    const nOk = auto.filter(r => r.ok).length;
    fb.innerHTML = `<div class="result ng fade-in"><span class="mark">${ICON.ng}</span><div>${nOk ? `${auto.length}つのうち${nOk}つ正解` : '違うようです'}<small>×の欄を見直して、もう一度判定できます。</small></div></div>`;
    actions();
  }

  function reveal() {
    a.revealed = true;
    $$('[data-fig-sheet].locked').forEach(x => { x.classList.remove('locked'); x.title = '問題の図を開く'; });
    a.min = Math.max(1, Math.round((Date.now() - t0) / 60000));
    stopTimer();
    $$('#conf button').forEach(x => x.disabled = true);
    if (spec) {
      // 判定していない欄は、いま判定する（答えを見る前の最終状態）
      a.results = fields.map((x, k) => (a.results && a.results[k]) || checkOne(x));
      drawInputs();
    }
    actions();
    const fb = $('#feedback');
    const autoRes = spec ? a.results.filter(r => r.ok !== null) : [];
    const autoAll = autoRes.length && autoRes.every(r => r.ok);
    const answerKey = spec ? specAnswerHTML() : `<div class="ans qhtml">${b.a}</div>`;
    const needSelf = !spec || selfParts.length > 0;   // 自己採点がある＝先に解答・解説を見せてから聞く
    // 階層：答え → 解法のカギ → 解説 → 振り返り（自己採点・想起・この問題の解法・類題）→ 下に固定の「次へ」
    fb.innerHTML = `
      ${spec && autoRes.length ? `<div id="autores">${autoBanner()}</div>` : ''}
      <section class="c-callout c-callout--answer ans-callout fade-in" aria-label="答え">
        <span class="ans-tag">答</span><div class="aa">${answerKey}</div>
        ${spec ? `<details class="orig"><summary>数式での答えの表記</summary><div class="qhtml">${b.a}</div></details>` : ''}
      </section>
      ${spec && autoRes.some(r => !r.ok && !r.choice) ? '<p class="muted dispute-note">自分の答えも正しいはずなのに×のときは、欄の横の「判定がおかしい？」を押してください。記録に残り、テスト記録のCSVにも出ます。</p>' : ''}
      ${solutionHTML()}
      <section class="review fade-in" id="review" aria-labelledby="review-h">
        <h2 class="review-h" id="review-h">振り返り</h2>
        ${needSelf ? `<div class="label">${spec ? `解答と見比べて、自己採点の小問（${selfParts.map(n => n ? `(${n})` : '').join('')}）はどうだった？` : '解答と見比べて、自分の答案はどうだった？'}</div>
          <div class="segment self" id="self">${SELF.map(x => `<button data-g="${x.id}">${ICON[x.icon]}<span>${x.label}</span></button>`).join('')}</div>` : ''}
        <div id="after"></div>
        ${techChipsHTML(e.id)}
        <div id="after2"></div>
      </section>`;
    math(fb);
    mountAnswerFigures(fb);
    addDisputeButtons();
    $$('#self button').forEach(btn => btn.addEventListener('click', () => grade(btn.dataset.g)));
    if (spec && !selfParts.length) grade(null);
  }

  function solutionHTML() {
    return `${b.k ? `<section class="c-callout c-callout--key key-callout fade-in" aria-label="解法のカギ"><span class="c-callout__label">解法のカギ</span><div class="qhtml">${b.k}</div></section>` : ''}
      <div class="solution fade-in" id="solbox">
        <div class="title">解説</div>
        <div class="qhtml sol">${solutionSections(formatSolution(b.s)) || '（解説なし）'}</div>
        ${b.af ? answerFigureHTML(b.af) : ''}
        ${labLinkHTML(b)}
        ${e.th || e.tg ? `<div class="methods">${e.th ? `<span class="chip plain">${e.th}</span>` : ''}${(e.tg || []).map(t => `<span class="chip plain">${esc(t)}</span>`).join('')}</div>` : ''}
        ${glossaryHTML(b.q + b.s + b.k)}
      </div>`;
  }

  function specAnswerHTML() {
    return `<div class="anskey">${spec.parts.map(p => `<div class="akrow">${p.n ? `<span class="pn">(${esc(p.n)})</span>` : ''}<span>${p.fields.map(f => {
      if (f.kind === 'self') return `<span class="muted">${esc(f.sub)}${f.text ? '：' + esc(f.text) : '（解説を参照）'}</span>`;
      const lab = f.label ? `${labelHTML(f.label)} ${f.tol ? '' : '＝ '}` : '';
      return `<span class="akf">${lab}$\\displaystyle ${esc(fieldTeX(f))}$</span>`;
    }).join('')}</span></div>`).join('')}</div>`;
  }

  function addDisputeButtons() {
    if (!spec || !a.results) return;
    fields.forEach((x, k) => {
      const r = a.results[k];
      if (!r || r.ok !== false || x.mode === 'choice') return;
      const el = $(`#inputs .field[data-k="${k}"]`);
      if (!el || el.querySelector('.dispute')) return;
      const btn = document.createElement('button');
      btn.className = 'mini dispute';
      btn.textContent = '判定がおかしい？';
      btn.addEventListener('click', () => {
        a.results[k] = { ok: true, disputed: true };
        a.disputes.push(`(${x.part || '-'})${x.f.label ? ' ' + x.f.label : ''}：${x.mode === 'cases' ? x.rows.map(r2 => `${r2.cond}→${r2.val}`).join(' | ') : x.text}`);
        btn.replaceWith(Object.assign(document.createElement('span'), { className: 'muted small', textContent: '正解として記録しました' }));
        if (a.log) { a.log.disp = a.disputes.slice(); save(); }
        el.classList.remove('is-ng'); el.classList.add('is-ok');
        const m = el.querySelector('.fmark'); if (m) { m.className = 'fmark ok'; m.innerHTML = ICON.ok; }
        if (a.sg) regrade();
      });
      el.appendChild(btn);
    });
  }

  function autoScore() {
    const auto = (a.results || []).filter(r => r && r.ok !== null);
    return { n: auto.length, ok: auto.filter(r => r.ok).length };
  }
  function combine(selfSg) {
    const { n, ok } = autoScore();
    if (!spec) return selfSg;
    const autoSg = !n ? null : ok === n ? 'full' : ok === 0 ? 'none' : 'part';
    if (!selfSg) return autoSg;
    if (!autoSg) return selfSg;
    if (autoSg === selfSg) return autoSg;
    return (autoSg === 'none' && selfSg === 'none') ? 'none' : 'part';
  }
  let selfChoice = null;
  function autoBanner() {
    const autoRes = (a.results || []).filter(r => r && r.ok !== null);
    const autoAll = autoRes.every(r => r.ok);
    return `<div class="result ${autoAll ? 'ok' : 'ng'} fade-in"><span class="mark">${autoAll ? ICON.ok : ICON.ng}</span><div>${autoAll ? (a.attempts > 1 ? '正解（2回目以降）' : '正解') : `${useChoice ? '答え' : '入力した答え'}：${autoRes.filter(r => r.ok).length} / ${autoRes.length} 正解`}${a.hint ? '<small>ヒントあり</small>' : ''}</div></div>`;
  }
  // 「判定がおかしい？」で採点が変わったとき：記録と表示を直す（復習の予定は、この回の前の状態から計算し直す）
  function regrade() {
    const sg = combine(selfChoice);
    const ar = $('#autores'); if (ar) ar.innerHTML = autoBanner();
    if (sg === a.sg) return;
    a.sg = sg;
    const v = $('.verdict');
    if (v) { v.className = `verdict v-${sg}`; v.innerHTML = `${ICON[sg]}<b>${SELF.find(x => x.id === sg).label}</b>`; }
    if (a.log) {
      a.log.sg = sg; a.log.ok = sg === 'full';
      a.log.g = gradeOf(sg);
      state.pstat[e.id] = { ...review(a.prevStat, a.log.g, a.log.t), ...statTag(e) };
      const r = [...session.results].reverse().find(x => x.pid === e.id);
      if (r) r.grade = a.log.g;
      save();
    }
  }
  function gradeOf(sg) {
    // 選択式で正解したときは、思い出して書けたときより定着が弱いとみて「確実」でも 3 まで。
    // 自信なしで正解したときは「ヒントあり」と同じ 2（早めに復習）
    return sg === 'full' ? (a.hint || a.attempts > 1 || a.conf === 'low' ? 2 : a.conf === 'high' && !useChoice ? 4 : 3) : sg === 'part' ? 2 : 1;
  }

  function grade(selfSg) {
    if (a.sg) return;
    selfChoice = selfSg;
    const sg = combine(selfSg);
    a.sg = sg;
    a.prevStat = currentStat(state.pstat[e.id], e);
    $$('#self button').forEach(x => { x.disabled = true; x.classList.toggle('on', x.dataset.g === selfSg); });
    play(sg === 'full' ? 'full' : sg === 'part' ? 'part' : 'wrong');
    a.log = recordResult(e.id, gradeOf(sg), { h: a.hint ? 1 : 0, c: a.conf, ok: sg === 'full', sg, min: a.min, in: spec ? 1 : 0, md: useChoice ? 'choice' : spec ? 'input' : 'self', disp: a.disputes.length ? a.disputes.slice() : undefined });
    const after = $('#after');
    after.innerHTML = `
      <div class="verdict v-${sg} fade-in">${ICON[sg]}<b>${SELF.find(x => x.id === sg).label}</b></div>
      ${confNoteHTML(sg, a.conf, '')}
      ${recallHTML(e.id)}`;
    $('#after2').innerHTML = `
      ${similarTo(cur(), e.id, session.steps.map(st => st.pid), TECH && TECH.byProblem) ? `<button class="btn block" id="similar">類題を1問追加</button>` : ''}
      <div class="label">手応え（任意）</div>
      <div class="feel" id="feel">${FEEL.map(f => `<button data-k="${f.k}"><b>${f.k}</b><span>${f.label}</span></button>`).join('')}</div>
      <div class="label">${sg === 'full' ? 'この問題で最初に気づくべきことを1行で（任意）' : 'どこで詰まった？（任意）'}</div>
      <textarea class="explain" id="explain" placeholder="${sg === 'full' ? '例：交点の x 座標を出して1/6公式' : '例：(2) の場合分けで a=1 を落とした'}"></textarea>`;
    // 「次へ」は下に固定（演習の列の最後に置いて sticky。読み進めても画面の下に残る）
    $('.written').insertAdjacentHTML('beforeend', `<div class="answer-bar next-bar" id="nbar"><button class="btn primary block" id="next">${session.i + 1 < session.steps.length ? '次へ' : '結果を見る'}</button></div>`);
    watchAnswerBar();
    math(after);
    $('#similar')?.addEventListener('click', (ev) => addSimilar(e.id, ev.currentTarget));
    bindRecall(e.id, sg);
    $$('#feel button').forEach(btn => btn.addEventListener('click', () => {
      a.feel = +btn.dataset.k;
      $$('#feel button').forEach(x => x.classList.toggle('on', x === btn));
    }));
    $('#next').addEventListener('click', () => {
      const t = $('#explain').value.trim();
      if (a.log) { if (t) a.log.note = t; if (a.feel) a.log.feel = a.feel; if (a.disputes.length) a.log.disp = a.disputes.slice(); }
      if (t) state.explains[e.id] = [...(state.explains[e.id] || []), { t: Date.now(), text: t, ...logTag(e) }].slice(-5);   // メモにも問題の版 v（v0.70.14）
      save();
      nextStep();
    });
  }

  drawInputs();
  actions();
}

// 自信度と結果のずれへの一言：正解だが自信なし → 早めに復習／確実なのに解けず → 思い込みの確認
function confNoteHTML(sg, conf, key) {
  if (sg === 'full' && conf === 'low') return `<p class="conf-note fade-in">自信がないまま正解しました。定着しきっていないので、早めに復習に出します。</p>`;
  if (sg !== 'full' && conf === 'high') return `<div class="conf-note warn fade-in"><b>「確実」だったのに解けませんでした。</b>思い込みや見落としがなかったか、「解法のカギ」と照らし合わせてください。復習でも優先して出します。${key ? `<div class="keypoint">${key}</div>` : ''}</div>`;
  return '';
}
// 解法の想起（任意の1タップ）：主な解法がある問題で、解法を知らされていない演習のときだけ聞く。
// 答えは直前の記録に r（1=すぐ浮かんだ 2=考えるうちに気づいた 3=浮かばなかった・別の方法で解いた）として残し、解法の習熟の判定に使う
// 画面では左から「浮かばなかった → 考えるうちに気づいた → すぐ浮かんだ」の順に並べる（記録の値 r は変えない）
const RECALL = [[3, '浮かばなかった・別の方法'], [2, '考えるうちに気づいた'], [1, 'すぐ浮かんだ']];
function recallMain(pid) {
  if (!TECH || (session && session.cfg && session.cfg.tech)) return null;
  const m = (TECH.byProblem.get(pid) || []).find(x => x.main);
  return m ? TECH.byId.get(m.id) : null;
}
function recallHTML(pid) {
  const t = recallMain(pid);
  if (!t) return '';
  return `<div class="recall" id="recall"><p class="small" style="margin:0 0 6px">この問題の主な解法「<a href="#tech=${esc(t.id)}">${techText(t.name)}</a>」は、問題を見て浮かびましたか？<span class="muted">（任意）</span></p>
    <div class="seg3">${RECALL.map(([v, l]) => `<button class="btn small" data-r="${v}">${l}</button>`).join('')}</div><p class="small recall-msg" id="recallmsg"></p></div>`;
}
function bindRecall(pid, sg) {
  const t = recallMain(pid);
  if (!t) return;
  $$('#recall [data-r]').forEach(b => b.addEventListener('click', () => {
    const v = +b.dataset.r;
    const l = [...cur().log].reverse().find(x => x.p === pid);
    if (!l) return;
    l.r = v; l.rk = t.id; save();   // v0.70.14：どの解法について答えたか（結びつきが後で変わっても取り違えない）
    $$('#recall [data-r]').forEach(x => x.classList.toggle('on', x === b));
    const full = sg === 'full';
    const tn = techText(t.name);
    $('#recallmsg').innerHTML = full
      ? (v === 3 ? `記録しました。解法が浮かばずに解けた回は、解法の習熟では「知らされずに完答」に数えません。<a href="#tech=${esc(t.id)}">「${tn}」の着眼点</a>を読んでおくと、次は浮かびやすくなります。` : '記録しました。')
      : (v === 3 ? `記録しました。まず<a href="#tech=${esc(t.id)}">「${tn}」の要点と着眼点</a>を確認してから、類題で使ってみてください。` : '記録しました。解法は浮かんでいたので、解説と自分の答案のどこで分かれたか（計算・場合分け・条件の確認）を見直してください。');
    math($('#recallmsg'));
  }));
}

// 類題を今の問題の次に差し込む
async function addSimilar(pid, btn) {
  const sim = similarTo(cur(), pid, session.steps.map(st => st.pid), TECH && TECH.byProblem);
  if (!sim) { btn.disabled = true; btn.textContent = '類題が見つかりません'; return; }
  btn.disabled = true; btn.textContent = '読み込んでいます…';
  try { await ensureBodies([sim.id]); } catch (err) { btn.disabled = false; btn.textContent = '類題を1問追加'; toast('類題を読み込めませんでした'); return; }
  const shared = TECH ? (TECH.byProblem.get(sim.id) || []).filter(x => (TECH.byProblem.get(pid) || []).some(y => y.id === x.id)).map(x => x.id) : [];
  session.steps.splice(session.i + 1, 0, { kind: 'problem', pid: sim.id, why: shared.length ? `類題（解法「${plainName(shared[0])}」が共通）` : '類題（同じ分野・共通のタグ）' });
  saveSession();
  btn.textContent = `類題を追加しました（${LEVELS[sim.lv]}）`;
  const nx = $('#next'); if (nx) nx.textContent = '次へ（類題）';
}

// 検索から始めた演習（cfg.from = 'search'）の戻り先。前の版で保存した中断データ（from 無し）は null
function searchBack(cfg) { return cfg && cfg.from === 'search' ? '#search=' + encodeURIComponent(typeof cfg.q === 'string' ? cfg.q : '') : null; }
function renderSummary() {
  const r = session.results;
  const back = searchBack(session.cfg);
  const solo = r.filter(x => x.grade >= 3).length;
  const withHint = r.filter(x => x.grade === 2).length;
  const missed = r.filter(x => x.grade === 1).length;
  const next = nextReviewTime(cur());
  const today = dayKey();
  const doneN = state.log.filter(l => dayKey(l.t) === today).length, goal = state.practice.size;
  const first = state.log.length === r.length;
  // 完答できなかった問題の主な解法（重複なし・最大2つ）：次に読むべき解法カード
  const missTech = TECH ? [...new Set(r.filter(x => x.grade < 3).map(x => ((TECH.byProblem.get(x.pid) || []).find(y => y.main) || {}).id).filter(Boolean))].slice(0, 2) : [];
  view.innerHTML = `
    <div class="fade-in">
      <div class="kicker">おつかれさま</div>
      <h1>${r.length}問 解きました</h1>
      <div class="stat-row">
        <div class="stat"><b>${solo}</b><span>自力で完答</span></div>
        <div class="stat"><b>${withHint}</b><span>一部・ヒントあり</span></div>
        <div class="stat"><b>${missed}</b><span>解けず</span></div>
      </div>
      <div class="panel">
        <p style="margin:0">解けなかった問題は近いうちに、解けた問題は間をあけて復習に出します。${next ? `次の復習は <strong>${relTime(next)}</strong>。` : ''}</p>
        <p class="muted" style="margin:8px 0 0">難しく感じた日の方が、あとで解ける力は伸びています。</p>
      </div>
      ${first ? `<div class="panel"><p style="margin:0"><b>記録の使われ方</b></p><p class="small" style="margin:6px 0 0;line-height:1.8">いま解いた結果から、問題ごとに次に解き直す時期を決め、問題に結びつく解法（考え方の型）ごとに「学習中」などの状態を記録しました。明日からの「今日の演習」は、解き直しの時期が来た問題と、まだ学んでいない解法の問題を組み合わせて出します。様子は<a href="#map">定着度</a>で見られます。</p></div>` : ''}
      ${missTech.length ? `<h2>次に読むとよい解法</h2><p class="muted small" style="margin:-4px 0 6px">完答できなかった問題の主な解法です。要点と着眼点を確認してから類題に進むと、同じところでつまずきにくくなります。</p><div class="tech-list">${missTech.map(id => `<a class="tech-row" href="#tech=${esc(id)}"><span class="nm">${techText(techName(id))}</span><span class="muted small">›</span></a>`).join('')}</div>` : ''}
      <p class="sub" style="margin:14px 2px 0">今日 ${doneN} / ${goal}問${doneN >= goal ? '　今日の目標を達成しました。' : `　あと ${goal - doneN}問で今日の目標です。`}</p>
      <div class="btn-row">
        ${back ? '<button class="btn primary" id="sback">検索に戻る</button>' : ''}
        <button class="btn${doneN < goal && !back ? ' primary' : ''}" id="more">${session.cfg && session.cfg.today ? (doneN < goal ? '続けて今日の演習' : 'もう一度今日の演習') : '同じ条件でもう一度'}</button>
        <button class="btn${doneN >= goal && !back ? ' primary' : ''}" id="home">ホームへ</button>
      </div>
    </div>`;
  math(view);
  play('finish');
  setTimeout(() => birdSay(birdMessage('summary', { solo, missed, n: r.length }), { sound: false }), 600);
  $('#home').addEventListener('click', () => { session = null; route(); });
  $('#sback')?.addEventListener('click', () => { session = null; location.hash = back; });
  $('#more').addEventListener('click', () => {
    const cfg = session.cfg || { size: 8 };
    if (cfg.collection) { openCollection(cfg.collection); return; }
    if (cfg.ids) { openIds(cfg.ids, cfg.from === 'search' ? { from: 'search', q: cfg.q } : null); return; }
    const steps = cfg.today ? todayPlan({ levels: cfg.levels, size: cfg.size }, weakestField()).steps : cfg.review ? pickReview(cur(), cfg) : pickPractice(cur(), cfg);
    if (!steps.length) { toast('今は出題できる問題がありません'); return; }
    startSession(steps, cfg);
  });
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- グラフ ----------
const DEFAULT_EXPRS = ['y=1/sqrt((1-x^2)^2+(2c x)^2)', 'c=0.15', 'x=1'];
const PRESETS = [
  { name: '共振曲線', exprs: ['y=1/sqrt((1-x^2)^2+(2c x)^2)', 'c=0.15', 'x=1'] },
  { name: '減衰振動', exprs: ['y=e^(-c x)cos(sqrt(1-c^2)x)', 'y=e^(-c x)', 'c=0.15'] },
  { name: '等分布荷重のはりのたわみ', exprs: ['y=-(x^4-2x^3+x)*3.2', '0<=x<=1, y=0'] },
  { name: 'モールの応力円', exprs: ['(x-(a+b)/2)^2+y^2=((a-b)/2)^2+t^2', 'a=4', 'b=1', 't=1.5'] },
  { name: '管内の速度分布', exprs: ['x=1-y^2', 'x=1.22(1-|y|)^(1/7)'] },
  { name: 'フィンの温度', exprs: ['y=(e^(m(1-x))+e^(-m(1-x)))/(e^m+e^(-m))', 'm=2'] },
  { name: 'インボリュート曲線', exprs: ['(cos(t)+t sin(t), sin(t)-t cos(t)) t:0..2', 'x^2+y^2=1'] },
];

const PRESETS3 = [
  { name: '鞍点', exprs: ['z=x^2-y^2'] },
  { name: '球と平面', exprs: ['x^2+y^2+z^2=4', 'x+y+z=k', 'k=1'] },
  { name: '楕円面', exprs: ['x^2/4+y^2+z^2/2=1'] },
  { name: 'らせん', exprs: ['(cos(t), sin(t), t/4) t:-10..10'] },
  { name: '円柱と平面', exprs: ['(cos(u), sin(u), v) u:0..2pi v:-3..3', 'z=y+a', 'a=0'] },
  { name: '回転体', exprs: ['(v, sin(v)cos(u), sin(v)sin(u)) u:0..2pi v:0..pi'] },
  { name: '曲面と接平面', exprs: ['z=x^2+y^2', 'z=2a(x-a)+a^2', 'a=1'] },
  // 空間ベクトル（p が動く点の位置ベクトル。plane.js の vector3 が読む）
  { name: 'ベクトル：直線と平面', exprs: ['A=(1,0,2)', 'a=(1,2,2)', 'p=A+ta', 'n=(2,-1,1)', 'n·(p-A)=0'] },
  { name: 'ベクトル：三角形', exprs: ['A=(2,0,0)', 'B=(0,2,0)', 'C=(0,0,2)', 'p=A+s(B-A)+t(C-A), s>=0, t>=0, s+t<=1', 'p=A+t(B-A), 0<=t<=1'] },
  { name: 'ベクトル：球', exprs: ['A=(1,1,0)', '|p-A|=r', 'r=2', 'B=(0,0,3)', '(p-B)·(p-A)=0'] },
  { name: 'ベクトル：外積', exprs: ['a=(2,0,1)', 'b=(0,2,1)', 'a×b', 'p=sa+tb, 0<=s<=1, 0<=t<=1', '|a×b|'] },
];

// 複素数平面・ベクトルの例（plane.js が解析する）
const PRESETS_C = [
  { name: '円・アポロニウス', exprs: ['|z-1|=2', '|z+1|=2|z-1|', 'α=1+i', '|z-α|=k', 'k=1'] },
  { name: '垂直二等分線', exprs: ['α=2+i', 'β=-1+2i', '|z-α|=|z-β|'] },
  { name: '偏角', exprs: ['arg(z)=π/4', 'arg((z-1)/(z+1))=π/2'] },
  { name: '1の3乗根', exprs: ['z^3=1', '|z|=1'] },
  { name: '領域', exprs: ['1<=|z|<=2, Re(z)>=0'] },
  { name: '回転', exprs: ['α=2+i', 'β=α(cos(θ)+i sin(θ))', 'θ=1', '|z|=|α|'] },
  { name: '曲線 z(t)', exprs: ['z=e^(it)+e^(3it)/3 t:0..2π'] },
];
const PRESETS_V = [
  { name: '直線と線分', exprs: ['A=(1,3)', 'B=(4,1)', 'p=A+t(B-A)', 'p=A+t(B-A), 0<=t<=1'] },
  { name: '円', exprs: ['A=(1,1)', 'B=(4,3)', '|p-A|=2', '(p-A)·(p-B)=0'] },
  { name: '三角形の内部', exprs: ['a=(3,1)', 'b=(1,2)', 'p=sa+tb, s>=0, t>=0, s+t<=1'] },
  { name: '平行四辺形', exprs: ['a=(3,0)', 'b=(1,2)', 'p=sa+tb, 0<=s<=1, 0<=t<=1', 'a+b'] },
  { name: '法線ベクトル', exprs: ['n=(1,2)', 'A=(2,1)', 'n·(p-A)=0', 'n·A'] },
  { name: '内分点', exprs: ['A=(0,3)', 'B=(5,0)', 'P=(2A+3B)/5', 'p=A+t(B-A), 0<=t<=1'] },
];
// グラフのモードは3つ：平面（ベクトルを含む）・空間（ベクトルを含む）・複素数平面。旧版の「ベクトル」は平面に入った
const GMODES = [['2d', '平面'], ['3d', '空間'], ['complex', '複素数平面']];
const gmodeOf = (m) => (m === 'vector' ? '2d' : GKEYS[m] ? m : '2d');
const GKEYS = { '2d': 'graphExprs', complex: 'graphCExprs', vector: 'graphVExprs', '3d': 'graph3Exprs' };
const GSYNTAX = {
  '2d': `<code>y=x^2-2x</code> 関数　<code>x^2+y^2=4</code> 陰関数　<code>y&gt;=x^2</code> 領域<br>
        <code>x^2&lt;=y&lt;=x+2</code> 連立不等式　<code>(cos t, sin t)</code> 媒介変数　<code>r=1+cos θ</code> 極座標<br>
        <code>(1,2)</code> 点　<code>a=2</code> などの文字はスライダーになります。<code>(t, t^2) t:-1..2</code> で t の範囲。<br>
        関数：sin cos tan log（自然対数）exp sqrt abs、定数 pi e。グラフをタップすると座標を表示。<br>
        <b>ベクトル</b>（p が動く点の位置ベクトル）：小文字 <code>a=(2,1)</code> は矢印、大文字 <code>A=(1,3)</code> は点。<br>
        <code>p=A+t(B-A)</code> 直線　<code>…, 0&lt;=t&lt;=1</code> 線分　<code>|p-A|=2</code> 円　<code>(p-A)·(p-B)=0</code> AB が直径の円<br>
        <code>p=sa+tb, s&gt;=0, t&gt;=0, s+t&lt;=1</code> 領域　<code>n·(p-A)=0</code> 法線ベクトルと直線　<code>a·b</code> 内積の値`,
  complex: `z が動く点（z = x + yi）。<code>|z-1|=2</code> 円　<code>arg(z)=π/4</code> 半直線　<code>|z-α|=|z-β|</code> 垂直二等分線<br>
        <code>1&lt;=|z|&lt;=2, Re(z)&gt;=0</code> 領域（カンマで「かつ」）　<code>|z|=1, Im(z)&gt;=0</code> 条件つきの曲線<br>
        <code>z^3=1</code> 方程式の解を点で　<code>α=1+2i</code> 点（以後 α として使える）　<code>z=e^(it) t:0..π</code> 曲線<br>
        関数：Re Im conj（共役）arg abs（|z|）sqrt exp log sin cos。<code>k=1</code> などの文字はスライダー。`,
  vector: `p が動く点の位置ベクトル（p = (x, y)）。小文字 <code>a=(2,1)</code> は矢印、大文字 <code>A=(1,3)</code> は点。<br>
        <code>p=A+t(B-A)</code> 直線　<code>p=A+t(B-A), 0&lt;=t&lt;=1</code> 線分　<code>|p-A|=2</code> 円　<code>(p-A)·(p-B)=0</code> AB が直径の円<br>
        <code>p=sa+tb, s&gt;=0, t&gt;=0, s+t&lt;=1</code> 領域（s, t は1次まで）　<code>n·(p-A)=0</code> 法線ベクトルと直線　<code>a·b</code> 内積の値<br>
        内積は <code>·</code> か <code>*</code>（ベクトルどうしの積は内積）。<code>|a|</code> は大きさ。<code>k=1</code> などの文字はスライダー。`,
  '3d': `<code>z=x^2-y^2</code> 曲面　<code>x+2y+3z=6</code> 平面　<code>x^2+y^2+z^2=4</code> 球（z について2次までの式）<br>
        <code>(cos t, sin t, t/4) t:0..12</code> 空間曲線　<code>(cos u, sin u, v) u:0..2pi v:-2..2</code> 媒介変数曲面<br>
        <code>(1,2,3)</code> 点　<code>a=2</code> などの文字はスライダー。1本指で回転、2本指・＋−で表示範囲を変更。<br>
        <b>空間ベクトル</b>（p が動く点の位置ベクトル）：小文字 <code>a=(1,2,2)</code> は矢印、大文字 <code>A=(1,0,2)</code> は点。<br>
        <code>p=A+ta</code> 直線　<code>p=A+t(B-A), 0&lt;=t&lt;=1</code> 線分　<code>p=A+sa+tb</code> 平面　<code>…, s&gt;=0, t&gt;=0, s+t&lt;=1</code> 三角形<br>
        <code>|p-A|=2</code> 球　<code>n·(p-A)=0</code> 平面　<code>a×b</code> 外積（矢印）　<code>a·b</code>・<code>|a×b|</code> 値`,
};

// グラフの作業場（式の一覧・スライダー・例・書き方）。グラフ画面と、問題を解きながら開くシートで共用
// 戻り値の destroy() で、グラフを片付ける（シートを閉じるとき）
// figure：問題の図（{ m: モード, e: [式], s: 'auto'|'manual' }）を渡すと、その式で開く（保存はしない。モードの切り替えもなし）
// グラフの式の保存：入力のたびに学習記録の全体を書かないよう、0.5秒まとめる。
// 画面を移る・閉じる・隠れるときは、待たずにすぐ書く（打った式を失わない）
let graphSaveTimer = null;
function saveGraphSoon() { clearTimeout(graphSaveTimer); graphSaveTimer = setTimeout(flushGraphSave, 500); }
function flushGraphSave() { if (graphSaveTimer) { clearTimeout(graphSaveTimer); graphSaveTimer = null; save(); } }
window.addEventListener('pagehide', flushGraphSave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushGraphSave(); });

function graphWorkspace(root, { compact = false, figure = null } = {}) {
  migrateVectorGraphs();
  const mode = gmodeOf(figure ? figure.m : state.graphMode);
  const is3 = mode === '3d';
  const key = figure ? null : GKEYS[mode];
  const presets = { '2d': [...PRESETS, ...PRESETS_V.map(p => ({ ...p, name: `ベクトル：${p.name}` }))], complex: PRESETS_C, '3d': PRESETS3 }[mode];
  const defaults = is3 ? PRESETS3[1].exprs : mode === 'complex' ? PRESETS_C[0].exprs.slice(0, 2) : DEFAULT_EXPRS;
  const exprs = figure ? figure.e.map(src => ({ src })) : state[key] && state[key].length ? state[key] : defaults.map(src => ({ src }));
  const modeName = (GMODES.find(([m]) => m === mode) || [, ''])[1];
  root.innerHTML = `
      ${figure ? `<p class="muted fig-note">${figure.s === 'manual' ? '' : '問題文から自動で取り出した式です。'}${modeName}のグラフ。文字はスライダーで動かせます。式を足したり直したりしても、ここでの変更は保存されません。</p>`
        : gmodeSwitch(mode)}
      <div class="gp"></div>
      <div class="expr-list"></div>
      <div class="btn-row" style="margin-top:10px">
        <button class="btn gadd">＋ 式を追加</button>
        ${mode === '2d' ? '<button class="btn gsk">予想を描く</button>' : ''}
        ${figure ? '<button class="btn gcopy">グラフに写す</button>' : ''}
      </div>
      <div class="sliders gsl"></div>
      ${compact ? '<details class="gmore"><summary>例と書き方</summary>' : ''}
      <h2>例</h2>
      <div class="presets gpre">${presets.map((p, i) => `<button data-i="${i}">${esc(p.name)}</button>`).join('')}</div>
      <h2>書き方</h2>
      <div class="panel syntax">${GSYNTAX[mode]}</div>
      ${compact ? '</details>' : ''}`;
  let g;
  const destroy = () => { clearTimeout(errTimer); flushGraphSave(); if (g) { g.destroy(); activeGraphs = activeGraphs.filter(x => x !== g); g = null; } };
  $$('.gmode button[data-m]', root).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.m === mode) return;
    state.graphMode = b.dataset.m; save(); destroy();
    api.inner = graphWorkspace(root, { compact });
  }));
  g = mountGraph($('.gp', root), [], { three: is3, mode: is3 ? undefined : (mode === '2d' ? 'xy' : mode) });
  let list = exprs.map(e => ({ src: e.src, hidden: !!e.hidden }));
  const el = $('.expr-list', root);
  // 誤りの文は、打ち終わるまで（0.6秒）待ってから出す（打っている途中の式で毎回誤りを出さない）。直ったときはすぐ消す
  let errTimer = null;
  const showErrors = (items, now) => {
    clearTimeout(errTimer);
    const put = () => $$('.expr', el).forEach((row, i) => {
      const err = row.nextElementSibling;
      if (!err || !err.classList.contains('expr-err')) return;
      const note = !items[i]?.error && g && g.noteOf ? g.noteOf(items[i]) : '';
      const msg = items[i]?.error || note;
      if (!now && items[i]?.error && err.textContent !== msg) return;   // 新しい誤りは待ってから
      err.textContent = msg;
      err.classList.toggle('note', !!note);
    });
    put();
    if (!now && items.some(it => it && it.error)) errTimer = setTimeout(() => { if (g) showErrors(items, true); }, 600);
  };
  const apply = (opts = {}) => {
    const items = g.setExpressions(list.map((e, i) => ({ src: e.src, hidden: e.hidden, color: COLORS[i % COLORS.length] })));
    if (key) { state[key] = list; saveGraphSoon(); }   // 保存は 0.5秒まとめる（1文字ごとに学習記録の全体を書かない）
    showErrors(items, !opts.typing);
    renderSliders($('.gsl', root), g, apply);
  };
  const renderList = () => {
    el.innerHTML = list.map((e, i) => `
      <div class="expr" data-i="${i}">
        <button class="dot ${e.hidden ? 'off' : ''}" aria-pressed="${!e.hidden}" aria-label="式 ${i + 1} を表示"><span class="dot-i" style="border-color:${COLORS[i % COLORS.length]};background:${COLORS[i % COLORS.length]}"></span></button>
        <input value="${esc(e.src)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="式 ${i + 1}">
        <button class="del" aria-label="削除">×</button>
      </div><div class="expr-err"></div>`).join('');
    $$('.expr', el).forEach(row => {
      const i = +row.dataset.i;
      $('input', row).addEventListener('input', (ev) => { list[i].src = ev.target.value; apply({ typing: true }); });
      $('.dot', row).addEventListener('click', (ev) => { list[i].hidden = !list[i].hidden; ev.currentTarget.classList.toggle('off', list[i].hidden); ev.currentTarget.setAttribute('aria-pressed', String(!list[i].hidden)); apply(); });
      $('.del', row).addEventListener('click', () => { list.splice(i, 1); renderList(); apply(); });
    });
  };
  renderList(); apply();
  $('.gadd', root).addEventListener('click', () => {
    list.push({ src: '' }); renderList(); apply();
    $$('.expr input', el).at(-1).focus();
  });
  $('.gsk', root)?.addEventListener('click', (ev) => {
    const on = !g.sketchMode;
    g.setSketchMode(on);
    ev.target.textContent = on ? '描き終わる' : '予想を描く';
    ev.target.classList.toggle('primary', on);
    if (on) { g.clearSketch(); g.setRevealed(false); toast('指で概形を描いて、終わったらボタンを押す'); }
    else g.setRevealed(true);
  });
  $('.gcopy', root)?.addEventListener('click', () => {
    const k = GKEYS[mode];
    state[k] = list.map(e => ({ src: e.src, hidden: !!e.hidden })); state.graphMode = mode; save();
    toast(`グラフ（${modeName}）に写しました。下の「グラフ」から続きを描けます`);
  });
  $('.gpre', root).addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    list = presets[+b.dataset.i].exprs.map(src => ({ src }));
    g.params = {};
    renderList(); apply(); g.resetView();
  });
  const api = { get graph() { return api.inner ? api.inner.graph : g; }, destroy() { if (api.inner) api.inner.destroy(); else destroy(); }, inner: null };
  return api;
}

// 旧版（v0.12〜0.13）の「ベクトル」モードの式は、平面の式の後ろに移す（1回だけ）
function migrateVectorGraphs() {
  if (state.graphMode === 'vector') state.graphMode = '2d';
  const v = state.graphVExprs;
  if (Array.isArray(v) && v.length) {
    const base = state.graphExprs && state.graphExprs.length ? state.graphExprs : DEFAULT_EXPRS.map(src => ({ src }));
    const have = new Set(base.map(e => e.src));
    state.graphExprs = [...base, ...v.filter(e => e.src && !have.has(e.src))];
    state.graphVExprs = null;
    save();
  }
}

function renderGraphPage() {
  view.innerHTML = '<a class="back-link" href="#lab">‹ 実験室</a><div class="graph-page fade-in" id="gwrap"></div>';
  graphWorkspace($('#gwrap'));
}
// グラフの種類の切り替え
function gmodeSwitch(mode) {
  return `<div class="segment mode-switch gmode">
        ${GMODES.map(([m, label]) => `<button data-m="${m}" class="${m === mode ? 'on' : ''}">${label}</button>`).join('')}
      </div>`;
}

// ---------- 実験室（js/lab/。開いたときに読み込む）
//   #lab：一覧　#lab=<実験室ID>：開く　#lab=<実験室ID>&<条件>=<値>…：条件つきで開く（問題の解説・共有リンク）
let labReq = 0;
function renderLabPage(arg) {
  const req = ++labReq, hash = location.hash;
  if (!arg) {
    view.innerHTML = `<div class="fade-in lab-home">
      <h1>実験室</h1>
      <p class="sub">モデルを組み立て、条件を変えて、動き・力・応力・温度・流れを数値計算で確かめます。</p>
      <div class="lab-grid">${LABS.map(l => `<a class="lab-card" href="#lab=${l.id}"><span class="lab-ico" aria-hidden="true">${l.icon}</span><b>${esc(l.name)}</b><span>${esc(l.desc)}</span></a>`).join('')}
        <a class="lab-card" href="#graph"><span class="lab-ico" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M4 27h24M6 4v25M8 21c5-15 8-15 11-6s6 8 9-7"/></svg></span><b>グラフ電卓</b><span>式を書いて描く。平面・空間・複素数平面</span></a></div>
      <p class="muted small lab-caution">学習用の簡単なモデルです。結果を実際の機械の安全の判断や、法規・規格への適合の確認に使わないでください。</p>
    </div>`;
    return;
  }
  const id = arg.split('&')[0];
  const raw = hash.slice(hash.indexOf('=') + 1);
  const params = new URLSearchParams(raw.includes('&') ? raw.slice(raw.indexOf('&') + 1) : '');
  const lab = LABS.find(l => l.id === id);
  if (!lab) { toast('その実験室は見つかりません'); location.hash = '#lab'; return; }
  view.innerHTML = `<div class="lab-page"><a class="back-link" href="#lab">‹ 実験室</a><h1>${esc(lab.name)}</h1><div id="labhost"><p class="muted">読み込んでいます…</p></div><section id="labprobs" class="lab-probs" hidden></section></div>`;
  lab.load().then((M) => {
    if (req !== labReq || location.hash !== hash) return;   // 読み込みのあいだに別の画面へ移った
    if (M.FILE_VERSION !== VERSION) showBanner(`<b>古いファイルが混ざっています（v${VERSION}）</b>js/lab/ が更新されていません。ページを再読み込みしてください。`);
    const host = $('#labhost');
    if (!host) return;
    activeGraphs.push(M.mount(host, { params, toast, math, esc, id, onView: (v, first) => renderLabProblems(id, v, first), share: (frag) => copyLink(shareURL(`lab=${id}${frag ? '&' + frag : ''}`)) }));
  }).catch((e) => {
    console.error(e);
    if (req !== labReq || location.hash !== hash) return;
    const host = $('#labhost');
    if (host) host.innerHTML = '<p class="inline-err" role="alert">実験室を読み込めませんでした。通信を確かめて、ページを再読み込みしてください。</p>';
  });
}
// 実験室の、開いている画面を解説で使う問題の一覧（問題の一覧の lb 項目）
function renderLabProblems(id, v, first) {
  const box = $('#labprobs');
  if (!box) return;
  const list = listOrder(ENTRIES.filter(e => e.lb === `${id}/${v}` || (first && e.lb === id)));
  box.hidden = !list.length;
  box.innerHTML = list.length ? `<h2>この実験に関係する問題</h2>
    <p class="muted small">先に自分で解いてから、解説のリンクで同じ条件の実験を開くと、答えと計算の結果を比べられます。</p>
    <div class="results">${list.map(e => resRow(e)).join('')}</div>` : '';
  math(box);
  $$('.res-row', box).forEach(b => b.addEventListener('click', () => {
    if (savedSession() && !confirm('途中の演習があります。この問題を開くと、途中の演習の続きは消えます（解いた記録は残ります）。開きますか？')) return;
    openIds([b.dataset.pid]);
  }));
}
// 問題の解説から、同じ条件の実験室を開く（問題の lab 項目）。解いている途中の演習はそのまま残り、「今日」から続きに戻れる
function labLinkHTML(b) {
  const l = b.lab && LABS.find(x => x.id === b.lab.m);
  if (!l) return '';
  const q = new URLSearchParams(b.lab.p || {}).toString();
  return `<div class="lab-link"><a class="btn" href="#lab=${esc(l.id)}${q ? '&' + esc(q) : ''}"><span class="lab-ico" aria-hidden="true">${l.icon}</span>この条件で実験する</a><span class="muted small">${esc(b.lab.t || `${l.name}で、答えと計算の結果を比べられます。`)}</span></div>`;
}

// ---------- 問題を解きながらグラフを開く（下から出るシート。問題の画面はそのまま残る）
let graphSheet = null;
let currentFigure = null;   // 表示中の問題の図（renderWritten が入れる）
function openGraphSheet(figure = null) {
  if (graphSheet) return;
  const wrap = document.createElement('div');
  wrap.className = 'gsheet';
  const title = figure ? '問題の図' : 'グラフ';
  wrap.innerHTML = `<div class="gsheet-box" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="gsheet-head"><b>${title}</b><span class="muted">問題はそのまま残っています</span><button class="icon-btn gsheet-close" aria-label="閉じる">✕</button></div>
      <div class="gsheet-body graph-page"></div>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('sheet-open');
  const ws = graphWorkspace($('.gsheet-body', wrap), { compact: true, figure });
  const close = () => {
    if (!graphSheet) return;
    ws.destroy(); wrap.remove(); graphSheet = null;
    document.body.classList.remove('sheet-open');
    window.removeEventListener('hashchange', close);
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  graphSheet = { close };
  $('.gsheet-close', wrap).addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  window.addEventListener('hashchange', close);
  document.addEventListener('keydown', onKey);
}
document.addEventListener('click', (ev) => {
  if (!ev.target.closest) return;
  if (ev.target.closest('[data-graph-sheet]')) openGraphSheet();
  if (ev.target.closest('[data-fig-sheet]')) {
    const cf = currentFigure;
    if (!cf) return;
    // 図そのものが答えになる問題（図示せよ・概形をかけ）は、答え合わせのあとで
    if (cf.fg.a && !cf.revealed()) { toast('図そのものが答えになる問題なので、答え合わせのあとで見られます'); return; }
    openGraphSheet(cf.fg);
  }
});
const figButton = (fg) => `<button class="chip gbtn fig ${fg.a ? 'locked' : ''}" data-fig-sheet title="${fg.a ? '答え合わせのあとで開けます' : '問題の図を開く'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M4 20V4M7 15l4-6 4 4 4-8"/><circle cx="11" cy="9" r="1.4"/><circle cx="15" cy="13" r="1.4"/></svg><span class="lbl"> 問題の図</span></button>`;
const graphButton = () => `<button class="chip gbtn" data-graph-sheet title="グラフを開く（問題はそのまま）"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18M4 4v16M6 16c3-9 6-9 8-3s4 6 6-6"/></svg><span> グラフ</span></button>`;

// ---------- 定着度 ----------
function fieldStats(keys) {
  const set = new Set(keys);
  const list = ENTRIES.filter(e => set.has(e.f));
  const logs = cur().log.filter(l => { const e = entryById.get(l.p); return e && set.has(e.f); });
  // 各問題の最新の結果。完答は定着度の4つの数と同じ数え方（sg 優先、無ければ g。records.js の resultOf）
  const latest = [...latestByProblem(logs).values()];
  return {
    total: list.length,
    solved: list.filter(e => cur().problems[e.id]).length,
    full: latest.filter(l => resultOf(l) === 'full').length,
    tried: latest.length,
    due: dueEntries(cur(), { fields: keys }).length,
  };
}

// 得意度：各問題の最新の結果（完答 1・一部やヒント 0.5・解けず 0）を難易度で重みづけした平均。
// 少ない回数で極端にならないよう 0.5 に2問分寄せる。5問未満は「データ不足」、10問未満は「暫定」。
function strength(keys) {
  const set = new Set(keys);
  const last = new Map();
  for (const l of cur().log) { const e = entryById.get(l.p); if (e && set.has(e.f)) last.set(l.p, { l, e }); }
  let sw = 0, ss = 0;
  for (const { l, e } of last.values()) {
    const w = 1 + 0.25 * e.lv;
    const sc = l.g >= 3 ? 1 : l.g === 2 ? 0.5 : 0;
    sw += w; ss += w * sc;
  }
  const n = last.size;
  return { n, score: n >= MIN_JUDGE ? (ss + 1) / (sw + 2) : null };
}
const MIN_JUDGE = 5;
// いちばん苦手な分野（得意度 0.5 未満で、5問以上の結果があるもの）
function weakestField() {
  let w = null;
  for (const f of FIELDS) {
    const st = strength([f.key]);
    if (st.score != null && st.score < 0.5 && (!w || st.score < w.score)) w = { f, ...st };
  }
  return w;
}
const SUBJ_SHORT = { '機械力学': '機力', '材料力学': '材力', '熱工学': '熱', '流体工学': '流体', '設計': '設計', '制御・材料': '制材' };
// 得意度 → タイルの色（苦手＝赤系、得意＝緑系、データ不足＝無地）
function strengthStyle(sc) {
  if (sc == null) return '';
  const t = Math.round(Math.min(1, Math.abs(sc - 0.5) * 2) * 55 + 8);
  return `background:color-mix(in srgb, var(${sc >= 0.5 ? '--good' : '--bad'}) ${t}%, var(--card));`;
}
// 科目のレーダー図（SVG）：外側ほど得意。データ不足の科目は中心に点線
function radarSVG(items) {
  const N = items.length, R = 104, cx = 150, cy = 136;
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const ring = (f) => items.map((_, i) => pt(i, R * f).map(v => v.toFixed(1)).join(',')).join(' ');
  const val = items.map((it, i) => pt(i, R * (it.score ?? 0)).map(v => v.toFixed(1)).join(',')).join(' ');
  const has = items.some(it => it.score != null);
  return `<svg class="radar" viewBox="0 0 300 278" role="img" aria-label="科目ごとの得意度">
    ${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" class="rg${f === 0.5 ? ' mid' : ''}"/>`).join('')}
    ${items.map((_, i) => { const [x, y] = pt(i, R); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="rg"/>`; }).join('')}
    ${has ? `<polygon points="${val}" class="rv"/>` : ''}
    ${items.map((it, i) => it.score == null ? '' : (() => { const [x, y] = pt(i, R * it.score); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" class="rp"/>`; })()).join('')}
    ${items.map((it, i) => { const [x, y] = pt(i, R + 20); return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" class="rl${it.score == null ? ' none' : ''}">${esc(it.label)}<tspan class="rs" x="${x.toFixed(1)}" dy="13">${it.score == null ? '—' : Math.round(it.score * 100)}</tspan></text>`; }).join('')}
    <text x="${cx + 4}" y="${cy - R * 0.5 + 3}" class="rt">50</text>
  </svg>`;
}
function strengthHTML(withHead = true) {
  const subs = subjectsWithFields();
  const fs = FIELDS.map(f => ({ f, ...strength([f.key]) }));
  const judged = fs.filter(x => x.score != null).sort((a, b) => b.score - a.score);
  const good = judged.filter(x => x.score >= 0.6).slice(0, 3);
  const weak = judged.filter(x => x.score < 0.5).slice(-3).reverse();
  const radar = radarSVG(subs.map(s => ({ label: s.name, ...strength(s.fields.map(f => f.key)) })));
  const name = (x) => `${esc(SUBJ_SHORT[x.f.subject] || x.f.subject)}・${esc(x.f.name)}`;
  return `
    ${withHead ? '<h2>得意・苦手</h2>' : '<h3>得意・苦手</h3>'}
    <div class="panel strength">
      ${judged.length ? '' : `<p class="muted" style="margin:0 0 8px">1つの分野で${MIN_JUDGE}問以上解くと、その分野の得意・苦手が出ます（10問までは暫定）。</p>`}
      ${radar}
      <div class="sw-cols">
        <div><b class="sw-good">得意</b>${good.length ? good.map(x => `<span>${name(x)} <em>${Math.round(x.score * 100)}</em>${x.n < 10 ? '<small>暫定</small>' : ''}</span>`).join('') : '<span class="muted">まだありません</span>'}</div>
        <div><b class="sw-weak">苦手</b>${weak.length ? weak.map(x => `<span>${name(x)} <em>${Math.round(x.score * 100)}</em>${x.n < 10 ? '<small>暫定</small>' : ''}</span>`).join('') : '<span class="muted">まだありません</span>'}</div>
      </div>
      <div class="tiles">${subs.map(s => `<div class="tile-row"><span class="tile-sub">${esc(SUBJ_SHORT[s.name] || s.name)}</span><div class="tile-grid">${s.fields.map(f => {
        const x = fs.find(y => y.f.key === f.key);
        return `<button class="tile" data-f="${esc(f.key)}" style="${strengthStyle(x.score)}"><span>${esc(f.name)}</span><b>${x.score == null ? (x.n ? `${x.n}問` : '—') : Math.round(x.score * 100) + (x.n < 10 ? '?' : '')}</b></button>`;
      }).join('')}</div></div>`).join('')}</div>
      <p class="muted legend"><i class="lg-weak"></i>苦手<i class="lg-mid"></i>ふつう<i class="lg-good"></i>得意　数字は得意度（0〜100）。最後に解いた結果を難しい問題ほど重く数えます。「?」は10問未満の暫定値。タップでその分野を演習。</p>
      ${trendHTML()}
    </div>`;
}
// 最近の伸び：直近14日とそれ以前の完答率。どちらも10回以上あるときだけ比べる
function trendHTML(now = Date.now()) {
  const cut = now - 14 * 86400000;
  const rate = (ls) => ls.filter(l => l.g >= 3).length / ls.length;
  const recent = cur().log.filter(l => l.t >= cut), before = cur().log.filter(l => l.t < cut);
  if (recent.length < 10 || before.length < 10) return `<p class="muted trend">最近の伸びは、直近2週間とそれ以前にそれぞれ10回以上の解答がたまると表示します。</p>`;
  const a = rate(recent), b = rate(before), d = Math.round((a - b) * 100);
  return `<p class="trend">完答率：直近2週間 <b>${Math.round(a * 100)}%</b>（${recent.length}回）／それ以前 ${Math.round(b * 100)}%（${before.length}回）${Math.abs(d) < 5 ? '　ほぼ同じ' : d > 0 ? `　<span class="up">+${d}</span>` : `　<span class="down">${d}</span>`}<br><span class="muted small">解く問題の難易度が変わると完答率も変わります。目安として見てください。</span></p>`;
}

function renderMap() {
  if (!TECH) loadTechniques().then(t => { TECH = t; if (location.hash.startsWith('#map')) renderMap(); }).catch(() => {});
  const total = state.log.length;   // 履歴は旧版の記録も含めて出す（今の版の評価は下で cur() から）
  const head = `<div class="kicker">${FIELDS.length}分野・${countLabel()}</div><h1>定着度</h1>`;
  // 記録が0：4つの数・履歴などは出さず、まず今日の演習へ（計画 v3 §6.1）
  if (!total) {
    view.innerHTML = `<div class="fade-in map-page">${head}
      <div class="panel rec-empty"><p style="margin:0 0 12px">まだ解答の記録がありません。今日の演習を解くと、ここに問題ごとの完答・一部・解けずの数と、日ごとの履歴が出ます。</p>
        <a class="c-btn c-btn--primary c-btn--block" href="#today">まず今日の演習を</a></div></div>`;
    return;
  }
  NEXT_ACTS = nextActions();
  const few = total < 10;   // 10回未満：4つの数と履歴だけ（得意・苦手・解法の習熟・分野ごとは、記録がたまってから）
  view.innerHTML = `<div class="fade-in map-page">${head}
    ${nextActionsHTML()}
    ${countsHTML()}
    ${few ? '' : fieldsHTML()}
    ${few ? '' : techStrengthHTML()}
    ${few ? '' : judgeFoldHTML()}
    <h2 id="hist-h">日ごとの履歴</h2>
    <div id="hist" class="hist"></div>
  </div>`;
  drawHistory(dayHistory(state.log), 14);
  $$('[data-fgo]').forEach(b => b.addEventListener('click', () => practiceField(b.dataset.fgo)));
  $$('.strength .tile').forEach(b => b.addEventListener('click', () => practiceField(b.dataset.f)));
}
function practiceField(f) {
  const rev = pickReview(cur(), { fields: [f], size: state.practice.size });
  if (rev.length) { startSession(rev, { review: true, fields: [f], size: state.practice.size }); return; }
  const cfg = { fields: [f], levels: state.practice.levels.slice(), size: state.practice.size };
  const st = pickPractice(cur(), cfg);
  if (st.length) startSession(st, cfg); else toast('この条件の問題はありません');
}
const nf = (x) => x.toLocaleString('ja-JP');
const pctOf = (a, b) => (b ? Math.round(a / b * 100) + '%' : '—');
// 4つの数（§6.1-2・§6.7.2）：出題できる全問題について、問題ごとの最後の結果
function countsHTML() {
  const c = fourCounts(cur().log, ENTRIES.map(e => e.id), cur().problems);
  const box = (k, label) => `<div class="c4-i c4-${k}"><b>${nf(c[k])}</b><span>${label}</span></div>`;
  return `<section class="rec-counts" aria-labelledby="c4-h">
    <h2 id="c4-h">問題ごとの最後の結果</h2>
    <div class="c4">${box('full', '完答')}${box('part', '一部')}${box('none', '解けず')}${box('fresh', '未着手')}</div>
    ${c.other ? `<p class="rec-note">解いた記録はあるのに結果の記録が無い問題 ${nf(c.other)}問は、どれにも数えていません。</p>` : ''}
    <p class="rec-note">出題できる ${countLabel()}を、問題ごとに最後に解いたときの判定（自動判定と自己採点を合わせた結果）で分けています。ヒントを使った完答・自信なしの完答も「完答」に数えます。解法の習熟と検索の「要復習」は、ヒントも自信なしもない完答だけを完答として扱うので、数が違うことがあります。</p>
  </section>`;
}
// 分野ごと（§6.1-3）：完答率の棒と「解いた / 全体」。開くと難易度別
function fieldsHTML() {
  const last = latestByProblem(cur().log);
  const lvRow = (list, name) => {
    const tried = list.filter(e => last.has(e.id)), full = tried.filter(e => resultOf(last.get(e.id)) === 'full').length;
    return `<tr><th>${name}</th><td>${nf(list.filter(e => cur().problems[e.id]).length)} / ${nf(list.length)}</td><td>${pctOf(full, tried.length)}</td></tr>`;
  };
  return `<h2>分野ごと</h2>
    <p class="rec-note" style="margin-top:-4px">「解いた / 全体」と完答率（解いた問題のうち、最後の結果が完答の割合。棒も同じ）。押すと難易度別の数と、この分野の演習。</p>
    ${subjectsWithFields().map(sub => `<h3 class="fsub">${esc(subjLabel(sub.name))}</h3><div class="frows">${sub.fields.map(f => {
      const st = fieldStats([f.key]);
      const rate = st.tried ? st.full / st.tried : 0;
      const list = ENTRIES.filter(e => e.f === f.key);
      const lvs = [...new Set(list.map(e => e.lv))].sort((x, y) => x - y);
      return `<details class="frow" data-f="${esc(f.key)}"><summary>
          <span class="frow-nm">${esc(f.name)}</span>
          <span class="frow-n">${nf(st.solved)} / ${nf(st.total)}問・完答率 ${pctOf(st.full, st.tried)}${st.due ? `<em>復習待ち ${st.due}</em>` : ''}</span>
          <span class="frow-bar" aria-hidden="true"><i style="width:${Math.round(rate * 100)}%"></i></span>
        </summary>
        <table class="frow-lv"><thead><tr><th>難易度</th><th>解いた / 全体</th><th>完答率</th></tr></thead><tbody>${lvs.map(k => lvRow(list.filter(e => e.lv === k), LEVELS[k])).join('')}</tbody></table>
        <button class="c-btn c-btn--secondary c-btn--block" data-fgo="${esc(f.key)}">${st.due ? 'この分野の復習をする' : 'この分野を演習する'}</button>
      </details>`;
    }).join('')}</div>`).join('')}`;
}
// 得意・苦手と自信のズレ（§6.1-5）：判定の基準は今のまま。判定できる分野が無いときはレーダーを出さず1行だけ。どちらも折りたたみの中
function judgeFoldHTML() {
  const fs = FIELDS.map(f => ({ f, ...strength([f.key]) }));
  const judged = fs.some(x => x.score != null);
  const top = fs.reduce((a, b) => (b.n > a.n ? b : a), fs[0]);
  const withConf = state.log.filter(l => l.c);
  const high = withConf.filter(l => l.c === 'high'), low = withConf.filter(l => l.c === 'low');
  const over = high.filter(l => !l.ok).length, under = low.filter(l => l.ok).length;
  const solo = state.log.filter(l => l.g >= 3).length;
  return `<details class="fold judge-fold"><summary><span>得意・苦手と、自信と結果のズレ</span><span class="fold-sub">${judged ? '開く' : `判定はあと${Math.max(1, MIN_JUDGE - (top ? top.n : 0))}問から`}</span></summary>
    ${judged ? strengthHTML(false) : `<p class="rec-note">1つの分野で${MIN_JUDGE}問以上解くと、その分野の得意・苦手を判定します（10問までは暫定）。いちばん多く解いた分野（${top && top.n ? `${esc(top.f.name)}・${top.n}問` : 'まだありません'}）は、あと${Math.max(1, MIN_JUDGE - (top ? top.n : 0))}問です。</p>`}
    <h3>自信と結果のズレ</h3>
    <div class="calib">
      <div class="stat"><b>${pctOf(over, high.length)}</b><span>「確実」で完答できず（過信）</span></div>
      <div class="stat"><b>${pctOf(under, low.length)}</b><span>「自信なし」で完答</span></div>
    </div>
    <p class="muted" style="margin:8px 2px 0">これまで ${state.log.length}回解答、うち自力で完答 ${solo}回。過信が多いときは、解き終えたら検算する習慣を。</p>
  </details>`;
}
// 日ごとの履歴（§6.1-6・§6.8）。集計は1回だけ作り、開いた日の一覧だけを組み立てる
const WEEK = '日月火水木金土';
function dayLabel(k) { const [y, m, d] = k.split('-').map(Number); return `${m}/${d}（${WEEK[new Date(y, m - 1, d).getDay()]}）`; }
function drawHistory(days, shown) {
  const box = $('#hist');
  if (!box) return;
  const today = dayKey(), yest = dayKey(Date.now() - 86400000);
  box.innerHTML = `${days.slice(0, shown).map((d, i) => `<details class="day" data-i="${i}"><summary>
      <span class="day-d">${dayLabel(d.day)}${d.day === today ? '<em>今日</em>' : d.day === yest ? '<em>昨日</em>' : ''}</span>
      <span class="day-n">${d.n}回・${d.count}問</span>
      <span class="day-r"><span class="r-full">完答 ${d.full}</span><span class="r-part">一部 ${d.part}</span><span class="r-none">解けず ${d.none}</span></span>
    </summary><div class="day-body"></div></details>`).join('')}
    ${days.length > shown ? `<button class="c-btn c-btn--ghost c-btn--block" id="histmore">さらに表示（残り ${days.length - shown}日）</button>` : ''}`;
  $$('details.day', box).forEach(el => el.addEventListener('toggle', () => {
    const body = $('.day-body', el);
    if (!el.open || body.childElementCount) return;
    const d = days[+el.dataset.i];
    body.innerHTML = `<p class="rec-note">問題ごとに、その日の最後の結果。${d.n > d.count ? '同じ日に2回以上解いた問題は、回数と結果の流れも出します。' : ''}</p>` + d.problems.map(p => {
      const e = entryById.get(p.p), f = e && fieldByKey[e.f];
      const flow = p.results.length > 1 ? `<span class="day-flow">${p.results.length}回：${p.results.map(r => RESULT_NAME[r]).join(' → ')}</span>` : '';
      const tech = p.logs.some(l => l.k === 't') ? '<span class="day-flow">解法の演習</span>' : '';
      // 改題前の問題を解いた記録（v0.70.14）：学習の履歴としては残すが、今の問題の記録ではないことを示す
      const oldN = e ? p.logs.filter(l => !isCurrentLog(l, e)).length : 0;
      const arch = oldN ? `<span class="day-flow">${oldN === p.logs.length ? '改題前の旧版' : `うち${oldN}回は改題前の旧版`}</span>` : '';
      const inner = `<span class="day-p-nm">${e ? (e.th || esc(e.id)) : esc(p.p)}</span>
        <span class="day-p-meta"><span class="rid">${esc(p.p)}</span>${f ? `<span>${esc(subjLabel(f.subject))}・${esc(f.name)}</span>` : '<span>今の問題データに無い問題</span>'}<span class="r-${p.last}">${RESULT_NAME[p.last]}</span>${flow}${tech}${arch}</span>`;
      return e ? `<button class="day-p" data-pid="${esc(p.p)}">${inner}</button>` : `<div class="day-p">${inner}</div>`;
    }).join('');
    math(body);
    $$('button.day-p', body).forEach(b => b.addEventListener('click', () => openIds([b.dataset.pid])));
  }));
  $('#histmore')?.addEventListener('click', () => drawHistory(days, shown + 14));
}

// ---------- 分野を選ぶ ----------
function renderSubject(sub) {
  const pr = state.practice;
  const solved = (list) => list.filter(e => cur().problems[e.id]).length;
  const draw = () => {
    const bar = levelToolbar(pr, draw);
    const subAll = pool({ fields: sub.fields.map(f => f.key), levels: pr.levels });
    view.innerHTML = `<div class="fade-in">
      <a class="back-link" href="#today">‹ 今日</a>
      <h1>${esc(subjLabel(sub.name))}</h1>
      <p class="sub">分野を押すと、その分野から ${pr.size}問を出します（まだ解いていない問題・久しぶりの問題を優先）。</p>
      ${bar.html}
      <div class="subj-block">
        <button class="subj-row" data-s="${esc(sub.name)}" ${subAll.length ? '' : 'disabled'}>
          <b>${esc(subjLabel(sub.name))}をまとめて</b><span>${solved(subAll)} / ${subAll.length}</span><i>始める ›</i>
        </button>
        ${sub.fields.map(f => {
          const list = pool({ fields: [f.key], levels: pr.levels }), d = solved(list);
          return `<button class="unit-row" data-f="${esc(f.key)}" ${list.length ? '' : 'disabled'}>
            <span class="nm">${esc(f.name)}</span><span class="ct">${d} / ${list.length}</span>
            <span class="bar"><div style="width:${list.length ? Math.round(d / list.length * 100) : 0}%"></div></span>
          </button>`;
        }).join('')}
      </div>
      <div class="btn-row"><a class="btn ghost" href="#practice">複数の分野を組み合わせて選ぶ</a></div>
    </div>`;
    bar.bind();
    const go = (fields) => {
      const cfg = { fields, levels: pr.levels.slice(), size: pr.size };
      const st = pickPractice(cur(), cfg);
      if (st.length) startSession(st, cfg); else toast('この条件の問題はありません');
    };
    $$('.unit-row').forEach(b => b.addEventListener('click', () => go([b.dataset.f])));
    $('.subj-row').addEventListener('click', () => go(sub.fields.map(f => f.key)));
  };
  draw();
}
function renderPractice(arg = '') {
  const pr = state.practice;
  // #practice=<科目>：ホームの「分野から選ぶ」の格子から。科目の中の分野を1つ押せばすぐ演習（以前のホームの一覧と同じ動き）
  const sub = arg && subjectsWithFields().find(x => x.name === arg);
  if (sub) return renderSubject(sub);
  let fields = new Set(pr.fields && pr.fields.length ? pr.fields : FIELDS.map(f => f.key));
  const draw = () => {
    const n = pool({ fields: [...fields], levels: pr.levels }).length;
    const bar = levelToolbar(pr, draw);
    view.innerHTML = `
      <div class="fade-in">
        <div class="kicker">演習モード</div>
        <h1>分野を選ぶ</h1>
        <p class="sub">選んだ範囲から、まだ解いていない問題・久しぶりの問題を優先して、分野を混ぜて出します。</p>
        ${bar.html}
        <div class="btn-row" style="margin-top:4px"><button class="btn ghost" id="all">すべて選択</button><button class="btn ghost" id="none">すべて解除</button></div>
        ${subjectsWithFields().map(sub => {
          const allOn = sub.fields.every(f => fields.has(f.key));
          return `<div class="subject">
            <button class="subj ${allOn ? 'on' : ''}" data-s="${esc(sub.name)}">${esc(sub.name)}</button>
            <div class="toggles">${sub.fields.map(f => `<button class="tog ${fields.has(f.key) ? 'on' : ''}" data-f="${esc(f.key)}">${esc(f.name)}<small>${pool({ fields: [f.key], levels: pr.levels }).length}</small></button>`).join('')}</div>
          </div>`;
        }).join('')}
        <button class="btn primary block" id="go" style="margin-top:20px" ${n ? '' : 'disabled'}>${n ? `始める（該当 ${n}問から ${Math.min(n, pr.size)}問）` : '該当する問題がありません'}</button>
      </div>`;
    bar.bind();
    const persist = () => { pr.fields = [...fields]; save(); draw(); };
    $$('.tog[data-f]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.f; fields.has(k) ? fields.delete(k) : fields.add(k); persist(); }));
    $$('.subj').forEach(b => b.addEventListener('click', () => {
      const ks = FIELDS.filter(f => f.subject === b.dataset.s).map(f => f.key);
      const allOn = ks.every(k => fields.has(k));
      ks.forEach(k => allOn ? fields.delete(k) : fields.add(k));
      persist();
    }));
    $('#all').addEventListener('click', () => { fields = new Set(FIELDS.map(f => f.key)); persist(); });
    $('#none').addEventListener('click', () => { fields = new Set(); persist(); });
    $('#go').addEventListener('click', () => {
      const cfg = { fields: [...fields], levels: pr.levels.slice(), size: pr.size };
      const st = pickPractice(cur(), cfg);
      if (st.length) startSession(st, cfg);
    });
  };
  draw();
}

// ---------- 設定 ----------
// 問題管理表の「弟テスト記録」シートと同じ列で書き出す
function testLogCSV(since = 0) {
  // v0.70.14：最後の列「問題の版」に、改題前の旧版の問題を解いた記録かどうかを書く（管理表の列の並びは変えない）
  const head = ['日付', '問題ID', '科目', '分野', '難易度', '正誤', '所要時間(分)', '手応え(1-5)', 'どこで詰まったか', '感想・改善点', '問題の版'];
  const q = (v) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const mark = (l) => l.sg ? { full: '○', part: '△', none: '×' }[l.sg] : (l.g >= 3 ? '○' : l.g === 2 ? '△' : '×');
  const rows = state.log.filter(l => l.t > since).map(l => {
    const e = entryById.get(l.p), f = e && fieldByKey[e.f];
    const d = new Date(l.t);
    const date = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    const disp = l.disp && l.disp.length ? `判定に異議：${l.disp.join(' / ')}` : '';
    const comment = [l.sg === 'full' ? (l.note || '') : '', disp].filter(Boolean).join('　');
    return [date, l.p, f ? f.subject : '', f ? f.name : '', e ? e.lv : '', mark(l), l.min || '', l.feel || '', l.sg === 'full' ? '' : (l.note || ''), comment, e && !isCurrentLog(l, e) ? '旧版（改題前）' : ''].map(q).join(',');
  });
  return '﻿' + [head.join(','), ...rows].join('\r\n');
}
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 記録の点検に使う ID の一覧（今の問題データ・解法カード）
function idContext() {
  return { problemIds: new Set(ENTRIES.map(e => e.id)), cardIds: new Set(CARDS.map(c => c.id)), drillIds: new Set(M_DRILL.TEMPLATES.map(t => t.id)) };
}
function backupFile() {
  download(`archimeda-${dayKey()}.json`, JSON.stringify(makeBackup(state, VERSION), null, 1), 'application/json');
}
const REASON_LABEL = (r) => esc(r || '');
// 読み込み・控えへの復帰の共通部分：今の記録の控えを残す → 新しい記録を保存 → 点検。失敗したら元のまま
async function applyRestore(incoming, mode, reason) {
  const before = counts(state);
  const next = restoreState(state, incoming, mode);
  const rep = audit(next, idContext());
  if (rep.errors.length) { toast('読み込んだ結果に正しくない値があるため、取りやめました（今の記録はそのままです）'); return false; }
  const r = store.replace(state, next, reason);
  if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（読み込みは取りやめました。今の記録はそのままです）`); return false; }
  if (!r.snapshotted) backupFile();   // 端末に控えを残せなかったときは、置き換える前の記録をファイルで残す（この時点では保存前の state）
  state = r.state; lwwSig = null; session = null;
  const after = counts(state);
  const warn = rep.warnings.reduce((a, w) => a + w.count, 0);
  await choose({ title: '読み込みました',
    body: `解答の記録 ${before.log} → ${after.log}件、復習状態 ${before.pstat} → ${after.pstat}問、ブックマーク ${before.bookmarks} → ${after.bookmarks}件。${warn ? `注意 ${warn}件（今のデータに無い問題IDの記録など。記録は残してあります）。` : '点検で問題はありませんでした。'}${r.snapshotted ? '読み込む前の記録は、設定の「自動の控え」から戻せます。' : '読み込む前の記録はファイルに書き出しました。'}`,
    options: [{ key: 'ok', label: 'OK', cls: 'primary' }] });
  route();
  if (sync && sync.loggedIn()) sync.syncNow();
  return true;
}

// 設定の「学習記録のバックアップ」：点検の結果・自動の控え・読めなかった記録
function integrityHTML() {
  const rep = audit(state, idContext());
  const nw = rep.warnings.reduce((a, w) => a + w.count, 0), ne = rep.errors.reduce((a, w) => a + w.count, 0);
  const items = [...rep.errors.map(x => ['bad', x]), ...rep.warnings.map(x => ['', x])];
  const snaps = store.snapshots(), broken = store.brokenKeys(), use = store.usage();
  const kb = (n) => `${Math.round(n / 1024).toLocaleString('ja-JP')}KB`;
  return `<details class="integrity" style="margin-top:10px"><summary class="muted small">記録の点検：${ne ? `<b style="color:var(--bad-ink)">正しくない値 ${ne}件</b>` : '正しくない値はありません'}${nw ? `・注意 ${nw}件` : ''}（解答の記録 ${rep.stats.log}件）</summary>
      ${items.length ? `<ul class="small" style="margin:6px 0;padding-left:1.1em">${items.map(([c, x]) => `<li${c ? ' style="color:var(--bad-ink)"' : ''}>${esc(x.msg)}：${x.count}件（${esc(x.ids.slice(0, 5).join(', '))}${x.count > 5 ? ' ほか' : ''}）</li>`).join('')}</ul>
        <p class="muted small" style="margin:0">記録は自動では直しません（消える記録が出ないように）。今のデータに無い問題の記録は、そのまま残してあります。</p>` : ''}
      <p class="muted small" style="margin:4px 0 0">この端末に保存している量：記録 ${kb(use.main)}・控え ${kb(use.snaps)}${use.broken ? `・退避 ${kb(use.broken)}` : ''}（多くのブラウザの上限は約5MB）</p>
    </details>
    ${snaps.length || broken.length ? `<div class="small" style="margin-top:10px"><b>自動の控え</b>（この端末の中だけ。移行・読み込み・消去の前に残します）
      <ul style="margin:6px 0;padding-left:1.1em">${snaps.map((sn, i) => `<li>${new Date(sn.at).toLocaleString('ja-JP')}：${esc(sn.reason || '')}（解答 ${sn.n}件） <button class="btn ghost snap-back" data-i="${i}" style="padding:2px 10px">戻す</button></li>`).join('')}
      ${broken.map(k => `<li>読めなかった記録（${new Date(+k.slice(BROKEN_PREFIX.length)).toLocaleString('ja-JP')}） <button class="btn ghost broken-dl" data-k="${esc(k)}" style="padding:2px 10px">書き出す</button></li>`).join('')}</ul>
      <button class="btn ghost" id="snap-clear" style="padding:2px 10px">控えを消す</button></div>` : ''}`;
}

function renderSettings() {
  const since = state.csvExportedAt || 0;
  const newCount = state.log.filter(l => l.t > since).length;
  view.innerHTML = `
    <div class="fade-in settings-page">
      <div class="kicker">v${VERSION}</div>
      <h1>設定</h1>
      ${sync ? '<h2>アカウントと同期</h2><div class="panel" id="acct"></div>' : ''}
      <h2>解答の形式</h2>
      <div class="panel">
        <div class="setting"><span>答え方</span>
          <div class="segment amode" id="amode">${ANSWER_MODES.map(([k, v]) => `<button data-m="${k}" class="${answerMode() === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
        <p class="muted" style="margin:8px 0 0">${{
          input: '<b>記述式</b>：答えを入力して自動で採点します。証明・図示の小問と、入力用の答えがない問題は自己採点です。',
          choice: '<b>選択式</b>：4つの選択肢から選びます（やり直しはなし）。選択肢のない欄は入力、証明・図示は自己採点です。',
          self: '<b>自己採点</b>：紙に解いてから、答えと解説を見て自分で採点します。',
        }[answerMode()]}</p>
      </div>
      <h2>表示と音</h2>
      <div class="panel">
        <div class="setting"><span>画面のテーマ</span>
          <div class="segment theme" id="theme">${[['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']].map(([k, v]) => `<button data-t="${k}" class="${(state.settings.theme || 'auto') === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
        <div class="setting"><span>効果音</span><button class="switch ${state.settings.sound !== false ? 'on' : ''}" id="snd" role="switch" aria-checked="${state.settings.sound !== false}"><i></i></button></div>
        <div class="setting"><span>${BIRD_NAME}の声かけ</span><button class="switch ${state.settings.bird !== false ? 'on' : ''}" id="brd" role="switch" aria-checked="${state.settings.bird !== false}"><i></i></button></div>
      </div>
      <h2>テスト記録の書き出し</h2>
      <div class="panel">
        <div class="btn-row" style="margin-top:0">
          <button class="btn primary" id="csvnew" ${newCount ? '' : 'disabled'}>新しい${newCount}件</button>
          <button class="btn" id="csvall" ${state.log.length ? '' : 'disabled'}>すべて（${state.log.length}件）</button>
        </div>
        ${since ? `<p class="muted" style="margin:8px 0 0">前回の書き出し：${new Date(since).toLocaleString('ja-JP')}</p>` : ''}
      </div>
      <h2>学習記録のバックアップ</h2>
      <div class="panel">
        <p class="muted" style="margin:0 0 10px">${sync && sync.loggedIn() ? '学習記録はこの端末とアカウント（サーバー）に保存されています。手元にも残したいときは書き出してください。' : '学習記録はこの端末のブラウザ内だけに保存されます。機種変更の前に書き出してください。Safari で使っていて7日以上開かないと、記録が消えることがあります（ホーム画面に追加すると消えにくくなります）。'}</p>
        <div class="btn-row" style="margin-top:0">
          <button class="btn" id="exp">書き出す</button>
          <label class="btn" for="imp">読み込む</label>
          <input type="file" id="imp" accept="application/json" hidden>
        </div>
        ${integrityHTML()}
        <button class="btn ghost block" id="reset" style="margin-top:10px;color:var(--bad-ink)">記録をすべて消す</button>
      </div>
      <h2>設計の根拠</h2>
      <div class="panel">
        <ul class="refs" style="margin:0;padding-left:1.1em">
          <li><strong>想起練習・分散学習</strong>：学習法10種の比較で最も評価が高い2つ。<a href="https://www.psychologicalscience.org/news/releases/which-study-strategies-make-the-grade.html" target="_blank" rel="noopener">Dunlosky ほか 2013</a></li>
          <li><strong>交互練習</strong>：中学1年787人の無作為化試験で、1か月後のテストが 61% 対 38%。<a href="https://www.structural-learning.com/research-briefings/mix-it-up" target="_blank" rel="noopener">Rohrer ほか 2020</a></li>
          <li><strong>答えを出さないヒント</strong>：制限なしのAIで練習した生徒は、AIなしの試験で成績が下がった。<a href="https://papers.ssrn.com/abstract=4895486" target="_blank" rel="noopener">Bastani ほか 2025</a></li>
        </ul>
        <p class="muted" style="margin:10px 0 0">復習間隔は FSRS の考え方を簡略化したモデルで推定しています。大学の専門科目での効果は未検証です。</p>
      </div>
    </div>`;
  drawAccount();
  $$('#amode button').forEach(b => b.addEventListener('click', () => {
    state.settings.answer = b.dataset.m; save(); play('tap'); renderSettings();
  }));
  $$('#theme button').forEach(b => b.addEventListener('click', () => {
    state.settings.theme = b.dataset.t; save(); applyTheme(b.dataset.t); renderSettings();
  }));
  $('#snd').addEventListener('click', () => {
    state.settings.sound = state.settings.sound === false; save(); setSound(state.settings.sound); if (state.settings.sound) play('correct'); renderSettings();
  });
  $('#brd').addEventListener('click', () => {
    state.settings.bird = state.settings.bird === false; save();
    if (state.settings.bird) { mountBird(); birdSay('よろしくね。'); } else $('#bird')?.remove();
    renderSettings();
  });
  const csv = (from) => {
    download(`archimeda-テスト記録-${dayKey()}.csv`, testLogCSV(from), 'text/csv');
    state.csvExportedAt = Date.now(); save(); renderSettings();
  };
  $('#csvnew').addEventListener('click', () => csv(since));
  $('#csvall').addEventListener('click', () => csv(0));
  $('#exp').addEventListener('click', backupFile);
  $('#imp').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let data;
    try {
      if (f.size > 50e6) throw new Error('大きすぎるファイルです');
      let obj;
      try { obj = JSON.parse(await f.text()); } catch { throw new Error('ファイルが壊れていて読めません（JSON ではありません）'); }
      data = readBackup(obj, idContext());
    } catch (err) { toast(err && err.message ? err.message : '読み込めないファイルです'); return; }
    const k = hasRecords(state) ? await choose({ title: 'バックアップを読み込む',
      body: `ファイルには解答の記録が ${data.state.log.length}件あります${data.meta.createdAt ? `（${new Date(data.meta.createdAt).toLocaleString('ja-JP')} に書き出し）` : ''}。今の記録（${state.log.length}件）をどうしますか？`,
      options: [{ key: 'merge', label: '今の記録と合わせる', cls: 'primary' }, { key: 'replace', label: '今の記録を、ファイルの記録に置き換える' }] }) : 'replace';
    if (!k) return;
    await applyRestore(data.state, k, k === 'merge' ? 'バックアップと合わせる前' : 'バックアップで置き換える前');
  });
  $$('.snap-back').forEach(b => b.addEventListener('click', async () => {
    const sn = store.snapshots()[+b.dataset.i];
    if (!sn) return;
    let data;
    try { data = readBackup(JSON.parse(sn.raw), idContext()); } catch (err) { toast(`この控えは読めません：${err.message}`); return; }
    const k = await choose({ title: '控えの時点に戻す', body: `${new Date(sn.at).toLocaleString('ja-JP')}（${REASON_LABEL(sn.reason)}）の記録 ${data.state.log.length}件に戻します。今の記録（${state.log.length}件）は新しい控えとして残します。`,
      options: [{ key: 'replace', label: 'この時点に戻す', cls: 'primary' }, { key: 'merge', label: '今の記録と合わせる' }] });
    if (!k) return;
    await applyRestore(data.state, k, '控えに戻す前');
  }));
  $('#snap-clear')?.addEventListener('click', async () => {
    const k = await choose({ title: '自動の控えを消す', body: 'この端末に残している控え（と、読めなかった記録の退避）を消します。学習記録の本体は消えません。',
      options: [{ key: 'y', label: '消す', cls: 'danger' }] });
    if (!k) return;
    const r = store.clearSnapshots();
    if (!r.ok) toast(`${r.failed.length}件の控えを消せませんでした（学習記録の本体は変わっていません）`);
    renderSettings();
  });
  $$('.broken-dl').forEach(b => b.addEventListener('click', () => {
    const v = store.get(b.dataset.k);
    if (v) download(`archimeda-読めなかった記録-${b.dataset.k.slice(BROKEN_PREFIX.length)}.json`, v, 'application/json');
  }));
  $('#reset').addEventListener('click', async () => {
    const logged = sync && sync.loggedIn();
    const k = await choose({ title: '記録をすべて消す',
      body: (logged ? '解答の記録・復習の予定・ブックマーク・メモを消します（設定は残ります）。' : '学習記録をすべて消します（設定は残ります）。')
        + '消す前の記録は、この端末に控えとして残ります（設定の「自動の控え」から戻せます。控えも消すには「控えを消す」）。',
      options: logged
        ? [{ key: 'all', label: 'この端末とアカウントの記録を消す', cls: 'danger' }, { key: 'device', label: 'ログアウトして、この端末の記録だけ消す' }]
        : [{ key: 'all', label: '消す', cls: 'danger' }] });
    if (!k) return;
    const keep = { settings: state.settings, practice: state.practice, settingsAt: state.settingsAt, graphExprs: state.graphExprs, graph3Exprs: state.graph3Exprs, graphCExprs: state.graphCExprs, graphVExprs: state.graphVExprs };
    if (k === 'device') {
      // この端末の分だけ消す：先にサーバーへ送れたことを確かめる（送れていない記録を消さない）
      if (!(await sync.syncNow())) { toast('サーバーと同期できなかったため、消していません'); return; }
      await sync.logout();
      const r = store.replace(state, { ...freshState(), ...keep }, null, { fence: true });
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（消していません）`); return; }
      state = r.state;
    } else {
      const next = { ...freshState(), ...keep, resetAt: Date.now() };   // 消した印：同期で、ほかの端末・サーバーの古い記録を持ち込まない
      const r = store.replace(state, next, '消去の前');
      if (!r.ok) { toast(`${SAVE_MSG[r.reason] || SAVE_MSG.write}（消していません）`); return; }
      if (!r.snapshotted) backupFile();
      state = r.state;
    }
    lwwSig = null; session = null; clearSavedSession(); toast('消去しました'); route();
    if (k === 'all' && logged) sync.syncNow();
  });
}

// テスト・確認用：指定した問題IDでセットを始める（例：__archimeda.open(['I-EXP-001'])）
// why：「出題の理由」の行を出して開く（画面の測定用）
window.__archimeda = { open: (ids, why) => startSession(ids.map(pid => ({ kind: 'problem', pid, ...(why ? { why } : {}) })), { size: ids.length }) };

// ---------- 起動 ----------
applyTheme(state.settings.theme || 'auto');
stopPageBounce();
setSound(state.settings.sound !== false);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(state.settings.theme || 'auto'));
mountBird();
const drillCtx = { state, save, math, tex, esc, toast, play, ICON, birdSay, techName: (id) => { const t = TECH && TECH.byId.get(id); return t ? t.name : null; }, setImmersive: (on) => document.body.classList.toggle('immersive', on), go: (h) => { location.hash = h; } };
route();
bootWarn();
loadCatalog().then((meta) => {
  ready = true;
  setTimeout(() => loadTechniques().then(t => { TECH = t; }).catch(() => {}), 800);   // 解説の解法リンク・定着度で使う
  route();
  initSync();
  if (meta.ok) dataWarn();
  if (!meta.ok) showBanner(`<b>問題データを読み込めませんでした</b>${esc(meta.error || '')}。リポジトリに data フォルダがアップロードされているか確認してください。内蔵の${ENTRIES.length}問だけで動いています。`);
});
// アップロード漏れの検出：各ファイルの版が app.js と一致するか
function staleFiles() {
  const cssV = getComputedStyle(document.documentElement).getPropertyValue('--archimeda-version').replace(/['"\s]/g, '');
  const list = { 'js/answer.js': M_ANS.FILE_VERSION, 'js/ui.js': M_UI.FILE_VERSION, 'js/drill.js': M_DRILL.FILE_VERSION, 'js/store.js': M_STORE.FILE_VERSION, 'js/catalog.js': M_CAT.FILE_VERSION, 'js/mastery.js': M_MAST.FILE_VERSION, 'js/content.js': M_CONTENT.FILE_VERSION, 'js/scheduler.js': M_SCHED.FILE_VERSION, 'js/graph.js': M_GRAPH.FILE_VERSION, 'js/plane.js': M_PLANE.FILE_VERSION, 'js/graph3d.js': M_G3.FILE_VERSION, 'js/parser.js': M_PARSER.FILE_VERSION, 'js/solution.js': M_SOL.FILE_VERSION, 'js/records.js': M_REC.FILE_VERSION, 'css/style.css': cssV };
  return Object.entries(list).filter(([, v]) => v !== VERSION).map(([k]) => k);
}
// 起動時の記録の読み込みで起きたこと（読めない・一部壊れていた・新しい版の記録）
function bootWarn() {
  const where = '設定の「学習記録のバックアップ」から書き出せます。';
  const msg = {
    broken: boot.quarantined ? `<b>保存されていた記録を読めませんでした</b>元の記録は消さずに退避してあります（${where}）。` : '<b>保存されていた記録を読めませんでした</b>元の記録を退避できなかったため、この端末への保存を止めています。新しく解いた記録は、この画面を閉じると残りません。',
    salvaged: `<b>記録の一部が壊れていました</b>壊れていた部分（${esc(boot.issues.map(i => i.key || i.code).join('・'))}）だけを初期値に戻し、ほかの記録はそのまま使います。元の記録は退避してあります（${where}）。`,
    newer: '<b>新しい版の ARCHIMEDA で保存された記録です</b>この版のアプリは古いため、記録を守るよう<b>保存も同期もしません</b>（解いた結果は残りません）。ページを再読み込みしてアプリを更新してください。',
    migrate_failed: `<b>記録を新しい形に移せませんでした</b>元の記録を守るため、この端末への保存を止めています（解いた結果は残りません）。アプリを更新してから再読み込みすると、もう一度移します。元の記録は退避もしてあります（${where}）。`,
    unavailable: '<b>この端末に保存した記録を読めませんでした</b>記録を上書きしないよう、保存を止めています。しばらくしてから再読み込みしてください（保存できるようになれば、保存されている記録と合わせてから保存します）。',
  }[boot.status] || (noStorage ? '<b>この環境では記録を保存できません</b>プライベートモードなどで、ブラウザの保存領域が使えません。解いた結果は画面を閉じると残りません。' : '');
  if (msg) showBanner(msg);
}
// 同じ端末の別のタブが記録を保存した：この画面の記録と合わせる（解いている途中なら、画面は描き直さない）
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || e.storageArea !== LS) return;
  save();
  if (!session && !document.activeElement?.matches('input, textarea')) route();
});
function showBanner(html) {
  let b = $('.banner');
  if (!b) { b = document.createElement('div'); b.className = 'banner'; document.body.prepend(b); }
  b.innerHTML = html;
}
// 問題データの版の食い違い（一部の data/ ファイルだけ古い、形式が新しすぎる）
function dataWarn() {
  const files = M_CAT.staleDataFiles ? M_CAT.staleDataFiles() : [];
  const msgs = [...(META.warnings || [])];
  if (files.length) msgs.push(`${files.map(esc).join('、')} が data/index.json と違う版です。data フォルダをすべて上書きアップロードしてください。`);
  if (msgs.length) showBanner(`<b>問題データの版が揃っていません</b>${msgs.join('<br>')}`);
}
setTimeout(() => {
  const stale = staleFiles();
  if (stale.length) showBanner(`<b>古いファイルが混ざっています（v${VERSION}）</b>${stale.map(esc).join('、')} が更新されていません。リポジトリにzipの中身をすべて上書きアップロードしてください。`);
}, 400);
// 予期しないエラーを画面に出す（報告用）
window.addEventListener('error', (e) => showBanner(`<b>エラー</b>${esc(e.message || '')} <small>${esc((e.filename || '').split('/').pop())}:${e.lineno || ''}</small>`));
window.addEventListener('unhandledrejection', (e) => showBanner(`<b>エラー</b>${esc(String(e.reason && e.reason.message || e.reason))}`));

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !/claude|claudeusercontent/.test(location.hostname)) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
