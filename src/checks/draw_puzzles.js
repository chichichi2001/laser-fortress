// 引き分けの局面の問題集（2026-11-18）
//
//   node checks/draw_puzzles.js gen   <出力.jsonl> <setup>:<対局.games.jsonl> ... [--every 7] [--per 4] [--max 120]
//     引き分けの局（score 0.5）から局面を拾う：12 手目から、終わりの 4 手前まで、--every 手ごと、1 局あたり --per 個まで。
//     配置ごとに --max 個まで（局の順に、間引いて均等に）。同じ局面は 1 つにする。何度やっても同じ局面になる。
//   node checks/draw_puzzles.js label <局面.jsonl> <出力.jsonl> [--depth 8] [--flags pvs,null2,qs2,w3=...]
//     深さを決めて、時間を区切らずに読む（何度やっても同じ答え）。depth と depth+1 の点数の平均（手番の側から見て）。
//     攻めの問題：+margin 点以上で、まだ勝ちは見えていない。守りの問題：−margin 点以下で、まだ負けは見えていない（--margin 150）。
//   node checks/draw_puzzles.js play  <ラベル.jsonl> <出力.jsonl> --a <手番の側の技> --b <相手の技> [--ms 200] [--plies 200] [--depth D（両方とも決まった深さ）]
//     問題の局面から、手番の側を A、相手を B にして最後まで（その局面から --plies 手で打ち切り）。手番の側から見た結果（1／0.5／0）。
//     続きから再開できる（出力にもうある問題は飛ばす）。
//   node checks/draw_puzzles.js verify <ラベル.jsonl> <出力.jsonl> [--flags <技>] [--ms 1000] [--plies 150]
//     攻め・守りの問題を、強めの設定（両方とも --flags、--ms の 0.8 倍と 1 倍で 1 局ずつ）で指して確かめる（2026-11-19の 2）。
//     読んだ点数で ±150 でも、指すと五分の局面が混ざっていた（5o）。手番の側の平均が 0.75 以上なら kind＝'攻め'、0.25 以下なら '守り'、
//     それ以外は '互角'（元の仕分けは kind0 に残す）。出力はラベルと同じ形なので、そのまま play と report に使える。続きから再開できる。
//   node checks/draw_puzzles.js report <ラベル.jsonl> <結果.jsonl> [<結果 2.jsonl> ...]
//     攻めの問題で勝ちきった割合、守りの問題で引き分け以上にしのいだ割合。
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const K = require(path.join(__dirname, '..', 'engine.js'));
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
const WIN = 100000, NEAR = WIN - 1000;
const NW = +(process.env.WORKERS || require('os').cpus().length);
const mtext = m => `${m.from},${m.to},${m.rot === 'flip' ? 'f' : m.rot},${m.swap ? 1 : 0}`;
const readJsonl = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const args = process.argv.slice(2), pos = [], opt = {};
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) { opt[args[i].slice(2)] = args[i + 1]; i++; } else pos.push(args[i]); }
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
let P = null;
function withSetup(flags, setup) { const f = flags && flags !== '-' ? flags : ''; return setup === 'classic' ? (f || '-') : (f ? f + ',' + setup : setup); }
async function search(setup, seq, flags, depth, ms) {
  const f = withSetup(flags, setup);
  const l = await P.ask(`${f !== '-' ? 'x:' + f + ' ' : ''}${depth} ${ms} 1 40 20 20 1 0 0 0 7 ${seq.length} ${seq.join(' ')}`);
  const [move, score, dep] = l.split(' '); return { move, score: +score, depth: +dep };
}
function replay(setup, seq) { const g = new K.Game(setup); for (const t of seq) g.make(g.moves().find(x => mtext(x) === t)); return g; }
async function runAll(items, fn, outFile, label) {
  const done = new Set(readJsonl(outFile).map(r => r.id));
  const todo = items.filter(x => !done.has(x.id)); if (done.size) process.stderr.write(`続きから：${done.size} 件はもう終わっている\n`);
  let k = 0; const t0 = Date.now();
  await Promise.all(todo.map(x => fn(x).then(r => { fs.appendFileSync(outFile, JSON.stringify(r) + '\n'); k++; if (k % 10 === 0 || k === todo.length) process.stderr.write(`${label} ${k + done.size}/${items.length} 件  ${((Date.now() - t0) / 60000).toFixed(1)} 分\n`); })));
}
const pct = x => (100 * x).toFixed(1) + '%';
function report(labels, results) {
  const L = {}; labels.forEach(l => L[l.id] = l);
  const out = [];
  for (const [ri, R] of results.entries()) {
    const name = R.length ? R[0].a + ' 対 ' + R[0].b : `結果 ${ri + 1}`;
    out.push(`■ ${name}`);
    for (const kind of ['攻め', '守り']) {
      for (const setup of ['classic', 'imhotep', 'dynasty', '全部']) {
        const S = R.filter(r => L[r.id] && L[r.id].kind === kind && (setup === '全部' || L[r.id].setup === setup));
        if (!S.length) continue;
        const w = S.filter(r => r.result === 1).length, d = S.filter(r => r.result === 0.5).length, l = S.filter(r => r.result === 0).length;
        const ok = kind === '攻め' ? w : w + d;
        out.push(`  ${kind}の問題・${setup.padEnd(8)} ${String(S.length).padStart(4)} 問：${kind === '攻め' ? '勝ちきった' : 'しのいだ'} ${pct(ok / S.length)}（${w} 勝 ${d} 分 ${l} 敗）`);
      }
    }
  }
  return out.join('\n');
}
(async () => {
  const cmd = pos[0];
  if (cmd === 'report') { console.log(report(readJsonl(pos[1]), pos.slice(2).map(readJsonl))); return; }
  if (cmd === 'gen') {
    const every = +(opt.every || 7), per = +(opt.per || 4), max = +(opt.max || 120), out = pos[1], items = [], seen = new Set();
    for (const spec of pos.slice(2)) {
      const [setup, file] = spec.split(':');
      const G = readJsonl(file).filter(g => g.score === 0.5 && g.moves);
      const cands = [];
      for (const g of G) {
        const mv = g.moves.trim().split(/\s+/), picks = [];
        for (let p = 12; p <= mv.length - 4 && picks.length < per; p += every) picks.push(p);
        for (const p of picks) { const seq = mv.slice(0, p), key = setup + '|' + seq.join(' '); if (seen.has(key)) continue; seen.add(key); cands.push({ setup, seed: g.seed, ply: p, moves: seq }); }
      }
      const step = Math.max(1, cands.length / max);
      for (let i = 0; i < Math.min(max, cands.length); i++) { const c = cands[Math.floor(i * step)]; items.push({ id: `${setup}_${c.seed}_${c.ply}`, ...c }); }
    }
    fs.writeFileSync(out, items.map(x => JSON.stringify(x)).join('\n') + '\n');
    console.log(JSON.stringify({ positions: items.length }));
    return;
  }
  P = pool(NW);
  if (cmd === 'label') {
    const depth = +(opt.depth || 8), flags = opt.flags || 'pvs,null2,qs2', margin = +(opt.margin || 150);
    await runAll(readJsonl(pos[1]), async p => {
      // 読む深さが偶数か奇数かで、手番の側に悲観的・楽観的にずれる（3 手と 6 手で約 110 点ずれた）ので、depth と depth+1 の平均を使う
      const [r, r2] = await Promise.all([search(p.setup, p.moves, flags, depth, 3600000), search(p.setup, p.moves, flags, depth + 1, 3600000)]);
      const decided = Math.abs(r.score) >= NEAR || Math.abs(r2.score) >= NEAR;
      const score = (r.score + r2.score) / 2;
      const kind = decided ? '決着が見えている' : score >= margin ? '攻め' : score <= -margin ? '守り' : '互角';
      return { ...p, score, score_d: r.score, score_d1: r2.score, best: r2.move, depth: r.depth, kind };
    }, pos[2], '仕分け');
    const L = readJsonl(pos[2]), c = {}; L.forEach(l => c[l.kind] = (c[l.kind] || 0) + 1); console.log(JSON.stringify(c));
  } else if (cmd === 'play') {
    const a = opt.a || 'pvs,null2,qs2', b = opt.b || 'pvs,null2,qs2', ms = +(opt.ms || 200), maxPlies = +(opt.plies || 200), depth = +(opt.depth || 0);   // --depth D：両方とも決まった深さで指す（時間では止めない、2026-11-21）
    const items = readJsonl(pos[1]).filter(l => l.kind === '攻め' || l.kind === '守り');
    await runAll(items, async p => {
      const g = replay(p.setup, p.moves), seq = p.moves.slice(), side = g.turn; let plies = 0;
      while (g.winner < 0 && plies < maxPlies) {
        const r = await search(p.setup, seq, g.turn === side ? a : b, depth || 25, depth ? 36000000 : ms);
        const m = g.moves().find(x => mtext(x) === r.move); g.make(m); seq.push(r.move); plies++;
      }
      const result = g.winner === side ? 1 : (g.winner === 0 || g.winner === 1) ? 0 : 0.5;
      return { id: p.id, a, b, ms, depth, result, end: g.winner === 2 ? '同じ局面' : g.winner < 0 ? '打ち切り' : (result === 1 ? '勝ち' : '負け'), plies };
    }, pos[2], '対局');
    console.log(report(readJsonl(pos[1]), [readJsonl(pos[2])]));
  } else if (cmd === 'verify') {
    const flags = opt.flags || 'pvs,null2,qs2', ms = +(opt.ms || 1000), maxPlies = +(opt.plies || 150);
    const items = readJsonl(pos[1]).filter(l => l.kind === '攻め' || l.kind === '守り');
    const playOne = async (p, t) => {
      const g = replay(p.setup, p.moves), seq = p.moves.slice(), side = g.turn; let plies = 0;
      while (g.winner < 0 && plies < maxPlies) {
        const r = await search(p.setup, seq, flags, 25, t);
        const m = g.moves().find(x => mtext(x) === r.move); g.make(m); seq.push(r.move); plies++;
      }
      return g.winner === side ? 1 : (g.winner === 0 || g.winner === 1) ? 0 : 0.5;
    };
    await runAll(items, async p => {
      const v = await Promise.all([playOne(p, Math.round(ms * 0.8)), playOne(p, ms)]);
      const avg = (v[0] + v[1]) / 2;
      return { ...p, kind0: p.kind, verify: v, verify_ms: ms, kind: avg >= 0.75 ? '攻め' : avg <= 0.25 ? '守り' : '互角' };
    }, pos[2], '確かめ');
    const L = readJsonl(pos[2]), c = {}; L.forEach(l => { const k = l.kind0 + '→' + l.kind; c[k] = (c[k] || 0) + 1; }); console.log(JSON.stringify(c));
  } else throw new Error('gen / label / verify / play / report のどれか');
  P.close();
})().catch(e => { console.error(e); process.exit(1); });
