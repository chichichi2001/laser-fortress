// 要塞崩しの回し直し（buhen_play2）で、崩した手の前に潜入があったかを数える（2026-11-26、数え方は対局を見る前に決めた）
// node checks/nn/buhen_infil.js <局面.jsonl> <buhen_play2_part*.jsonl>...
//   攻める側が崩した局（brokenBy＝att）ごとに、崩した手（brokenAt 手目）までの 6 手（崩した手を含む、両者合わせて）に、
//   攻める側の潜入（スカラベの入れ替えで、指したあとのスカラベが相手のファラオのまわり 8 マス）があったか。
//   出力：1 行 1 局 {pi, att, src, tier, broken, brokenBy, infil}（infil は攻める側が崩した局だけ true/false）
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { pOf, tOf, W } = K;
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const kingSq = (g, p) => { for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && pOf(c) === p && tOf(c) === 4) return q; } return -1; };
const near = (a, b) => a >= 0 && b >= 0 && a !== b && Math.abs(((a / W) | 0) - ((b / W) | 0)) <= 1 && Math.abs(a % W - b % W) <= 1;
const [posf, ...files] = process.argv.slice(2);
const pos = {}; for (const l of fs.readFileSync(posf, 'utf8').trim().split('\n')) { const e = JSON.parse(l); pos[e.pi] = e; }
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) {
  const r = JSON.parse(l), e = pos[r.pi];
  const out = { pi: r.pi, att: r.att, src: e.src, tier: e.tier, broken: r.broken, brokenBy: r.brokenBy, score: r.score, infil: null };
  if (r.broken && r.brokenBy === 'att') {
    const g = new K.Game(e.setup === 'classic' ? undefined : e.setup);
    for (const s of e.moves) g.make(g.moves().find(x => mt(x) === s));
    const attSide = 1 - e.def, cont = r.cont.split(' '); let infil = false;
    cont.forEach((s, i) => { if (i >= r.brokenAt) return; const m = g.moves().find(x => mt(x) === s); if (!m) throw new Error('合法でない ' + r.pi + ' ' + s);
      const p = g.turn; g.make(m);
      if (p === attSide && i + 1 > r.brokenAt - 6 && m.swap && near(m.to, kingSq(g, 1 - p))) infil = true; });
    out.infil = infil;
  }
  console.log(JSON.stringify(out));
}
