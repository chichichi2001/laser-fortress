// ファラオからの逆読み（2026-11-19）
// ファラオから 4 方向に光を逆向きに飛ばす（鏡では、前向きの光と同じ決まりで、向きを逆にして曲がる）。
// 逆向きの光が通る空きマスは「そこを、ファラオへ向かう向きで光が通れば、ファラオに当たる」マス。
// 相手の光（前向き）がそのマスを、直角に横切っていれば、そこに鏡を置けば（置いた鏡が正しい向きなら）光をファラオへ曲げられる＝あと少しで王手。
// 特徴（手番側から）：near_opp＝自分の光が相手のファラオの逆読みのマスを直角に横切る数、near_own＝相手の光が自分のファラオの逆読みのマスを直角に横切る数
const path = require('path');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { W, H, DR, DC, PIECES, tOf, pOf, oOf } = K;
function act(cell, d) { const def = PIECES[tOf(cell)], o = oOf(cell), rel = ((d + 2) % 4 - o + 4) % 4, a = def.faces[rel]; return (a === 'K' || a === 'B') ? a : (a + o) % 4; }
// 逆読み：ファラオのマス k から。返すのは、空きマス → そこを通ってファラオへ向かう前向きの光の向き（複数ありうるのでビットで）
function revMap(b, k) {
  const m = new Map();
  for (let e = 0; e < 4; e++) {
    let r = (k / W) | 0, c = k % W, dir = e;   // dir：逆向きに進む向き（前向きの光は dir の反対向きに進む）
    for (let s = 0; s < 200; s++) {
      r += DR[dir]; c += DC[dir];
      if (r < 0 || r >= H || c < 0 || c >= W) break;
      const q = r * W + c, cell = b[q], fwd = (dir + 2) % 4;
      if (!cell) { m.set(q, (m.get(q) || 0) | (1 << fwd)); continue; }
      // 前向きの光が a で入って fwd で出る a を探す
      let na = -1; for (let a = 0; a < 4; a++) if (act(cell, a) === fwd) { na = a; break; }
      if (na < 0) break;
      dir = (na + 2) % 4;
    }
  }
  return m;
}
function nearCount(tr, rm) {
  let n = 0;
  for (let i = 1; i < tr.path.length; i++) {
    const st = tr.path[i]; if (st.out !== undefined) continue;
    const q = st.r * W + st.c, f = rm.get(q); if (!f) continue;
    const L = st.d; for (let d = 0; d < 4; d++) if ((f >> d) & 1 && (d % 2) !== (L % 2)) { n++; break; }   // 直角に横切る
  }
  return n;
}
function revFeats(g) {
  const me = g.turn, b = g.b, kingAt = [-1, -1];
  for (let q = 0; q < W * H; q++) { const c = b[q]; if (c && PIECES[tOf(c)].king) kingAt[pOf(c)] = q; }
  const tr = [g.tracePath(0), g.tracePath(1)];
  const nearOpp = kingAt[1 - me] >= 0 ? nearCount(tr[me], revMap(b, kingAt[1 - me])) : 0;
  const nearOwn = kingAt[me] >= 0 ? nearCount(tr[1 - me], revMap(b, kingAt[me])) : 0;
  return [nearOpp, nearOwn];
}
module.exports = { revMap, revFeats, act };
