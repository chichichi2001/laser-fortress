// Texel 法の 3 周目（2026-11-19）：node fit_ev3w.js <gen_games.js の局面.jsonl>
// fit3.js と同じやり方。違いは、出発点を今のろけっとの重み（ev3w、W3W）にすること。
// 1) W3W のまま、勝率 = σ(点数 / S) が一番よく当たる S を決める（点数の言いすぎ・言い足りなさは S に出る）。
// 2) S を固定して、重みを Adam で動かす（matP は 100 に固定して点数の物差しを保つ。FIX=0,2,3,4,5 のように、動かさない重みの番号を選べる）。局ごとに分けて 1 割を確かめ用に取っておく。
// 3) 合わせる前とあとで、点数ごとの「言った勝率」と「実際の得点」を並べる。
const fs = require('fs'), path = require('path');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const NAMES = ['matP', 'matA', 'kOwnOwn', 'kOwnOpp', 'kOppOwn', 'kOppOpp', 'thrP', 'dist', 'turns', 'mirror', 'guard', 'expo', 'nearOpp', 'nearOwn', 'workDiff', 'wallFaces', 'wallSafe', 'exposed'];   // 後ろの 2 つは逆読み（features_rev.js、REV=1 で集めた局面だけ）
const X = [], Y = [], G = [];
for (const line of fs.readFileSync(process.argv[2], 'utf8').split('\n')) { if (!line) continue; const o = JSON.parse(line); X.push(o.f); Y.push(o.y); G.push(o.g); }
const D = X[0].length, n = X.length, isVal = i => (G[i] * 2654435761 >>> 0) % 10 === 0, sig = x => 1 / (1 + Math.exp(-x));
const ev = (w, i) => { let e = 0; for (let j = 0; j < D; j++) e += X[i][j] * w[j]; return e; };
function loss(w, S, val) { let s = 0, m = 0; for (let i = 0; i < n; i++) { if (isVal(i) !== val) continue; const d = sig(ev(w, i) / S) - Y[i]; s += d * d; m++; } return s / m; }
function bestS(w) { let bS = 100, bL = Infinity; for (let S = 50; S <= 5000; S *= 1.05) { const l = loss(w, S, false); if (l < bL) { bL = l; bS = S; } } return bS; }
function calib(w, S) {
  const B = {}; for (let i = 0; i < n; i++) { if (!isVal(i)) continue; const e = ev(w, i), b = Math.max(-6, Math.min(6, Math.round(e / 100))); (B[b] = B[b] || [0, 0, 0])[0] += Y[i]; B[b][1]++; B[b][2] += sig(e / S); }
  return Object.keys(B).sort((a, b) => a - b).map(b => `${b * 100 >= 0 ? '+' : ''}${b * 100}: 言った ${(B[b][2] / B[b][1]).toFixed(2)} 実際 ${(B[b][0] / B[b][1]).toFixed(2)}（${B[b][1]}）`).join('\n  ');
}
const w0 = Array.from(K.LEVELS.find(l => l.id === 'rocket').w3).concat(new Array(Math.max(0, X[0].length - 12)).fill(0)), w = w0.slice(), S = bestS(w0);
console.log(`局面 ${n}  S ${S.toFixed(0)}  今の重み（W3W）の誤差 学習 ${loss(w0, S, false).toFixed(5)} 確かめ ${loss(w0, S, true).toFixed(5)}`);
console.log('今の重みの、点数ごとの勝率（確かめ用の局面、S で言い直した勝率と実際の得点）\n  ' + calib(w0, S));
const FIX = new Set((process.env.FIX || '0').split(',').map(Number)); const mA = new Float64Array(D), vA = new Float64Array(D); const lr = +(process.env.LR || 2), b1 = 0.9, b2 = 0.999;
for (let it = 1; it <= (+process.env.ITERS || 400); it++) {
  const gr = new Float64Array(D); let m = 0;
  for (let i = 0; i < n; i++) { if (isVal(i)) continue; const p = sig(ev(w, i) / S), c = 2 * (p - Y[i]) * p * (1 - p) / S; for (let j = 0; j < D; j++) gr[j] += c * X[i][j]; m++; }
  for (let j = 0; j < D; j++) { if (FIX.has(j)) continue; const g = gr[j] / m;
    mA[j] = b1 * mA[j] + (1 - b1) * g; vA[j] = b2 * vA[j] + (1 - b2) * g * g;
    w[j] -= lr * (mA[j] / (1 - b1 ** it)) / (Math.sqrt(vA[j] / (1 - b2 ** it)) + 1e-12); }
  if (it % 100 === 0) process.stderr.write(`${it} 回  確かめ ${loss(w, S, true).toFixed(5)}\n`);
}
const wr = w.map(Math.round);
console.log(`合わせた重みの誤差 学習 ${loss(wr, S, false).toFixed(5)} 確かめ ${loss(wr, S, true).toFixed(5)}`);
console.log('合わせた重み ' + wr.join('/'));
console.log(NAMES.map((k, j) => `${k} ${w0[j]}→${wr[j]}`).join('、'));
const S2 = bestS(wr); console.log(`合わせた重みで S を選び直すと ${S2.toFixed(0)}`);
console.log('合わせた重みの、点数ごとの勝率\n  ' + calib(wr, S2));
const c = { 1: 0, 0.5: 0, 0: 0 }; Y.forEach(y => c[y]++); console.log('ラベル 勝ち', c[1], '引き分け', c[0.5], '負け', c[0]);
