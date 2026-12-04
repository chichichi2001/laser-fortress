// 差し替えた評価が、今の評価（w なし・V2W）と同じ点数になるか
const T = require('./features.js'); const K = T.patch();
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const r = rng(3); let n = 0, bad = 0; const V2W = { dist: 40, turns: 20, mirror: 20 };
for (let gi = 0; gi < 50; gi++) { const g = new K.Game();
  for (let ply = 0; ply < 120 && g.winner < 0; ply++) {
    const a = g.evaluate(null), b = g.evaluate({ full: T.BASE });
    const c = g.evaluate(V2W), d = g.evaluate({ full: T.V2 });
    n++; if (Math.abs(a - b) > 1e-9 || Math.abs(c - d) > 1e-9) { bad++; if (bad < 4) console.log('mismatch', a, b, c, d); }
    const ms = g.moves(); g.make(ms[Math.floor(r() * ms.length)]); } }
console.log('positions', n, 'mismatches', bad);
