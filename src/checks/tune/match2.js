// 重みつき評価どうしの対局: node match2.js '<A>' '<B>' [局数] [種]
// A, B は {maxDepth, contempt, full: {...重み}} または {maxDepth, w: {dist,turns,mirror}, contempt}
const T = require('./features.js'); const K = T.patch();
const { fork } = require('child_process');
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
function opts(c, r) { const o = Object.assign({ maxDepth: 2, timeMs: 60000, noise: 0, blunder: 0, contempt: 0 }, c, { rand: r }); if (c.full) o.w = { full: c.full }; return o; }
function play(A, B, seed, aSilver) {
  const g = new K.Game(), op = rng(seed), ra = rng(seed * 7 + 1), rb = rng(seed * 13 + 5);
  for (let i = 0; i < 4 && g.winner < 0; i++) { const ms = g.moves(); g.make(ms[Math.floor(op() * ms.length)]); }
  let plies = 0;
  while (g.winner < 0 && plies < 200) { const aT = (g.turn === 0) === aSilver; g.make(K.think(g, opts(aT ? A : B, aT ? ra : rb)).move); plies++; }
  const aSide = aSilver ? 0 : 1;
  return { score: g.winner === aSide ? 1 : g.winner === 1 - aSide ? 0 : 0.5, plies };
}
if (process.argv[2] === '--worker') {
  process.on('message', ({ A, B, jobs }) => { process.send(jobs.map(j => play(A, B, j.seed, j.aSilver))); process.exit(0); });
} else {
  const A = JSON.parse(process.argv[2]), B = JSON.parse(process.argv[3]), n = +process.argv[4] || 100, s0 = +process.argv[5] || 1, jobs = [];
  for (let k = 0; k < n / 2; k++) jobs.push({ seed: s0 * 10000 + k, aSilver: true }, { seed: s0 * 10000 + k, aSilver: false });
  const parts = [0, 1].map(w => jobs.filter((_, i) => i % 2 === w)), t0 = Date.now();
  Promise.all(parts.map(p => new Promise(res => { const c = fork(__filename, ['--worker']); c.on('message', res); c.send({ A, B, jobs: p }); })))
    .then(rs => { const g = rs.flat(), sc = g.reduce((s, x) => s + x.score, 0) / g.length;
      const w = g.filter(x => x.score === 1).length, l = g.filter(x => x.score === 0).length, d = g.length - w - l;
      const se = Math.sqrt(g.reduce((s, x) => s + (x.score - sc) ** 2, 0) / g.length / g.length);
      const elo = sc <= 0 || sc >= 1 ? NaN : -400 * Math.log10(1 / sc - 1);
      console.log(JSON.stringify({ A: process.argv[2], B: process.argv[3], n: g.length, score: +sc.toFixed(3), ci95: +(1.96 * se).toFixed(3), win: w, loss: l, draw: d, elo: Math.round(elo), plies: Math.round(g.reduce((s, x) => s + x.plies, 0) / g.length), sec: Math.round((Date.now() - t0) / 1000) })); });
}
