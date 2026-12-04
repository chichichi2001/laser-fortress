// NN 版の段階 1：局面を集める（2026-11-21）
//   node checks/nn/harvest.js <出力.jsonl> <対局.games.jsonl> ...   （環境変数 STEP＝何手おきに拾うか、既定 2。FROM＝何手目から、既定 6）
// SPRT などのろけっと系どうしの対局から局面を拾い、同じ局面（駒・向き・手番が同じ）は 1 つにまとめる。
// 配置はファイル名に classic／imhotep／dynasty があればそれ、なければ classic。手が合わなければ残りの配置を順に試す。
// 1 行＝1 局面 {key, s: 配置, b: 盤（80 マスの駒の番号を 16 進 2 桁で）, t: 手番, n: 最後に駒が取られてからの手数, p: 手数,
//   w/d/l: その局面から手番の側が勝った・引き分け・負けた局の数, mv: （MV=1 のときだけ）最初に出た局の、その局面までの手}
// 盤から作った局面と、手を並べ直した局面で、Rust の深さ 3〜5 の点数が 263 局面すべてで同じことを確かめた（2026-11-21）。
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const STEP = +(process.env.STEP || 2), FROM = +(process.env.FROM || 6);
const out = process.argv[2], files = process.argv.slice(3);
const map = new Map(); let games = 0, bad = 0, seen = 0;
function replay(setup, mv) {
  const g = new K.Game(setup === 'classic' ? undefined : setup);
  for (const s of mv) { const m = g.moves().find(x => mt(x) === s); if (!m) return null; g.make(m); }
  return true;
}
for (const f of files) {
  const base = path.basename(f); let s0 = /imhotep/.test(base) ? 'imhotep' : /dynasty/.test(base) ? 'dynasty' : 'classic';
  for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
    if (!l) continue; const r = JSON.parse(l); if (!r.moves) continue;
    const mv = r.moves.trim().split(/\s+/);
    let setup = null; for (const s of [s0, 'classic', 'imhotep', 'dynasty']) if (replay(s, mv)) { setup = s; break; }
    if (!setup) { bad++; continue; }
    games++;
    const g = new K.Game(setup === 'classic' ? undefined : setup);
    let n = 0;
    for (let i = 0; i < mv.length; i++) {
      if (g.winner >= 0) break;
      if (i >= FROM && (i - FROM) % STEP === 0) {
        seen++;
        const key = g.key(), me = g.turn;
        const res = r.winner === 2 || r.winner == null || r.winner < 0 ? 'd' : r.winner === me ? 'w' : 'l';
        let e = map.get(key);
        if (!e) { let b = ''; for (let q = 0; q < 80; q++) b += (g.b[q] & 255).toString(16).padStart(2, '0');
          e = { key, s: setup, b, t: me, n, p: i, w: 0, d: 0, l: 0 }; if (process.env.MV) e.mv = mv.slice(0, i).join(' '); map.set(key, e); }
        e[res]++;
      }
      const m = g.moves().find(x => mt(x) === mv[i]); g.make(m);
      const rec = g.hist[g.hist.length - 1]; n = rec.cap >= 0 ? 0 : n + 1;
    }
  }
  process.stderr.write(`${base}：ここまで ${games} 局、拾った ${seen}、まとめて ${map.size} 局面\n`);
}
const fd = fs.openSync(out, 'w'); let buf = [];
for (const e of map.values()) { buf.push(JSON.stringify(e)); if (buf.length >= 10000) { fs.writeSync(fd, buf.join('\n') + '\n'); buf = []; } }
if (buf.length) fs.writeSync(fd, buf.join('\n') + '\n'); fs.closeSync(fd);
console.log(`対局 ${games}（手が合わない ${bad}）、拾った局面 ${seen}、同じ局面をまとめて ${map.size}`);
