// 壁を背にした駒（2026-11-19）
// ピラミッドは、鏡でない 2 つの面に光が当たったときだけ壊れる。その面のとなりが盤の外なら、光はそちらからは来られない（壁を背にしている）。
// 特徴（手番側から）：
//   wallFaces：自分のピラミッドの「壁を背にした弱い面」の数 − 相手の同じ数（0〜2 面／枚）
//   wallSafe ：弱い面が 2 つとも壁を背にしたピラミッド（盤の隅、取られない）の数 − 相手の同じ数
//   exposed  ：自分のピラミッドの弱い面のうち、となりが空きマスか相手の駒の面の数 − 相手の同じ数（光が来うる面）
const path = require('path');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { W, H, DR, DC, PIECES, tOf, pOf, oOf } = K;
function killSides(cell) {   // 駒の弱い面が向いている向き（盤の上での向き 0〜3）
  const def = PIECES[tOf(cell)], o = oOf(cell), out = [];
  for (let rel = 0; rel < 4; rel++) if (def.faces[rel] === 'K') out.push((rel + o) % 4);
  return out;
}
function wallFeats(g) {
  const me = g.turn, wf = [0, 0], ws = [0, 0], ex = [0, 0];
  for (let q = 0; q < W * H; q++) {
    const c = g.b[q]; if (!c || tOf(c) !== 1) continue;   // ピラミッドだけ
    const p = pOf(c), r = (q / W) | 0, col = q % W; let wall = 0;
    for (const s of killSides(c)) {
      const r2 = r + DR[s], c2 = col + DC[s];
      if (r2 < 0 || r2 >= H || c2 < 0 || c2 >= W) { wall++; continue; }
      const n = g.b[r2 * W + c2]; if (!n || pOf(n) !== p) ex[p]++;
    }
    wf[p] += wall; if (wall === 2) ws[p]++;
  }
  return [wf[me] - wf[1 - me], ws[me] - ws[1 - me], ex[me] - ex[1 - me]];
}
module.exports = { wallFeats, killSides };
