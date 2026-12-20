// 組み立てたモデルの点検・保存・リンク。画面に依らない（tests/lab_model.test.mjs）
import { Mech } from './mech.js';
export const FILE_VERSION = '0.1.0';
export const SAVE_KEY = 'archimeda.models.v1';   // 端末の中だけ（学習記録とは別。同期しない）
const LIM = { nodes: 40, bodies: 30, springs: 30, gears: 20 };
const num = (v, lo, hi, d) => { const x = typeof v === 'number' ? v : NaN; return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const okId = (s) => typeof s === 'string' && /^[A-Za-z0-9]{1,8}$/.test(s);

// 外から来たモデル（リンク・保存領域）を、知っている項目だけの正しい形に直す。直せなければ null
export function clean(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.nodes) || !Array.isArray(m.bodies)) return null;
  const ids = new Set(), nodes = [];
  for (const n of m.nodes.slice(0, LIM.nodes)) { if (!n || !okId(n.id) || ids.has(n.id)) continue; const x = num(n.x, -20, 20, null), y = num(n.y, -20, 20, null); if (x === null || y === null) continue; ids.add(n.id); const o = { id: n.id, x, y }; if (n.fix) o.fix = 1; else if (n.slide != null) o.slide = num(n.slide, -180, 180, 0); nodes.push(o); }
  const bid = new Set(), bodies = [];
  for (const b of m.bodies.slice(0, LIM.bodies)) {
    if (!b || !okId(b.id) || bid.has(b.id) || !['link', 'disc', 'mass'].includes(b.type) || !Array.isArray(b.nodes)) continue;
    const ns = [...new Set(b.nodes)].filter(x => ids.has(x)); if (ns.length < (b.type === 'link' ? 2 : 1)) continue;
    const o = { id: b.id, type: b.type, nodes: b.type === 'link' ? ns.slice(0, 3) : b.type === 'mass' ? ns.slice(0, 1) : ns.slice(0, 8), m: num(b.m, 0.001, 1000, 1) };
    if (b.type === 'disc') { o.r = num(b.r, 0.01, 5, 0.2); if (b.z != null) o.z = Math.round(num(b.z, 6, 400, 20)); }
    if (b.lock) o.lock = 1; if (b.ring) o.ring = 1; if (b.w0) o.w0 = num(b.w0, -100, 100, 0); if (b.roll != null) o.roll = num(b.roll, -80, 80, 0);
    bid.add(o.id); bodies.push(o);
  }
  const springs = (Array.isArray(m.springs) ? m.springs : []).slice(0, LIM.springs).filter(s => s && ids.has(s.a) && ids.has(s.b) && s.a !== s.b).map(s => ({ a: s.a, b: s.b, k: num(s.k, 0, 1e6, 100), c: num(s.c, 0, 1e5, 0), L0: num(s.L0, 0, 40, 0.5) }));
  const disc = (x) => bodies.some(b => b.id === x && b.type === 'disc');
  const gears = (Array.isArray(m.gears) ? m.gears : []).slice(0, LIM.gears).filter(g => g && g.a !== g.b && disc(g.a) && disc(g.b)).map(g => ({ a: g.a, b: g.b, ...(g.inner ? { inner: 1 } : {}) }));
  const motor = m.motor && bid.has(m.motor.body) ? (m.motor.T != null ? { body: m.motor.body, T: num(m.motor.T, -1e4, 1e4, 1) } : { body: m.motor.body, w: num(m.motor.w, -50, 50, 2) }) : null;
  return { g: num(m.g, 0, 30, 9.81), cr: num(m.cr, 0, 100, 0), nodes, bodies, springs, gears, motor };
}
// 短くまとめて URL に入れる
export function encode(m) { const r = (x) => +(+x).toFixed(4), c = clean(m); return btoa(JSON.stringify(c, (k, v) => (typeof v === 'number' ? r(v) : v))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export function decode(s) { try { return s.length > 20000 ? null : clean(JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')))); } catch { return null; } }
export function loadAll(ls) { try { const a = JSON.parse(ls.getItem(SAVE_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => x && typeof x.name === 'string').map(x => ({ name: x.name.slice(0, 40), t: +x.t || 0, model: clean(x.model) })).filter(x => x.model) : []; } catch { return []; } }
export function saveAll(ls, list) { try { ls.setItem(SAVE_KEY, JSON.stringify(list.slice(0, 50))); return true; } catch { return false; } }

// 動かす前の点検。st: 'ok' | 'warn' | 'ng'
export function diagnose(m) {
  const out = [];
  if (!m.bodies.length) return { dof: null, msgs: [['warn', '部品がありません。「リンク」「円板・歯車」「質点」のどれかを置いてください。']] };
  const N = new Map(m.nodes.map(n => [n.id, n])), B = new Map(m.bodies.map(b => [b.id, b]));
  for (const b of m.bodies) if (b.type === 'link') { const [p, q] = b.nodes.map(x => N.get(x)); if (Math.hypot(p.x - q.x, p.y - q.y) < 1e-3) out.push(['ng', '長さが 0 のリンクがあります。']); }
  for (const g of m.gears) { const a = B.get(g.a), b = B.get(g.b), p = N.get(a.nodes[0]), q = N.get(b.nodes[0]), d = Math.hypot(p.x - q.x, p.y - q.y), want = g.inner ? b.r - a.r : a.r + b.r; if (Math.abs(d - want) > 0.02 * Math.abs(want)) out.push(['ng', `かみ合う歯車の中心距離が合っていません（いま ${d.toFixed(3)} m、半径の${g.inner ? '差' : '和'}は ${want.toFixed(3)} m）。`]); }
  if (out.some(x => x[0] === 'ng')) return { dof: null, msgs: out };
  const s = new Mech(m), dof = s.dof;
  if (!m.nodes.some(n => n.fix) && !m.nodes.some(n => n.slide != null)) out.push(['warn', '固定点がありません。全体が落ちていきます。']);
  if (dof === 0) out.push(['warn', '自由度 0：動けない構造（骨組み）です。']);
  else if (m.motor && m.motor.w != null && dof === 1) out.push(['ok', '自由度 1：原動節の動きで、全体の動きが1通りに決まります。']);
  else if (dof === 1) out.push(['ok', '自由度 1：1つの角度か位置で、全体の形が決まります。']);
  else out.push(['ok', `自由度 ${dof}：${m.motor ? '原動節を動かしても、残りは力の釣り合いで動きます。' : '重力やばねの力で動きます。'}`]);
  return { dof, msgs: out };
}
