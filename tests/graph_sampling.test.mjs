// グラフの標本の取り方と後片付け（G0）の単体テスト
//   node tests/graph_sampling.test.mjs
// 確かめること
//   ・跳びのある関数（床関数・符号・区分）で縦の線を引かない。端の丸（白丸＝含まない、黒丸＝含む）が数学どおり
//   ・極（1/x・tan）で線を切り、丸は付けない
//   ・定義域の端（sqrt・log）まで線が届く（端の位置の誤差 1px 未満）
//   ・速い振動（sin(1000x) など）は縦の帯になり、帯の上下が ±1 に届く（1px 以内）。sin(50x) は帯にせず、点で正しく描く
//   ・Graph・Graph3D の destroy()：予約した描画を取り消す・何回呼んでもよい・そのあと描かない。canvas に role="img" と式の名前
// 偽の canvas（描画の命令を記録するだけ）で数を確かめる。見た目の確認は画面写真（tools/figure_diff.mjs）で別に行う
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL', msg); } };

// ---------- 偽の DOM（Graph・Graph3D を Node で動かすための最小限）
const rafs = new Map(); let rafId = 0, cancelled = 0;
globalThis.requestAnimationFrame = (fn) => { rafs.set(++rafId, fn); return rafId; };
globalThis.cancelAnimationFrame = (id) => { if (rafs.delete(id)) cancelled++; };
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; this.on = true; } observe() {} disconnect() { this.on = false; } };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.window = { devicePixelRatio: 1 };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
function fakeCtx() {
  const ops = [];
  const rec = (name) => (...a) => ops.push([name, ...a]);
  return new Proxy({ ops, measureText: () => ({ width: 10 }) }, {
    get(t, k) { if (k in t) return t[k]; return rec(k); },
    set(t, k, v) { t[k] = v; return true; },
  });
}
globalThis.document = {
  createElement: () => {
    const attrs = {}, ctx = fakeCtx(), listeners = {};
    return { style: {}, width: 0, height: 0, className: '', ctx, attrs,
      setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: (k) => attrs[k] ?? null,
      getContext: () => ctx, addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 300 }),
      hasPointerCapture: () => true, releasePointerCapture: () => {}, setPointerCapture: () => {} };
  },
};
const host = () => ({ classList: { add() {}, toggle() {} }, appendChild() {}, getBoundingClientRect: () => ({ width: 390, height: 300 }) });

const { sampleCurve, Graph } = await import('../js/graph.js');
const { Graph3D } = await import('../js/graph3d.js');

// ---------- 標本の取り方（純粋な関数）
const W = 390, H = 300, SC = 40;
const uOf = (p) => (p - W / 2) / SC, pOf = (u) => W / 2 + u * SC, qOf = (v) => H / 2 - v * SC;
const run = (f, marks = true) => sampleCurve(f, uOf, pOf, qOf, W, H, { marks });
const vertical = (r) => {   // 同じ列（横に 0.3px 未満）で縦に 2px を超えて結ぶ線（縦の線）。傾きが小さい関数（床関数・符号・区分）に使う
  let n = 0;
  for (const s of r.segs) for (let i = 1; i < s.length; i++) if (Math.abs(s[i][0] - s[i - 1][0]) < 0.3 && Math.abs(s[i][1] - s[i - 1][1]) > 2) n++;
  return n;
};
const near = (a, b, e = 1) => Math.abs(a - b) <= e;
const markAt = (r, u, v) => r.marks.find(m => near(m.px, pOf(u), 0.75) && near(m.py, qOf(v), 0.75));

{ // 床関数：表示の範囲 x∈[-4.875, 4.875] の整数 -4〜4 で跳ぶ
  const r = run(Math.floor);
  ok(vertical(r) === 0, `floor：縦の線なし（${vertical(r)}）`);
  ok(r.segs.length === 10, `floor：線は 10本に分かれる（${r.segs.length}）`);
  for (const c of [-2, -1, 1, 2, 3]) {
    const L = markAt(r, c, c - 1), R = markAt(r, c, c);
    ok(L && L.open && R && !R.open, `floor：x=${c} で左の端は白丸（${c - 1}）・右の端は黒丸（${c}）`);
  }
}
{ // 符号：0 で -1 と 1 は白丸、(0,0) に黒丸
  const r = run(Math.sign);
  ok(vertical(r) === 0, 'sign：縦の線なし');
  const a = markAt(r, 0, -1), b = markAt(r, 0, 1), c = markAt(r, 0, 0);
  ok(a && a.open && b && b.open && c && !c.open, `sign：(0,-1)・(0,1) は白丸、(0,0) は黒丸（${JSON.stringify(r.marks)}）`);
}
{ // 区分：x<1 で x、x≧1 で x+1（x=1 は右に含む）
  const r = run((x) => (x < 1 ? x : x + 1));
  const L = markAt(r, 1, 1), R = markAt(r, 1, 2);
  ok(vertical(r) === 0 && L && L.open && R && !R.open, `区分：x=1 で (1,1) 白丸・(1,2) 黒丸`);
}
{ // 跳びの位置がきりのよい数でないとき（floor(πx) の x=k/π）は丸を付けない。x=0 の跳びだけはきりのよい数なので丸を付ける
  const r = run((x) => Math.floor(Math.PI * x));
  const a = markAt(r, 0, -1), b = markAt(r, 0, 0);
  ok(vertical(r) === 0 && r.marks.length === 2 && a && a.open && b && !b.open, `floor(πx)：縦の線なし・丸は x=0 の2つだけ（丸 ${r.marks.length}）`);
}
{ // 極：1/x・tan
  const r1 = run((x) => 1 / x), r2 = run(Math.tan);
  ok(r1.segs.filter(s => s.length > 1).length === 2 && r1.marks.length === 0, `1/x：2本に分かれ、丸なし（${r1.segs.length}）`);
  ok(r2.segs.filter(s => s.length > 1).length === 5 && r2.marks.length === 0 && r2.bands === 0, `tan：極 4つで 5本、丸・帯なし（${r2.segs.length}・帯 ${r2.bands}）`);
  // 1本の線の中で、画面の上の外から下の外へ（極をまたいで）結ぶ所が無い
  let cross = 0;
  for (const s of r2.segs) for (let i = 1; i < s.length; i++) if ((s[i - 1][1] < -H && s[i][1] > 2 * H) || (s[i - 1][1] > 2 * H && s[i][1] < -H)) cross++;
  ok(cross === 0, `tan：極をまたいで結ばない（${cross}）`);
}
{ // 定義域の端
  const r1 = run(Math.sqrt);
  ok(near(r1.segs[0][0][0], pOf(0)) && near(r1.segs[0][0][1], qOf(0)), `sqrt：端 (0,0) まで描く（${r1.segs[0][0]}）`);
  const r2 = run((x) => Math.sqrt(4 - x * x));
  const s2 = r2.segs[0];
  ok(r2.segs.length === 1 && near(s2[0][0], pOf(-2)) && near(s2.at(-1)[0], pOf(2)) && near(s2[0][1], qOf(0)) && near(s2.at(-1)[1], qOf(0)), `半円：両端 (±2,0) まで（${s2[0]}・${s2.at(-1)}）`);
  const r3 = run(Math.log);
  ok(near(r3.segs[0][0][0], pOf(0), 1) && r3.segs[0][0][1] > H, `log：x→0 で画面の下の外まで（${r3.segs[0][0]}）`);
  const r4 = run(Math.asin);
  ok(near(r4.segs[0][0][0], pOf(-1)) && near(r4.segs[0].at(-1)[0], pOf(1)) && near(r4.segs[0][0][1], qOf(-Math.PI / 2)), `asin：両端 (±1, ±π/2) まで`);
}
{ // 速い振動
  for (const k of [1000, 3000, 777.7]) {
    const r = run((x) => Math.sin(k * x), false);
    let worst = 0;
    const s = r.segs[0];
    for (let i = 0; i + 1 < s.length; i += 2) {
      const a = Math.min(s[i][1], s[i + 1][1]), b = Math.max(s[i][1], s[i + 1][1]);
      worst = Math.max(worst, a - qOf(1), qOf(-1) - b);
    }
    ok(r.bands > 380 && worst <= 1, `sin(${k}x)：縦の帯（${r.bands}列）で、帯の上下が ±1 に届く（足りない分の最大 ${worst.toFixed(2)}px）`);
  }
  const r = run((x) => Math.sin(50 * x), false);
  let err = 0;
  for (const s of r.segs) for (const [p, q] of s) err = Math.max(err, Math.abs(q - qOf(Math.sin(50 * uOf(p)))));
  ok(r.bands === 0 && err < 0.01, `sin(50x)：帯にせず、点はすべて曲線の上（ずれ ${err.toExponential(1)}px）`);
  const r2 = run((x) => Math.sin(1 / x), false);
  ok(r2.bands > 0 && r2.segs.every(s => s.every(([p, q]) => Number.isFinite(p) && Number.isFinite(q))), `sin(1/x)：0 の近くは帯（${r2.bands}列）・値はすべて有限`);
}
{ // 打ち消し合い：1/log(1+x)−1/x は x→0 で 1/2 に近づく。x=0 の近くの乱れた値で縦の線を引かない
  const r = run((x) => 1 / Math.log(1 + x) - 1 / x, false);
  const pts = r.segs.flat().filter(([p]) => Math.abs(p - pOf(0)) < 3);
  const worst = Math.max(...pts.map(([, q]) => Math.abs(q - qOf(0.5))));
  ok(pts.length > 0 && worst <= 1, `1/log(1+x)−1/x：x=0 の近くの点はすべて y=1/2 から 1px 以内（${pts.length}点・最大 ${worst.toFixed(2)}px）`);
}
{ // なめらかな関数は変わらない：x^2・x^3 は1本・縦の線なし・丸なし・帯なし
  for (const [n, f] of [['x^2', (x) => x * x], ['x^3', (x) => x ** 3], ['|x|', Math.abs], ['x^(1/3)', Math.cbrt]]) {
    const r = run(f);
    ok(r.segs.length === 1 && r.marks.length === 0 && r.bands === 0, `${n}：1本・丸なし・帯なし（${r.segs.length}・${r.marks.length}・${r.bands}）`);
  }
}

// ---------- Graph：描画の命令と後片付け
{
  const g = new Graph(host());
  g.setExpressions([{ src: 'y=floor(x)', color: '#123456' }]);
  const ops = g.canvas.ctx.ops;
  const arcs = ops.filter(o => o[0] === 'arc').length;
  ok(arcs >= 10, `Graph：floor(x) に端の丸を描く（arc ${arcs}）`);
  ok(g.canvas.getAttribute('role') === 'img' && /floor\(x\)/.test(g.canvas.getAttribute('aria-label')), `Graph：canvas に role="img" と式の名前（${g.canvas.getAttribute('aria-label')}）`);
  g.setExpressions([{ src: 'y=x', hidden: true }]);
  ok(/式なし/.test(g.canvas.getAttribute('aria-label')), 'Graph：隠した式は名前に入れない');
  g.requestDraw();
  const before = cancelled;
  g.destroy();
  ok(cancelled === before + 1 && !g.raf, 'Graph：destroy() で予約した描画を取り消す');
  g.destroy();
  ok(true, 'Graph：destroy() を2回呼んでも例外なし');
  const n = ops.length; g.requestDraw(); g.draw();
  ok(ops.length === n && !g.raf, 'Graph：destroy() のあとは描かない・予約しない');
  ok(!g.ro.on, 'Graph：destroy() で大きさの監視を止める');
}
{
  const g = new Graph3D(host());
  g.setExpressions([{ src: 'z=x^2+y^2' }]);
  ok(g.canvas.getAttribute('role') === 'img' && /z=x\^2\+y\^2/.test(g.canvas.getAttribute('aria-label')), `Graph3D：canvas に role="img" と式の名前（${g.canvas.getAttribute('aria-label')}）`);
  g.ptrs.set(7, { x: 1, y: 1 });
  g.requestDraw();
  const before = cancelled;
  g.destroy(); g.destroy();
  ok(cancelled === before + 1 && !g.raf && g.ptrs.size === 0, 'Graph3D：destroy() で予約を取り消し、指の状態を空に（2回呼んでもよい）');
  const n = g.canvas.ctx.ops.length; g.draw();
  ok(g.canvas.ctx.ops.length === n, 'Graph3D：destroy() のあとは描かない');
}

console.log(`グラフの標本の取り方・後片付け：${pass} 件 OK${fail ? `、${fail} 件失敗` : ''}`);
process.exitCode = fail ? 1 : 0;
