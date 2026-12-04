// 図 1 の局面を書き出す（dynasty の 1 秒の SPRT の i=12、60 手目の暗殺と 62 手目の当て）
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'src', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const [setup, file, gi, ply] = process.argv.slice(2);
const gm = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse).find(x => x.i === +gi);
const g = new K.Game(setup === 'classic' ? undefined : setup), mv = gm.moves.split(' '), out = { a_silver: gm.a_silver, frames: [] };
const snap = (label, extra) => out.frames.push(Object.assign({ label, b: Array.from(g.b), turn: g.turn }, extra || {}));
for (let i = 0; i < mv.length; i++) {
  const m = g.moves().find(x => mt(x) === mv[i]);
  if (i === +ply) snap('before', { move: m });
  if (i === +ply + 2) snap('before2', { move: m });
  const p = g.turn; g.make(m); const r = g.hist[g.hist.length - 1];
  if (i === +ply) snap('after', { cap: r.cap });
  if (i === +ply + 1) snap('reply', { move: m, cap: r.cap });
  if (i === +ply + 2) { const b = Array.from(g.b); if (r.cap >= 0) g.b[r.cap] = r.capCell; const tr = g.tracePath(p); out.frames.push({ label: 'shot', b, cap: r.cap, capCell: r.capCell, path: tr.path, hit: tr.hit, mover: p }); if (r.cap >= 0) g.b[r.cap] = 0; break; }
}
console.log(JSON.stringify(out));
