// Texel 法の 2 周目の局面集め（2026-11-17）
//   node checks/tune/gen_rs.js <出力.jsonl> [局の数=1000] [深さ=4] [種=1]
// Rust 版どうしの自己対戦（つやつやの設定、深さを決めて時間で止めない＝何度やっても同じ）。最初の 4〜9 手はでたらめ。600 手まで指す。
// 10 手目から 3 手ごとに局面を拾い、特徴（features3.js、手番側から）と、手番側から見た最終の結果 y（600 手まで）・y200（200 手で打ち切ったとき）を書く。
// 1 行＝1 局面 {g, p, f, y, y200}。同じファイルがあれば、もう書いた局は飛ばす（続きから）。
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const F = require(path.join(__dirname, 'features3.js'));
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const mtext = m => `${m.from},${m.to},${m.rot === 'flip' ? 'f' : m.rot},${m.swap ? 1 : 0}`;
function proc() {
  const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let buf = '', res = null;
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); const r = res; res = null; r && r(l); } });
  return { ask: l => new Promise(r => { res = r; p.stdin.write(l + '\n'); }), kill: () => p.kill() };
}
async function game(rs, seed, depth) {
  const r = rng(seed), g = new K.Game(), seq = [], nOpen = 4 + Math.floor(r() * 6), rows = [];
  for (let i = 0; i < nOpen && g.winner < 0; i++) { const mv = g.moves(); const m = mv[Math.floor(r() * mv.length)]; g.make(m); seq.push(mtext(m)); }
  let w200 = null;
  while (g.winner < 0 && seq.length < 600) {
    if (seq.length >= 10 && seq.length % 3 === 0) rows.push({ g: seed, p: seq.length, t: g.turn, f: F.feats(g) });
    const l = await rs.ask(`x:pvs,null2 ${depth} 1000000000 1 40 20 20 1 0 0 0 1 ${seq.length} ${seq.join(' ')}`);
    const mt = l.split(' ')[0], m = g.moves().find(x => mtext(x) === mt);
    g.make(m); seq.push(mt);
    if (seq.length === 200) w200 = g.winner;
  }
  if (w200 === null) w200 = g.winner;   // 200 手より前に終わった
  const res = (w, t) => (w === 0 || w === 1) ? (w === t ? 1 : 0) : 0.5;
  return rows.map(x => ({ g: x.g, p: x.p, f: x.f, y: res(g.winner, x.t), y200: res(w200 < 0 || w200 === 2 ? -1 : w200, x.t) }));
}
(async () => {
  const out = process.argv[2], n = +(process.argv[3] || 1000), depth = +(process.argv[4] || 4), s0 = +(process.argv[5] || 1);
  const done = new Set();
  if (fs.existsSync(out)) for (const l of fs.readFileSync(out, 'utf8').split('\n')) if (l) done.add(JSON.parse(l).g);
  const seeds = Array.from({ length: n }, (_, i) => s0 * 100000 + i).filter(s => !done.has(s));
  const W = +(process.env.WORKERS || require('os').cpus().length), t0 = Date.now(); let k = 0, next = 0;
  await Promise.all(Array.from({ length: W }, async () => {
    const rs = proc();
    while (next < seeds.length) {
      const s = seeds[next++], rows = await game(rs, s, depth);
      fs.appendFileSync(out, rows.map(x => JSON.stringify(x) + '\n').join(''));
      if (++k % 20 === 0) process.stderr.write(`${k + done.size}/${n} 局  ${((Date.now() - t0) / 60000).toFixed(1)} 分\n`);
    }
    rs.kill();
  }));
  console.log(JSON.stringify({ games: n, minutes: +((Date.now() - t0) / 60000).toFixed(1) }));
})();
