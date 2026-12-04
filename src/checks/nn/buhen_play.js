// ブヘンの局面から攻めさせる（2026-11-24）
// node checks/nn/buhen_play.js <局面.jsonl> <出力.jsonl> [part] [parts]
//   局面ごとに 2 局：攻める側（ブヘンを持っていない側、局面の手番）を (nn) NN 版 g3q16 または (rocket) NN なしのろけっと にして、
//   守る側はどちらもろけっと。1 手 MS ms（既定 200）。その局面から HORIZON 手（既定 80、両者合わせて）まで指す。
//   数えるもの：broken（はじめの固まりの駒が 1 つでも取られたか）と、その手数、対局の結果（攻める側から 1・0.5・0。HORIZON までに決まらなければ 0.5）。
//   RUST_ENGINE、HANSHABAN_NN2（g3q16 の重み）。PAR（並べる数、既定は CPU の数）。出力にもうある (pi, att) は飛ばす（続きから）。
const path = require('path'), fs = require('fs'), { spawn } = require('child_process'), os = require('os');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const W = 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500';
const FL = { nn: W + ',nn18,nnq,nnl170,nn2', rocket: W };
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
// 2026-11-26（強さをそろえる対照）：ATT_MS で攻める側だけの持ち時間、ATTS で攻める側（nn,rocket）を選べる
const ATT_MS = +(process.env.ATT_MS || process.env.MS || 200), ATTS = (process.env.ATTS || 'nn,rocket').split(',');
const MS = +(process.env.MS || 200), HORIZON = +(process.env.HORIZON || 80), PAR = +(process.env.PAR || os.cpus().length);
const RUST = path.resolve(process.env.RUST_ENGINE || path.join(__dirname, '..', '..', '..', 'engine-rs', 'target', 'release', 'hanshaban'));
const [posf, outf, partS, partsS] = process.argv.slice(2); const part = +(partS || 0), parts = +(partsS || 1);
const { pOf, tOf, W: BW, H: BH } = K;
function cluster(g, p) {
  let king = -1; for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && pOf(c) === p && tOf(c) === 4) king = q; }
  const seen = new Set(king >= 0 ? [king] : []), st = king >= 0 ? [king] : [];
  while (st.length) { const q = st.pop(), r = (q / BW) | 0, c = q % BW;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= BH || cc < 0 || cc >= BW) continue;
      const x = rr * BW + cc, cell = g.b[x]; if (!cell || pOf(cell) !== p || seen.has(x)) continue; seen.add(x); st.push(x); } }
  return seen;
}
function proc() {
  const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let buf = '', q = [];
  p.stdout.on('data', d => { buf += d; let k; while ((k = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, k); buf = buf.slice(k + 1); q.shift()(l); } });
  p.on('exit', (c, sig) => { if (!p.killed) { console.error('Rust 版が止まった', c, sig); process.exit(1); } });
  return { ask: s => new Promise(res => { q.push(res); p.stdin.write(s + '\n'); }), kill: () => { p.killed = true; p.kill(); } };
}
async function play(rs, e, att) {
  const g = new K.Game(e.setup === 'classic' ? undefined : e.setup), seq = [];
  for (const s of e.moves) { const m = g.moves().find(x => mt(x) === s); g.make(m); seq.push(s); }
  const def = e.def, attSide = 1 - def; if (g.turn !== attSide) throw new Error('攻める側の手番でない ' + e.pi);
  let set = cluster(g, def), broken = false, brokenAt = -1, brokenBy = '', n = 0; const size0 = set.size;
  while (g.winner < 0 && n < HORIZON) {
    const f0 = g.turn === attSide ? FL[att] : FL.rocket, f = e.setup === 'classic' ? f0 : f0 + ',' + e.setup;
    const line = await rs.ask(`x:${f} 25 ${g.turn === attSide ? ATT_MS : MS} 1 40 20 20 1 0 0 0 ${(e.pi * 31 + n) >>> 0} ${seq.length} ${seq.join(' ')}`);
    const m = g.moves().find(x => mt(x) === line.split(' ')[0]); if (!m) throw new Error('合法手でない ' + line);
    // はじめの固まりの駒の行き先を追う（動く・入れ替わる）
    const ns = new Set(set);
    if (m.to >= 0) { const a = set.has(m.from), b = set.has(m.to); ns.delete(m.from); ns.delete(m.to); if (a) ns.add(m.to); if (b && m.swap) ns.add(m.from); }
    const mover = g.turn; g.make(m); seq.push(mt(m)); n++;
    const r = g.hist[g.hist.length - 1];
    if (r.cap >= 0 && ns.has(r.cap)) { ns.delete(r.cap); if (!broken && pOf(r.capCell) === def) { broken = true; brokenAt = n; brokenBy = mover === attSide ? 'att' : 'def'; } }
    set = ns;
  }
  const score = g.winner === attSide ? 1 : g.winner === def ? 0 : 0.5;
  // 2026-12-02（docs/reselection.md の見直しを受けて）：攻める側の持ち時間 att_ms も残し、続きから指すときの鍵にも入れる（前のファイルには無いので、無ければ今の ATT_MS とみなす）
  // 2026-11-26（査読を受けて）：局面から先の指し手も残す（崩した手の前に潜入があったかを、あとで棋譜から数えるため）
  return { pi: e.pi, tier: e.tier, src: e.src, att, size0, broken, brokenAt, brokenBy, score, winner: g.winner, plies: n, att_ms: ATT_MS, cont: seq.slice(e.moves.length).join(' ') };
}
(async () => {
  const pos = fs.readFileSync(posf, 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.pi % parts === part);
  const done = new Set(fs.existsSync(outf) ? fs.readFileSync(outf, 'utf8').trim().split('\n').filter(Boolean).map(l => { const r = JSON.parse(l); if (r.att_ms === undefined && !process.env.LEGACY) throw new Error('出力のファイルに att_ms のない行がある（古い形式）。新しいファイルに書き出すか、LEGACY=1 で'); return r.pi + ':' + r.att + ':' + (r.att_ms ?? ATT_MS); }) : []);
  const jobs = []; for (const e of pos) for (const att of ATTS) if (!done.has(e.pi + ':' + att + ':' + ATT_MS)) jobs.push([e, att]);
  console.error('局面', pos.length, '残りの対局', jobs.length, '並べる数', PAR);
  let k = 0, fin = 0;
  await Promise.all(Array.from({ length: PAR }, async () => {
    const rs = proc();
    while (k < jobs.length) { const [e, att] = jobs[k++]; const r = await play(rs, e, att); fs.appendFileSync(outf, JSON.stringify(r) + '\n'); fin++; if (fin % 10 === 0) console.error('終わった対局', fin, '/', jobs.length); }
    rs.kill();
  }));
  console.error('終わり');
})().catch(e => { console.error(e.stack || e); process.exit(1); });
