// 図 1 の例を探す：かりあげ（A）の暗殺（入れ替えで相手のファラオの隣へ）で、その手か次の自分の手の光で、相手のファラオの固まりの駒を取った場面。
// 直前に相手が狭義の要塞（3 回以上続けて）を持っていたものを優先。node fig/find_example.js <setup> <games.jsonl>
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'src', 'engine.js'));
const { pOf, tOf, W, H } = K;
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const [setup, file] = process.argv.slice(2);
function kingSq(g, p) { for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && pOf(c) === p && tOf(c) === 4) return q; } return -1; }
const near = (a, b) => a >= 0 && b >= 0 && a !== b && Math.abs(((a / W) | 0) - ((b / W) | 0)) <= 1 && Math.abs(a % W - b % W) <= 1;
function cluster(g, p) { const k = kingSq(g, p); if (k < 0) return new Set(); const seen = new Set([k]), st = [k];
  while (st.length) { const q = st.pop(), r = (q / W) | 0, c = q % W; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue; const x = rr * W + cc, cell = g.b[x]; if (!cell || pOf(cell) !== p || seen.has(x)) continue; seen.add(x); st.push(x); } }
  return seen; }
function narrow(g, p) { const cl = cluster(g, p); if (cl.size < 3) return false; for (const m of g.moves()) { g.make(m); const r = g.hist[g.hist.length - 1]; const hit = r.cap >= 0 && cl.has(r.cap) && pOf(r.capCell) === p; g.unmake(); if (hit) return false; } return true; }
for (const l of fs.readFileSync(file, 'utf8').split('\n')) { if (!l.trim()) continue; const gm = JSON.parse(l), A = gm.a_silver ? 0 : 1, mv = gm.moves.split(' ');
  const g = new K.Game(setup === 'classic' ? undefined : setup); let run = 0, pend = null;
  for (let i = 0; i < mv.length; i++) { const m = g.moves().find(x => mt(x) === mv[i]); const p = g.turn;
    const cl = cluster(g, 1 - p), fort = run;
    g.make(m); const r = g.hist[g.hist.length - 1];
    if (p === A && pend && pend.ply === i - 2 && r.cap >= 0 && pend.cl.has(r.cap) && pOf(r.capCell) === 1 - p) console.log(JSON.stringify({ i: gm.i, ply: pend.ply, fort: pend.fort, size: pend.cl.size, capType: tOf(r.capCell), score: gm.score, plies: gm.plies, mv1: mv[pend.ply], mv2: mv[i] }));
    if (p === A) pend = (i >= 4 && m.swap && near(m.to, kingSq(g, 1 - p))) ? { ply: i, cl: new Set([...cl].map(q => q === m.to && m.swap ? m.from : q)), fort } : null;
    if (p === A) { /* nothing */ } else { if (narrow(g, p)) run++; else run = 0; }
  } }
