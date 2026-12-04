// Texel 法の 2 周目の合わせ（2026-11-17）：node fit3.js <局面.jsonl> [ラベル y か y200]
// fit.js と同じやり方（1) 今の重み V2 で勝率 = σ(点数 / S) が一番よく当たる S を決める、2) S を固定して重みを Adam で動かす。
// 局ごとに分けて 1 割を確かめ用に取っておく。matP は 100 に固定して点数の物差しを保つ）。特徴は features3.js（thrK を 4 つに分けたもの）。
const F = require('./features3.js'); const fs = require('fs');
const file = process.argv[2], lab = process.argv[3] || 'y';
const X = [], Y = [], G = [];
for (const line of fs.readFileSync(file, 'utf8').split('\n')) { if (!line) continue; const o = JSON.parse(line); X.push(o.f); Y.push(o[lab]); G.push(o.g); }
const D = F.NAMES.length, n = X.length, isVal = i => (G[i] * 2654435761 >>> 0) % 10 === 0, sig = x => 1 / (1 + Math.exp(-x));
function loss(w, S, val) { let s = 0, m = 0; for (let i = 0; i < n; i++) { if (isVal(i) !== val) continue; let e = 0; for (let j = 0; j < D; j++) e += X[i][j] * w[j]; const d = sig(e / S) - Y[i]; s += d * d; m++; } return s / m; }
const wv = o => F.NAMES.map(k => o[k] || 0);
let w = wv(F.V2), bestS = 100, bestL = Infinity;
for (let S = 50; S <= 2000; S *= 1.1) { const l = loss(w, S, false); if (l < bestL) { bestL = l; bestS = S; } }
const S = bestS, base = { train: loss(w, S, false), val: loss(w, S, true) };
console.log(`ラベル ${lab}  局面 ${n}  S ${S.toFixed(1)}  今の評価（V2）の誤差 学習 ${base.train.toFixed(5)} 確かめ ${base.val.toFixed(5)}`);
const fixed = F.NAMES.indexOf('matP'); let mA = new Float64Array(D), vA = new Float64Array(D); const lr = 2, b1 = 0.9, b2 = 0.999;
for (let it = 1; it <= (+process.env.ITERS || 600); it++) {
  const gr = new Float64Array(D); let m = 0;
  for (let i = 0; i < n; i++) { if (isVal(i)) continue; let e = 0; for (let j = 0; j < D; j++) e += X[i][j] * w[j];
    const p = sig(e / S), c = 2 * (p - Y[i]) * p * (1 - p) / S; for (let j = 0; j < D; j++) gr[j] += c * X[i][j]; m++; }
  for (let j = 0; j < D; j++) { if (j === fixed) continue; const g = gr[j] / m;
    mA[j] = b1 * mA[j] + (1 - b1) * g; vA[j] = b2 * vA[j] + (1 - b2) * g * g;
    w[j] -= lr * (mA[j] / (1 - b1 ** it)) / (Math.sqrt(vA[j] / (1 - b2 ** it)) + 1e-12); }
}
const tuned = Object.fromEntries(F.NAMES.map((k, j) => [k, Math.round(w[j])]));
console.log(`合わせた重みの誤差 学習 ${loss(w, S, false).toFixed(5)} 確かめ ${loss(w, S, true).toFixed(5)}`);
console.log('合わせた重み', JSON.stringify(tuned));
// ラベルの分かれ方
const c = { 1: 0, 0.5: 0, 0: 0 }; Y.forEach(y => c[y]++); console.log('ラベル 勝ち', c[1], '引き分け', c[0.5], '負け', c[0]);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ lab, S, base, tuned, val: loss(w, S, true) }, null, 1));
