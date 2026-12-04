// 局を丸ごと取り分ける検証用（2026-11-21）：取り分けた対局ファイルにしか出てこない局面の「盤<TAB>手番」を書き出す
//   node checks/nn/hold_split.js <出力.txt> <取り分けるファイル,カンマ区切り> <対局.games.jsonl> ...
// harvest.js と同じ拾い方（6 手目から 2 手おき）。学び用の局と同じ局面は入れない（取り分けた局だけに出る局面だけ）。
const path = require('path'), fs = require('fs');
const K = require(path.join(__dirname, '..', '..', 'engine.js'));
const mt = x => `${x.from},${x.to},${x.rot === 'flip' ? 'f' : x.rot},${x.swap ? 1 : 0}`;
const [out, hold] = [process.argv[2], new Set(process.argv[3].split(','))]; const files = process.argv.slice(4);
const STEP = 2, FROM = 6; const inHold = new Map();
for (const f of files) {
  const base = path.basename(f), h = hold.has(base); let s0 = /imhotep/.test(base) ? 'imhotep' : /dynasty/.test(base) ? 'dynasty' : 'classic';
  for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
    if (!l) continue; const r = JSON.parse(l); if (!r.moves) continue; const mv = r.moves.trim().split(/\s+/);
    let g = null;
    for (const s of [s0, 'classic', 'imhotep', 'dynasty']) { const t = new K.Game(s === 'classic' ? undefined : s); let ok = true; for (const x of mv) { const m = t.moves().find(y => mt(y) === x); if (!m) { ok = false; break; } t.make(m); } if (ok) { g = new K.Game(s === 'classic' ? undefined : s); break; } }
    if (!g) continue;
    for (let i = 0; i < mv.length; i++) {
      if (g.winner >= 0) break;
      if (i >= FROM && (i - FROM) % STEP === 0) {
        let b = ''; for (let q = 0; q < 80; q++) b += (g.b[q] & 255).toString(16).padStart(2, '0');
        const k = b + '\t' + g.turn; const prev = inHold.get(k); inHold.set(k, prev === undefined ? h : prev && h);
      }
      g.make(g.moves().find(x => mt(x) === mv[i]));
    }
  }
}
const keys = [...inHold].filter(([k, h]) => h).map(([k]) => k);
fs.writeFileSync(out, keys.join('\n') + '\n'); console.log(`取り分けた局だけに出る局面 ${keys.length}（全部 ${inHold.size}）`);
