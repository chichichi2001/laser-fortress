// Texel 法の 2 周目の特徴（2026-11-17）。どれも「手番側から見て」。Rust 版の評価に入れても遅くならないように、光を両方 1 回ずつなぞるだけで出せるものに限る。
// 1 周目（features.js）との違い：thrK（光がファラオに当たっている）を、意味の違う 4 つの場面に分けた（NOTES.md の「thrK が −93 になった理由の確かめ」）。
//   kOwnOwn：手番側の光が、手番側のファラオに当たっている（手番側は直せる）
//   kOwnOpp：手番側の光が、相手のファラオに当たっている（壊さない手を指せば勝ち）
//   kOppOwn：相手の光が、手番側のファラオに当たっている（チェスの王手。手番側が直さないと負け）
//   kOppOpp：相手の光が、相手のファラオに当たっている
// ほか：matP・matA（駒の数の差）、thrP（光がファラオ以外の駒に当たっている。自分の光が相手の駒に＋、自分の駒に−、相手側も同じ向き）、
//   dist・turns・mirror（v2 の項）、guard（自分のファラオの周り 8 マスの味方）、expo（相手の光が自分のファラオから 1 マス以内を通る回数）。
const K = require('../../engine.js');
const NAMES = ['matP', 'matA', 'kOwnOwn', 'kOwnOpp', 'kOppOwn', 'kOppOpp', 'thrP', 'dist', 'turns', 'mirror', 'guard', 'expo'];
// 今の評価（V2W あり）をこの特徴の重みで書いたもの：v1 の「光がファラオに当たっている」は、撃った側から見て相手のファラオなら＋400、自分のファラオなら−400
// 手番側から見ると：kOwnOpp ＋400、kOwnOwn −400、kOppOwn −400、kOppOpp ＋400
const V2 = { matP: 100, matA: 140, kOwnOwn: -400, kOwnOpp: 400, kOppOwn: -400, kOppOpp: 400, thrP: 40, dist: -40, turns: 20, mirror: 20, guard: 0, expo: 0 };
function feats(g) {
  const me = g.turn, f = new Array(NAMES.length).fill(0), kingAt = [-1, -1], mirrors = [0, 0], b = g.b, W = 10;
  for (let q = 0; q < 80; q++) {
    const c = b[q]; if (!c) continue;
    const t = K.tOf(c), p = K.pOf(c), sgn = p === me ? 1 : -1;
    if (t === 1) f[0] += sgn; else if (t === 3) f[1] += sgn;
    if (K.PIECES[t].king) kingAt[p] = q; else if (t === 1 || t === 2) mirrors[p]++;
  }
  for (let p = 0; p < 2; p++) {
    const ps = p === me ? 1 : -1, tr = g.tracePath(p);
    if (tr.hit >= 0) {
      const hc = b[tr.hit], hp = K.pOf(hc);
      if (K.PIECES[K.tOf(hc)].king) {
        if (p === me) f[hp === me ? 2 : 3] += 1; else f[hp === me ? 4 : 5] += 1;
      } else f[6] += ps * (hp === p ? -1 : 1);
    }
    const k = kingAt[1 - p];
    if (k >= 0) {
      const kr = (k / W) | 0, kc = k % W; let best = 99, turns = 0;
      for (let i = 1; i < tr.path.length; i++) { const st = tr.path[i], dd = Math.abs(st.r - kr) + Math.abs(st.c - kc); if (dd < best) best = dd; if (st.out !== undefined) turns++; }
      if (best === 99) best = 12;
      f[7] += ps * best; f[8] += ps * Math.min(turns, 4); f[9] += ps * mirrors[p];
    }
    const mk = kingAt[p];
    if (mk >= 0) {
      const r = (mk / W) | 0, c = mk % W; let n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue; const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 7 || cc < 0 || cc > 9) continue;
        const x = b[rr * W + cc]; if (x && K.pOf(x) === p) n++;
      }
      f[10] += ps * n;
      // 相手の光が自分のファラオから 1 マス以内を通る回数（相手の光の道筋は、相手 p' = 1-p の tracePath）
      const otr = g.tracePath(1 - p); let e = 0;
      for (let i = 1; i < otr.path.length; i++) { const st = otr.path[i]; if (Math.abs(st.r - r) <= 1 && Math.abs(st.c - c) <= 1) e++; }
      f[11] += ps * e;
    }
  }
  return f;
}
module.exports = { NAMES, V2, feats };
