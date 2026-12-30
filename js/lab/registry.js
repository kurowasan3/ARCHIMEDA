// 実験室の一覧。中身（計算と画面）は開いたときに読み込む
const I = (d) => `<svg viewBox="0 0 32 32">${d}</svg>`;
export const FILE_VERSION = '0.1.0';
export const LABS = [
  { id: 'mech', name: '機構と剛体の運動', desc: 'リンク・歯車・ばねを画面で組み立てて動かす', icon: I('<path d="M5 25L11 11L24 14L27 25"/><circle cx="5" cy="25" r="2"/><circle cx="11" cy="11" r="2"/><circle cx="24" cy="14" r="2"/><circle cx="27" cy="25" r="2"/>'), load: () => import('./view-mech.js') },
  { id: 'beam', name: 'はり・軸の応力', desc: 'せん断力図・曲げモーメント図・応力とひずみ・応力円', icon: I('<path d="M3 11h26v5H3z M16 2v7 M13.500 6.500L16 9l2.500-2.500 M6 16l-3 7h6z M26 16l-3 7h6z"/>'), load: () => import('./view-beam.js') },
  { id: 'joint', name: 'はめあいと溶接継手', desc: 'すき間としめしろ、圧入で伝わるトルク、すみ肉溶接の応力', icon: I('<path d="M3 12h26 M3 20h26 M10 5h12v7H10z M10 20h12v7H10z"/>'), load: () => import('./view-joint.js') },
  { id: 'fem', name: '有限要素法（FEM）', desc: '板を描いて支え、力をかけ、変形と応力を解く', icon: I('<path d="M4 6h24v8H14v14H4z M12 6v22 M20 6v8 M4 14h10 M4 21h10"/>'), load: () => import('./view-fem.js') },
  { id: 'heat', name: '熱伝導・熱交換', desc: '板の温度の広がり、放熱フィン、熱交換器、ふく射、対流', icon: I('<path d="M4 26h24 M8 22c-3-4 3-6 0-11 M16 22c-3-4 3-6 0-11 M24 22c-3-4 3-6 0-11"/>'), load: () => import('./view-heat.js') },
  { id: 'cycle', name: '熱サイクルとノズル', desc: '機関・ガスタービンの効率、ヒートポンプ、気体の噴き出し', icon: I('<path d="M4 4v24h24 M9 7c1 9 5 14 15 16 M9 7c6 1 13 5 15 16"/>'), load: () => import('./view-cycle.js') },
  { id: 'flow', name: '流れ', desc: '物体まわりの速度・圧力・流線、管の圧力損失、ポンプ', icon: I('<circle cx="16" cy="16" r="4.500"/><path d="M2 9c8 0 9-3 14-3s6 3 14 3 M2 23c8 0 9 3 14 3s6-3 14-3 M2 16h7 M23 16h7"/>'), load: () => import('./view-flow.js') },
  { id: 'vib', name: '振動と共振', desc: '減衰・共振曲線・動吸振器・固有振動の形', icon: I('<path d="M2 16c2-14 5-14 7 0s5 11 7 0 4-8 6 0 3 4 4 0 2-2 4 0"/>'), load: () => import('./view-vib.js') },
  { id: 'digital', name: '標本化と計算機制御', desc: '飛び飛びに測った振動の見かけ、制御の周期と安定', icon: I('<path d="M3 22c4-16 8-16 13-6s9 10 13-6"/><circle cx="6" cy="13" r="1.800"/><circle cx="16" cy="16" r="1.800"/><circle cx="26" cy="17" r="1.800"/>'), load: () => import('./view-digital.js') },
  { id: 'opt', name: '設計の比較と最適化', desc: '条件を変えて性能を比べ、最もよい寸法や形を探す', icon: I('<path d="M4 4v24h24 M8 9c3 10 9 14 19 15"/><circle cx="13" cy="18.500" r="2.200"/>'), load: () => import('./view-opt.js') },
];
