// assass_fortress.js：assass_follow.js に、手を指す前に相手が要塞（3.1 節の広いほう）を持っていたか・潜入できたかを足したもの（2026-11-26、外部の査読の確かめ）
// 暗殺のあと、本当に崩したか（2026-11-25）
// node checks/nn/assass_follow.js <setup> <対局.games.jsonl>...   （rs_sprt.js の棋譜）
// 暗殺＝入れ替えの手のうち、指したあとのスカラベが相手のファラオのまわり 8 マスにいる手（swaps.js と同じ）。
// 「崩した」＝その手を指した側が、その手から N 手以内（両者合わせて、既定 6＝自分の手 3 回）に、
//   その手を指す直前の「相手のファラオを含む固まり」の駒を、自分の光で取ったこと。駒の行き先は追う。ファラオを取った（勝った）のも含む。
// 比べるために、暗殺でないふつうの手（最初の 4 手を除く、自分の手すべて）でも同じ割合を出す。
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { pOf, tOf, W, H } = K;
const N = +(process.env.N || 6);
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
function fortress(g, p) {   // 手番の側（1-p の相手＝p が守る側）：p の固まり C が 3 駒以上で、手番の側のどの合法手も C の駒を取らない
  const C = cluster(g, p); if (C.size < 3) return false;
  for (const m of g.moves()) { g.make(m); const r = g.hist[g.hist.length - 1]; const hit = r.cap >= 0 && C.has(r.cap); g.unmake(); if (hit) return false; }
  return true;
}
function canInfil(g, p) { const ks = kingSq(g, 1 - p); for (const m of g.moves()) if (m.swap && near(m.to, ks)) return true; return false; }
const rows = [], per = [];
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) {
  const gm = JSON.parse(l), A = gm.a_silver ? 0 : 1, mv = gm.moves.split(' '); const start = rows.length;
  const g = new K.Game(setup === 'classic' ? undefined : setup);
  const open = [];   // まだ見張っている手：{who, p, set, left, kind}
  mv.forEach((s, i) => {
    const m = g.moves().find(x => mt(x) === s); if (!m) throw new Error('合法でない ' + s);
    const p = g.turn;
    const fresh = i >= 4 ? { who: p === A ? 'A' : 'B', p, set: cluster(g, 1 - p), left: N, kind: 'other', done: false, fort: fortress(g, 1 - p), can: canInfil(g, p) } : null;
    const all = fresh ? open.concat([fresh]) : open;
    // 見張っている固まりの駒の行き先を追う（動く・入れ替わる）
    for (const o of all) if (m.to >= 0) { const a = o.set.has(m.from), b = o.set.has(m.to); o.set.delete(m.from); o.set.delete(m.to); if (a) o.set.add(m.to); if (b && m.swap) o.set.add(m.from); }
    g.make(m);
    const r = g.hist[g.hist.length - 1];
    if (fresh) fresh.kind = m.swap && near(m.to, kingSq(g, 1 - p)) ? 'ass' : 'other';
    for (const o of all) { if (r.cap >= 0 && p === o.p && o.set.has(r.cap) && pOf(r.capCell) === 1 - o.p) o.done = true; if (r.cap >= 0) o.set.delete(r.cap); o.left--; }
    if (fresh) open.push(fresh);
    for (let k = open.length - 1; k >= 0; k--) if (open[k].left <= 0 || open[k].done) { rows.push({ who: open[k].who, kind: open[k].kind, hit: open[k].done, fort: open[k].fort, can: open[k].can }); open.splice(k, 1); }
  });
  for (const o of open) rows.push({ who: o.who, kind: o.kind, hit: !!o.done, cut: true, fort: o.fort, can: o.can });   // 局が N 手より前に終わった（取っていなければ崩していない扱い）
  const c = {}; for (const r of rows.slice(start)) { const k = r.who + ':' + r.kind + (r.fort ? ':fort' : '') + (r.fort && r.can ? ':can' : ''); c[k] = c[k] || [0, 0]; c[k][0]++; if (r.hit) c[k][1]++; }
  per.push({ i: gm.i, c });
}
const out = {};
for (const r of rows) { const k = r.who + ':' + r.kind + (r.fort ? ':fort' : '') + (r.fort && r.can ? ':can' : ''); out[k] = out[k] || [0, 0]; out[k][0]++; if (r.hit) out[k][1]++; }
console.log(JSON.stringify(process.env.PERGAME ? per : out));
