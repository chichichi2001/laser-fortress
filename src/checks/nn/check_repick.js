// 段階 2 の指し直しの棋譜の確かめ（docs/reselection.md の 5 節、2026-12-03）。buhen_play.js を見ずに書き直したのではなく、同じ決まりを別に書いたもの。
// node check_repick.js <positions.jsonl> <runs...>
//   局面から cont の手を審判のルールで再生し、手がすべて合法か、崩れた（はじめの固まりの駒が、動き・入れ替えを追って 1 つでも取られた）・崩れた手数・崩した側・点・手数が記録と合うかを確かめる。
//   あわせて、どの局面にも (nn,200)・(rocket,200)・(rocket,1000) の局がちょうど 1 局ずつあるかを確かめる。外れが 1 つでもあれば終了コード 1。
const fs = require('fs'); const K = require(require('path').join(__dirname, '..', '..', 'engine.js')); const { pOf, W: BW, H: BH } = K;
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
function cluster(g, p) {
  let king = -1; for (let i = 0; i < g.b.length; i++) { const c = g.b[i]; if (c && pOf(c) === p && K.tOf(c) === 4) king = i; }
  const seen = new Set(king >= 0 ? [king] : []), st = king >= 0 ? [king] : [];
  while (st.length) { const q = st.pop(), r = (q / BW) | 0, c = q % BW;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= BH || cc < 0 || cc >= BW) continue;
      const x = rr * BW + cc, cell = g.b[x]; if (cell && pOf(cell) === p && !seen.has(x)) { seen.add(x); st.push(x); } } }
  return seen;
}
const pos = {}; for (const l of fs.readFileSync(process.argv[2], 'utf8').trim().split('\n')) { const p = JSON.parse(l); pos[p.pi] = p; }
const have = {}; let bad = 0, n = 0;
for (const f of process.argv.slice(3)) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
  const r = JSON.parse(l); n++; const p = pos[r.pi]; const key = r.att + ':' + r.att_ms; (have[r.pi] = have[r.pi] || []).push(key);
  const g = new K.Game(p.setup === 'classic' ? undefined : p.setup); for (const t of p.moves) g.make(g.moves().find(x => mt(x) === t));
  const def = p.def, attSide = 1 - def; let set = cluster(g, def), broken = false, brokenAt = -1, brokenBy = '', k = 0, ok = true;
  for (const t of (r.cont ? r.cont.split(' ') : [])) {
    if (g.winner >= 0) { ok = false; break; }
    const m = g.moves().find(x => mt(x) === t); if (!m) { ok = false; break; }
    const ns = new Set(set); if (m.to >= 0) { const a = set.has(m.from), b = set.has(m.to); ns.delete(m.from); ns.delete(m.to); if (a) ns.add(m.to); if (b && m.swap) ns.add(m.from); }
    const mover = g.turn; g.make(m); k++; const h = g.hist[g.hist.length - 1];
    if (h.cap >= 0 && ns.has(h.cap)) { ns.delete(h.cap); if (!broken && pOf(h.capCell) === def) { broken = true; brokenAt = k; brokenBy = mover === attSide ? 'att' : 'def'; } }
    set = ns;
  }
  const score = g.winner === attSide ? 1 : g.winner === def ? 0 : 0.5;
  if (!ok || k !== r.plies || (k < 80 && g.winner < 0) || broken !== r.broken || brokenAt !== r.brokenAt || brokenBy !== r.brokenBy || score !== r.score) { bad++; console.log('外れ', f, r.pi, key, ok, k, r.plies, broken, r.broken, brokenAt, r.brokenAt, score, r.score); }
}
const want = ['nn:200', 'rocket:200', 'rocket:1000'];
for (const pi in pos) { const h = (have[pi] || []).slice().sort().join(','); if (h !== want.slice().sort().join(',')) { bad++; console.log('局の数が合わない', pi, h); } }
console.log('局', n, '局面', Object.keys(pos).length, '外れ', bad); process.exit(bad ? 1 : 0);
