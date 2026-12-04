// ブヘンが建つ前と後で何が変わるか（2026-11-20）
//   node checks/fortress/buhen_signals.js <手の列のファイル> <名前>  → 1 手ごとの量を JSON 行で
// 守る側＝赤（作者）、攻める側＝銀（ろけっと）。
//  checks：銀の手番の局面で、「指したあと、赤がパスすれば次に赤のファラオを撃てる」銀の手の数（王手の数）
//  safe：赤の手番の局面で、「指したあと、銀がすぐには赤のファラオを撃てない」赤の手の数、と赤の手の総数
//  near：赤のファラオのまわり 8 マスにある赤の駒の数（うちアヌビス）
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const mv = fs.readFileSync(process.argv[2], 'utf8').trim().split(/\s+/), name = process.argv[3];
const g = new K.Game();
function passMove(p) { return g.moves().find(m => m.to === -1 && m.rot === 0 && K.PIECES[K.tOf(g.b[m.from])].king && K.pOf(g.b[m.from]) === p); }
function feats() {
  const o = { ply: g.hist.length, turn: g.turn };
  let kq = -1; for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && K.PIECES[K.tOf(c)].king && K.pOf(c) === 1) kq = q; }
  let near = 0, nearA = 0; const r0 = kq / 10 | 0, c0 = kq % 10;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const r = r0 + dr, c = c0 + dc; if (r < 0 || r > 7 || c < 0 || c > 9) continue; const x = g.b[r * 10 + c]; if (x && K.pOf(x) === 1) { near++; if (K.tOf(x) === 3) nearA++; } }
  o.near = near; o.nearA = nearA;
  const ms = g.moves();
  if (g.turn === 0) {
    let checks = 0;
    for (const m of ms) { g.make(m); if (g.winner < 0) { const pm = passMove(1); if (pm) { g.make(pm); if (g.winner < 0 && g.kingShots(0).length) checks++; g.unmake(); } } g.unmake(); }
    o.checks = checks; o.moves = ms.length;
  } else {
    let safe = 0;
    for (const m of ms) { g.make(m); if (g.winner < 0 && g.kingShots(0).length === 0) safe++; g.unmake(); }
    o.safe = safe; o.moves = ms.length;
  }
  return o;
}
const out = [feats()];
for (const s of mv) { const m = g.moves().find(x => mt(x) === s); g.make(m); if (g.winner >= 0) break; out.push(feats()); }
for (const o of out) console.log(JSON.stringify(Object.assign({ game: name }, o)));
