// NN 版の段階 1：集めた局面に、ろけっとの点数をつける（2026-11-21）
//   node checks/nn/score.js <局面.jsonl（harvest.js の出力）> <出力の置き場> [同時に回す数=2] [深さ=4] [済みの一覧のファイル]
// 局面を 5,000 個ずつの組に分け、空いた作業の係が終わっていない組を取りに行く。済みの一覧にある組と、置き場にもうある組は飛ばす。
// 1 組＝1 ファイル chunk_<番号 4 桁>.tsv。1 行＝1 局面、タブ区切りで
//   配置 盤（160 桁の 16 進） 手番 最後に駒が取られてからの手数 手数 勝ち 引き分け 負け（手番の側から、その局面を通った局の数） 深さ d の点数 その場の評価（どちらも手番側から）
// 読みは今のゲームのろけっと（mate500 つき）を決まった深さで。何度やっても同じ答えになる。
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
const W = 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500';
const [inp, outd] = [process.argv[2], process.argv[3]];
const PAR = +(process.argv[4] || 2), D = +(process.argv[5] || 4), DONEF = process.argv[6];
const CH = 5000;
fs.mkdirSync(outd, { recursive: true });
const rows = fs.readFileSync(inp, 'utf8').trim().split('\n');
const nch = Math.ceil(rows.length / CH);
const done = new Set(DONEF && fs.existsSync(DONEF) ? fs.readFileSync(DONEF, 'utf8').split(/\s+/).filter(Boolean) : []);
const name = i => `chunk_${String(i).padStart(4, '0')}.tsv`;
const todo = []; for (let i = 0; i < nch; i++) if (!done.has(name(i)) && !fs.existsSync(path.join(outd, name(i)))) todo.push(i);
console.error(`局面 ${rows.length}、組 ${nch}、済み ${nch - todo.length}、これから ${todo.length}（同時に ${PAR}、深さ ${D}）`);
let next = 0, fin = nch - todo.length;
function runChunk(i) {
  return new Promise((res, rej) => {
    const part = rows.slice(i * CH, (i + 1) * CH).map(l => JSON.parse(l));
    const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let o = '';
    p.stdout.on('data', d => o += d);
    p.stdin.end(part.map(e => `x:${W}${e.s === 'classic' ? '' : ',' + e.s} b: ${D} ${e.b} ${e.t}`).join('\n') + '\nquit\n');
    p.on('close', c => {
      if (c !== 0) return rej(new Error('Rust が止まった ' + c));
      const out = o.trim().split('\n');
      if (out.length !== part.length) return rej(new Error(`行の数が合わない ${out.length} ${part.length}`));
      const lines = part.map((e, k) => { const [sc, st] = out[k].split(' '); return [e.s, e.b, e.t, e.n, e.p, e.w, e.d, e.l, sc, st].join('\t'); });
      const tmp = path.join(outd, name(i) + '.tmp'); fs.writeFileSync(tmp, lines.join('\n') + '\n'); fs.renameSync(tmp, path.join(outd, name(i)));
      fin++; console.error(`保存 ${name(i)}（${fin}/${nch} 組）`); res();
    });
  });
}
async function work() { while (next < todo.length) await runChunk(todo[next++]); }
Promise.all(Array.from({ length: PAR }, work)).then(() => console.log(`終わり：${nch} 組、${rows.length} 局面`)).catch(e => { console.error(e); process.exit(1); });
