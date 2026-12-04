// Texel 法の 3 周目の局面集め（2026-11-19）
//   node checks/tune/gen_games.js <出力.jsonl> <setup>:<対局.games.jsonl> ...
// ろけっと系どうしの SPRT などの対局（200ms 前後、強い側どうし、引き分けが多い）から、10 手目から 3 手ごとに局面を拾う。
// 特徴は engine.js の features3（ev3 と同じ 12 個、手番側から）。y＝その局の最後の結果を手番側から見たもの（1／0.5／0）。
// 1 行＝1 局面 {g: 局の番号（ファイルをまたいで通し）, s: 配置, p: 手数, f, y}
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const REVF = process.env.REV ? require('./features_rev.js').revFeats : null;
const WORKF = process.env.WORK ? require('./features_mirror.js').workFeats : null;
const WALLF = process.env.WALL ? require('./features_wall.js').wallFeats : null;   // WALL=1 なら「壁を背にした駒」の 3 つ（features_wall.js）を後ろに足す   // WORK=1 なら「働いている鏡」の差（features_mirror.js）をさらに後ろに足す   // REV=1 なら、ファラオからの逆読みの 2 つの特徴（features_rev.js）を後ろに足す
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const out = process.argv[2]; fs.writeFileSync(out, '');
let gid = 0, npos = 0;
for (const spec of process.argv.slice(3)) {
  const [setup, file] = spec.split(':');
  const lines = [];
  for (const l of fs.readFileSync(file, 'utf8').trim().split('\n')) {
    const r = JSON.parse(l); if (!r.moves) continue; gid++;
    const res = r.winner === 0 ? [1, 0] : r.winner === 1 ? [0, 1] : [0.5, 0.5];
    const g = new K.Game(setup), mv = r.moves.trim().split(/\s+/);
    for (let i = 0; i < mv.length; i++) {
      if (i >= 10 && (i - 10) % 3 === 0 && g.winner < 0) { lines.push(JSON.stringify({ g: gid, s: setup, p: i, f: g.features3().concat(REVF ? REVF(g) : [], WORKF ? WORKF(g) : [], WALLF ? WALLF(g) : []), y: res[g.turn] })); npos++; }
      g.make(g.moves().find(x => mt(x) === mv[i]));
    }
  }
  fs.appendFileSync(out, lines.join('\n') + '\n');
  process.stderr.write(`${path.basename(file)} まで：${gid} 局 ${npos} 局面\n`);
}
