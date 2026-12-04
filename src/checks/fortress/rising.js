// 深くするほど点数が上がる手を探す（2026-11-20、文献2 の要塞の見つけ方・崩し方）
//   node checks/fortress/rising.js <局面.jsonl> <出力.jsonl> [深さの上限=8] [同時に回す数=2] [深さの下限=2]
// 局面ごと・深さ d ごとに、根の全部の手について「その手を指したあと、相手の側から d-1 手読んだ点数」を出し、符号を変えて手番の側の点数にする。
// 読みは今のゲームのろけっと（決まった深さ、時間では止めない＝何度やっても同じ）。勝負がつく手は JS 版で先に判定する（勝ち＝+100000、負け＝-100000、引き分け＝0）。
// 1 行＝{ply, depth, scores: {手: 点数}, ms}。出力にある（局面, 深さ）は飛ばす（続きから）。
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
const W = 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500';
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const [inp, outp] = [process.argv[2], process.argv[3]];
const DMAX = +(process.argv[4] || 8), PAR = +(process.argv[5] || 2), DMIN = +(process.argv[6] || 2);
const rows = fs.readFileSync(inp, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const done = new Set(fs.existsSync(outp) ? fs.readFileSync(outp, 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return o.id + '#' + o.depth; }) : []);
const jobs = [];
for (let d = DMIN; d <= DMAX; d++) for (const r of rows) if (!done.has(r.id + '#' + d)) jobs.push([r, d]);   // 浅い深さを先に全部
console.error(`局面 ${rows.length}、深さ ${DMIN}〜${DMAX}、これから ${jobs.length} 件（同時に ${PAR}）`);
let next = 0, fin = done.size;
function runRust(lines) {
  return new Promise((res, rej) => {
    const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let o = '';
    p.stdout.on('data', d => o += d); p.stdin.end(lines.join('\n') + '\nquit\n');
    p.on('close', c => c === 0 ? res(o.trim().split('\n')) : rej(new Error('Rust が止まった ' + c)));
  });
}
async function one([r, d]) {
  const g = new K.Game(r.setup === 'classic' ? undefined : r.setup);
  for (const s of r.moves) g.make(g.moves().find(x => mt(x) === s));
  const me = g.turn, scores = {}, lines = [], which = [];
  for (const m of g.moves()) {
    const t = mt(m); g.make(m); const w = g.winner; g.unmake();
    if (w === me) scores[t] = 100000; else if (w === 1 - me) scores[t] = -100000; else if (w === 2) scores[t] = 0;
    else { const ms = r.moves.concat([t]); lines.push(`x:${W} ${d - 1} 36000000 1 40 20 20 1 0 0 0 7 ${ms.length} ${ms.join(' ')}`); which.push(t); }
  }
  const t0 = Date.now(); const out = await runRust(lines);
  out.forEach((l, i) => { const a = l.split(' '); if (a[0] === 'error') throw new Error(l); scores[which[i]] = -Number(a[1]); });
  const rec = { id: r.id, ply: r.moves.length, depth: d, scores, ms: Date.now() - t0 };
  fs.appendFileSync(outp, JSON.stringify(rec) + '\n'); fin++;
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  console.error(`${fin}/${rows.length * (DMAX - DMIN + 1)} 件 ${r.id} 深さ ${d}：手 ${Object.keys(scores).length}、${Math.round(rec.ms / 1000)} 秒`);
}
async function work() { while (next < jobs.length) await one(jobs[next++]); }
Promise.all(Array.from({ length: PAR }, work)).then(() => console.log(`終わり：${fin} 件`)).catch(e => { console.error(e); process.exit(1); });
