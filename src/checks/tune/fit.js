// Texel 法で重みを合わせる: node fit.js data/pos.jsonl.0 data/pos.jsonl.1 ...
// 1) 今の重み（V2）のまま、勝率 = σ(点数 / S) が一番よく当たる S を決める。
// 2) S を固定して、重みを Adam で動かし、平均二乗誤差を最小にする。対局ごとに分けて 1 割を確かめ用に取っておく。
const T = require('./features.js'); const fs = require('fs');
const files = process.argv.slice(2), X = [], Y = [], G = [];
for (const f of files) for (const line of fs.readFileSync(f, 'utf8').split('\n')) { if (!line) continue; const o = JSON.parse(line); X.push(o.f); Y.push(o.y); G.push(o.g); }
const D = T.NAMES.length, n = X.length;
const isVal = i => (G[i] * 2654435761 >>> 0) % 10 === 0;
const sig = x => 1 / (1 + Math.exp(-x));
function loss(w, S, val) { let s = 0, m = 0; for (let i = 0; i < n; i++) { if (isVal(i) !== val) continue; let e = 0; for (let j = 0; j < D; j++) e += X[i][j] * w[j]; const d = sig(e / S) - Y[i]; s += d * d; m++; } return s / m; }
const wv = o => T.NAMES.map(k => o[k] || 0);
let w = wv(T.V2);
// 1) S を探す
let bestS = 100, bestL = Infinity;
for (let S = 50; S <= 1200; S *= 1.15) { const l = loss(w, S, false); if (l < bestL) { bestL = l; bestS = S; } }
const S = bestS;
console.log('positions', n, 'S', S.toFixed(1));
console.log('loss BASE train/val', loss(wv(T.BASE), S, false).toFixed(5), loss(wv(T.BASE), S, true).toFixed(5));
console.log('loss V2   train/val', loss(w, S, false).toFixed(5), loss(w, S, true).toFixed(5));
// 2) Adam（全件の勾配）。matP は 100 に固定して点数の物差しを保つ
const fixed = T.NAMES.indexOf('matP');
let mA = new Float64Array(D), vA = new Float64Array(D); const lr = 2, b1 = 0.9, b2 = 0.999;
for (let it = 1; it <= (+process.env.ITERS || 400); it++) {
  const gr = new Float64Array(D); let m = 0;
  for (let i = 0; i < n; i++) { if (isVal(i)) continue; let e = 0; for (let j = 0; j < D; j++) e += X[i][j] * w[j];
    const p = sig(e / S), c = 2 * (p - Y[i]) * p * (1 - p) / S; for (let j = 0; j < D; j++) gr[j] += c * X[i][j]; m++; }
  for (let j = 0; j < D; j++) { if (j === fixed) continue; const g = gr[j] / m;
    mA[j] = b1 * mA[j] + (1 - b1) * g; vA[j] = b2 * vA[j] + (1 - b2) * g * g;
    w[j] -= lr * (mA[j] / (1 - b1 ** it)) / (Math.sqrt(vA[j] / (1 - b2 ** it)) + 1e-12); }
  if (it % 100 === 0) console.log('it', it, 'train', loss(w, S, false).toFixed(5), 'val', loss(w, S, true).toFixed(5));
}
const out = {}; T.NAMES.forEach((k, j) => out[k] = Math.round(w[j]));
console.log('tuned', JSON.stringify(out));
console.log('loss TUNED train/val', loss(wv(out), S, false).toFixed(5), loss(wv(out), S, true).toFixed(5));
fs.writeFileSync('tuned.json', JSON.stringify({ S, n, weights: out, at: new Date().toISOString() }, null, 1));
