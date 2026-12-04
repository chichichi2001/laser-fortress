// NN 版 v2 の入力に足す光の道（2026-11-21）
//   node checks/nn/laser_feats.js <組の置き場> → 同じ置き場に laser_XXXX.txt（組の 1 行ごとに、足す入力の番号を空白区切りで）
// 手番の側から見た向き（赤の手番は 180 度回す）で、番号は：
//   3200+q 自分の光が通るマス、3280+q 相手の光が通るマス、3360+q 自分の光が自分の駒を取るマス、3440+q 自分の光が相手の駒を取るマス、
//   3520+q 相手の光が相手自身の駒を取るマス、3600+q 相手の光が自分の駒を取るマス、3680+q 自分の光が止められるマス、3760+q 相手の光が止められるマス
// 「光」は、今その側が手を指したとき（パスでも）に出る光。スフィンクスのマスは入れない。
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const d = process.argv[2]; const g = new K.Game();
for (const f of fs.readdirSync(d).filter(x => /^chunk_\d+\.tsv$/.test(x)).sort()) {
  const out = [];
  for (const l of fs.readFileSync(path.join(d, f), 'utf8').trim().split('\n')) {
    const a = l.split('\t'), hx = a[1], me = +a[2];
    for (let q = 0; q < 80; q++) g.b[q] = parseInt(hx.substr(2 * q, 2), 16);
    const cq = q => me === 1 ? 79 - q : q; const fs_ = [];
    for (const p of [me, 1 - me]) {
      const tr = g.tracePath(p), mine = p === me;
      for (let i = 1; i < tr.path.length; i++) { const st = tr.path[i]; const q = st.r * 10 + st.c; fs_.push((mine ? 3200 : 3280) + cq(q)); }
      if (tr.end === 'kill') { const own = K.pOf(g.b[tr.hit]) === p; fs_.push((mine ? (own ? 3360 : 3440) : (own ? 3520 : 3600)) + cq(tr.hit)); }
      if (tr.end === 'block') { const st = tr.path[tr.path.length - 1]; fs_.push((mine ? 3680 : 3760) + cq(st.r * 10 + st.c)); }
    }
    out.push([...new Set(fs_)].join(' '));
  }
  fs.writeFileSync(path.join(d, f.replace('chunk_', 'laser_').replace('.tsv', '.txt')), out.join('\n') + '\n');
}
console.log('光の道の入力を書いた');
