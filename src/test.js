// 自動テスト: node test.js
const K = require('./engine.js');
const { execFileSync } = require('child_process');
const path = require('path');
let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log('FAIL:', msg); } }

function dump(g) {
  const out = [];
  for (let q = 0; q < 80; q++) {
    const c = g.b[q];
    if (!c) { out.push('--'); continue; }
    let ch = K.LETTER_OF[K.tOf(c)];
    if (K.pOf(c) === K.SILVER) ch = ch.toLowerCase();
    out.push(ch + K.oOf(c));
  }
  return out.join(' ');
}
function rng(seed) { let s = seed >>> 0; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// 1. 答えの分かっている問題: 初期配置ではどちらのレーザーも何も取らずに盤の外へ出る
{
  const g = new K.Game();
  for (const p of [0, 1]) {
    const t = g.tracePath(p);
    ok(t.end === 'out' && t.hit === -1, 'initial laser of player ' + p + ' should exit, got ' + t.end);
  }
  const t0 = g.tracePath(0);
  // 銀: j8(右下) から北へ → j5 のピラミッドで西 → h5 で北 → h4 で東 → j4 で北 → 上へ抜ける
  const seq = t0.path.map(s => s.r + ',' + s.c).join(' ');
  ok(seq === '7,9 6,9 5,9 4,9 4,8 4,7 3,7 3,8 3,9 2,9 1,9 0,9', 'silver initial path: ' + seq);
  ok(g.moves().length > 0, 'has moves');
}

// 2. 対称のテスト: 盤を180度回して色を入れ替えると、レーザーの結果も入れ替わる
function mirrorGame(g) {
  const h = new K.Game();
  const nb = new Array(80).fill(0);
  for (let q = 0; q < 80; q++) {
    const c = g.b[q]; if (!c) continue;
    nb[79 - q] = K.enc(K.tOf(c), 1 - K.pOf(c), (K.oOf(c) + 2) % 4);
  }
  h.b = nb; h.turn = 1 - g.turn;
  return h;
}

// 3. ランダムに指して見張る
const rand = rng(42);
const positions = [];
let games = 0, plies = 0, wins = [0, 0, 0];
for (let gi = 0; gi < 400; gi++) {
  const g = new K.Game();
  games++;
  for (let ply = 0; ply < 200 && g.winner < 0; ply++) {
    const ms = g.moves();
    ok(ms.length > 0, 'no moves');
    // 対称テスト
    const h = mirrorGame(g);
    for (const p of [0, 1]) {
      const a = g.tracePath(p), b = h.tracePath(1 - p);
      ok(a.end === b.end && (a.hit === -1 ? b.hit === -1 : b.hit === 79 - a.hit) && a.path.length === b.path.length,
        'symmetry broken at game ' + gi + ' ply ' + ply);
    }
    if (rand() < 0.15) positions.push({ turn: g.turn, s: dump(g) });
    const before = dump(g), cnt = g.b.filter(Boolean).length;
    const m = ms[Math.floor(rand() * ms.length)];
    const res = g.make(m);
    ok(res.end !== 'loop', 'laser loop');
    const after = g.b.filter(Boolean).length;
    ok(after === cnt || after === cnt - 1, 'piece count changed wrongly');
    // スフィンクスとスカラベは取られない
    if (res.hit >= 0) { /* hit cell already removed; check recorded */ }
    const rec = g.hist[g.hist.length - 1];
    if (rec.cap >= 0) ok([1, 3, 4].includes(K.tOf(rec.capCell)), 'indestructible piece captured');
    // 取り消しで元に戻る
    g.unmake(); ok(dump(g) === before, 'unmake mismatch');
    g.make(m);
    plies++;
  }
  wins[g.winner < 0 ? 2 : g.winner === 2 ? 2 : g.winner]++;
}
console.log('random games:', games, 'plies:', plies, 'silver/red/other:', wins.join('/'));

// 4. 参照実装（khetai）と照らし合わせる: 各局面で全部の手を指したあとの盤の集合を比べる
const fs = require('fs');
const harnessPath = path.join(__dirname, 'ref', 'harness');
if (!fs.existsSync(harnessPath)) console.log('reference harness not built: skipping comparison (see README)');
const sample = fs.existsSync(harnessPath) ? positions.slice(0, 600) : [];
const input = sample.map(p => p.turn + ' ' + p.s).join('\n') + '\n';
const refOut = sample.length ? execFileSync(harnessPath, { input, maxBuffer: 1 << 28 }).toString().split('\n') : [];
let idx = 0, same = 0, diff = 0;
const diffKinds = {};
for (const p of sample) {
  const refSet = new Set();
  while (refOut[idx] !== 'END') { refSet.add(norm(refOut[idx])); idx++; }
  idx++;
  const g = new K.Game(); // 局面を読み込む
  const rows = []; const cells = p.s.split(' ');
  for (let r = 0; r < 8; r++) rows.push(cells.slice(r * 10, r * 10 + 10).join(' '));
  g.reset(rows); g.turn = p.turn;
  const mySet = new Set();
  for (const m of g.moves()) { g.make(m); mySet.add(norm(dump(g)) + '|' + (g.winner === p.turn || g.winner === 1 - p.turn ? 1 : 0)); g.unmake(); }
  const onlyRef = [...refSet].filter(x => !mySet.has(x)), onlyMe = [...mySet].filter(x => !refSet.has(x));
  if (!onlyRef.length && !onlyMe.length) { same++; continue; }
  diff++;
  // 違いの種類を分ける
  for (const x of onlyRef) {
    const k = classify(p.s, x.split('|')[0]);
    diffKinds['ref only: ' + k] = (diffKinds['ref only: ' + k] || 0) + 1;
  }
  for (const x of onlyMe) diffKinds['mine only'] = (diffKinds['mine only'] || 0) + 1;
}
// スカラベの向きは o と o+2 が同じなので、比べる前にそろえる
function norm(x) { return x.replace(/([sS])([0-3])/g, (m, a, d) => a + (d % 2)); }
function classify(before, after) {
  before = norm(before); after = norm(after);
  const a = before.split(' '), b = after.split(' ');
  const changed = [];
  for (let i = 0; i < 80; i++) if (a[i] !== b[i]) changed.push([i, a[i], b[i]]);
  // スカラベの入れ替えでスフィンクスを動かした？
  if (changed.some(([i, x, y]) => x[0].toUpperCase() === 'L' && y !== x)) return 'scarab swapped a sphinx';
  if (changed.some(([i, x, y]) => x[0].toUpperCase() === 'X' && y[0] && y[0].toUpperCase() !== 'X' && y !== '--')) return 'swap onto pharaoh?';
  // 入れ替えで、相手の色の制限マスに駒が置かれた？
  for (const [i, x, y] of changed) {
    if (y === '--') continue;
    const silver = y[0] === y[0].toLowerCase(), col = i % 10, row = (i / 10) | 0;
    const silverForbidden = col === 0 || (col === 8 && (row === 0 || row === 7));
    const redForbidden = col === 9 || (col === 1 && (row === 0 || row === 7));
    if ((silver && silverForbidden) || (!silver && redForbidden)) return 'piece placed on forbidden square by swap';
  }
  return 'other: ' + JSON.stringify(changed);
}
console.log('reference comparison: same', same, 'different', diff);
console.log(diffKinds);

// 4b. 「危ない」表示の元: kingShots は、実際に指してファラオが撃たれる手と一致し、盤を変えない
{
  const r = rng(5); let checked = 0, found = 0;
  for (let gi = 0; gi < 100; gi++) { const g = new K.Game();
    for (let ply = 0; ply < 150 && g.winner < 0; ply++) {
      for (const p of [0, 1]) {
        const before = dump(g) + g.turn + g.key();
        const ks = g.kingShots(p).length;
        ok(dump(g) + g.turn + g.key() === before, 'kingShots changed the game');
        if (p === g.turn) { let n = 0; for (const m of g.moves()) { g.make(m); if (g.winner === p) n++; g.unmake(); } ok(n === ks, 'kingShots count mismatch'); checked++; found += ks > 0; }
      }
      const ms = g.moves(); g.make(ms[Math.floor(r() * ms.length)]);
    } }
  console.log('kingShots checked', checked, 'positions with a shot', found);
}

// 5. 速さ: 初期局面で1秒考える
{
  const g = new K.Game();
  const t = Date.now();
  const r = K.think(g, { timeMs: 1000, maxDepth: 8 });
  console.log('think: depth', r.depth, 'nodes', r.nodes, 'ms', Date.now() - t, 'score', r.score);
  ok(g.hist.length === 0 && dump(g) === dump(new K.Game()), 'think left the board changed');
}
console.log(fails ? fails + ' FAILURES' : 'ALL PASS');
