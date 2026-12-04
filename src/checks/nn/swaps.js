// スカラベの入れ替えと暗殺を数える（2026-11-25）
// node checks/nn/swaps.js <setup> <対局.games.jsonl>...   （rs_sprt.js の棋譜。A と B の手を分けて数える）
// 暗殺＝入れ替えの手のうち、指したあとのスカラベが相手のファラオのまわり 8 マスにいる手（2026-11-23 の作者の名前を、数えられる形にした）。
// 最初の 4 手（でたらめな序盤）は数えない。あわせて、相手が狭義のブヘン（ファラオを含む 3 駒以上の固まり）を持った局面があったかも見る。
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { pOf, tOf, W, H } = K;
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const [setup, ...files] = process.argv.slice(2);
function kingSq(g, p) { for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && pOf(c) === p && tOf(c) === 4) return q; } return -1; }
const near = (a, b) => a >= 0 && b >= 0 && a !== b && Math.abs(((a / W) | 0) - ((b / W) | 0)) <= 1 && Math.abs(a % W - b % W) <= 1;
function cluster(g, p) {
  const k = kingSq(g, p); if (k < 0) return new Set();
  const seen = new Set([k]), st = [k];
  while (st.length) { const q = st.pop(), r = (q / W) | 0, c = q % W;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue;
      const x = rr * W + cc, cell = g.b[x]; if (!cell || pOf(cell) !== p || seen.has(x)) continue; seen.add(x); st.push(x); } }
  return seen;
}
function narrow(g, p) {   // 手番の側（p でない側）のどの手でも、p の固まりの駒が取られないか
  const cl = cluster(g, p); if (cl.size < 3) return false;
  for (const m of g.moves()) { g.make(m); const r = g.hist[g.hist.length - 1]; const hit = r.cap >= 0 && cl.has(r.cap) && pOf(r.capCell) === p; g.unmake(); if (hit) return false; }
  return true;
}
const games = [];
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) games.push(JSON.parse(l));
const out = [];
for (const gm of games) {
  const g = new K.Game(setup === 'classic' ? undefined : setup), A = gm.a_silver ? 0 : 1;
  const c = { A: { moves: 0, swaps: 0, ass: 0 }, B: { moves: 0, swaps: 0, ass: 0 } }; let run = [0, 0], buhen = [false, false];
  gm.moves.split(' ').forEach((s, i) => {
    const m = g.moves().find(x => mt(x) === s); if (!m) throw new Error('合法でない ' + s);
    const p = g.turn, who = p === A ? 'A' : 'B';
    g.make(m);
    if (i >= 4) {
      c[who].moves++;
      if (m.swap) { c[who].swaps++; if (near(m.to, kingSq(g, 1 - p))) c[who].ass++; }
      // 指したあと、相手（今の手番）から見て p の固まりが狭義のブヘンか。3 回続けば「ブヘンになった」
      if (narrow(g, p)) { if (++run[p] >= 3) buhen[p] = true; } else run[p] = 0;
    }
  });
  out.push({ i: gm.i, score: gm.score, c, buhenA: buhen[A], buhenB: buhen[1 - A] });
}
console.log(JSON.stringify(out));
