// ブヘンの局面を集める（2026-11-24、作者の定義）
// ブヘン＝同じ色の駒が隣り合って（斜めも含む 8 方向）つながった固まりで、どの駒も取られない配置。実験で見るのはファラオを含む固まり。
//   狭義：相手のどの 1 手（指して光を出すところまで）でも、固まりのどの駒も取られない。
//   広義：空いているマスのどこから、どの向きに光を出しても、固まりのどの駒の壁にも当たらない。
// node checks/nn/buhen.js games <出力.jsonl> <対局.games.jsonl>...   … 対局から、守る側の狭義のブヘンが 3 回続けて（相手の手番で 6 手のあいだ）保たれた最初の局面を、局ごと・守る側ごとに 1 つ
// node checks/nn/buhen.js probs <出力.jsonl> <問題.jsonl>               … 王様問題セットの局面で、手番でない側の固まりを調べる（ブヘンでない問題も印をつけて残す）
// 出力 1 行：{src, setup, moves（その局面までの手）, def（守る側）, size（固まりの駒の数）, narrow, broad, ply}
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { PIECES, tOf, pOf, oOf, DR, DC, W, H } = K;
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const MIN_SIZE = +(process.env.MIN_SIZE || 3), STABLE = +(process.env.STABLE || 3), FROM_PLY = 20;   // 環境変数で変えられる

function cluster(g, p) {
  let king = -1; for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && pOf(c) === p && tOf(c) === 4) king = q; }
  if (king < 0) return new Set();
  const seen = new Set([king]), st = [king];
  while (st.length) {
    const q = st.pop(), r = (q / W) | 0, c = q % W;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue;
      const x = rr * W + cc, cell = g.b[x]; if (!cell || pOf(cell) !== p || seen.has(x)) continue;
      seen.add(x); st.push(x);
    }
  }
  return seen;
}
// 狭義：p でない側（手番）のどの手でも、固まりの駒が取られないか
function narrow(g, p, cl) {
  for (const m of g.moves()) {
    // 2026-11-26（外部の査読で見つかった直し）：入れ替えでは、m.to にいた駒が m.from へ押し出される。
    // 取られた駒が手の前にいたマスで、固まりの駒かどうかを見る（押し出されてすぐ撃たれた駒も数える）。
    g.make(m); const r = g.hist[g.hist.length - 1];
    const pre = x => (m.swap && x === m.from) ? m.to : (m.swap && x === m.to) ? m.from : x;
    const hit = r.cap >= 0 && pOf(r.capCell) === p && cl.has(pre(r.cap));
    g.unmake(); if (hit) return false;
  }
  return true;
}
// 広義：空いているマスのどこから、どの向きに光を出しても、固まりの駒の壁に当たらないか
function broad(g, cl) {
  for (let s = 0; s < 80; s++) {
    if (g.b[s]) continue;
    for (let d0 = 0; d0 < 4; d0++) {
      let d = d0, r = (s / W) | 0, c = s % W;
      for (let st = 0; st < 400; st++) {
        r += DR[d]; c += DC[d]; if (r < 0 || r >= H || c < 0 || c >= W) break;
        const x = r * W + c, cell = g.b[x]; if (!cell) continue;
        const o2 = oOf(cell), act = PIECES[tOf(cell)].faces[((d + 2) % 4 - o2 + 4) % 4];
        if (act === 'K') { if (cl.has(x)) return false; break; }
        if (act === 'B') break;
        d = (act + o2) % 4;
      }
    }
  }
  return true;
}
function check(g, p) {
  const cl = cluster(g, p); if (cl.size < MIN_SIZE) return { size: cl.size, narrow: false, broad: false };
  return { size: cl.size, narrow: narrow(g, p, cl), broad: broad(g, cl) };
}
function replay(setup, mv) {
  const g = new K.Game(setup === 'classic' ? undefined : setup);
  for (const s of mv) { const m = g.moves().find(x => mt(x) === s); if (!m) return null; g.make(m); }
  return g;
}
const [mode, outf, ...files] = process.argv.slice(2);
const out = [];
if (mode === 'games') {
  for (const f of files) {
    const base = path.basename(f), s0 = /imhotep/.test(base) ? 'imhotep' : /dynasty/.test(base) ? 'dynasty' : 'classic';
    for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
      if (!l) continue; const rec = JSON.parse(l); if (!rec.moves) continue;
      const mv = rec.moves.trim().split(/\s+/);
      let setup = null; for (const s of [s0, 'classic', 'imhotep', 'dynasty']) if (replay(s, mv.slice(0, 6))) { setup = s; break; }
      if (!setup) continue;
      const g = new K.Game(setup === 'classic' ? undefined : setup); const run = [0, 0], done = [false, false];
      for (let i = 0; i < mv.length; i++) {
        if (g.winner >= 0) break;
        if (i >= FROM_PLY) {
          const p = 1 - g.turn;   // 守る側＝手番でない側
          if (!done[p]) {
            const c = check(g, p);
            run[p] = c.narrow ? run[p] + 1 : 0;
            if (run[p] === 1) run[p + 2] = i;   // 続き始めた手数
            if (run[p] >= STABLE) {
              const at = run[p + 2]; done[p] = true;
              const g2 = replay(setup, mv.slice(0, at)); const c2 = check(g2, p);
              out.push({ src: base + '#' + rec.i, setup, moves: mv.slice(0, at), def: p, size: c2.size, narrow: c2.narrow, broad: c2.broad, ply: at });
            }
          }
        }
        const m = g.moves().find(x => mt(x) === mv[i]); if (!m) break; g.make(m);
      }
    }
    console.error(base, '集めた', out.length);
  }
} else if (mode === 'probs') {
  for (const f of files) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
    const pr = JSON.parse(l); const g = replay(pr.setup, pr.moves); if (!g || g.winner >= 0) continue;
    const p = 1 - g.turn, c = check(g, p);
    out.push({ src: pr.id, setup: pr.setup, moves: pr.moves, def: p, size: c.size, narrow: c.narrow, broad: c.broad, ply: pr.moves.length, kind: pr.kind });
  }
}
fs.writeFileSync(outf, out.map(x => JSON.stringify(x)).join('\n') + '\n');
console.error('書いた', outf, out.length, '狭義', out.filter(x => x.narrow).length, '広義', out.filter(x => x.broad).length);
