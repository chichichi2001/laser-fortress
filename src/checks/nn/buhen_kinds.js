// 崩しの「主役」探し（探索、2026-11-26）：要塞崩しの回し直し（buhen_play2）で、攻める側が崩した手の種類と、取った駒の種類、
// 攻める側のふだんの手（局面から崩すまで、または終わりまで）の種類の割合を数える。
// node checks/nn/buhen_kinds.js <局面.jsonl> <buhen_play2_part*.jsonl>...
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const { pOf, tOf, W } = K;
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const kingSq = (g, p) => { for (let q = 0; q < 80; q++) { const c = g.b[q]; if (c && pOf(c) === p && tOf(c) === 4) return q; } return -1; };
const near = (a, b) => a >= 0 && b >= 0 && a !== b && Math.abs(((a / W) | 0) - ((b / W) | 0)) <= 1 && Math.abs(a % W - b % W) <= 1;
const NAME = { 1: 'pyramid', 2: 'scarab', 3: 'anubis', 4: 'pharaoh', 5: 'sphinx' };
function kind(g, m) {
  const t = tOf(g.b[m.from]), nm = NAME[t];
  if (m.to < 0) return nm + '_rotate';
  if (m.swap) { const p = g.turn; return 'scarab_swap'; }
  return nm + '_move';
}
const [posf, ...files] = process.argv.slice(2);
const pos = {}; for (const l of fs.readFileSync(posf, 'utf8').trim().split('\n')) { const e = JSON.parse(l); pos[e.pi] = e; }
const out = { nn: { brk: {}, cap: {}, all: {} }, rocket: { brk: {}, cap: {}, all: {} } };
const inc = (o, k) => o[k] = (o[k] || 0) + 1;
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.trim()) {
  const r = JSON.parse(l), e = pos[r.pi], O = out[r.att];
  const g = new K.Game(e.setup === 'classic' ? undefined : e.setup);
  for (const s of e.moves) g.make(g.moves().find(x => mt(x) === s));
  const attSide = 1 - e.def, cont = r.cont ? r.cont.split(' ') : [];
  const last = r.broken && r.brokenBy === 'att' ? r.brokenAt : cont.length;
  for (let i = 0; i < last; i++) {
    const m = g.moves().find(x => mt(x) === cont[i]); const p = g.turn; let k = kind(g, m);
    if (k === 'scarab_swap') k += '_' + (p === attSide ? 'x' : '');   // 下で潜入かどうかを分ける
    g.make(m);
    if (k.startsWith('scarab_swap')) k = 'scarab_swap' + (near(m.to, kingSq(g, 1 - p)) ? '_infil' : '_other');
    if (p === attSide) inc(O.all, k);
    if (i + 1 === r.brokenAt && r.broken && r.brokenBy === 'att') { inc(O.brk, k); const h = g.hist[g.hist.length - 1]; inc(O.cap, NAME[tOf(h.capCell)]); }
  }
}
console.log(JSON.stringify(out));
