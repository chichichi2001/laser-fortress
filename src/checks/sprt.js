// SPRT（逐次確率比検定）で「A は B より強いか」を、はっきりした時点で対局を止めて決める（2026-11-16）
//   node checks/sprt.js '<A>' '<B>' [elo0=0] [elo1=20] [最大局数=2000] [種=1]
//   既定では 2 局の組で数える（ペンタノミアル）。環境変数 SPRT_COUNT=games で 1 局ずつ数える（2026-11-16 の最初の版）
//   A, B は tune/match2.js と同じ形：{maxDepth, w:{dist,turns,mirror}, contempt, noise} または {maxDepth, full:{...重み}}
// 問い：H0「A の Elo 差は elo0」と H1「A の Elo 差は elo1」のどちらに近いか。誤り率は α = β = 0.05。
//   LLR が上の境目 ln((1−β)/α) を越えたら H1（強くなった）、下の境目 ln(β/(1−α)) を下回ったら H0（強くなっていない）で止める。
// LLR は Stockfish の変更の判定（fishtest）と同じ考え方の、正規分布で近づけた形（勝ち・引き分け・負けの 3 つから得点の平均と分散を出す）。
// 局は「終わっていない局を作業プロセスが取りに行く」方式。判定は種の順番に足していくので、何度回しても同じ局数で止まる。
// 1 つの種で色を入れ替えて 2 局指す（開始 4 手はでたらめ）。200 手で引き分け。
const path = require('path');
const T = require(path.join(__dirname, 'tune', 'features.js')); const K = T.patch();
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

// ---- 判定（ほかから使えるように分けておく） ----
const expScore = elo => 1 / (1 + Math.pow(10, -elo / 400));
function llr(w, d, l, elo0, elo1) {      // 勝ち・引き分け・負けの数から LLR
  const n = w + d + l; if (n === 0) return 0;
  const m = (w + 0.5 * d) / n, v = (w * (1 - m) ** 2 + d * (0.5 - m) ** 2 + l * (0 - m) ** 2) / n;
  if (v <= 0) return 0;                  // 全部同じ結果のうちは判定しない
  const s0 = expScore(elo0), s1 = expScore(elo1);
  return n * (s1 - s0) * (2 * m - s0 - s1) / (2 * v);
}
// 2 局を 1 組で数える版（ペンタノミアル）。組の得点 0 / 0.5 / 1 / 1.5 / 2 を 2 で割った「組の平均」を 1 つの単位にする。
// 同じ種で色を入れ替えた 2 局は序盤の運が打ち消し合うので、ばらつきが小さくなり、少ない局数で止まりやすい。
// pairs = 組の平均（0, 0.25, 0.5, 0.75, 1）の配列
function llrPairs(pairs, elo0, elo1) {
  const n = pairs.length; if (n === 0) return 0;
  const m = pairs.reduce((a, x) => a + x, 0) / n, v = pairs.reduce((a, x) => a + (x - m) ** 2, 0) / n;
  if (v <= 0) return 0;
  const s0 = expScore(elo0), s1 = expScore(elo1);
  return n * (s1 - s0) * (2 * m - s0 - s1) / (2 * v);
}
function bounds(alpha, beta) { return { lo: Math.log(beta / (1 - alpha)), hi: Math.log((1 - beta) / alpha) }; }
// 結果の列（得点 1 / 0.5 / 0）を前から足していき、止まるところを返す
function sequential(scores, elo0, elo1, alpha, beta, maxGames) {
  const b = bounds(alpha, beta); let w = 0, d = 0, l = 0;
  for (let i = 0; i < scores.length && i < maxGames; i++) {
    const s = scores[i]; if (s === 1) w++; else if (s === 0) l++; else d++;
    const L = llr(w, d, l, elo0, elo1);
    if (L >= b.hi) return { verdict: 'H1', n: i + 1, w, d, l, llr: L };
    if (L <= b.lo) return { verdict: 'H0', n: i + 1, w, d, l, llr: L };
  }
  return { verdict: 'none', n: w + d + l, w, d, l, llr: llr(w, d, l, elo0, elo1) };
}

if (require.main === module) {
  if (process.argv[2] === '--worker') {
    let A, B;
    process.on('message', m => { if (m.init) { A = m.A; B = m.B; return; } if (m.job === null) process.exit(0);
      const j = m.job; process.send({ i: j.i, r: play(A, B, j.seed, j.aSilver) }); });
  } else {
    const A = JSON.parse(process.argv[2]), B = JSON.parse(process.argv[3]);
    const elo0 = +(process.argv[4] ?? 0), elo1 = +(process.argv[5] ?? 20), maxGames = +(process.argv[6] || 2000), s0 = +(process.argv[7] || 1);
    const alpha = 0.05, beta = 0.05, b = bounds(alpha, beta), t0 = Date.now();
    var PENTA = process.env.SPRT_COUNT !== 'games';
    var MIN_PAIRS = +(process.env.SPRT_MIN_PAIRS || 30);   // 最低 30 組（60 局）までは判定しない   // 既定は 2 局の組で数える。SPRT_COUNT=games で 1 局ずつ（前の版）
    const jobs = []; for (let k = 0; jobs.length < maxGames; k++) jobs.push({ i: jobs.length, seed: s0 * 100000 + k, aSilver: true }, { i: jobs.length + 1, seed: s0 * 100000 + k, aSilver: false });
    const res = new Array(jobs.length), W = 2, kids = []; let next = 0, done = false, prefix = 0, w = 0, d = 0, l = 0, plies = 0; const pairs = [];
    const finish = verdict => { if (done) return; done = true; kids.forEach(c => c.kill());
      const n = w + d + l, sc = n ? (w + 0.5 * d) / n : 0, elo = sc > 0 && sc < 1 ? -400 * Math.log10(1 / sc - 1) : NaN;
      const pc = [0, 0.25, 0.5, 0.75, 1].map(v => pairs.filter(x => x === v).length);
      console.log(JSON.stringify({ verdict, counting: PENTA ? 'pairs' : 'games', games: n, pairs_0_025_05_075_1: pc, win: w, draw: d, loss: l, score: +sc.toFixed(3), elo: Math.round(elo), llr: +(PENTA ? llrPairs(pairs, elo0, elo1) : llr(w, d, l, elo0, elo1)).toFixed(2), bounds: [+b.lo.toFixed(2), +b.hi.toFixed(2)], elo0, elo1, plies: n ? Math.round(plies / n) : 0, sec: Math.round((Date.now() - t0) / 1000) })); process.exit(0); };
    for (let k = 0; k < W; k++) {
      const c = fork(__filename, ['--worker']); kids.push(c); c.send({ init: true, A, B });
      const give = () => { if (next < jobs.length) c.send({ job: jobs[next++] }); else c.send({ job: null }); };
      c.on('message', m => {
        res[m.i] = m.r;
        while (prefix + 1 < jobs.length && res[prefix] && res[prefix + 1]) {   // 種の順番に、2 局の組ごとに足す（決定論的に止まる）
          for (const r of [res[prefix], res[prefix + 1]]) { const s = r.score; if (s === 1) w++; else if (s === 0) l++; else d++; plies += r.plies; }
          pairs.push((res[prefix].score + res[prefix + 1].score) / 2); prefix += 2;
          const L = PENTA ? llrPairs(pairs, elo0, elo1) : llr(w, d, l, elo0, elo1);
          if (prefix % 50 === 0) process.stderr.write(`${prefix} games  W ${w} D ${d} L ${l}  LLR ${L.toFixed(2)} (${b.lo.toFixed(2)}..${b.hi.toFixed(2)})  ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
          // 組が少ないうちは分散の見積もりがあてにならない（4 組で LLR 9.8 が出た）ので、最低 MIN_PAIRS 組までは判定しない
          if (pairs.length >= MIN_PAIRS && L >= b.hi) return finish('H1');
          if (pairs.length >= MIN_PAIRS && L <= b.lo) return finish('H0');
          if (prefix >= maxGames) return finish('none');
        }
        give();
      });
      give();
    }
  }
}
module.exports = { llr, llrPairs, bounds, sequential, expScore };
