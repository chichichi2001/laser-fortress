// Rust 版どうしの SPRT（2026-11-17、枝を見切る技を 1 つずつ確かめるため）
//   node checks/rs_sprt.js '<A の技>' '<B の技>' [1 手のミリ秒=300] [elo0=0] [elo1=20] [最大局数=3000] [種=1] [出力の頭]
//   技は Rust 版の行の頭に付ける形（pvs / null2 / lmr をカンマでつなぐ）。何も入れないなら '-'。例：'pvs,null2' '-'
// 両方とも つやつやの設定（v2 の評価＋手の並べ方、深さの上限なし）で、同じ持ち時間。審判は JS 版のエンジン（光・同じ局面 3 回の引き分け・200 手で打ち切り）。
// 1 つの種で色を入れ替えて 2 局（最初の 4 手はでたらめ）。判定は checks/sprt.js と同じ（2 局の組で数える。最低 30 組までは判定しない。α = β = 0.05）。
// 局は「終わっていない局を作業プロセスが取りに行く」方式で、判定は種の順番に組を足していくので、同じ結果の列なら同じところで止まる。
// 環境変数 NOSTOP=1 なら判定で止めず最大局数まで指す（学びのデータ集め用）。
// <出力の頭>.games.jsonl に 1 局ずつ書き足す。同じファイルがあれば、もう終わった局は飛ばして続きから（ランタイムが切れたとき用）。
const path = require('path'), fs = require('fs'), { fork, spawn } = require('child_process');
const K = require(path.join(__dirname, '..', 'engine.js'));
// 判定の計算は checks/sprt.js と同じ（そちらは評価の調整用の大きなファイルまで読み込むので、必要な分だけ写した）
const S = (() => {
  const expScore = elo => 1 / (1 + Math.pow(10, -elo / 400));
  function llrPairs(pairs, elo0, elo1) {
    const n = pairs.length; if (n === 0) return 0;
    const m = pairs.reduce((a, x) => a + x, 0) / n, v = pairs.reduce((a, x) => a + (x - m) ** 2, 0) / n;
    if (v <= 0) return 0;
    const s0 = expScore(elo0), s1 = expScore(elo1);
    return n * (s1 - s0) * (2 * m - s0 - s1) / (2 * v);
  }
  function bounds(alpha, beta) { return { lo: Math.log(beta / (1 - alpha)), hi: Math.log((1 - beta) / alpha) }; }
  return { expScore, llrPairs, bounds };
})();
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const mtext = m => `${m.from},${m.to},${m.rot === 'flip' ? 'f' : m.rot},${m.swap ? 1 : 0}`;
// SETUP（環境変数）：初期配置（classic・imhotep・dynasty）。2026-11-18 に足した。Rust 版には同じ名前を技として渡す
const SETUP = process.env.SETUP || 'classic';
// NOPASS（環境変数、2026-11-19）：ルールの変種「ファラオのパスなし」で指す。最初のでたらめな手からもパスを除く（技の文字に nopass も入れること）
const NOPASS = !!process.env.NOPASS;
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));

// B_ENV（環境変数、2026-11-23）：「名前=値,名前=値」。あれば B の側だけ別のプロセスで、この環境変数を足して走らせる（例 HANSHABAN_OLDZ=1 で前の鍵の作り方とくらべる）
const B_ENV = process.env.B_ENV ? Object.fromEntries(process.env.B_ENV.split(',').map(x => x.split('='))) : null;
function proc(extra) {
  const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, extra || {}) }); let buf = '', res = null;
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); const r = res; res = null; r && r(l); } });
  return { ask: l => new Promise(r => { res = r; p.stdin.write(l + '\n'); }), kill: () => p.kill() };
}
async function play(rs, A, B, ms, seed, aSilver) {
  const g = new K.Game(SETUP), op = rng(seed), seq = [];
  for (let i = 0; i < 4 && g.winner < 0; i++) { const mv = NOPASS ? g.openingMoves().filter(m => !(m.to === -1 && m.rot === 0 && K.PIECES[K.tOf(g.b[m.from])].king)) : g.openingMoves(); const m = mv[Math.floor(op() * mv.length)]; g.make(m); seq.push(m); }   // 自分の駒を撃つ手・勝負がつく手は選ばない（2026-11-18）
  let plies = 0; const dep = { a: [], b: [] };
  while (g.winner < 0 && plies < 200) {
    const aT = (g.turn === 0) === aSilver, f0 = aT ? A : B, f = SETUP === 'classic' ? f0 : (f0 === '-' ? SETUP : f0 + ',' + SETUP);
    // 2026-11-26（強さをそろえる対照）：B_MS があれば B だけ持ち時間を変える
    const line = await (rs.b && !aT ? rs.b : (rs.a || rs)).ask(`${f === '-' ? '' : 'x:' + f + ' '}25 ${!aT && process.env.B_MS ? +process.env.B_MS : ms} 1 40 20 20 1 0 0 0 ${(seed * 31 + plies) >>> 0} ${seq.length} ${seq.map(mtext).join(' ')}`);
    const [mt, , d] = line.split(' ');
    const m = g.moves().find(x => mtext(x) === mt);
    if (!m) throw new Error('Rust 版の答えが合法手でない: ' + line);
    g.make(m); seq.push(m); (aT ? dep.a : dep.b).push(+d); plies++;
  }
  const aSide = aSilver ? 0 : 1, avg = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : 0;
  return { score: g.winner === aSide ? 1 : g.winner === 1 - aSide ? 0 : 0.5, plies, winner: g.winner, depth_a: avg(dep.a), depth_b: avg(dep.b), moves: seq.map(mtext).join(' ') };
}

if (require.main === module) {
  if (process.argv[2] === '--worker') {
    let a, rs;
    process.on('message', async m => {
      if (m.init) { a = m; rs = B_ENV ? { a: proc(), b: proc(B_ENV) } : proc(); return; }
      if (m.job === null) { if (rs.a) { rs.a.kill(); rs.b.kill(); } else rs.kill(); process.exit(0); }
      const j = m.job; process.send({ i: j.i, r: Object.assign({ i: j.i, seed: j.seed, a_silver: j.aSilver }, await play(rs, a.A, a.B, a.ms, j.seed, j.aSilver)) });
    });
  } else {
    const A = process.argv[2], B = process.argv[3], ms = +(process.argv[4] || 300), elo0 = +(process.argv[5] ?? 0), elo1 = +(process.argv[6] ?? 20);
    const maxGames = +(process.argv[7] || 3000), s0 = +(process.argv[8] || 1), out = process.argv[9] || `rs_sprt_${A}_vs_${B}`.replace(/[^\w.-]/g, '_');
    const MIN_PAIRS = +(process.env.SPRT_MIN_PAIRS || 30), b = S.bounds(0.05, 0.05), t0 = Date.now();
    const jobs = []; for (let k = 0; jobs.length < maxGames; k++) jobs.push({ i: jobs.length, seed: s0 * 100000 + k, aSilver: true }, { i: jobs.length + 1, seed: s0 * 100000 + k, aSilver: false });
    const res = new Array(jobs.length);
    if (fs.existsSync(out + '.games.jsonl')) for (const l of fs.readFileSync(out + '.games.jsonl', 'utf8').trim().split('\n').filter(Boolean)) { const r = JSON.parse(l); if (r.i < res.length) res[r.i] = r; }
    const already = res.filter(Boolean).length; if (already) process.stderr.write(`続きから：${already} 局はもう終わっている\n`);
    let next = 0, done = false, prefix = 0, w = 0, d = 0, l = 0, plies = 0, da = 0, db = 0; const pairs = [], kids = [];
    const finish = verdict => {
      if (done) return; done = true; kids.forEach(c => c.kill());
      const n = w + d + l, sc = n ? (w + 0.5 * d) / n : 0, elo = sc > 0 && sc < 1 ? -400 * Math.log10(1 / sc - 1) : NaN;
      const pm = pairs.length ? pairs.reduce((x, y) => x + y, 0) / pairs.length : 0, pv = pairs.length > 1 ? pairs.reduce((x, y) => x + (y - pm) ** 2, 0) / (pairs.length - 1) : 0, se = Math.sqrt(pv / Math.max(1, pairs.length));
      const e = x => x > 0 && x < 1 ? Math.round(-400 * Math.log10(1 / x - 1)) : null;
      const summary = { A, B, ms, verdict, games: n, pairs_0_025_05_075_1: [0, 0.25, 0.5, 0.75, 1].map(v => pairs.filter(x => x === v).length), win: w, draw: d, loss: l,
        score: +sc.toFixed(3), elo: Math.round(elo), elo_95: [e(pm - 1.96 * se), e(pm + 1.96 * se)], llr: +S.llrPairs(pairs, elo0, elo1).toFixed(2), bounds: [+b.lo.toFixed(2), +b.hi.toFixed(2)], elo0, elo1,
        plies: n ? Math.round(plies / n) : 0, depth_a: n ? +(da / n).toFixed(2) : 0, depth_b: n ? +(db / n).toFixed(2) : 0, minutes: +((Date.now() - t0) / 60000).toFixed(1) };
      fs.writeFileSync(out + '.summary.json', JSON.stringify(summary, null, 1));
      console.log(JSON.stringify(summary)); process.exit(0);
    };
    const advance = () => {
      while (prefix + 1 < jobs.length && res[prefix] && res[prefix + 1]) {   // 種の順番に、2 局の組ごとに足す
        for (const r of [res[prefix], res[prefix + 1]]) { const s = r.score; if (s === 1) w++; else if (s === 0) l++; else d++; plies += r.plies; da += r.depth_a; db += r.depth_b; }
        pairs.push((res[prefix].score + res[prefix + 1].score) / 2); prefix += 2;
        const L = S.llrPairs(pairs, elo0, elo1);
        if (prefix % 20 === 0) process.stderr.write(`${prefix} 局  ${w} 勝 ${d} 分 ${l} 敗  LLR ${L.toFixed(2)}（${b.lo.toFixed(2)}〜${b.hi.toFixed(2)}）  ${((Date.now() - t0) / 60000).toFixed(1)} 分\n`);
        // NOSTOP=1：判定で止めず、最大局数まで指す（同じエンジンどうしの対局で学びのデータを集めるとき用、2026-11-22）
        if (!process.env.NOSTOP && pairs.length >= MIN_PAIRS && L >= b.hi) return finish('H1');
        if (!process.env.NOSTOP && pairs.length >= MIN_PAIRS && L <= b.lo) return finish('H0');
        if (prefix >= maxGames) return finish('none');
      }
    };
    advance();
    const W = Math.max(1, require('os').cpus().length);
    for (let k = 0; k < W && !done; k++) {
      const c = fork(__filename, ['--worker']); kids.push(c); c.send({ init: true, A, B, ms });
      const give = () => { while (next < jobs.length && res[next]) next++; if (!done && next < jobs.length) c.send({ job: jobs[next++] }); else c.send({ job: null }); };
      c.on('message', m => { res[m.i] = m.r; fs.appendFileSync(out + '.games.jsonl', JSON.stringify(m.r) + '\n'); advance(); if (!done) give(); });
      give();
    }
  }
}
