// 反射盤のエンジン 対 khetai（jkugs/khetai、MIT）の対局（2026-11-17）
//   node khetai_bridge/match.js <khetaiの入り口の場所> <対局の組の数> [こちらの 1 手のミリ秒=1000] [khetaiの秒=1] [種=1] [こちらの設定 JSON]
// - 審判（ルール・光・同じ局面 3 回の引き分け・200 手の打ち切り）は反射盤のエンジンがする。khetaiは局面だけを受け取り、手を返す。
// - 初期配置は Classic。最初の 2〜4 手はでたらめ（種で決まる）。1 つの種で色を入れ替えて 2 局＝1 組。
// - khetaiの持ち時間は秒単位（khetaiの作りに合わせた）。こちらは 1 手あたりのミリ秒。かかった時間を両方記録して、公平さを確かめる。
// - khetaiはルール上できない手（スカラベとスフィンクスの入れ替え）を許しているので、その手を選んだ局は「khetaiの反則」として別に数え、得点には入れない。
// - こちらのエンジンを Rust 版にするには、環境変数 RUST_ENGINE に Rust 版の入り口の場所を入れる（2026-11-17「さびつや」）。
//   Rust 版には初期配置からの手の列を毎回渡すので、同じ局面のくり返しの数も JS 版と同じに数える。
// - KHETAI_RESUME=1 なら、出力のファイルにもう 2 局そろっている組は飛ばして、続きから書き足す（ランタイムが切れたとき用）。
// - cfg.setup（classic・imhotep・dynasty）で初期配置を選べる（2026-11-17）。
// - 1 局ごとに棋譜（初期配置からの手の列、最初のでたらめな手も含む）を moves に残す（2026-11-17、負けや引き分けの理由を探すため）。
// - 終わっていない組を作業プロセスが取りに行く。結果は 1 局ずつ <出力>.games.jsonl に書き足す（KHETAI_OUT で場所を変えられる）。
const path = require('path'), fs = require('fs'), { fork, spawn } = require('child_process');
const K = require(path.join(__dirname, '..', 'engine.js'));
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
function dump(g){const o=[];for(let q=0;q<80;q++){const c=g.b[q];if(!c){o.push('--');continue;}let ch=K.LETTER_OF[K.tOf(c)];if(K.pOf(c)===K.SILVER)ch=ch.toLowerCase();o.push(ch+K.oOf(c));}return o.join(' ');}

// khetaiの (始め, 終わり, 回転) を、反射盤の合法手に直す。見つからなければ null（反則）
function mapMove(g, start, end, rot) {
  const ms = g.moves();
  if (start !== end) {
    const c = ms.filter(m => m.from === start && m.to === end);
    return c.length ? c[0] : null;
  }
  const old = K.oOf(g.b[start]);
  for (const m of ms) {
    if (m.from !== start || m.to !== -1) continue;
    g.make(m); const now = g.b[start] ? K.oOf(g.b[start]) : -1; g.unmake();
    if (now === ((old + rot) % 4 + 4) % 4) return m;
  }
  // ファラオなど、回しても形が変わらない駒：回す手があればそれを使う
  const any = ms.find(m => m.from === start && m.to === -1);
  return any || null;
}

const mtext = m => `${m.from},${m.to},${m.rot === 'flip' ? 'f' : m.rot},${m.swap ? 1 : 0}`;
// こちらの Rust 版にも見張りをつける（2026-11-17）。理屈の上では止まらないが、
// 1 手が max(30 秒, 持ち時間の 10 倍) を超えたら起動し直して null を返し、その局は「こちらが止まった」として得点から外す。
function makeLineProc(exe, hangMs) {
  let p, buf = '', waiting = null;
  const start = () => {
    p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] }); buf = '';
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const w = waiting; waiting = null; w && w(line); } });
  };
  start();
  return {
    ask(line) {
      return new Promise(res => {
        const timer = setTimeout(() => { waiting = null; p.kill('SIGKILL'); start(); res(null); }, hangMs);
        waiting = l => { clearTimeout(timer); res(l); };
        p.stdin.write(line + '\n');
      });
    },
    kill() { p.kill(); }
  };
}
// Rust 版に考えさせて、{move, depth} を返す
async function rustThink(rs, g, seq, cfg, ourMs, randSeed) {
  const w = cfg.w || { dist: 0, turns: 0, mirror: 0 };
  // cfg.flags（例 'pvs,null2,qs2'）があれば、Rust 版の技を入れる（2026-11-17）
  const fl = [cfg.flags && cfg.flags !== '-' ? cfg.flags : '', cfg.setup && cfg.setup !== 'classic' ? cfg.setup : ''].filter(Boolean).join(',');
  const line = await rs.ask((fl ? 'x:' + fl + ' ' : '') + [25, ourMs, cfg.w ? 1 : 0, w.dist, w.turns, w.mirror, cfg.order ? 1 : 0, 0, 0, cfg.contempt || 0, randSeed >>> 0, seq.length, ...seq.map(mtext)].join(' '));
  if (line === null) return null;
  const [mt, , depth] = line.split(' ');
  const m = g.moves().find(x => mtext(x) === mt);
  if (!m) throw new Error('Rust 版の答えが合法手でない: ' + line);
  return { move: m, depth: +depth };
}

// khetaiは、まれに 1 手の考えが終わらなくなる（2026-11-17、1 手 1 秒の設定で 17 分以上返ってこなかった）。
// 1 手 KHETAI_HANG_SEC 秒（決めなければ 30 秒）を超えたら、khetaiを起動し直して null を返す。その局は得点から外して別に数える。
const HANG_MS = 1000 * +(process.env.KHETAI_HANG_SEC || 30);
function makeKhetai(exe) {
  let p, buf = '', waiting = null;
  const start = () => {
    p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] }); buf = '';
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const w = waiting; waiting = null; w && w(line); } });
  };
  start();
  return {
    ask(turn, seed, secs, board) {
      return new Promise(res => {
        const timer = setTimeout(() => { waiting = null; p.kill('SIGKILL'); start(); res(null); }, HANG_MS);
        waiting = line => { clearTimeout(timer); res(line); };
        p.stdin.write(`${turn} ${seed} ${secs} 25 ${board}\n`);
      });
    },
    kill() { p.kill(); }
  };
}

async function playGame(kh, seed, oursSilver, cfg, ourMs, khSecs, rs) {
  const r = rng(seed), g = new K.Game(cfg.setup || 'classic'), nOpen = 2 + Math.floor(r() * 3), seq = [];
  // 2026-11-18：最初のでたらめな手で、自分の駒を撃つ手は選ばない（cfg.safeOpen が false のときだけ、前と同じ選び方）
  for (let i = 0; i < nOpen && g.winner < 0; i++) { const ms = cfg.safeOpen === false ? g.moves() : g.openingMoves(); const m = ms[Math.floor(r() * ms.length)]; g.make(m); seq.push(m); }
  const ourSide = oursSilver ? 0 : 1, t = { ours: [], kh: [] }, depth = { ours: [], kh: [] };
  let plies = 0, illegal = null, hang = null, oursHang = null;
  while (g.winner < 0 && plies < 200) {
    if (g.turn === ourSide) {
      const t0 = Date.now();
      const res = rs ? await rustThink(rs, g, seq, cfg, ourMs, seed * 31 + plies)
                     : K.think(g, Object.assign({ maxDepth: 25 }, cfg, { timeMs: ourMs, noise: 0, blunder: 0, rand: rng(seed * 31 + plies) }));
      if (res === null) { oursHang = { ply: plies, board: dump(g) }; break; }
      t.ours.push(Date.now() - t0); depth.ours.push(res.depth);
      g.make(res.move); seq.push(res.move);
    } else {
      const line = await kh.ask(g.turn, (seed * 1000 + plies) >>> 0, khSecs, dump(g));
      if (line === null) { hang = { ply: plies, turn: g.turn, seed: (seed * 1000 + plies) >>> 0, board: dump(g) }; break; }
      const [s, e, rot, d, ms] = line.split(' ').map(Number);
      t.kh.push(ms); depth.kh.push(d);
      const m = mapMove(g, s, e, rot);
      if (!m) { illegal = { ply: plies, start: s, end: e, rot, board: dump(g) }; break; }
      g.make(m); seq.push(m);
    }
    plies++;
  }
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
  const score = (illegal || hang || oursHang) ? null : g.winner === ourSide ? 1 : (g.winner === 0 || g.winner === 1) ? 0 : 0.5;
  return { seed, engine: rs ? 'rust' : 'js', ours_silver: oursSilver, open: nOpen, plies, winner: g.winner, score, illegal, hang, ours_hang: oursHang,
    ms_ours: avg(t.ours), ms_kh: avg(t.kh), depth_ours: avg(depth.ours), depth_kh: avg(depth.kh), max_ms_ours: Math.max(0, ...t.ours), max_ms_kh: Math.max(0, ...t.kh), moves: seq.map(mtext).join(' ') };
}

if (require.main === module) {
  if (process.argv[2] === '--worker') {
    let kh, a, rs = null;
    process.on('message', async m => {
      if (m.init) { a = m; kh = makeKhetai(m.exe); if (process.env.RUST_ENGINE) rs = makeLineProc(path.resolve(process.env.RUST_ENGINE), Math.max(30000, 10 * m.ourMs)); return; }
      if (m.seed === null) { kh.kill(); rs && rs.kill(); process.exit(0); }
      const g1 = await playGame(kh, m.seed, true, a.cfg, a.ourMs, a.khSecs, rs);
      const g2 = await playGame(kh, m.seed, false, a.cfg, a.ourMs, a.khSecs, rs);
      process.send([g1, g2]);
    });
  } else {
    const exe = path.resolve(process.argv[2]), pairs = +process.argv[3] || 2, ourMs = +(process.argv[4] || 1000), khSecs = +(process.argv[5] || 1), s0 = +(process.argv[6] || 1);
    const cfg = JSON.parse(process.argv[7] || '{"w":{"dist":40,"turns":20,"mirror":20},"order":true}');
    const out = process.env.KHETAI_OUT || 'khetai_match';
    const W = Math.max(1, Math.min(pairs, require('os').cpus().length)), t0 = Date.now();
    let next = 0, alive = W; const games = [];
    // 続きから：もう 2 局そろっている組（種）は飛ばす。半端な組の局は捨てて、やり直す
    const done = new Set();
    if (process.env.KHETAI_RESUME === '1' && fs.existsSync(out + '.games.jsonl')) {
      const old = fs.readFileSync(out + '.games.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse), cnt = {};
      old.forEach(x => cnt[x.seed] = (cnt[x.seed] || 0) + 1);
      old.filter(x => cnt[x.seed] === 2).forEach(x => { games.push(x); done.add(x.seed); });
      process.stderr.write(`続きから：${done.size} 組（${games.length} 局）はもう終わっている\n`);
    }
    fs.writeFileSync(out + '.games.jsonl', games.map(x => JSON.stringify(x) + '\n').join(''));
    const seedOf = i => s0 * 100000 + i;
    const nextSeed = () => { while (next < pairs && done.has(seedOf(next))) next++; return next < pairs ? seedOf(next++) : null; };
    for (let w = 0; w < W; w++) {
      const c = fork(__filename, ['--worker']); c.send({ init: true, exe, cfg, ourMs, khSecs });
      const give = () => c.send({ seed: nextSeed() });
      c.on('message', gs => {
        for (const x of gs) { games.push(x); fs.appendFileSync(out + '.games.jsonl', JSON.stringify(x) + '\n'); }
        const sc = games.filter(x => x.score !== null);
        process.stderr.write(`${games.length} 局  こちらの得点率 ${(sc.reduce((s, x) => s + x.score, 0) / Math.max(1, sc.length)).toFixed(3)}  反則 ${games.filter(x => x.illegal).length}  khetaiが止まった ${games.filter(x => x.hang).length}  ${((Date.now() - t0) / 60000).toFixed(1)} 分\n`);
        give();
      });
      c.on('exit', () => {
        if (--alive) return;
        const sc = games.filter(x => x.score !== null), n = sc.length;
        const w_ = sc.filter(x => x.score === 1).length, l_ = sc.filter(x => x.score === 0).length, d_ = n - w_ - l_;
        const s = n ? (w_ + d_ / 2) / n : 0, avg = k => Math.round(games.reduce((a, x) => a + x[k], 0) / Math.max(1, games.length));
        console.log(JSON.stringify({ games: games.length, scored: n, ours_win: w_, draw: d_, ours_loss: l_, ours_score: +s.toFixed(3),
          elo_diff: s > 0 && s < 1 ? Math.round(-400 * Math.log10(1 / s - 1)) : null, khetai_illegal: games.filter(x => x.illegal).length, khetai_hang: games.filter(x => x.hang).length, ours_hang: games.filter(x => x.ours_hang).length,
          ms_ours: avg('ms_ours'), ms_kh: avg('ms_kh'), depth_ours: avg('depth_ours'), depth_kh: avg('depth_kh'), plies: avg('plies'),
          engine: process.env.RUST_ENGINE ? 'rust' : 'js', ourMs, khSecs, cfg, minutes: +((Date.now() - t0) / 60000).toFixed(1) }));
      });
      give();
    }
  }
}
module.exports = { mapMove, playGame };
