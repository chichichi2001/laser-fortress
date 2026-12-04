// Texel 法のための特徴量と、重みつきの評価（engine.js は変えずに、実行時だけ評価を差し替える）
// 特徴量はすべて「手番側から見て」。f·w が評価の点数になる。
const K = require('../../engine.js');
const NAMES = ['matP', 'matA', 'thrK', 'thrP', 'dist', 'turns', 'mirror', 'guard', 'expo'];
// 今の engine の評価（w なし）と V2W を、この特徴量の重みで書いたもの
const BASE = { matP: 100, matA: 140, thrK: 400, thrP: 40, dist: 0, turns: 0, mirror: 0, guard: 0, expo: 0 };
const V2 = Object.assign({}, BASE, { dist: -40, turns: 20, mirror: 20 });
function feats(g) {
  const me = g.turn, f = new Float64Array(NAMES.length), kingAt = [-1, -1], mirrors = [0, 0];
  const b = g.b, W = 10;
  for (let q = 0; q < 80; q++) {
    const c = b[q]; if (!c) continue;
    const t = K.tOf(c), p = K.pOf(c), sgn = p === me ? 1 : -1;
    if (t === 1) f[0] += sgn; else if (t === 3) f[1] += sgn;
    if (K.PIECES[t].king) kingAt[p] = q; else if (t === 1 || t === 2) mirrors[p]++;
  }
  for (let p = 0; p < 2; p++) {
    const ps = p === me ? 1 : -1, tr = g.tracePath(p);
    if (tr.hit >= 0) {
      const hc = b[tr.hit], sign = K.pOf(hc) === p ? -1 : 1;
      if (K.PIECES[K.tOf(hc)].king) f[2] += ps * sign; else f[3] += ps * sign;
    }
    const k = kingAt[1 - p];
    if (k >= 0) {
      const kr = (k / W) | 0, kc = k % W; let best = 99, turns = 0;
      for (let i = 1; i < tr.path.length; i++) {
        const st = tr.path[i], dd = Math.abs(st.r - kr) + Math.abs(st.c - kc);
        if (dd < best) best = dd;
        if (st.out !== undefined) turns++;
      }
      if (best === 99) best = 12;
      f[4] += ps * best; f[5] += ps * Math.min(turns, 4); f[6] += ps * mirrors[p];
    }
    // 守り：自分のファラオの周り 8 マスにいる自分の駒の数
    const mk = kingAt[p];
    if (mk >= 0) {
      const r = (mk / W) | 0, c = mk % W; let n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue; const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 7 || cc < 0 || cc > 9) continue;
        const x = b[rr * W + cc]; if (x && K.pOf(x) === p) n++;
      }
      f[7] += ps * n;
    }
  }
  // さらし：相手のレーザーの道筋が、自分のファラオから 1 マス以内を通る回数（多いほど危ない）
  for (let p = 0; p < 2; p++) {
    const mk = kingAt[p]; if (mk < 0) continue;
    const r = (mk / W) | 0, c = mk % W, tr = g.tracePath(1 - p); let n = 0;
    for (let i = 1; i < tr.path.length; i++) { const st = tr.path[i]; if (Math.max(Math.abs(st.r - r), Math.abs(st.c - c)) <= 1) n++; }
    f[8] += (p === me ? 1 : -1) * n;
  }
  return f;
}
function dot(f, w) { let s = 0; for (let i = 0; i < NAMES.length; i++) s += f[i] * (w[NAMES[i]] || 0); return s; }
// opts.w に {full: {...}} を渡すと、この重みで評価する
function patch() {
  if (K.Game.prototype.__tuned) return K;
  const orig = K.Game.prototype.evaluate;
  K.Game.prototype.evaluate = function (w) { return (w && w.full) ? dot(feats(this), w.full) : orig.call(this, w); };
  K.Game.prototype.__tuned = true;
  return K;
}
module.exports = { NAMES, BASE, V2, feats, dot, patch, K };
