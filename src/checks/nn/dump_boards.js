// 問題集の局面を「id 盤（160 桁の 16 進） 手番」のタブ区切りにする（NN に点数をつけさせる用、2026-11-21）
//   node checks/nn/dump_boards.js <問題.jsonl> ... > 出力.tsv
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
for (const f of process.argv.slice(2)) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
  const r = JSON.parse(l); const g = new K.Game(r.setup === 'classic' ? undefined : r.setup);
  for (const s of r.moves) g.make(g.moves().find(x => mt(x) === s));
  let b = ''; for (let q = 0; q < 80; q++) b += (g.b[q] & 255).toString(16).padStart(2, '0');
  console.log([r.id, b, g.turn].join('\t'));
}
