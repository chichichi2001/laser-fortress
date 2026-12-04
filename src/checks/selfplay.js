// 強い自己対戦で局面を集める（2026-11-16）：Texel 法の 2 周目・偽の引き分けの答え合わせ・いつかの NN 版の材料
//   node checks/selfplay.js <分> <出力の頭（例 out/selfplay）> [種=1]
// 出力：
//   <頭>.pos.<作業番号>.jsonl … 1 行＝1 局面 {g: 局の番号, p: 手数, t: 手番, b: 盤（80 マスを 2 桁の 16 進で並べた文字列）, f: tune/features.js の特徴 9 つ（手番側から）,
//                                 s: その局面で指した側の探索の点数, y: 手番側から見た最終の結果 1/0.5/0, y200: 200 手で打ち切ったときの結果}
//   <頭>.games.<作業番号>.jsonl … 1 行＝1 局 {g, A, B: 段階, open: でたらめの手数, plies, winner（600 手まで）, winner200（200 手で打ち切ったとき）,
//                                 at200: 200 手目の局面の平衡の量（最後に駒が取られてからの手数、両方の光の曲がる回数、光と相手のファラオの距離、次の 1 手で撃てる手の数）}
// 対局：強い段階（つやつや・つよつよ・つよい・かしこい）から 2 つ選ぶ。局ごとの変化は、最初の 4〜9 手のでたらめと、うっかり（0〜3% の手をでたらめに）でつける。
// ノイズは使わない（評価の差が小さい 4 手読みでは、ノイズで枝刈りが効かなくなり 1 手が 10 倍遅くなった）。600 手で引き分け。
// 終わっていない局を作業プロセスが取りに行く方式。局の中身は局の番号（種）だけで決まる。
const path = require('path');
const T = require(path.join(__dirname, 'tune', 'features.js')); const K = T.patch();
const fs = require('fs'); const { fork } = require('child_process');
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const POOL = ['d4wo', 'd3w', 'd4', 'd2w'];
const hex = b => Array.from(b, v => v.toString(16).padStart(2, '0')).join('');

function equilibrium(g, sinceCapture) {     // 200 手目の局面の、平衡の調べと同じ量
  const kingAt = [-1, -1];
  for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && K.PIECES[K.tOf(c)].king) kingAt[K.pOf(c)] = q; }
  const side = [0, 1].map(p => {
    const tr = g.tracePath(p), k = kingAt[1 - p]; let turns = 0, best = 99;
    for (let i = 1; i < tr.path.length; i++) { const st = tr.path[i]; if (st.out !== undefined) turns++;
      if (k >= 0) { const d = Math.abs(st.r - ((k / 10) | 0)) + Math.abs(st.c - (k % 10)); if (d < best) best = d; } }
    return { turns, dist: best === 99 ? null : best, shots: g.kingShots(p).length };
  });
  return { since_capture: sinceCapture, silver: side[0], red: side[1] };
}

function playOne(gid) {
  const r = rng(Math.imul(gid ^ 0x5bd1e995, 2654435761) >>> 0), g = new K.Game();   // 続き番号の種は最初の乱数が似るので、かき混ぜてから使う
  for (let i = 0; i < 8; i++) r();
  const A = POOL[Math.floor(r() * POOL.length)], B = POOL[Math.floor(r() * POOL.length)];
  const nA = Math.floor(r() * 4) / 100, nB = Math.floor(r() * 4) / 100, ra = rng(gid * 7 + 1), rb = rng(gid * 13 + 5);
  const nOpen = 4 + Math.floor(r() * 6);
  for (let i = 0; i < nOpen && g.winner < 0; i++) { const ms = g.moves(); g.make(ms[Math.floor(r() * ms.length)]); }
  const rows = []; let plies = 0, winner200 = null, at200 = null, sinceCap = 0;
  while (g.winner < 0 && plies < 600) {
    if (plies === 200) { winner200 = -1; at200 = equilibrium(g, sinceCap); }
    const lv = K.LEVELS.find(l => l.id === (g.turn === 0 ? A : B));
    const o = K.levelOpts(lv, g.turn === 0 ? ra : rb); o.noise = 0; o.blunder = g.turn === 0 ? nA : nB; o.timeMs = 5000; o.order = true;   // 並べ方は同じ深さの点数を変えない（速くなるだけ）
    const res = K.think(g, o);
    rows.push({ p: g.hist.length, t: g.turn, b: hex(g.b), f: Array.from(T.feats(g), v => Math.round(v * 1000) / 1000), s: res.score });
    const before = g.b.filter(Boolean).length;
    g.make(res.move); plies++;
    sinceCap = g.b.filter(Boolean).length < before ? 0 : sinceCap + 1;
  }
  if (winner200 === null) winner200 = g.winner === 0 || g.winner === 1 ? g.winner : 2;   // 200 手より前に終わった局
  const yOf = (w, t) => (w === 0 || w === 1) ? (w === t ? 1 : 0) : 0.5;
  for (const x of rows) { x.g = gid; x.y = yOf(g.winner, x.t); x.y200 = yOf(winner200 === -1 ? 2 : winner200, x.t); }
  return { rows, game: { g: gid, A, B, blunderA: nA, blunderB: nB, open: nOpen, plies, winner: g.winner, winner200, at200 } };
}

if (require.main === module) {
  if (process.argv[2] === '--worker') {
    let out;
    process.on('message', m => {
      if (m.init) { out = m.out; return; }
      if (m.gid === null) process.exit(0);
      const { rows, game } = playOne(m.gid);
      fs.appendFileSync(out + '.pos.' + m.w + '.jsonl', rows.map(x => JSON.stringify(x)).join('\n') + '\n');
      fs.appendFileSync(out + '.games.' + m.w + '.jsonl', JSON.stringify(game) + '\n');
      process.send({ plies: game.plies, winner: game.winner, winner200: game.winner200, n: rows.length });
    });
  } else {
    const minutes = +process.argv[2] || 1, out = process.argv[3] || 'selfplay', s0 = +(process.argv[4] || 1);
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    const W = Math.max(1, require('os').cpus().length), until = Date.now() + minutes * 60000, t0 = Date.now();
    let next = 0, games = 0, pos = 0, alive = W; const tally = { decided200: 0, draw200_decided600: 0, draw200_draw600: 0 };
    for (let w = 0; w < W; w++) {
      const c = fork(__filename, ['--worker']); c.send({ init: true, out });
      const give = () => c.send({ gid: Date.now() < until ? s0 * 1000000 + (next++) : null, w });
      c.on('message', m => {
        games++; pos += m.n;
        if (m.winner200 === 0 || m.winner200 === 1) tally.decided200++;
        else if (m.winner === 0 || m.winner === 1) tally.draw200_decided600++; else tally.draw200_draw600++;
        if (games % 10 === 0) process.stderr.write(`${games} 局  ${pos} 局面  ${JSON.stringify(tally)}  ${((Date.now() - t0) / 60000).toFixed(1)} 分\n`);
        give();
      });
      c.on('exit', () => { if (--alive === 0) console.log(JSON.stringify({ games, positions: pos, tally, minutes: +((Date.now() - t0) / 60000).toFixed(1) })); });
      give();
    }
  }
}
module.exports = { playOne };
