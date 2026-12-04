// 自己対戦で局面を集める: node gen.js <分> <出力.jsonl> [種]
// 1 行 = 1 局面 {g: 対局番号, f: 特徴量（手番側から）, y: 手番側の結果 1/0.5/0}
const T = require('./features.js'); const K = T.patch();
const fs = require('fs'); const { fork } = require('child_process');
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const V2W = { dist: 40, turns: 20, mirror: 20 };
function pickCfg(r) {   // いろいろな強さ・癖の AI を混ぜて、局面の種類を広げる
  const x = r();
  if (x < 0.35) return { maxDepth: 2, w: V2W, contempt: 30, noise: Math.floor(r() * 60) };
  if (x < 0.65) return { maxDepth: 2, w: null, noise: Math.floor(r() * 80) };
  if (x < 0.85) return { maxDepth: 1, w: r() < 0.5 ? V2W : null, noise: Math.floor(r() * 120) };
  return { maxDepth: 3, w: V2W, contempt: 30, noise: Math.floor(r() * 30) };
}
function playOne(seed) {
  const r = rng(seed), g = new K.Game(), A = pickCfg(r), B = pickCfg(r), ra = rng(seed * 7 + 1), rb = rng(seed * 13 + 5), rows = [];
  const nOpen = 4 + Math.floor(r() * 6);
  for (let i = 0; i < nOpen && g.winner < 0; i++) { const ms = g.moves(); g.make(ms[Math.floor(r() * ms.length)]); }
  let plies = 0;
  while (g.winner < 0 && plies < 200) {
    rows.push({ t: g.turn, f: Array.from(T.feats(g)) });
    const c = g.turn === 0 ? A : B;
    g.make(K.think(g, Object.assign({ timeMs: 60000, blunder: 0 }, c, { rand: g.turn === 0 ? ra : rb })).move); plies++;
  }
  const out = rows.map(x => ({ g: seed, f: x.f, y: g.winner === 2 || g.winner < 0 ? 0.5 : (g.winner === x.t ? 1 : 0) }));
  return { out, winner: g.winner, plies };
}
if (process.argv[2] === '--worker') {
  process.on('message', ({ until, seed0, step, file }) => {
    let seed = seed0, games = 0, pos = 0, dec = 0;
    while (Date.now() < until) {
      const { out, winner } = playOne(seed); seed += step; games++; pos += out.length; if (winner === 0 || winner === 1) dec++;
      fs.appendFileSync(file, out.map(o => JSON.stringify({ g: o.g, f: o.f.map(v => Math.round(v * 1000) / 1000), y: o.y })).join('\n') + '\n');
    }
    process.send({ games, pos, dec }); process.exit(0);
  });
} else {
  const min = +process.argv[2] || 1, file = process.argv[3] || 'data/pos.jsonl', s0 = +process.argv[4] || 1;
  fs.mkdirSync(require('path').dirname(file), { recursive: true });
  const until = Date.now() + min * 60000, W = 2, t0 = Date.now();
  Promise.all([...Array(W)].map((_, w) => new Promise(res => { const c = fork(__filename, ['--worker']); c.on('message', res); c.send({ until, seed0: s0 * 1000000 + w + 1, step: W, file: file + '.' + w }); })))
    .then(rs => { const s = rs.reduce((a, x) => ({ games: a.games + x.games, pos: a.pos + x.pos, dec: a.dec + x.dec }), { games: 0, pos: 0, dec: 0 });
      console.log(`games ${s.games} decisive ${s.dec} positions ${s.pos} minutes ${((Date.now() - t0) / 60000).toFixed(1)}`); });
}
