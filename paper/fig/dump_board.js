// 盤の図（初期配置と要塞の例）の局面を書き出す（2026-12-04、最後の見直しの「盤の図がない」への直し）
//   node paper/fig/dump_board.js <buhen_positions.jsonl> <pi> > paper/fig/board.json
//   a：Classic の初期配置。b：人の問題集の局面 pi（攻める側の手番）。守る側のファラオにつながる固まりと、攻める側の光の今の道筋も書き出す。
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'src', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const [posf, pi] = process.argv.slice(2);
const p = fs.readFileSync(posf, 'utf8').split('\n').filter(Boolean).map(JSON.parse).find(x => x.pi === +pi);
const g0 = new K.Game();
const g = new K.Game(p.setup === 'classic' ? undefined : p.setup);
for (const t of p.moves) g.make(g.moves().find(x => mt(x) === t));
const att = 1 - p.def, tr = g.tracePath(att);
console.log(JSON.stringify({ initial: Array.from(g0.b), pos: { b: Array.from(g.b), def: p.def, att, turn: g.turn, ply: p.ply, src: p.src, path: tr.path, hit: tr.hit } }));
