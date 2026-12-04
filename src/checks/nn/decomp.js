// 誤差の分解と、NN 自身の辻褄（2026-11-24）
//   node checks/nn/decomp.js brier <組の置き場> <取り分けた局面の表> <出力.json>   … 取り分けた局面での誤差（学習の nn_vs_result と同じ式）を、
//        Murphy（1973）の分け方で「信頼性 REL（見立ての目盛りのずれ）」「分解能 RES（局面ごとに見立てを変えて、結果の違いを当てられているか）」「不確かさ UNC（結果そのもののばらつき）」に分ける。
//        見立て p を 20 の幅にわけ、幅ごとに見立ての平均と結果の平均を比べる。誤差 ≒ REL − RES + UNC（幅の中のばらつきの分だけずれる）。
//   node checks/nn/decomp.js cons <局面.jsonl> <出力.json>   … 1 手先と今の見立ての食い違い：今の局面の見立て e と、手の先の局面の見立て（相手の側から）を裏返した最大 v1 の差。
//        どの手を指しても駒を取らない（静かな）局面だけ。見立ては (a) NN の手直しをそのまま足す（学習と同じ）、(b) エンジンと同じ 18%・±170。
//   node checks/nn/decomp.js cons2 <局面.jsonl> <出力.json>   … 静かな局面がほとんどないので（1,000 局面中 14）、こちらが本命：今の局面の見立て e と、同じ NN を入れたエンジンの 1 手読み（静止探索つき、Rust、HANSHABAN_NN と RUST_ENGINE）の点数 v1 の差。
//        (a) 手直しをそのまま足す（nn,nnq）、(b) エンジンと同じ（nn18,nnq,nnl170）。c3 の NN は、Rust では手の歴史がないのでまわりの入力が 0 手目扱いになる（比べるときは外す）。
//   重みは HANSHABAN_NN_JS（なければ NN なし。K は 740）。c3 の NN のまわりの入力は、データの手数（手の先は 1 手足す）。
const path = require('path'), fs = require('fs');
const K_ = require(path.join(__dirname, '..', '..', 'engine.js'));
const W3 = [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28];
const useNN = !!process.env.HANSHABAN_NN_JS;
const nbk = n => n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : n <= 8 ? 3 : n <= 16 ? 4 : n <= 32 ? 5 : n <= 64 ? 6 : 7;
const pbk = p => p <= 10 ? 0 : p <= 20 ? 1 : p <= 40 ? 2 : p <= 60 ? 3 : p <= 90 ? 4 : p <= 130 ? 5 : p <= 180 ? 6 : 7;
const sig = x => 1 / (1 + Math.exp(-x));
function fromCells(s, b, t) {
  const g = new K_.Game(s === 'classic' ? undefined : s);
  for (let q = 0; q < 80; q++) g.b[q] = typeof b === 'string' ? parseInt(b.substr(2 * q, 2), 16) : b[q];
  g.turn = +t; g.hist = []; g.winner = -1; g.seen = {}; return g;
}
const [mode, ...a] = process.argv.slice(2);
if (mode === 'brier') {
  const [dir, holdf, outf] = a;
  const hold = new Set(fs.readFileSync(holdf, 'utf8').trim().split('\n'));
  let K = 740, P = [], Y = [], Wt = [];
  for (const f of fs.readdirSync(dir).filter(f => /^chunk_\d+\.tsv$/.test(f)).sort())
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')) {
      const c = l.split('\t'); if (!hold.has(c[1] + '\t' + c[2])) continue;
      const w = +c[5], d = +c[6], lo = +c[7], k = w + d + lo, st = +c[9];
      let x;
      if (useNN) { const g = fromCells(c[0], c[1], c[2]); g.nnCtx = () => [nbk(+c[3]), pbk(+c[4])]; K = g.nnK(); x = st / K + g.nnLogit(); } else x = st / K;
      P.push(sig(x)); Y.push((w + 0.5 * d) / k); Wt.push(Math.min(k, 20));
    }
  const N = P.length, sw = Wt.reduce((s, x) => s + x, 0);
  let br = 0, ybar = 0; for (let i = 0; i < N; i++) { br += Wt[i] * (P[i] - Y[i]) ** 2; ybar += Wt[i] * Y[i]; } br /= sw; ybar /= sw;
  let unc = 0; for (let i = 0; i < N; i++) unc += Wt[i] * (Y[i] - ybar) ** 2; unc /= sw;
  const B = 20, bw = Array(B).fill(0), bp = Array(B).fill(0), by = Array(B).fill(0);
  for (let i = 0; i < N; i++) { const k = Math.min(B - 1, Math.floor(P[i] * B)); bw[k] += Wt[i]; bp[k] += Wt[i] * P[i]; by[k] += Wt[i] * Y[i]; }
  let rel = 0, res = 0; const table = [];
  for (let k = 0; k < B; k++) if (bw[k] > 0) { const pk = bp[k] / bw[k], yk = by[k] / bw[k]; rel += bw[k] * (pk - yk) ** 2; res += bw[k] * (yk - ybar) ** 2; table.push([k, Math.round(bw[k]), +pk.toFixed(4), +yk.toFixed(4)]); }
  rel /= sw; res /= sw;
  const o = { net: process.env.HANSHABAN_NN_JS || 'none', K, n: N, brier: br, REL: rel, RES: res, UNC: unc, rest: br - (rel - res + unc), table };
  fs.writeFileSync(outf, JSON.stringify(o)); console.error('書いた', outf);
} else if (mode === 'cons') {
  const [posf, outf] = a;
  const pos = fs.readFileSync(posf, 'utf8').trim().split('\n').map(JSON.parse);
  const ev = (g, n, p, pct) => {
    let v = g.evaluate3(W3);
    if (useNN) {
      g.nnCtx = () => [nbk(n), pbk(p)];
      if (pct === 100) v += g.nnK() * g.nnLogit();
      else { let c = g.nnCorr(); c = Math.trunc(c * 18 / 100); c = Math.max(-170, Math.min(170, c)); v += c; }
    }
    return v;
  };
  const acc = { 100: [], 18: [] }; let quiet = 0;
  for (const e of pos) {
    const g = fromCells(e.s, e.b, e.t); const ch = []; let loud = false;
    for (const m of g.moves()) {
      g.make(m); const r = g.hist[g.hist.length - 1];
      if (g.winner >= 0 || r.cap >= 0) loud = true; else ch.push(g.b.slice());
      g.unmake(); if (loud) break;
    }
    if (loud || ch.length < 2) continue; quiet++;
    for (const pct of [100, 18]) {
      const eP = ev(fromCells(e.s, e.b, e.t), e.n, e.p, pct);
      let v1 = -Infinity; for (const cb of ch) { const h = fromCells(e.s, cb, 1 - e.t); v1 = Math.max(v1, -ev(h, e.n + 1, e.p + 1, pct)); }
      acc[pct].push(v1 - eP);
    }
  }
  const st = d => { const n = d.length, m = d.reduce((s, x) => s + x, 0) / n, ma = d.reduce((s, x) => s + Math.abs(x), 0) / n, rms = Math.sqrt(d.reduce((s, x) => s + x * x, 0) / n); const so = [...d].map(Math.abs).sort((x, y) => x - y); return { n, mean: m, meanAbs: ma, rms, medianAbs: so[n >> 1] }; };
  const o = { net: process.env.HANSHABAN_NN_JS || 'none', quiet, full: st(acc[100]), engine: st(acc[18]), d_full: acc[100], d_engine: acc[18] };
  fs.writeFileSync(outf, JSON.stringify(o)); console.error('書いた', outf, '静かな局面', quiet);
}
else if (mode === 'cons2') {
  const { execFileSync } = require('child_process');
  const [posf, outf] = a; const RUST = process.env.RUST_ENGINE;
  const W = 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500';
  const pos = fs.readFileSync(posf, 'utf8').trim().split('\n').map(JSON.parse);
  const o = { net: process.env.HANSHABAN_NN_JS || 'none' };
  for (const [tag, fl, pct] of [['full', ',nn,nnq', 100], ['engine', ',nn18,nnq,nnl170', 18]]) {
    const lines = pos.map(e => `x:${W}${useNN ? fl : ''}${e.s === 'classic' ? '' : ',' + e.s} b: 1 ${e.b} ${e.t}`);
    const out = execFileSync(RUST, { input: lines.join('\n') + '\nquit\n', maxBuffer: 1 << 26 }).toString().trim().split('\n');
    const d = [];
    pos.forEach((e, i) => {
      const v = out[i].split(' ')[0]; if (v === 'none') return; const v1 = +v; if (Math.abs(v1) > 50000) return;   // 詰みの点数は外す
      const g = fromCells(e.s, e.b, e.t); let ev = g.evaluate3(W3);
      if (useNN) { g.nnCtx = () => [nbk(e.n), pbk(e.p)]; if (pct === 100) ev += g.nnK() * g.nnLogit(); else { let c = g.nnCorr(); c = Math.trunc(c * 18 / 100); c = Math.max(-170, Math.min(170, c)); ev += c; } }
      d.push(v1 - ev);
    });
    const n = d.length, so = d.map(Math.abs).sort((x, y) => x - y);
    o[tag] = { n, mean: d.reduce((s, x) => s + x, 0) / n, meanAbs: d.reduce((s, x) => s + Math.abs(x), 0) / n, rms: Math.sqrt(d.reduce((s, x) => s + x * x, 0) / n), medianAbs: so[n >> 1] };
    o['d_' + tag] = d;
  }
  fs.writeFileSync(outf, JSON.stringify(o)); console.error('書いた', outf);
}
