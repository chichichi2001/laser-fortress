// thrK がゼロでない局面を、どの光がどちらのファラオに当たっているかで分け、その局の結果と並べる
const T = require('./features.js'); const K = T.patch();
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const V2W = { dist: 40, turns: 20, mirror: 20 };
function pickCfg(r){const x=r();if(x<0.35)return{maxDepth:2,w:V2W,contempt:30,noise:Math.floor(r()*60)};if(x<0.65)return{maxDepth:2,w:null,noise:Math.floor(r()*80)};if(x<0.85)return{maxDepth:1,w:r()<0.5?V2W:null,noise:Math.floor(r()*120)};return{maxDepth:3,w:V2W,contempt:30,noise:Math.floor(r()*30)};}
const tally = {}, t0 = Date.now();
for (let seed = 77000001; Date.now() - t0 < 150000; seed += 2) {
  const r = rng(seed), g = new K.Game(), A = pickCfg(r), B = pickCfg(r), ra = rng(seed*7+1), rb = rng(seed*13+5), rows = [];
  const nOpen = 4 + Math.floor(r()*6); for (let i=0;i<nOpen&&g.winner<0;i++){const ms=g.moves();g.make(ms[Math.floor(r()*ms.length)]);}
  let plies = 0;
  while (g.winner < 0 && plies < 200) {
    const f = T.feats(g);
    if (f[2] !== 0) {
      const me = g.turn, cases = [];
      for (let p = 0; p < 2; p++) { const tr = g.tracePath(p); if (tr.hit >= 0 && K.PIECES[K.tOf(g.b[tr.hit])].king) cases.push((p===me?'自分の光が':'相手の光が') + (K.pOf(g.b[tr.hit])===me?'自分の':'相手の') + 'ファラオに'); }
      rows.push({ t: me, f2: f[2], k: cases.join('+'), ply: plies });
    }
    const c = g.turn === 0 ? A : B;
    g.make(K.think(g, Object.assign({ timeMs: 60000, blunder: 0 }, c, { rand: g.turn===0?ra:rb })).move); plies++;
  }
  for (const x of rows) { const y = g.winner===2||g.winner<0?0.5:(g.winner===x.t?1:0); const key = 'f=' + x.f2 + ' ' + x.k + (plies - x.ply <= 1 ? '（次の手で終局）' : '');
    tally[key] = tally[key] || { n: 0, y: 0 }; tally[key].n++; tally[key].y += y; }
}
for (const [k, v] of Object.entries(tally).sort()) console.log(k.padEnd(40), 'n', v.n, '手番側の平均の結果', (v.y / v.n).toFixed(2));
