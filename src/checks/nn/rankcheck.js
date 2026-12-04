// 誤差に押しつぶされた「順番」を測る（2026-11-24）。
// 同じ局面から指せる手それぞれの先の局面を、NN の見立て（その場の評価＋NN の手直し、エンジンと同じ 18%・±170）で並べたとき、
// 深い読み（ろけっと（NN なし）の 4 手読み）での並びとどれくらい合うかを数える。
//   node checks/nn/rankcheck.js pos <組の置き場> <取り分けた局面の表> <数> <種> <出力.jsonl>   … 取り分けた局面から選ぶ
//   node checks/nn/rankcheck.js ref <局面.jsonl> <出力.jsonl> [深さ 4] [並列 2]                 … 手の先の局面を Rust で読む（RUST_ENGINE）
//   node checks/nn/rankcheck.js nn  <局面.jsonl> <出力.jsonl>                                  … 手の先の局面の NN の見立て（HANSHABAN_NN_JS の重み。なければ NN なし）
//   node checks/nn/rankcheck.js score <ref.jsonl> <nn1.jsonl> ...                              … 合い方を数える
// 手の先で勝ち負けが決まる手（その場で光が当たって終わる手）は、並べる手から外す。
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const W = 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500';
const W3 = [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28];
const hex2 = c => (c < 16 ? '0' : '') + c.toString(16);
function fromCells(s, bhex, t) {
  const g = new K.Game(s === 'classic' ? undefined : s);
  for (let q = 0; q < 80; q++) g.b[q] = parseInt(bhex.substr(2 * q, 2), 16);
  g.turn = +t; g.h1 = 0; g.h2 = 0; g.hist = []; g.winner = -1;
  const key0 = g.key(); g.seen = {}; g.seen[key0] = 1;
  return g;
}
// 手の先の局面（勝ち負けが決まらないものだけ）
function children(g) {
  const out = [];
  for (const m of g.moves()) {
    g.make(m);
    if (g.winner < 0) out.push({ b: g.b.map(hex2).join(''), t: g.turn, cap: g.hist[g.hist.length - 1].cap >= 0 });
    g.unmake();
  }
  return out;
}
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const nbk = n => n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : n <= 8 ? 3 : n <= 16 ? 4 : n <= 32 ? 5 : n <= 64 ? 6 : 7;
const pbk = p => p <= 10 ? 0 : p <= 20 ? 1 : p <= 40 ? 2 : p <= 60 ? 3 : p <= 90 ? 4 : p <= 130 ? 5 : p <= 180 ? 6 : 7;

const [mode, ...a] = process.argv.slice(2);
if (mode === 'pos') {
  const [dir, holdf, nstr, seedstr, outf] = a;
  const hold = new Set(fs.readFileSync(holdf, 'utf8').trim().split('\n'));
  const cand = [];
  for (const f of fs.readdirSync(dir).filter(f => /^chunk_\d+\.tsv$/.test(f)).sort())
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')) {
      const c = l.split('\t'); if (hold.has(c[1] + '\t' + c[2])) cand.push({ s: c[0], b: c[1], t: +c[2], n: +c[3], p: +c[4] });
    }
  const r = rng(+seedstr); for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const out = [];
  for (const e of cand) { if (out.length >= +nstr) break; const g = fromCells(e.s, e.b, e.t); if (g.winner >= 0) continue; const ch = children(g); if (ch.length >= 2) out.push(e); }
  fs.writeFileSync(outf, out.map(x => JSON.stringify(x)).join('\n') + '\n');
  console.error('取り分けた局面', hold.size, '候補', cand.length, '選んだ', out.length);
} else if (mode === 'ref') {
  const [posf, outf, dstr, parstr] = a; const D = +(dstr || 4), PAR = +(parstr || 2);
  const RUST = process.env.RUST_ENGINE;
  const pos = fs.readFileSync(posf, 'utf8').trim().split('\n').map(JSON.parse);
  const jobs = []; pos.forEach((e, i) => children(fromCells(e.s, e.b, e.t)).forEach((c, j) => jobs.push({ i, j, s: e.s, b: c.b, t: c.t })));
  console.error('局面', pos.length, '手の先', jobs.length);
  const parts = Array.from({ length: PAR }, (_, k) => jobs.filter((_, x) => x % PAR === k));
  Promise.all(parts.map(part => new Promise(res => {
    const p = spawn(RUST, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let o = '';
    p.stdout.on('data', d => o += d); p.on('close', () => res(o.trim().split('\n')));
    p.stdin.end(part.map(e => `x:${W}${e.s === 'classic' ? '' : ',' + e.s} b: ${D} ${e.b} ${e.t}`).join('\n') + '\nquit\n');
  }))).then(outs => {
    const res = pos.map(() => []);
    parts.forEach((part, k) => part.forEach((e, x) => { const v = outs[k][x].split(' '); res[e.i][e.j] = v[0] === 'none' ? null : -(+v[0]); }));
    fs.writeFileSync(outf, res.map(r => JSON.stringify(r)).join('\n') + '\n');
    console.error('書いた', outf);
  });
} else if (mode === 'nn') {
  // 手の先の局面の見立てを、手を指した側から見た点数で（＝相手の手番の点数を裏返す）。NN の重みがなければ、その場の評価だけ
  const [posf, outf] = a;
  const pos = fs.readFileSync(posf, 'utf8').trim().split('\n').map(JSON.parse);
  const useNN = !!process.env.HANSHABAN_NN_JS;
  const res = pos.map(e => {
    const g = fromCells(e.s, e.b, e.t);
    return children(g).map(c => {
      const h = fromCells(e.s, c.b, c.t);
      // まわりの入力（c3 の NN だけが使う）は、データの「最後に駒が取られてからの手数」「何手目か」に 1 手足した段にする（手の先なので）
      // 2026-11-26（外部の査読で見つかった直し）：駒を取った手の先では「最後に駒が取られてからの手数」は 0
      h.nnCtx = () => [nbk(c.cap ? 0 : e.n + 1), pbk(e.p + 1)];
      let v = h.evaluate3(W3);
      if (useNN) { let c0 = h.nnCorr(); c0 = Math.trunc(c0 * 18 / 100); c0 = Math.max(-170, Math.min(170, c0)); v += c0; }
      return -v;
    });
  });
  fs.writeFileSync(outf, res.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.error('書いた', outf, useNN ? process.env.HANSHABAN_NN_JS : 'NN なし');
} else if (mode === 'score') {
  // 合い方：(1) 一番を当てた割合（深い読みで一番の手（同点なら全部）の中に、見立てで一番の手が入っているか）、
  //         (2) 手の組の順番が合う割合（深い読みの差が 30 点以上ある組だけ。見立てが同点の組は半分と数える）
  const [reff, ...nnfs] = a;
  const ref = fs.readFileSync(reff, 'utf8').trim().split('\n').map(JSON.parse);
  for (const f of nnfs) {
    const nn = fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse);
    let top = 0, npos = 0, conc = 0, npair = 0;
    ref.forEach((r, i) => {
      const v = nn[i]; const ok = r.map((x, j) => x !== null && x !== undefined ? j : -1).filter(j => j >= 0);
      if (ok.length < 2) return; npos++;
      const best = Math.max(...ok.map(j => r[j])); const vb = Math.max(...ok.map(j => v[j]));
      const pick = ok.filter(j => v[j] === vb);   // 見立てで一番（同点なら、その中で深い読みが一番いいものを当たりにしない：平均を取る）
      top += pick.filter(j => r[j] === best).length / pick.length;
      for (let x = 0; x < ok.length; x++) for (let y = x + 1; y < ok.length; y++) {
        const dr = r[ok[x]] - r[ok[y]]; if (Math.abs(dr) < 30) continue; npair++;
        const dv = v[ok[x]] - v[ok[y]]; conc += dv === 0 ? 0.5 : (Math.sign(dv) === Math.sign(dr) ? 1 : 0);
      }
    });
    console.log(path.basename(f), '局面', npos, '一番を当てた割合', (top / npos).toFixed(4), '組の順番が合う割合', (conc / npair).toFixed(4), '組', npair);
  }
}
