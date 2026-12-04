// 「働いている鏡」（2026-11-19）
// 今の評価は鏡（ピラミッド・スカラベ）の数を、どこにあっても同じに数える。ここでは、どちらかの光を今まさに曲げている鏡を「働いている鏡」として数える。
// 特徴（手番側から）：workMe − workOpp（自分の働いている鏡の数 − 相手の働いている鏡の数）
const path = require('path');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
function workFeats(g) {
  const me = g.turn, w = [0, 0];
  for (const p of [0, 1]) {
    const tr = g.tracePath(p);
    for (let i = 1; i < tr.path.length; i++) { const st = tr.path[i]; if (st.out === undefined) continue; const c = g.b[st.r * K.W + st.c]; const t = K.tOf(c); if (t === 1 || t === 2) w[K.pOf(c)]++; }
  }
  return [w[me] - w[1 - me]];
}
module.exports = { workFeats };
