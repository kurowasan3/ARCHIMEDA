// ブラウザでの通し操作：すべての実験室の画面・組み立て・問題から実験室への行き来・計算トレーニング
//   node tests/e2e_lab.mjs            作業中のフォルダを配信して調べる
//   node tests/e2e_lab.mjs <dist>     dist/ を、本番と同じ CSP つきで配信して調べる
import http from 'http';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
const mod = process.env.PLAYWRIGHT || 'playwright';
const { chromium } = await import(mod.startsWith('/') ? pathToFileURL(mod).href : mod);
const root = path.resolve(process.argv[2] || '.');
const hf = path.join(root, '_headers'), csp = fs.existsSync(hf) ? fs.readFileSync(hf, 'utf8').match(/Content-Security-Policy: (.*)/)[1] : null;
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e || !f.startsWith(root)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'text/plain', ...(csp ? { 'content-security-policy': csp } : {}) }); r.end(d); }); }).listen(0);
const base = `http://localhost:${srv.address().port}/`;
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('✗ ' + m); } };
const b = await chromium.launch({ args: ['--no-proxy-server'] });
const open = async (hash, size = { width: 390, height: 844 }) => { const c = await b.newContext({ viewport: size, reducedMotion: 'reduce' }), p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()); }); await p.goto(base + hash); await p.waitForSelector('#view > *'); return p; };
const clean = async (p, name) => { const ban = await p.$$eval('.banner', x => x.map(e => e.textContent)); ok(!p.errs.length && !ban.length, `${name}：エラー ${[...p.errs, ...ban].join(' / ').slice(0, 300)}`); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}：横にはみ出す`); };

// 1. すべての実験室・すべてのタブが、スマホと PC の幅で開いて結果を出す
const TABS = { mech: ['sim', 'build'], beam: ['beam', 'shaft', 'mohr'], joint: ['fit', 'weld'], fem: ['draw', 'hole'], heat: ['plate', 'fin', 'hx', 'rad', 'shld', 'conv'], cycle: ['gas', 'hp', 'noz'], digital: ['smp', 'dig'], flow: ['visc', 'pot', 'pipe', 'pump', 'npsh'], vib: ['one', 'abs', 'chain'], opt: ['des', 'top'] };
for (const size of [{ width: 390, height: 844 }, { width: 1200, height: 900 }]) for (const [l, vs] of Object.entries(TABS)) for (const v of vs) {
  const p = await open(`#lab=${l}&v=${v}`, size); await p.waitForSelector('#labhost .lb'); await p.waitForTimeout(700);
  if (v !== 'build') ok((await p.$$eval('#labhost .lb-out b', x => x.map(e => e.textContent))).filter(t => t && !/NaN|Infinity|undefined/.test(t)).length >= 2, `${l}/${v}：結果の数が出ない`);
  ok(!/NaN|undefined|Infinity/.test(await p.$eval('#labhost', e => e.textContent)), `${l}/${v}：NaN などの表示`);
  // 予想の問題に答えると、正解の印と理由が出る
  if (size.width < 500 && v !== 'build') { await p.click('.lb-quest .choice'); await p.waitForTimeout(500); ok(await p.$('.lb-quest .choice.right') && (await p.$eval('.lb-quest .ans', e => e.textContent)).length > 20, `${l}/${v}：予想の答えが出ない`); }
  ok(await p.evaluate(() => { const b = document.querySelector('.lb-tabs [aria-pressed="true"]').getBoundingClientRect(); return b.left >= -1 && b.right <= innerWidth + 1; }), `${l}/${v} ${size.width}：選んでいるタブが画面の外にある`);
  await clean(p, `${l}/${v} ${size.width}`); await p.context().close();
}
// 2. 手本の条件を変えると結果が変わる・リンクの条件で開ける
{ const p = await open('#lab=beam&v=beam&P=20&h=100&b=50&L=2'); await p.waitForSelector('.lb-out b'); ok((await p.$eval('.lb-out b', e => e.textContent)).startsWith('120'), 'リンクの条件（P=20）で、最大曲げ応力が 120 MPa になる'); const i = await p.$('input[type=number][aria-label], .lb-ctl input[type=number]'); await i.fill('4'); await i.press('Enter'); await i.dispatchEvent('change'); await p.waitForTimeout(200); ok((await p.$eval('.lb-out b', e => e.textContent)).startsWith('240'), '長さを 4 m にすると 240 MPa になる'); await p.context().close(); }
// 3. 組み立て：固定点2つとリンク3本の4節リンクを指で作り、モータを付けて動かす
{ const p = await open('#lab=mech&v=build'); await p.waitForSelector('.lb-stage canvas'); await p.waitForTimeout(300); await p.evaluate(() => scrollTo(0, 0));
  const bx = await (await p.$('.lb-stage canvas')).boundingBox(), at = (x, y) => [bx.x + bx.width * x, bx.y + bx.height * y], tap = async (x, y) => p.mouse.click(...at(x, y)), tool = (t) => p.click(`button[data-t="${t}"]`);
  const go = async (t, pts) => { await tool(t); await p.evaluate(() => scrollTo(0, 0)); for (const q of pts) await tap(...q); };
  await go('fix', [[0.3, 0.7], [0.75, 0.7]]); await go('link', [[0.3, 0.7], [0.3, 0.5], [0.3, 0.5], [0.7, 0.25], [0.7, 0.25], [0.75, 0.7]]);
  const t = await p.$eval('#labhost', e => e.textContent); ok(/自由度 1/.test(t), '4節リンクの自由度が 1 と出る：' + t.slice(0, 200));
  await go('move', [[0.3, 0.6]]); const s = await p.$('.lb-ctl select'); ok(!!s, 'リンクを選ぶと設定が出る'); if (s) await s.selectOption('w');
  await p.click('text=動かしてみる'); await p.waitForTimeout(900); ok(/つなぎ目の力の最大/.test(await p.$eval('#labhost', e => e.textContent)), '動かした結果が出る'); await p.click('text=組み立てに戻る'); await clean(p, '組み立て');
  await p.click('text=保存したモデル'); await p.fill('input[aria-label="モデルの名前"]', 'ためし'); await p.click('text=いまのモデルを保存'); ok((await p.evaluate(() => localStorage.getItem('archimeda.models.v1') || '')).includes('ためし'), 'モデルを保存できる'); await p.context().close(); }
// 4. 問題を解く → 同じ条件の実験室 → 今日に戻ると続き
{ const p = await open('#ids=S-BEA-001'); await p.waitForSelector('#inputs input'); const ins = await p.$$('#inputs input'); await ins[0].fill('5'); await ins[1].fill('60'); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(500); await p.click('#conf button[data-c="high"]'); await p.click('#judge'); await p.waitForSelector('.lab-link a'); ok(/完答/.test(await p.$eval('.verdict', e => e.textContent)), '正しい答えで完答になる'); ok((await p.$$('.katex-error')).length === 0, '数式の誤りが無い'); await p.click('.lab-link a'); await p.waitForSelector('#labhost .lb-out b'); ok((await p.$eval('#labhost .lb-out b', e => e.textContent)).startsWith('60'), '実験室で同じ 60 MPa になる'); await p.click('a[data-tab="today"]'); await p.waitForSelector('.written, #next, .summary, h1'); await clean(p, '問題'); await p.context().close(); }
// 4-2. 実験室 → 関係する問題。画面を替えると一覧も替わる。途中の演習があるときは、消す前に確かめる
{ const p = await open('#lab=beam&v=beam'); await p.waitForSelector('#labprobs .res-row'); const ids = () => p.$$eval('#labprobs .res-row', x => x.map(e => e.dataset.pid)), a = await ids(); ok(a.includes('S-BEA-001') && !a.includes('S-TOR-001'), `はりの画面の問題：${a}`);
  await p.click('.lb-tabs button:nth-child(2)'); await p.waitForTimeout(300); const c = await ids(); ok(c.includes('S-TOR-001') && !c.includes('S-BEA-001'), `軸の画面の問題：${c}`); await clean(p, '関係する問題の一覧');
  await p.click('#labprobs .res-row[data-pid="S-TOR-001"]'); await p.waitForSelector('#inputs input'); ok(await p.evaluate(() => location.hash) === '#today', '一覧から問題が開く');
  const saved = () => p.evaluate(() => Object.values(localStorage).filter(v => v.includes('"steps"')).join()), s0 = await saved(); ok(s0.includes('S-TOR-001'), '開いた問題が途中の演習として残る');
  let asked = 0, yes = false; p.on('dialog', d => { asked++; return yes ? d.accept() : d.dismiss(); }); const again = async () => { await p.evaluate(() => { location.hash = '#lab=beam&v=beam'; }); await p.waitForSelector('#labprobs .res-row[data-pid="S-BEA-002"]'); await p.click('#labprobs .res-row[data-pid="S-BEA-002"]'); await p.waitForTimeout(500); };
  await again(); ok(asked === 1 && (await saved()) === s0 && /^#lab/.test(await p.evaluate(() => location.hash)), '取り消すと、途中の演習が残り、実験室のまま'); await p.evaluate(() => { location.hash = '#today'; }); await p.waitForTimeout(300); yes = true; await again(); ok(asked === 2 && (await saved()).includes('S-BEA-002'), '確かめたあとは、選んだ問題が開く'); await clean(p, '一覧から開いた問題'); await p.context().close(); }
{ const p = await open('#lab=mech'); await p.waitForSelector('#labprobs .res-row[data-pid="D-KIN-003"]'); await p.click('.lb-tabs button:nth-child(2)'); await p.waitForTimeout(300); ok(await p.$eval('#labprobs', e => e.hidden), '問題の無い画面では一覧を出さない'); await p.context().close(); }
// 5. 計算・検索・解法カード・定着度・設定・グラフ
for (const h of ['#drill', '#search=座屈', '#techs', '#tech=resonance', '#map', '#settings', '#graph', '#sets', '#practice', '#today']) { const p = await open(h); await p.waitForTimeout(700); await clean(p, h); await p.context().close(); }
{ const p = await open('#drill'); await p.waitForSelector('.drill-card'); await p.click('.drill-card[data-t="vib"]'); await p.waitForSelector('#dans'); await p.fill('#dans', '1'); await p.click('#dgo'); await p.waitForSelector('#dfb .result'); await clean(p, '計算の1問'); await p.context().close(); }
// 公式の欄で、分数の上が切れたり、縦のスクロールバーが出たりしない（すべての解法カード）
{ const p = await open('#techs'); const r = await p.evaluate(async () => {
    const j = await (await fetch('data/techniques.json')).json(), out = []; let seen = 0;
    for (const t of j.techniques || j) { location.hash = '#tech=' + t.id; let e = null; for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 50)); if (document.querySelector('h1')?.textContent.includes(t.name) && (e = document.querySelector('.formula'))) break; }
      if (!e) { if (t.formula) out.push(t.id + '（公式が出ない）'); continue; } seen++; if (e.scrollHeight > e.clientHeight) out.push(t.id); }
    return { seen, out }; });
  ok(r.seen > 50 && !r.out.length, `公式の欄が縦にはみ出す：${r.seen} 枚中 ${r.out.join(' ')}`); await clean(p, '解法カードの公式'); await p.context().close(); }
// 6. ほかのアプリの記録・キャッシュに触らない
{ const p = await open('#today'); await p.evaluate(async () => { localStorage.setItem('lemma.v2', 'x'); await caches.open('lemma-v1'); await navigator.serviceWorker.ready; }); await p.waitForTimeout(800); const r = await p.evaluate(async () => [localStorage.getItem('lemma.v2'), (await caches.keys()).includes('lemma-v1'), Object.keys(localStorage).filter(k => !k.startsWith('archimeda.') && k !== 'lemma.v2')]); ok(r[0] === 'x' && r[1] && !r[2].length, 'ほかのアプリの記録・キャッシュはそのまま：' + JSON.stringify(r)); 
  await p.context().setOffline(true); await p.goto(base + '#lab=beam'); await p.reload(); await p.waitForSelector('#labhost .lb-out b', { timeout: 8000 }).catch(() => {}); ok(await p.$('#labhost .lb-out b'), 'オフラインで実験室が開く'); await p.context().close(); }
await b.close(); srv.close(); console.log(`${n} 件を確認${bad ? `、${bad} 件失敗` : ' OK'}`); process.exit(bad ? 1 : 0);
