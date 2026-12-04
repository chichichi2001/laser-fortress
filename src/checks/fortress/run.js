// ブヘン・ベンベンの局面の読み切り（2026-11-19）
//   node checks/fortress/run.js <局面.jsonl> <出力.jsonl> [1 局面の秒=1500] [同時に回す数=2] [手数の上限=13]
// 局面ごとに、手番の側（ろけっと）が「N 手以内に必ず勝てるか」を N=1,3,5,… と伸ばして読み切る（Rust の w:）。
// 終わっていない局面を、空いた作業の係が取りに行く。出力にある局面は飛ばす（続きから）。
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
const [inp, outp] = [process.argv[2], process.argv[3]];
const SEC = +(process.argv[4] || 1500), PAR = +(process.argv[5] || 2), LMAX = +(process.argv[6] || 13);
const rows = fs.readFileSync(inp, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const done = new Set(fs.existsSync(outp) ? fs.readFileSync(outp, 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return o.game + '#' + o.ply; }) : []);
const todo = rows.filter(r => !done.has(r.game + '#' + r.ply));
let next = 0, fin = done.size;
console.error(`局面 ${rows.length}、済み ${done.size}、これから ${todo.length}（1 局面 ${SEC} 秒まで、同時に ${PAR}）`);
function work() {
  return new Promise(res => {
    const go = () => {
      if (next >= todo.length) return res();
      const r = todo[next++];
      const line = (r.setup === 'classic' ? '' : `x:${r.setup} `) + `w: ${LMAX} 1000000000000 ${SEC} ${r.moves.length} ${r.moves.join(' ')}\n`;
      const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let o = '';
      p.stdout.on('data', d => o += d); p.stdin.end(line);
      p.on('close', code => {
        const a = o.trim().split(' ');
        if (code !== 0 || !a[0]) { console.error('Rust が止まった', code, r.game, r.ply); process.exit(1); }
        const rec = { game: r.game, ply: r.ply, result: a[0] };
        if (a[0] === 'win') Object.assign(rec, { first: a[1], plies: +a[2], nodes: +a[3], ms: +a[4] });
        else if (a[0] === 'nowin') Object.assign(rec, { noWinUpTo: +a[1], nodes: +a[2], ms: +a[3] });
        else Object.assign(rec, { noWinUpTo: +a[1], nodes: +a[2], ms: +a[3] });
        fs.appendFileSync(outp, JSON.stringify(rec) + '\n'); fin++;
        console.error(`${fin}/${rows.length} 件 ${r.game} ${r.ply}手目：${a[0]} ${a.slice(1).join(' ')}`);
        go();
      });
    };
    go();
  });
}
Promise.all(Array.from({ length: PAR }, work)).then(() => {
  const all = fs.readFileSync(outp, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const w = all.filter(x => x.result === 'win');
  const d = all.filter(x => x.result !== 'win').map(x => x.noWinUpTo);
  console.log(`局面 ${all.length}：崩しが見つかった ${w.length}（${w.map(x => x.ply + '手目→' + x.plies + '手').join('、') || 'なし'}）。見つからなかった局面で、勝てないと証明できた深さ：${d.length ? Math.min(...d) + '〜' + Math.max(...d) + ' 手' : '-'}`);
});
