// 棋譜（select_adv.js が読む形の jsonl）を審判のルールで最後まで再生し、手がすべて合法で、勝ち負けと手数（はじめのでたらめな 4 手を除く）が記録と合うかを確かめる（2026-12-03、docs/reselection.md 段階 1 の棋譜の確かめ）。
// node check_games.js <files...>   外れた局を表示し、1 局でも外れれば終了コード 1。
const fs = require('fs'); const K = require(require('path').join(__dirname, '..', '..', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
let bad = 0, n = 0;
for (const f of process.argv.slice(2)) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
  const r = JSON.parse(l); n++; const g = new K.Game(r.setup === 'classic' ? undefined : r.setup); const mv = r.moves.trim().split(/\s+/); let ok = true;
  for (const t of mv) { if (g.winner >= 0) { ok = false; break; } const m = g.moves().find(x => mt(x) === t) || (g.openingMoves ? g.openingMoves().find(x => mt(x) === t) : null); if (!m) { ok = false; break; } g.make(m); }
  if (!ok || g.winner !== r.winner || mv.length - 4 !== r.plies) { bad++; console.log('外れ', f, r.idx, ok, g.winner, r.winner, mv.length, r.plies); }
}
console.log('局', n, '外れ', bad); process.exit(bad ? 1 : 0);
