// SPSA（同時摂動確率近似）でエンジンの数値を合わせる（2026-11-17）
//   node checks/spsa.js <設定.json> <記録.jsonl>
// 設定.json の例：
//   { "params": [ { "name": "contempt", "init": 0, "min": -50, "max": 300, "c": 30 } ],
//     "flags": "pvs,null2,qs2",            ← 合わせる側の技（w3_0〜w3_11 を合わせるなら ev3 の重みも渡る）
//     "ms": 100,                           ← 合わせる側の 1 手のミリ秒
//     "opponent": { "flags": "pvs,null2,qs2", "ms": 25, "contempt": 0 },   ← 相手（同じ相手と、+ 側・− 側の両方が戦う）
//     名前は contempt・w3_0〜w3_11・dc（勝っているときの引き分けの罰、評価の %）・rep（同じ局面 2 回目の罰）・nn（NN の直しの強さ、%。HANSHABAN_NN に網を渡す）
//     "depth": 4 を書くと、時間ではなく深さで揃える（opponent にも "depth" を書ける。2026-11-21）
//     "iters": 300, "lr": 0.5, "A": 30, "seed": 1,
//     "setups": ["classic", "imhotep", "dynasty"] }   ← 省略すると Classic だけ。並べると、k 回目は setups[k % 長さ] で指す（2026-11-18、配置ごとのヤマ張りを避けるため）
// 1 回（iteration）の流れ：
//   δ を ±1 からでたらめに選び、c_k = c / k^0.101 で、θ+ = θ + c_k δ と θ− = θ − c_k δ を作る（範囲で切り、整数に丸める）。
//   θ+ と θ− が、同じ相手と、同じ最初のでたらめな手（4 手）で、色を入れ替えて 2 局ずつ戦う（合わせて 4 局）。
//   Δ = （θ+ の得点率）−（θ− の得点率）。θ ← θ + lr_k · c_k · Δ · δ、lr_k = lr · ((A+1)/(A+k))^0.602（Stockfish の fishtest と同じ形）。
// 相手を固定するのは、contempt のように「相手より強いときに効く」数値は、自分どうしでは合わせられないため。
// 記録.jsonl に 1 回ごとの θ・Δ・結果を書き足す。同じファイルがあれば、最後の θ と回数から続ける（ランタイムが切れたとき用）。
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const K = require(path.join(__dirname, '..', 'engine.js'));
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const mtext = m => `${m.from},${m.to},${m.rot === 'flip' ? 'f' : m.rot},${m.swap ? 1 : 0}`;
// ev3 の重みの初めの値（engine-rs の W3 と同じ並び）
const W3 = [100, 100, 94, 400, -884, -200, -10, -34, 3, 46, 10, -32];

function pool(n) {
  const procs = [], queue = [];
  for (let i = 0; i < n; i++) {
    const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }), w = { p, buf: '', res: null, busy: false };
    p.stdout.on('data', d => { w.buf += d; let j; while ((j = w.buf.indexOf('\n')) >= 0) { const l = w.buf.slice(0, j); w.buf = w.buf.slice(j + 1); const r = w.res; w.res = null; w.busy = false; r(l); kick(); } });
    procs.push(w);
  }
  function kick() { for (const w of procs) { if (w.busy || !queue.length) continue; const [line, res] = queue.shift(); w.busy = true; w.res = res; w.p.stdin.write(line + '\n'); } }
  return { ask: line => new Promise(res => { queue.push([line, res]); kick(); }), close() { procs.forEach(w => w.p.kill()); } };
}
// 1 つの側の設定 → Rust 版に渡す行の頭と contempt
function sideLine(side, seq, plies, seed, setup) {
  const fl = side.flags && side.flags !== '-' ? side.flags.split(',') : [];
  if (setup && setup !== 'classic') fl.push(setup);
  if (side.w3) fl.push('w3=' + side.w3.join('/'));
  if (side.extra) fl.push(...side.extra);
  const lim = side.depth ? `${side.depth} 36000000` : `25 ${side.ms}`;   // depth があれば深さを揃える（時間は事実上なし。2026-11-21）
  return `${fl.length ? 'x:' + fl.join(',') + ' ' : ''}${lim} 1 40 20 20 1 0 0 ${side.contempt || 0} ${(seed * 31 + plies) >>> 0} ${seq.length} ${seq.join(' ')}`;
}
// A と B が 1 局。A の得点（1 / 0.5 / 0）
async function play(P, A, B, seed, aSilver, setup) {
  const g = new K.Game(setup || 'classic'), op = rng(seed), seq = [];
  for (let i = 0; i < 4 && g.winner < 0; i++) { const mv = g.openingMoves(); const m = mv[Math.floor(op() * mv.length)]; g.make(m); seq.push(mtext(m)); }   // 自分の駒を撃つ手・勝負がつく手は選ばない（2026-11-18）
  let plies = 0;
  while (g.winner < 0 && plies < 200) {
    const aT = (g.turn === 0) === aSilver, l = await P.ask(sideLine(aT ? A : B, seq, plies, seed, setup));
    const mt = l.split(' ')[0], m = g.moves().find(x => mtext(x) === mt);
    if (!m) throw new Error('Rust 版の答えが合法手でない: ' + l);
    g.make(m); seq.push(mt); plies++;
  }
  const aSide = aSilver ? 0 : 1;
  return g.winner === aSide ? 1 : g.winner === 1 - aSide ? 0 : 0.5;
}
// θ（名前→値）から、合わせる側の設定を作る
function sideOf(cfg, th) {
  const s = { flags: cfg.flags, ms: cfg.ms, depth: cfg.depth, contempt: 0 };
  const w3 = W3.slice(); let anyW = false;
  for (const p of cfg.params) {
    if (p.name === 'contempt') s.contempt = th[p.name];
    else if (p.name.startsWith('w3_')) { w3[+p.name.slice(3)] = th[p.name]; anyW = true; }
    else if (p.name === 'dc' || p.name === 'rep') s.extra = (s.extra || []).concat(p.name + Math.round(th[p.name]));   // 式の contempt（2026-11-17）
    else if (p.name === 'nn') s.extra = (s.extra || []).concat('nn' + Math.max(1, Math.round(th[p.name])));   // NN の直しの強さ（%）。nn0 は「全部」の意味になるので 1 より下にしない（2026-11-21）
    else throw new Error('合わせられない名前: ' + p.name);
  }
  if (anyW) s.w3 = w3;
  return s;
}

(async () => {
  const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), log = process.argv[3];
  const iters = cfg.iters || 300, lr = cfg.lr ?? 0.5, A = cfg.A ?? Math.round(iters / 10), seed0 = cfg.seed || 1;
  let th = Object.fromEntries(cfg.params.map(p => [p.name, p.init])), k0 = 0;
  if (fs.existsSync(log)) { const L = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean); if (L.length) { const last = JSON.parse(L[L.length - 1]); th = last.theta; k0 = last.k; process.stderr.write(`続きから：${k0} 回目まで終わっている\n`); } }
  const P = pool(+(process.env.WORKERS || require('os').cpus().length)), t0 = Date.now();
  const opp = cfg.opponent;
  for (let k = k0 + 1; k <= iters; k++) {
    const r = rng(seed0 * 1000003 + k), ck = {}, d = {}, tp = {}, tm = {};
    for (const p of cfg.params) {
      d[p.name] = r() < 0.5 ? -1 : 1; ck[p.name] = p.c / Math.pow(k, 0.101);
      const clip = v => Math.max(p.min, Math.min(p.max, Math.round(v)));
      tp[p.name] = clip(th[p.name] + ck[p.name] * d[p.name]); tm[p.name] = clip(th[p.name] - ck[p.name] * d[p.name]);
    }
    const SP = sideOf(cfg, tp), SM = sideOf(cfg, tm), gs = seed0 * 100000 + k, su = cfg.setups ? cfg.setups[k % cfg.setups.length] : 'classic';
    const [p1, p2, m1, m2] = await Promise.all([play(P, SP, opp, gs, true, su), play(P, SP, opp, gs, false, su), play(P, SM, opp, gs, true, su), play(P, SM, opp, gs, false, su)]);
    const delta = (p1 + p2) / 2 - (m1 + m2) / 2, lrk = lr * Math.pow((A + 1) / (A + k), 0.602);
    for (const p of cfg.params) th[p.name] = Math.max(p.min, Math.min(p.max, th[p.name] + lrk * ck[p.name] * delta * d[p.name]));
    fs.appendFileSync(log, JSON.stringify({ k, setup: su, theta: th, plus: tp, minus: tm, res: [p1, p2, m1, m2], delta }) + '\n');
    if (k % 10 === 0 || k === iters) process.stderr.write(`${k}/${iters} 回  θ ${JSON.stringify(Object.fromEntries(Object.entries(th).map(([a, b]) => [a, +b.toFixed(1)])))}  ${((Date.now() - t0) / 60000).toFixed(1)} 分\n`);
  }
  P.close();
  console.log(JSON.stringify({ iters, theta: th, minutes: +((Date.now() - t0) / 60000).toFixed(1) }));
})().catch(e => { console.error(e); process.exit(1); });
