// 熱サイクルの計算：空気標準サイクル（オットー・ディーゼル・ブレイトン）、ヒートポンプと冷凍機、先細ノズル。単位は SI（温度は K）
export const FILE_VERSION = '0.1.0';
export const RA = 287;   // 空気の気体定数 J/(kg·K)

// 閉じた一回りの4つの状態と、1 kg あたりの熱・仕事。比熱は一定の理想気体
//   状態 1→2 圧縮、2→3 加熱、3→4 膨張、4→1 放熱。x：圧縮比（ブレイトンは圧力比）。ec・et：圧縮機・タービンの断熱効率（ブレイトンだけ）
export function gasCycle({ c = 'otto', x, T1, T3, k = 1.4, p1 = 1e5, ec = 1, et = 1 }) {
  const cv = RA / (k - 1), cp = k * cv, v1 = RA * T1 / p1, P = (p, T) => ({ p, T, v: RA * T / p }), V = (v, T) => ({ v, T, p: RA * T / v });
  let S, q, out, wc, wt;
  if (c === 'brayton') {
    const r = x ** ((k - 1) / k), T2 = T1 + T1 * (r - 1) / ec, T4 = T3 - et * T3 * (1 - 1 / r), p2 = p1 * x;
    S = [P(p1, T1), P(p2, T2), P(p2, T3), P(p1, T4)]; q = cp * (T3 - T2); out = cp * (T4 - T1); wc = cp * (T2 - T1); wt = cp * (T3 - T4);
  } else {
    const v2 = v1 / x, T2 = T1 * x ** (k - 1), s2 = V(v2, T2);
    if (c === 'otto') { const T4 = T3 / x ** (k - 1); S = [V(v1, T1), s2, V(v2, T3), V(v1, T4)]; q = cv * (T3 - T2); out = cv * (T4 - T1); } else {
      const v3 = v2 * T3 / T2, T4 = T3 * (v3 / v1) ** (k - 1); S = [V(v1, T1), s2, V(v3, T3), V(v1, T4)]; q = cp * (T3 - T2); out = cv * (T4 - T1);
    }
    wc = cv * (T2 - T1); wt = q - out + wc;
  }
  let s = 0; S.forEach((a, i) => { if (i) { const b = S[i - 1]; s += cp * Math.log(a.T / b.T) - RA * Math.log(a.p / b.p); } a.s = s; });   // 状態 1 を 0 とする
  const w = q - out, ok = T3 > S[1].T;   // 圧縮だけで T3 を超えると、熱を加えられない
  return { S, q, out, w, wc, wt, eta: ok ? w / q : NaN, carnot: 1 - T1 / T3, mep: c === 'brayton' ? NaN : w / (v1 - S[1].v), ok, cv, cp };
}
// 描くための途中の点。i 番目の過程（0：圧縮 … 3：放熱）。損失のある過程は、両端を結ぶポリトロープ変化で表す（途中は目安）
export function path(R, i, n = 40) {
  const a = R.S[i], b = R.S[(i + 1) % 4], r = [];
  for (let j = 0; j <= n; j++) { const f = j / n, v = a.v * (b.v / a.v) ** f, p = a.p * (b.p / a.p) ** f, T = p * v / RA; r.push({ p, v, T, s: a.s + R.cp * Math.log(T / a.T) - RA * Math.log(p / a.p) }); }
  return r;
}
// ヒートポンプ（use = heat：高温側へ渡す熱 Q）・冷凍機（cool：低温側から奪う熱 Q）。f：可逆の場合に対する割合。TL・TH は K
export function heatPump({ use = 'heat', TL, TH, Q, f = 1 }) {
  const rev = (use === 'heat' ? TH : TL) / (TH - TL), cop = rev * f, W = Q / cop, QH = use === 'heat' ? Q : Q + W, QL = QH - W;
  return { rev, cop, W, QH, QL, Sgen: QH / TH - QL / TL };
}
// 先細ノズル（可逆断熱）。背圧が臨界圧力より低いと、出口で音速になり、流量はそれ以上増えない
export function nozzle({ p0, T0, pb, A, k = 1.4 }) {
  const crit = (2 / (k + 1)) ** (k / (k - 1)), choked = pb <= crit * p0, p = choked ? crit * p0 : pb, T = T0 * (p / p0) ** ((k - 1) / k), V = Math.sqrt(2 * k * RA / (k - 1) * (T0 - T)), a = Math.sqrt(k * RA * T), rho = p / (RA * T);
  return { crit, choked, p, T, V, a, M: V / a, rho, m: rho * V * A };
}
