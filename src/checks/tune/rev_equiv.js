// 逆読みの特徴が JS 版（features_rev.js）と Rust 版（rev_feats、"r:" で聞く）で同じになるかの確かめ
//   node checks/tune/rev_equiv.js <対局.games.jsonl>:<setup> ...（局面は各局の全部の手から 1 手ごと）
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const K = require(path.join(__dirname, '..', '..', 'engine.js')), R = require('./features_rev.js');
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const Q = [];
for (const spec of process.argv.slice(2)) {
  const [file, setup] = spec.split(':');
  for (const l of fs.readFileSync(file, 'utf8').trim().split('\n').slice(0, +(process.env.GAMES || 30))) {
    const mv = JSON.parse(l).moves.trim().split(/\s+/), g = new K.Game(setup);
    for (let i = 0; i < mv.length; i++) { if (g.winner >= 0) break; Q.push({ setup, seq: mv.slice(0, i), js: R.revFeats(g).join(' ') }); g.make(g.moves().find(x => mt(x) === mv[i])); }
  }
}
const out = execFileSync(RUST, { input: Q.map(q => `r: ${q.setup} ${q.seq.length} ${q.seq.join(' ')}`).join('\n') + '\nquit\n', maxBuffer: 1e9 }).toString().trim().split('\n');
let ok = 0, nz = 0; out.forEach((l, i) => { if (l === Q[i].js) ok++; else if (ok + 1 > i - 5) console.log('ちがう', Q[i].setup, Q[i].seq.length, 'JS', Q[i].js, 'Rust', l); if (Q[i].js !== '0 0') nz++; });
console.log(`局面 ${Q.length}  一致 ${ok}  （どちらかがゼロでない局面 ${nz}）`);
