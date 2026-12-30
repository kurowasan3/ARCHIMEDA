// ポンプの運転点（揚程曲線と管路の交点、並列・直列・回転数）と、吸込みの条件（有効 NPSH）。画面に依らない計算
export const FILE_VERSION = '0.1.0';
export const G = 9.81;

// 揚程曲線 H = H0 − aQ²（Q は L/s、H は m）を、台数・つなぎ方・回転数の比 s で変えたもの。相似則で H0 は s² 倍、a は変わらない
export function curve({ H0, a, how = 'one', s = 1 }) { const A = s * s * H0; return how === 'par' ? { A, B: a / 4 } : how === 'ser' ? { A: 2 * A, B: 2 * a } : { A, B: a }; }
// 運転点。管路に必要な揚程 z ＋ rQ²。eta はポンプ効率（0〜1）、rho は密度
export function operate({ H0, a, z, r, eta, how = 'one', s = 1, rho = 1000 }) {
  const { A, B } = curve({ H0, a, how, s }); if (!(A > z)) return { ok: false, A, B, Q: 0, H: A };
  const Q = Math.sqrt((A - z) / (B + r)), H = z + r * Q * Q, P = rho * G * Q / 1e3 * H / eta, each = how === 'par' ? { Q: Q / 2, H } : how === 'ser' ? { Q, H: H / 2 } : { Q, H };
  return { ok: true, A, B, Q, H, P, loss: r * Q * Q, each, e: rho * G * H / eta / 3600 };   // e：1 m³ を送る電力量 [Wh/m³]
}

// 水の飽和蒸気圧 [kPa]（バックの式）と密度 [kg/m³]（0〜100 ℃、1気圧）
export const vapor = (t) => 0.61121 * Math.exp((18.678 - t / 234.5) * (t / (257.14 + t)));
export const density = (t) => 1000 * (1 - (t + 288.9414) / (508929.2 * (t + 68.12963)) * (t - 3.9863) ** 2);
// 有効 NPSH [m] と、必要 NPSH ＋ 余裕 を満たすポンプの高さの上限 [m]。pa：水面の圧力（絶対圧 kPa）、z：水面からポンプまでの高さ、hl：吸込み管の損失
export function suction({ t, pa, z, hl, req, m }) { const pv = vapor(t), rho = density(t), head = (pa - pv) * 1e3 / (rho * G), av = head - z - hl; return { pv, rho, head, av, zmax: head - hl - req - m, boil: av <= 0, ok: av >= req + m - 1e-9, short: av < req }; }
