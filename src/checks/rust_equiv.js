// Rust 版のエンジンが JavaScript 版と同じ答え（手・点数・読めた深さ・ノード数）を返すかの確かめ（2026-11-17）
//   node checks/rust_equiv.js <Rust の入り口> [局面の数=60] [種=1]
// 局面は Classic からでたらめに 0〜60 手指して作る（同じ局面のくり返しの数も引き継ぐように、手の列ごと渡す）。時間切れが起きないように、時間はたっぷり渡す。
const path = require('path'), { execFileSync } = require('child_process');
const K = require(path.join(__dirname, '..', 'engine.js'));
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const mtext = m => `${m.from},${m.to},${m.rot === 'flip' ? 'f' : m.rot},${m.swap ? 1 : 0}`;
const exe = path.resolve(process.argv[2]), NP = +(process.argv[3] || 60), seed = +(process.argv[4] || 1);
const V2W = { dist: 40, turns: 20, mirror: 20 };
const CFGS = [
  { name: '2 手読み', o: { maxDepth: 2 } },
  { name: '4 手読み', o: { maxDepth: 4 } },
  { name: 'つよつよ（3 手＋v2）', o: { maxDepth: 3, w: V2W } },
  { name: 'つやつや（4 手＋v2＋並べ方）', o: { maxDepth: 4, w: V2W, order: true } },
  { name: '5 手＋v2＋並べ方', o: { maxDepth: 5, w: V2W, order: true } },
  { name: '見間違いとうっかり（2 手、noise 80、blunder 0.25）', o: { maxDepth: 2, noise: 80, blunder: 0.25 } },
  { name: 'contempt 30（3 手＋v2）', o: { maxDepth: 3, w: V2W, contempt: 30 } },
  // 2026-11-18：枝を見切る技を JS 版にも移した（ゲームのろけっと用）。Rust 版には x: で同じ技を渡す
  { name: 'PVS（4 手＋v2＋並べ方）', o: { maxDepth: 4, w: V2W, order: true, pvs: true }, x: 'pvs' },
  { name: 'PVS＋null2（5 手）', o: { maxDepth: 5, w: V2W, order: true, pvs: true, nullR: 2 }, x: 'pvs,null2' },
  { name: '静止探索 qs2（3 手）', o: { maxDepth: 3, w: V2W, order: true, qs: 2 }, x: 'qs2' },
  { name: 'ev3（3 手）', o: { maxDepth: 3, w: V2W, order: true, ev3: true }, x: 'ev3' },
  { name: 'ろけっと＋ev3（5 手、pvs,null2,qs2,ev3）', o: { maxDepth: 5, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true }, x: 'pvs,null2,qs2,ev3' },
  { name: 'ろけっと＋ev3w（5 手、ゲームのろけっと）', o: { maxDepth: 5, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, w3: [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28] }, x: 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28' },
  // 2026-11-23：NN の手直し（ゲームの新しい段階用）。Rust 版には HANSHABAN_NN に同じ重み（g2q16）を渡して走らせる
  { name: 'NN（4 手、ろけっと＋nn18,nnq,nnl170）', o: { maxDepth: 4, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, w3: [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28], nn: true, nnPct: 18, nnL: 170 }, x: 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,nn18,nnq,nnl170' },
  { name: 'NN（5 手、ゲームの設定）', o: { maxDepth: 5, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, w3: [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28], nn: true, nnPct: 18, nnL: 170 }, x: 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,nn18,nnq,nnl170' },
  { name: 'NN（4 手、割合 100、切らない）', o: { maxDepth: 4, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, nn: true }, x: 'pvs,null2,qs2,ev3,nn,nnq' },
  { name: 'NN（5 手、割合 100、切らない）', o: { maxDepth: 5, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, nn: true }, x: 'pvs,null2,qs2,ev3,nn,nnq' },
  { name: 'NN＋見間違い（4 手、noise 60）', o: { maxDepth: 4, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, nn: true, nnPct: 18, nnL: 170, noise: 60 }, x: 'pvs,null2,qs2,ev3,nn18,nnq,nnl170' },
  { name: 'ろけっと＋ev3＋見間違い（4 手、noise 60）', o: { maxDepth: 4, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, noise: 60 }, x: 'pvs,null2,qs2,ev3' },
];
const r = rng(seed), pos = [];
while (pos.length < NP) {
  const g = new K.Game(), seq = [], n = Math.floor(r() * 61);
  for (let i = 0; i < n && g.winner < 0; i++) { const ms = g.moves(); const m = ms[Math.floor(r() * ms.length)]; g.make(m); seq.push(m); }
  if (g.winner < 0) pos.push(seq);
}
let bad = 0;
for (const cfg of CFGS.filter(c => !process.env.CFG || c.name.includes(process.env.CFG))) {   // CFG（環境変数）：名前にこの文字を含む設定だけ
  const lines = [], js = [];
  let jsMs = 0;
  pos.forEach((seq, i) => {
    const o = Object.assign({ timeMs: 1e9, noise: 0, blunder: 0, contempt: 0 }, cfg.o), rs = seed * 7919 + i;
    const g = new K.Game(); seq.forEach(m => g.make(m));
    const t0 = Date.now(); const res = K.think(g, Object.assign({}, o, { rand: rng(rs) })); jsMs += Date.now() - t0;
    js.push(`${mtext(res.move)} ${res.score} ${res.depth} ${res.nodes}`);
    const w = o.w || { dist: 0, turns: 0, mirror: 0 };
    lines.push([...(cfg.x ? ['x:' + cfg.x] : []), o.maxDepth, o.timeMs, o.w ? 1 : 0, w.dist, w.turns, w.mirror, o.order ? 1 : 0, o.noise, o.blunder, o.contempt, rs, seq.length, ...seq.map(mtext)].join(' '));
  });
  const t0 = Date.now();
  const rs = execFileSync(exe, { input: lines.join('\n') + '\n', maxBuffer: 1 << 26 }).toString().trim().split('\n');
  const rsMs = Date.now() - t0;
  let same = 0;
  rs.forEach((l, i) => { const x = l.split(' ').slice(0, 4).join(' '); if (x === js[i]) same++; else if (bad++ < 8) console.log('  ちがう', cfg.name, '局面', i, 'JS:', js[i], ' Rust:', x); });
  console.log(`${cfg.name}: ${same}/${pos.length} 一致  かかった時間 JS ${jsMs}ms / Rust ${rsMs}ms（${(jsMs / Math.max(1, rsMs)).toFixed(1)} 倍）`);
}
console.log(bad ? `食い違い ${bad} 件` : 'すべて一致');
process.exit(bad ? 1 : 0);
