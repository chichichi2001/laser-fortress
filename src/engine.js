// レーザーの盤上ゲームのエンジン（ルールは表で持ち、探索はルールを知らない）
// 盤: 10列 x 8行。index = r*10 + c。r=0 が上（赤の側）、r=7 が下（銀の側）。
// 向き: 0=北(上) 1=東(右) 2=南(下) 3=西(左)
// 手番: 0=銀（先手） 1=赤
(function (root) {
  'use strict';
  var W = 10, H = 8, N = W * H;
  var DR = [-1, 0, 1, 0], DC = [0, 1, 0, -1];
  var SILVER = 0, RED = 1;

  // ---- 駒の性質の表 ----
  // face: レーザーが当たった面を、駒の向きから見た相対の番号で表す
  //   0 = 駒の向きの面, 1 = そこから時計回りに90度, 2 = 180度, 3 = 270度
  // 値: 'K' = 取られる, 'B' = 止める（取られない）, 数字 = その相対の面の向きへ跳ね返る
  var PIECES = {
    1: { key: 'pyramid', name: 'ピラミッド', value: 100, rotate: 'quarter', canMove: true, swappable: true,
         faces: [1, 0, 'K', 'K'] },               // 向き o と o+1 の二面が鏡（o=0 なら北東向きの鏡）
    2: { key: 'scarab', name: 'スカラベ', value: 0, rotate: 'half', canMove: true, swapper: true,
         faces: [1, 0, 3, 2] },                   // 両面が鏡。o と o+2 は同じ
    3: { key: 'anubis', name: 'アヌビス', value: 140, rotate: 'quarter', canMove: true, swappable: true,
         faces: ['B', 'K', 'K', 'K'] },           // 正面だけ盾
    4: { key: 'pharaoh', name: 'ファラオ', value: 0, rotate: 'pass', canMove: true, king: true,   // 回せるが、どの向きでも同じなので実質パス
         faces: ['K', 'K', 'K', 'K'] },
    5: { key: 'sphinx', name: 'スフィンクス', value: 0, rotate: 'sphinx', canMove: false, laser: true,
         faces: ['B', 'B', 'B', 'B'] }
  };

  // 色の制限マス: forbidden[player][sq] = true ならその色の駒は入れない
  function makeForbidden() {
    var f = [new Array(N).fill(false), new Array(N).fill(false)];
    for (var r = 0; r < H; r++) {
      f[SILVER][r * W + 0] = true;   // 左の列は赤だけ
      f[RED][r * W + 9] = true;      // 右の列は銀だけ
    }
    f[SILVER][0 * W + 8] = true; f[SILVER][7 * W + 8] = true;  // 右上・右下の一つ内側は赤だけ
    f[RED][0 * W + 1] = true; f[RED][7 * W + 1] = true;        // 左上・左下の一つ内側は銀だけ
    return f;
  }

  // スフィンクスが向ける方向（その場で2通り）
  var SPHINX_DIRS = { 0: [0, 3], 1: [2, 1] }; // 銀: 北か西、赤: 南か東

  // ---- 初期配置（大文字=赤, 小文字=銀; L=スフィンクス A=アヌビス P=ピラミッド S=スカラベ X=ファラオ; 数字=向き） ----
  var SETUPS = {
    classic: [
      'L2 -- -- -- A2 X2 A2 P1 -- --',
      '-- -- P2 -- -- -- -- -- -- --',
      '-- -- -- p3 -- -- -- -- -- --',
      'P0 -- p2 -- S2 S3 -- P1 -- p3',
      'P1 -- p3 -- s1 s0 -- P0 -- p2',
      '-- -- -- -- -- -- P1 -- -- --',
      '-- -- -- -- -- -- -- p0 -- --',
      '-- -- p3 a0 x0 a0 -- -- -- l0'
    ],
    // Imhotep と Dynasty（2026-11-17）：出どころは Innovention Toys の公式の説明書「The Laser Game - Khet 2.0 Instructions」
    // （Copyright © 2005-2012、作者が BoardGameGeek から入手）の裏の STARTING CONFIGURATIONS の図。
    // 絵から読んだ。向きは Classic（この表と図が 1 マスずつ一致した）で読み方を合わせ、180 度回すと赤と銀が入れ替わって重なる対称性と、
    // 最初の局面でどちらの光も何にも当たらないこと（Classic・Dynasty と同じ）で確かめた。盤の右側の駒は、絵の視点のせいで鏡の見え方が左右逆に見えるので、
    // 左側の対応する駒の読みを優先した（Imhotep の赤 4 段目・右から 2 番目のピラミッドを、はじめ南西と読み違えた）。
    imhotep: [
      'L2 -- -- -- A2 X2 A2 S3 -- --',
      '-- -- -- -- -- -- -- -- -- --',
      '-- -- -- p3 -- -- P0 -- -- --',
      'P0 p2 -- -- p1 S3 -- -- P1 p3',
      'P1 p3 -- -- s1 P3 -- -- P0 p2',
      '-- -- -- p2 -- -- P1 -- -- --',
      '-- -- -- -- -- -- -- -- -- --',
      '-- -- s1 a0 x0 a0 -- -- -- l0'
    ],
    dynasty: [
      'L2 -- -- -- P2 A2 P1 -- -- --',
      '-- -- -- -- -- X2 -- -- -- --',
      'P0 -- -- -- P2 A2 S3 -- -- --',
      'P1 -- S2 -- p3 -- p2 -- -- --',
      '-- -- -- P0 -- P1 -- s0 -- p3',
      '-- -- -- s1 a0 p0 -- -- -- p2',
      '-- -- -- -- x0 -- -- -- -- --',
      '-- -- -- p3 a0 p0 -- -- -- l0'
    ]
  };
  var LETTER = { L: 5, A: 3, P: 1, S: 2, X: 4 };
  var LETTER_OF = { 5: 'L', 3: 'A', 1: 'P', 2: 'S', 4: 'X' };

  // セル: 0=空, それ以外 = type*16 + player*4 + orient
  function enc(t, p, o) { return t * 16 + p * 4 + o; }
  function tOf(c) { return c >> 4; }
  function pOf(c) { return (c >> 2) & 3; }
  function oOf(c) { return c & 3; }

  // Zobrist（32bit を2本）。2026-11-23：もとは同じ xorshift32 の続きの値から 2 本を作っていたので、2 本目が 1 本目から決まり、
  // 鍵が実質 32 ビットしかなかった。splitmix64 の 1 つの値の上と下の 32 ビットにする（Rust 版と同じ。BigInt は最初の 1 回だけ使う）
  var Z1 = [], Z2 = [], ZT1, ZT2;
  (function () {
    var M = (BigInt(1) << BigInt(64)) - BigInt(1), st = BigInt(1234567);
    function sm() { st = (st + BigInt('0x9E3779B97F4A7C15')) & M; var x = st;
      x = ((x ^ (x >> BigInt(30))) * BigInt('0xBF58476D1CE4E5B9')) & M; x = ((x ^ (x >> BigInt(27))) * BigInt('0x94D049BB133111EB')) & M; x = x ^ (x >> BigInt(31));
      return [Number(x >> BigInt(32)) >>> 0, Number(x & BigInt(0xFFFFFFFF)) >>> 0]; }
    for (var c = 0; c < 6 * 16; c++) {
      Z1.push([]); Z2.push([]);
      for (var q = 0; q < N; q++) { var v = sm(); Z1[c].push(v[0]); Z2[c].push(v[1]); }
    }
    var t = sm(); ZT1 = t[0]; ZT2 = t[1];
  })();

  function Game(setup) {
    this.forbidden = makeForbidden();
    this.reset(setup || 'classic');
  }

  Game.prototype.reset = function (setup) {
    var rows = Array.isArray(setup) ? setup : SETUPS[setup];
    this.b = new Array(N).fill(0);
    for (var r = 0; r < H; r++) {
      var cells = rows[r].trim().split(/\s+/);
      for (var c = 0; c < W; c++) {
        var s = cells[c];
        if (s === '--') continue;
        var up = s[0].toUpperCase();
        var p = (s[0] === up) ? RED : SILVER;
        this.b[r * W + c] = enc(LETTER[up], p, +s[1]);
      }
    }
    this.turn = SILVER;
    this.winner = -1;      // -1 = 続行, 0/1 = 勝者, 2 = 引き分け
    this.hist = [];        // 取り消し用
    this.h1 = 0; this.h2 = 0;
    for (var q = 0; q < N; q++) if (this.b[q]) { this.h1 ^= Z1[this.b[q]][q]; this.h2 ^= Z2[this.b[q]][q]; }
    this.seen = {};
    this.seen[this.key()] = 1;
    this.lastLaser = null;
  };

  Game.prototype.key = function () { return this.h1 + ':' + this.h2 + ':' + this.turn; };

  Game.prototype.put = function (q, cell) {
    var old = this.b[q];
    if (old) { this.h1 ^= Z1[old][q]; this.h2 ^= Z2[old][q]; }
    this.b[q] = cell;
    if (cell) { this.h1 ^= Z1[cell][q]; this.h2 ^= Z2[cell][q]; }
  };

  Game.prototype.findSphinx = function (p) {
    for (var q = 0; q < N; q++) { var c = this.b[q]; if (c && tOf(c) === 5 && pOf(c) === p) return q; }
    return -1;
  };

  // レーザーの道筋を計算する（盤は変えない）。path: 通ったマス, hit: 取られる駒のマス(-1), end: 理由
  Game.prototype.tracePath = function (p) {
    var q = this.findSphinx(p);
    var d = oOf(this.b[q]);
    var r = (q / W) | 0, c = q % W;
    var path = [{ r: r, c: c, d: d }];
    for (var steps = 0; steps < 400; steps++) {
      r += DR[d]; c += DC[d];
      if (r < 0 || r >= H || c < 0 || c >= W) return { path: path, hit: -1, end: 'out', exit: { r: r, c: c } };
      var sq = r * W + c, cell = this.b[sq];
      path.push({ r: r, c: c, d: d });
      if (!cell) continue;
      var def = PIECES[tOf(cell)], o = oOf(cell);
      var faceAbs = (d + 2) % 4, rel = (faceAbs - o + 4) % 4;
      var act = def.faces[rel];
      if (act === 'K') return { path: path, hit: sq, end: 'kill' };
      if (act === 'B') return { path: path, hit: -1, end: 'block' };
      d = (act + o) % 4;
      path[path.length - 1].out = d;
    }
    return { path: path, hit: -1, end: 'loop' }; // 起こらないはず（テストで見張る）
  };

  // 指せる手: {from, to, rot} to=-1 なら回転, swap=true ならスカラベの入れ替え
  Game.prototype.moves = function () {
    var out = [], p = this.turn, b = this.b, F = this.forbidden;
    if (this.winner >= 0) return out;
    for (var q = 0; q < N; q++) {
      var c = b[q];
      if (!c || pOf(c) !== p) continue;
      var t = tOf(c), def = PIECES[t];
      if (def.canMove) {
        var r = (q / W) | 0, cc = q % W;
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          var r2 = r + dr, c2 = cc + dc;
          if (r2 < 0 || r2 >= H || c2 < 0 || c2 >= W) continue;
          var q2 = r2 * W + c2, tgt = b[q2];
          if (F[p][q2]) continue;
          if (!tgt) { out.push({ from: q, to: q2, rot: 0 }); continue; }
          if (def.swapper && PIECES[tOf(tgt)].swappable && !F[pOf(tgt)][q]) out.push({ from: q, to: q2, rot: 0, swap: true });
        }
      }
      if (def.rotate === 'quarter') { out.push({ from: q, to: -1, rot: 1 }); out.push({ from: q, to: -1, rot: -1 }); }
      else if (def.rotate === 'half') out.push({ from: q, to: -1, rot: 1 });
      else if (def.rotate === 'sphinx') out.push({ from: q, to: -1, rot: 'flip' });
      else if (def.rotate === 'pass') out.push({ from: q, to: -1, rot: 0 });   // 向きは変えない（局面のくり返しを正しく数えるため）
    }
    return out;
  };

  Game.prototype.make = function (m) {
    var rec = { m: m, h1: this.h1, h2: this.h2, cap: -1, capCell: 0, winner: this.winner, moved: [], laser: this.lastLaser };
    var b = this.b, p = this.turn;
    if (m.to === -1) {
      var c = b[m.from], o = oOf(c), t = tOf(c), no;
      if (m.rot === 'flip') { var ds = SPHINX_DIRS[pOf(c)]; no = (o === ds[0]) ? ds[1] : ds[0]; }
      else no = (o + m.rot + 4) % 4;
      rec.moved.push([m.from, c]);
      this.put(m.from, enc(t, pOf(c), no));
    } else {
      var a = b[m.from], z = b[m.to];
      rec.moved.push([m.from, a], [m.to, z]);
      this.put(m.from, m.swap ? z : 0);
      this.put(m.to, a);
    }
    // 動いた側のレーザーを撃つ
    var res = this.tracePath(p);
    this.lastLaser = res;
    if (res.hit >= 0) {
      var hc = b[res.hit];
      rec.cap = res.hit; rec.capCell = hc;
      this.put(res.hit, 0);
      if (PIECES[tOf(hc)].king) this.winner = 1 - pOf(hc);
    }
    this.turn = 1 - p;
    this.h1 ^= ZT1; this.h2 ^= ZT2;
    var k = this.key();
    this.seen[k] = (this.seen[k] || 0) + 1;
    rec.key = k;
    if (this.winner < 0 && this.seen[k] >= 3) this.winner = 2;
    this.hist.push(rec);
    return res;
  };

  Game.prototype.unmake = function () {
    var rec = this.hist.pop();
    // 数が 0 になった局面は消す（消さないと、読みの中で通った局面が全部 seen に残り、1 局の間ずっと増え続ける。2026-11-16）
    if (--this.seen[rec.key] === 0) delete this.seen[rec.key];
    this.turn = 1 - this.turn;
    if (rec.cap >= 0) this.b[rec.cap] = rec.capCell;
    for (var i = rec.moved.length - 1; i >= 0; i--) this.b[rec.moved[i][0]] = rec.moved[i][1];
    this.h1 = rec.h1; this.h2 = rec.h2;
    this.winner = rec.winner;
    this.lastLaser = rec.laser;
  };

  // p の側が今すぐ指せたら、相手のファラオを撃てる手の一覧（「危ない」表示用）。盤と手番は元に戻す
  Game.prototype.kingShots = function (p) {
    var saveTurn = this.turn, saveWin = this.winner, out = [];
    if (saveWin >= 0) return out;
    if (saveTurn !== p) { this.turn = p; this.h1 ^= ZT1; this.h2 ^= ZT2; }
    var ms = this.moves();
    for (var i = 0; i < ms.length; i++) {
      this.make(ms[i]);
      var rec = this.hist[this.hist.length - 1];
      if (rec.cap >= 0 && PIECES[tOf(rec.capCell)].king && pOf(rec.capCell) !== p) out.push(ms[i]);
      this.unmake();
    }
    if (saveTurn !== p) { this.turn = saveTurn; this.h1 ^= ZT1; this.h2 ^= ZT2; }
    return out;
  };

  // ---- 局面の点数（手番側から見て） ----
  // w を渡すと、引き分けの調べ（平衡の分析）から足した項も使う（v2）。w がなければ元の評価（v1）のまま
  //   w.dist：自分の光の道筋と相手のファラオの距離（近いほどよい。1 マスあたり）
  //   w.turns：自分の光が曲がる回数（多いほどよい＝鏡が残っていて攻め筋がある。1 回あたり、上限 4 回）
  //   w.mirror：自分のピラミッドとスカラベの数（鏡切れを避ける。1 枚あたり）
  Game.prototype.evaluate = function (w) {
    var s = 0, me = this.turn;
    if (w) s += this.evalExtra(w);
    for (var q = 0; q < N; q++) {
      var c = this.b[q]; if (!c) continue;
      var v = PIECES[tOf(c)].value;
      s += (pOf(c) === me) ? v : -v;
    }
    // 今の向きのままレーザーを撃ったら何に当たるか（脅威）
    for (var p = 0; p < 2; p++) {
      var tr = this.tracePath(p);
      if (tr.hit >= 0) {
        var hc = this.b[tr.hit], w = PIECES[tOf(hc)].king ? 400 : 40;
        var sign = (pOf(hc) === p) ? -1 : 1;   // 自分の駒に当たるなら悪い
        s += (p === me ? 1 : -1) * sign * w;
      }
    }
    return s;
  };

  Game.prototype.evalExtra = function (w) {
    var s = 0, me = this.turn, kingAt = [-1, -1], mirrors = [0, 0];
    for (var q = 0; q < N; q++) {
      var c = this.b[q]; if (!c) continue;
      var t = tOf(c);
      if (PIECES[t].king) kingAt[pOf(c)] = q;
      else if (t === 1 || t === 2) mirrors[pOf(c)]++;
    }
    for (var p = 0; p < 2; p++) {
      var k = kingAt[1 - p]; if (k < 0) continue;
      var kr = (k / W) | 0, kc = k % W, tr = this.tracePath(p), best = 99, turns = 0;
      for (var i = 1; i < tr.path.length; i++) {
        var st = tr.path[i], dd = Math.abs(st.r - kr) + Math.abs(st.c - kc);
        if (dd < best) best = dd;
        if (st.out !== undefined) turns++;
      }
      if (best === 99) best = 12;
      var v = -w.dist * best + w.turns * Math.min(turns, 4) + w.mirror * mirrors[p];
      s += (p === me) ? v : -v;
    }
    return s;
  };

  // Texel 法の 2 周目の評価（ev3、2026-11-18 に Rust 版から移した。checks/tune/features3.js と同じ 12 の特徴、手番側から見て）
  // 重みの並び：matP, matA, kOwnOwn, kOwnOpp, kOppOwn, kOppOpp, thrP, dist, turns, mirror, guard, expo
  var W3 = [100, 100, 94, 400, -884, -200, -10, -34, 3, 46, 10, -32];
  var W3W = [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28];   // ev3w：SPSA 1 周目の重み（2026-11-18）
  Game.prototype.features3 = function () {
    var me = this.turn, f = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], kingAt = [-1, -1], mirrors = [0, 0], b = this.b;
    for (var q = 0; q < N; q++) {
      var c = b[q]; if (!c) continue;
      var t = tOf(c), pp = pOf(c), sgn = pp === me ? 1 : -1;
      if (t === 1) f[0] += sgn; else if (t === 3) f[1] += sgn;
      if (PIECES[t].king) kingAt[pp] = q; else if (t === 1 || t === 2) mirrors[pp]++;
    }
    var trs = [this.tracePath(0), this.tracePath(1)];
    for (var p = 0; p < 2; p++) {
      var ps = p === me ? 1 : -1, tr = trs[p];
      if (tr.hit >= 0) {
        var hc = b[tr.hit], hp = pOf(hc);
        if (PIECES[tOf(hc)].king) { if (p === me) f[hp === me ? 2 : 3] += 1; else f[hp === me ? 4 : 5] += 1; }
        else f[6] += ps * (hp === p ? -1 : 1);
      }
      var k = kingAt[1 - p];
      if (k >= 0) {
        var kr = (k / W) | 0, kc = k % W, best = 99, turns = 0;
        for (var i = 1; i < tr.path.length; i++) { var st = tr.path[i], dd = Math.abs(st.r - kr) + Math.abs(st.c - kc); if (dd < best) best = dd; if (st.out !== undefined) turns++; }
        if (best === 99) best = 12;
        f[7] += ps * best; f[8] += ps * Math.min(turns, 4); f[9] += ps * mirrors[p];
      }
      var mk = kingAt[p];
      if (mk >= 0) {
        var r = (mk / W) | 0, cc0 = mk % W, n = 0;
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue; var rr = r + dr, cc = cc0 + dc;
          if (rr < 0 || rr > 7 || cc < 0 || cc > 9) continue;
          var x = b[rr * W + cc]; if (x && pOf(x) === p) n++;
        }
        f[10] += ps * n;
        var otr = trs[1 - p], e = 0;   // 相手の光が自分のファラオから 1 マス以内を通る回数
        for (var j = 1; j < otr.path.length; j++) { var st2 = otr.path[j]; if (Math.abs(st2.r - r) <= 1 && Math.abs(st2.c - cc0) <= 1) e++; }
        f[11] += ps * e;
      }
    }
    return f;
  };
  Game.prototype.evaluate3 = function (wt) { var f = this.features3(), s = 0; wt = wt || W3; for (var i = 0; i < 12; i++) s += f[i] * wt[i]; return s; };

  // 対局の最初のでたらめな手に使う手の一覧（2026-11-18）：指した側の光が自分の駒を撃つ手（とくに自分のファラオ）と、その手で勝負がつく手（相手のファラオを撃つ手）を除く。
  // そういう手しかないときは、全部の手を返す。ほかの手は moves() と同じ順番
  Game.prototype.openingMoves = function () {
    var ms = this.moves(), out = [], me = this.turn;
    for (var i = 0; i < ms.length; i++) {
      this.make(ms[i]);
      var rec = this.hist[this.hist.length - 1], bad = (rec.cap >= 0 && pOf(rec.capCell) === me) || this.winner >= 0;
      this.unmake();
      if (!bad) out.push(ms[i]);
    }
    return out.length ? out : ms;
  };

  // ---- NN の手直し（2026-11-23。Rust 版の nn18,nnq,nnl170 と同じ計算） ----
  // 重みは nn_net.js（Rust 版の examples/nndump.rs が書き出した、整数にした W1・b1・W2 と f32 のビット）。
  // 1 層目と 2 層目は整数で計算し、2 層目のあとは Math.fround で f32 の計算をまねるので、Rust 版とぴったり同じ点数になる（checks/rust_equiv.js で確かめる）
  var NN_DATA = null;   // node で HANSHABAN_NN_JS があれば、そのファイルの重みを使う（確かめ用、2026-11-23）
  try { NN_DATA = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require((typeof process !== 'undefined' && process.env && process.env.HANSHABAN_NN_JS) || './nn_net.js') : (root.KhetNNData || null); } catch (e) { NN_DATA = null; }
  var NN = null;
  function f32bits(b) { var dv = new DataView(new ArrayBuffer(4)); dv.setUint32(0, b >>> 0); return dv.getFloat32(0); }
  function nnNet() {
    if (NN || !NN_DATA) return NN;
    var d = NN_DATA, h = d.h;
    NN = { h: h, nf: d.nf, k: f32bits(d.k), w1: Int16Array.from(d.w1), b1: Int16Array.from(d.b1), w2: Int16Array.from(d.w2),
      b2: Float32Array.from(d.b2.map(f32bits)), w3: Float32Array.from(d.w3.map(f32bits)), b3: f32bits(d.b3),
      z1: new Int32Array(h), z2: new Int32Array(32), fs: new Int32Array(256) };
    return NN;
  }
  var NN_INV = Math.fround(1 / (2048 * 4096));
  // 入力の番号（Rust 版の nn_feats と同じ。手番の側から見て、赤の手番は 180 度回す）を fs に書き、数を返す
  Game.prototype.nnFeats = function (fs) {
    var b = this.b, me = this.turn, flip = me === RED, n = 0;
    for (var q = 0; q < N; q++) { var c = b[q]; if (!c) continue;
      var o = oOf(c); fs[n++] = (flip ? 79 - q : q) * 40 + (tOf(c) - 1) * 8 + (pOf(c) === me ? 0 : 4) + (flip ? (o + 2) % 4 : o); }
    // 光の道（checks/nn/laser_feats.js と同じ：スフィンクスのマスは入れない、取ったマス・止められたマスも通ったマスに入れる）
    for (var side = 0; side < 2; side++) {
      var p = side === 0 ? me : 1 - me, mine = side === 0, base = mine ? 3200 : 3280;
      var sq = this.findSphinx(p), d = oOf(b[sq]), r = (sq / W) | 0, cc = sq % W, seen0 = n;
      for (var st = 0; st < 400; st++) {
        r += DR[d]; cc += DC[d];
        if (r < 0 || r >= H || cc < 0 || cc >= W) break;
        var x = r * W + cc, cell = b[x], f = base + (flip ? 79 - x : x), dup = false;
        for (var j = seen0; j < n; j++) if (fs[j] === f) { dup = true; break; }
        if (!dup) fs[n++] = f;
        if (!cell) continue;
        var def = PIECES[tOf(cell)], o2 = oOf(cell), act = def.faces[((d + 2) % 4 - o2 + 4) % 4];
        if (act === 'K') { var own = pOf(cell) === p; fs[n++] = (mine ? (own ? 3360 : 3440) : (own ? 3520 : 3600)) + (flip ? 79 - x : x); break; }
        if (act === 'B') { fs[n++] = (mine ? 3680 : 3760) + (flip ? 79 - x : x); break; }
        d = (act + o2) % 4;
      }
    }
    return n;
  };
  // 局面のまわりの入力の段（2026-11-23、Rust 版の nn_ctx と同じ）：[最後に駒が取られてからの手数の段, 何手目かの段]。重みの入力が 3856 のときだけ使う
  Game.prototype.nnCtx = function () {
    var n = 0, h = this.hist; for (var i = h.length - 1; i >= 0 && !(h[i].cap >= 0); i--) n++;
    var p = h.length;
    return [n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : n <= 8 ? 3 : n <= 16 ? 4 : n <= 32 ? 5 : n <= 64 ? 6 : 7,
            p <= 10 ? 0 : p <= 20 ? 1 : p <= 40 ? 2 : p <= 60 ? 3 : p <= 90 ? 4 : p <= 130 ? 5 : p <= 180 ? 6 : 7];
  };
  // NN の出力に K をかけて丸めた手直し（手番の側から）
  Game.prototype.nnCorr = function () {
    var net = nnNet(), v = Math.fround(net.k * this.nnLogit());
    return v < 0 ? -Math.round(-v) : Math.round(v);   // Rust の round（0 から遠い側へ）と同じ
  };
  // NN の出力そのもの（K をかける前の logit の手直し、f32 の値。2026-11-24 誤差の分解用に分けた）
  Game.prototype.nnLogit = function () {
    var net = nnNet(), h = net.h, z1 = net.z1, fs = net.fs, n = this.nnFeats(fs), i, j;
    if (net.nf > 3840) { var cx = this.nnCtx(); fs[n++] = 3840 + cx[0]; fs[n++] = 3848 + cx[1]; }
    for (i = 0; i < h; i++) z1[i] = net.b1[i];
    for (var t = 0; t < n; t++) { var f = fs[t]; if (f >= net.nf) continue; var o = f * h; for (i = 0; i < h; i++) z1[i] += net.w1[o + i]; }
    for (i = 0; i < h; i++) z1[i] = z1[i] < 0 ? 0 : (z1[i] > 2048 ? 2048 : z1[i]);
    var out = net.b3;
    for (j = 0; j < 32; j++) {
      var acc = 0, o3 = j * h; for (i = 0; i < h; i++) acc += z1[i] * net.w2[o3 + i];
      var z = Math.fround(net.b2[j] + Math.fround(Math.fround(acc) * NN_INV)); z = z < 0 ? 0 : (z > 1 ? 1 : z);
      out = Math.fround(out + Math.fround(z * net.w3[j]));
    }
    return out;
  };
  Game.prototype.nnK = function () { return nnNet().k; };

  // ---- 探索（ルールを知らない negamax + アルファベータ + 反復深化 + 置換表） ----
  var WIN = 100000;
  function Searcher(game) { this.g = game; this.tt = new Map(); this.nodes = 0; this.noise = 0; this.seed = 0; this.w = null; this.contempt = 0; this.order = false; this.killers = []; this.hist = Object.create(null);
    this.pvs = false; this.nullR = 0; this.qs = 0; this.ev3 = false; this.w3 = null; this.nn = false; this.nnPct = 0; this.nnL = 0; }
  // 弱い AI 用: 局面ごとに決まった「見間違い」を点数に足す（同じ探索の中では同じ局面に同じ値）
  Searcher.prototype.noiseAt = function () {
    if (!this.noise) return 0;
    var x = Math.imul((this.g.h1 ^ this.seed) >>> 0, 0x9E3779B1) ^ this.g.h2;
    x = Math.imul(x ^ (x >>> 15), 0x85EBCA6B); x ^= x >>> 13;
    return ((x >>> 0) / 4294967296 - 0.5) * 2 * this.noise;
  };

  // 枝を見切る技（2026-11-18 に Rust 版から移した。Rust 版と同じ手・点数・ノード数になる。checks/rust_equiv.js で確かめる）
  //   pvs：2 番目以降の手を狭い窓で軽く確かめ、よかったら読み直す。nullR：パス（ファラオの「回さない」手）を nullR 手浅く狭い窓で読み、それでも beta に届けば切り上げる。
  //   qs：読みの末端で、相手の駒を光で取る手だけを、あと qs 手まで読む（静止探索）。ev3：評価を evaluate3 にする（w3 で重みを渡せる）。
  Searcher.prototype.evalNow = function () { return this.ev3 ? this.g.evaluate3(this.w3) + (this.nn ? this.nnCorr() : 0) : this.g.evaluate(this.w); };
  // NN の手直し（nn：割合 nnPct%、±nnL で切る。Rust 版の nn_corr と同じ。局面ごとに覚えておく）
  Searcher.prototype.nnCorr = function () {
    var k = this.g.key(); if (nnNet().nf > 3840) k += ':' + this.g.nnCtx().join(':');   // まわりの入力があれば、その段も鍵に入れる
    var v = this.nnMemo.get(k);
    if (v === undefined) {
      v = this.g.nnCorr();
      if (this.nnPct > 0 && this.nnPct !== 100) v = Math.trunc(v * this.nnPct / 100);
      if (this.nnL > 0) v = v < -this.nnL ? -this.nnL : (v > this.nnL ? this.nnL : v);
      if (this.nnMemo.size > 500000) this.nnMemo.clear();
      this.nnMemo.set(k, v);
    }
    return v;
  };
  Searcher.prototype.qsearch = function (alpha, beta, ply, q) {
    var g = this.g;
    this.nodes++;
    if ((this.nodes & 1023) === 0 && Date.now() > this.deadline) throw 'timeout';
    if (g.winner === 2) return g.turn === this.rootTurn ? -this.contempt : this.contempt;
    if (g.winner >= 0) return (g.winner === g.turn) ? WIN - ply : -(WIN - ply);
    var stand;
    // nnL（遅延評価、Rust 版の nnl と同じ）：手直しは ±nnL に収まるので、手直しの前の点数が窓から nnL より遠ければ NN を呼ばない
    if (this.nn && this.nnL > 0 && this.ev3 && q > 0) {
      var e0 = this.g.evaluate3(this.w3) + this.noiseAt(), m = this.nnL;
      stand = e0 - m >= beta ? e0 - m : (e0 + m <= alpha ? e0 + m : e0 + this.nnCorr());
    } else stand = this.evalNow() + this.noiseAt();
    if (q <= 0 || stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    var best = stand, ms = g.moves(), mover = g.turn;
    // 今の光が相手の駒に当たっていないなら、光の道筋に触れない手は取る手にならないので、指してみずに飛ばす（答えは同じ。2026-11-18、Rust 版と同じ）
    var tr0 = g.tracePath(mover), staticTakes = tr0.hit >= 0 && pOf(g.b[tr0.hit]) !== mover, onPath = null;
    if (!staticTakes) { onPath = new Uint8Array(N); for (var t = 0; t < tr0.path.length; t++) onPath[tr0.path[t].r * W + tr0.path[t].c] = 1; }
    for (var i = 0; i < ms.length; i++) {
      if (onPath && !onPath[ms[i].from] && !(ms[i].to >= 0 && onPath[ms[i].to])) continue;
      g.make(ms[i]);
      var rec = g.hist[g.hist.length - 1];
      if (!(rec.cap >= 0 && pOf(rec.capCell) !== mover)) { g.unmake(); continue; }
      var sc = -this.qsearch(-beta, -alpha, ply + 1, q - 1);
      g.unmake();
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return best;
  };
  Searcher.prototype.search = function (depth, alpha, beta, ply, allowNull) {
    var g = this.g;
    this.nodes++;
    if ((this.nodes & 1023) === 0 && Date.now() > this.deadline) throw 'timeout';
    if (g.winner === 2) return g.turn === this.rootTurn ? -this.contempt : this.contempt;   // contempt: 考えている側から見て、引き分けを少し損とみなす（v2 の段階だけ）
    if (g.winner >= 0) return (g.winner === g.turn) ? WIN - ply : -(WIN - ply);
    if (depth <= 0) {
      if (this.qs > 0) return this.qsearch(alpha, beta, ply, this.qs);
      return this.evalNow() + this.noiseAt();
    }
    var k = g.key(), ent = this.tt.get(k), ttMove = null;
    if (ent) {
      ttMove = ent.move;
      if (ent.depth >= depth) {
        if (ent.flag === 0) return ent.score;
        if (ent.flag === 1 && ent.score >= beta) return ent.score;
        if (ent.flag === 2 && ent.score <= alpha) return ent.score;
      }
    }
    var ms = g.moves();
    if (!ms.length) return 0;
    if (this.nullR > 0 && allowNull && ply > 0 && depth > this.nullR && beta - alpha <= 1 + 1e-9 && Math.abs(beta) < WIN - 1000) {
      var pm = null;
      for (var j = 0; j < ms.length; j++) if (ms[j].to === -1 && ms[j].rot === 0) { pm = ms[j]; break; }
      if (pm && this.evalNow() >= beta) {
        g.make(pm);
        var ns = -this.search(depth - 1 - this.nullR, -beta, -beta + 1, ply + 1, false);
        g.unmake();
        if (ns >= beta) return beta;
      }
    }
    if (this.order) this.orderMoves(ms, ttMove, ply);
    else if (ttMove) ms.sort(function (a, b) { return sameMove(b, ttMove) - sameMove(a, ttMove); });
    var best = -Infinity, bestM = null, a0 = alpha;
    for (var i = 0; i < ms.length; i++) {
      g.make(ms[i]);
      var sc;
      if (i === 0 || !this.pvs) sc = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        sc = -this.search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (sc > alpha && sc < beta) sc = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      }
      g.unmake();
      if (sc > best) { best = sc; bestM = ms[i]; }
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) { if (this.order) this.noteCutoff(ms[i], depth, ply); break; }
    }
    this.tt.set(k, { depth: depth, score: best, flag: best <= a0 ? 2 : (best >= beta ? 1 : 0), move: bestM });
    return best;
  };

  // 手の並べ方（2026-11-16、order を渡した探索だけ）：置換表の手 → キラームーブ（その深さで枝刈りを起こした手、2 つ）→ 履歴の点数の高い順。
  // 並べ方を変えても、同じ深さで読んだ点数は変わらない（読む順番が変わるだけ）。2009 年の修士論文ではキラームーブで 5 手読みのノード数が 96% 減った。
  // 履歴ヒューリスティックはその論文では試されていない。
  function moveId(m) { return (m.from * 81 + (m.to + 1)) * 8 + ((m.rot === 'flip' ? 3 : (m.rot || 0) + 2) & 7) + (m.swap ? 4 : 0); }
  Searcher.prototype.orderMoves = function (ms, ttMove, ply) {
    var kl = this.killers[ply] || [], hist = this.hist, keys = new Array(ms.length);
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i], id = moveId(m), key = hist[id] || 0;
      if (kl[0] === id) key += 2e9; else if (kl[1] === id) key += 1e9;
      if (ttMove && sameMove(m, ttMove)) key += 4e9;
      keys[i] = { m: m, key: key, i: i };
    }
    keys.sort(function (a, b) { return b.key - a.key || a.i - b.i; });
    for (var j = 0; j < ms.length; j++) ms[j] = keys[j].m;
  };
  Searcher.prototype.noteCutoff = function (m, depth, ply) {
    var id = moveId(m), kl = this.killers[ply] || (this.killers[ply] = []);
    if (kl[0] !== id) { kl[1] = kl[0]; kl[0] = id; }
    this.hist[id] = (this.hist[id] || 0) + depth * depth;
  };

  function sameMove(a, b) { return (a.from === b.from && a.to === b.to && a.rot === b.rot) ? 1 : 0; }

  // timeMs だけ考えて一番いい手を返す
  // ---- 詰めの探索（2026-11-18、Rust 版の mate_search と同じ手順。docs/MATE_SPEC.md） ----
  // df-pn（深さ優先の証明数探索）× 脅威空間探索：攻める側はその場で勝つ手と王手だけ、受ける側は全部の手。
  // 王手＝受ける側がパス（ファラオを回すだけ）をしたら、攻める側にその場で勝つ手がある形。手数の上限を 1, 3, 5, … と増やし、いちばん短い詰みを返す。
  var PINF = 1 << 30;
  function satAdd(a, b) { var c = a + b; return c >= PINF ? PINF : c; }
  function MateSolver(g, budget, deadline) { this.g = g; this.att = g.turn; this.tt = new Map(); this.nodes = 0; this.budget = budget; this.deadline = deadline; this.stop = false; }
  MateSolver.prototype.get = function (k, rem) { var e = this.tt.get(k + '#' + rem); return e ? e : [1, 1]; };
  MateSolver.prototype.put = function (k, rem, pn, dn) { this.tt.set(k + '#' + rem, [pn, dn]); };
  // 攻める側の手番で、その場で勝つ手があるか（光の道筋に触れる手だけ試せばよい。道筋がもう相手のファラオに届いていれば、パスで勝てる）
  MateSolver.prototype.hasWin = function () {
    var g = this.g, att = this.att, tr = g.tracePath(att);
    if (tr.hit >= 0) { var c = g.b[tr.hit]; if (PIECES[tOf(c)].king && pOf(c) !== att) return true; }
    var onPath = new Uint8Array(N); for (var t = 0; t < tr.path.length; t++) onPath[tr.path[t].r * W + tr.path[t].c] = 1;
    var ms = g.moves();
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (!onPath[m.from] && !(m.to >= 0 && onPath[m.to])) continue;
      this.nodes++; g.make(m); var w = g.winner; g.unmake();
      if (w === att) return true;
    }
    return false;
  };
  // 受ける側の手番で、王手がかかっているか
  MateSolver.prototype.threat = function () {
    var g = this.g, def = 1 - this.att, pm = null, ms = g.moves();
    for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (m.to === -1 && m.rot === 0 && PIECES[tOf(g.b[m.from])].king && pOf(g.b[m.from]) === def) { pm = m; break; } }
    if (!pm) return false;
    this.nodes++; g.make(pm);
    var r = g.winner >= 0 ? false : this.hasWin();
    g.unmake();
    return r;
  };
  MateSolver.prototype.mid = function (rem, thpn, thdn) {
    var g = this.g, k = g.key(), or = g.turn === this.att, att = this.att, def = 1 - att;
    var ms = g.moves(), ch = [], i, m, w;
    if (or) {
      if (rem < 1) { this.put(k, rem, PINF, 0); return [PINF, 0]; }
      for (i = 0; i < ms.length; i++) {
        m = ms[i]; this.nodes++; g.make(m); w = g.winner;
        if (w === att) { g.unmake(); this.put(k, rem, 0, PINF); return [0, PINF]; }
        if (w >= 0) { g.unmake(); continue; }
        if (rem >= 3 && this.threat()) ch.push([m, g.key(), 0]);
        g.unmake();
      }
      if (!ch.length) { this.put(k, rem, PINF, 0); return [PINF, 0]; }
    } else {
      if (!ms.length) { this.put(k, rem, PINF, 0); return [PINF, 0]; }
      for (i = 0; i < ms.length; i++) {
        m = ms[i]; this.nodes++; g.make(m); w = g.winner;
        if (w === def || w === 2) { g.unmake(); this.put(k, rem, PINF, 0); return [PINF, 0]; }
        if (w === att) { ch.push([m, null, 1]); g.unmake(); continue; }
        if (rem >= 2 && this.hasWin()) { ch.push([m, null, 1]); g.unmake(); continue; }
        if (rem < 2) { g.unmake(); this.put(k, rem, PINF, 0); return [PINF, 0]; }
        ch.push([m, g.key(), 0]);
        g.unmake();
      }
    }
    for (;;) {
      var pn = or ? PINF : 0, dn = or ? 0 : PINF, bi = -1, b1 = PINF, b2 = PINF, bother = 0;
      for (i = 0; i < ch.length; i++) {
        var kind = ch[i][2], v = kind === 1 ? [0, PINF] : kind === 2 ? [PINF, 0] : this.get(ch[i][1], rem - 1), cp = v[0], cd = v[1];
        if (or) {
          if (cp < pn) pn = cp;
          dn = satAdd(dn, cd);
          if (kind === 0 && cp < PINF) { if (cp < b1) { b2 = b1; b1 = cp; bi = i; bother = cd; } else if (cp < b2) b2 = cp; }
        } else {
          pn = satAdd(pn, cp);
          if (cd < dn) dn = cd;
          if (kind === 0 && cd < PINF && cp > 0) { if (cd < b1) { b2 = b1; b1 = cd; bi = i; bother = cp; } else if (cd < b2) b2 = cd; }
        }
      }
      if (pn === 0 || dn === 0 || pn >= thpn || dn >= thdn || bi < 0 || this.stop) { this.put(k, rem, pn, dn); return [pn, dn]; }
      if (this.nodes >= this.budget || ((this.nodes & 1023) === 0 && Date.now() > this.deadline)) { this.stop = true; this.put(k, rem, pn, dn); return [pn, dn]; }
      var cpn, cdn;
      if (or) { cpn = Math.min(thpn, satAdd(b2, 1)); cdn = thdn >= PINF ? PINF : thdn - dn + bother; }
      else { cdn = Math.min(thdn, satAdd(b2, 1)); cpn = thpn >= PINF ? PINF : thpn - pn + bother; }
      g.make(ch[bi][0]);
      this.mid(rem - 1, cpn, cdn);
      g.unmake();
    }
  };
  // 今の手番の側が、王手の連続で maxPlies 手以内に勝てるか。勝てるなら { move, plies, nodes }
  function mateSearch(g, maxPlies, budget, deadline) {
    if (g.winner >= 0) return null;
    var s = new MateSolver(g, budget, deadline), att = g.turn;
    for (var l = 1; l <= maxPlies; l += 2) {
      var r = s.mid(l, PINF, PINF);
      if (r[0] === 0) {
        var ms = g.moves();
        for (var i = 0; i < ms.length; i++) {
          g.make(ms[i]); var w = g.winner, ok = w === att ? true : w >= 0 ? false : s.get(g.key(), l - 1)[0] === 0; g.unmake();
          if (ok) return { move: ms[i], plies: l, nodes: s.nodes };
        }
        return null;
      }
      if (s.stop) return null;
    }
    return null;
  }

  function bestMove(game, opts) {
    opts = opts || {};
    var maxDepth = opts.maxDepth || 6, timeMs = opts.timeMs || 1000;
    var s = new Searcher(game);
    s.deadline = Date.now() + timeMs;
    var rand = opts.rand || Math.random;
    s.noise = opts.noise || 0; s.seed = (rand() * 4294967296) >>> 0; s.w = opts.w || null; s.contempt = opts.contempt || 0; s.rootTurn = game.turn; s.order = !!opts.order;
    s.pvs = !!opts.pvs; s.nullR = opts.nullR || 0; s.qs = opts.qs || 0; s.ev3 = !!(opts.ev3 || opts.w3); s.w3 = opts.w3 || null;
    s.nn = !!(opts.nn && nnNet()); s.nnPct = opts.nnPct || 0; s.nnL = opts.nnL || 0; if (s.nn) s.nnMemo = new Map();
    var root = game.moves(), best = root[0], bestScore = 0, reached = 0;
    // うっかり: ときどき読まずに適当な手を指す
    if (opts.blunder && rand() < opts.blunder) return { move: root[Math.floor(rand() * root.length)], score: 0, depth: 0, nodes: 0, blunder: true };
    // 詰めの探索（opts.mate＝千ノード、opts.mateL＝手数の上限、既定 13）：持ち時間の 2 割まで。見つかれば、その手を指す
    if (opts.mate > 0) {
      var mr = mateSearch(game, opts.mateL || 13, opts.mate * 1000, Date.now() + timeMs / 5);
      if (mr) return { move: mr.move, score: WIN - mr.plies, depth: mr.plies, nodes: mr.nodes, blunder: false };
    }
    for (var d = 1; d <= maxDepth; d++) {
      try {
        var alpha = -Infinity, cur = null, curScore = -Infinity;
        if (best) root.sort(function (a, b) { return sameMove(b, best) - sameMove(a, best); });
        for (var i = 0; i < root.length; i++) {
          game.make(root[i]);
          var sc = -s.search(d - 1, -Infinity, -alpha, 1, true);
          game.unmake();
          if (sc > curScore) { curScore = sc; cur = root[i]; }
          if (sc > alpha) alpha = sc;
        }
        best = cur; bestScore = curScore; reached = d;
        if (Math.abs(bestScore) > WIN - 100) break;
      } catch (e) {
        if (e !== 'timeout') throw e;
        while (game.hist.length > opts._baseHist) game.unmake();
        break;
      }
    }
    return { move: best, score: bestScore, depth: reached, nodes: s.nodes, ttSize: s.tt.size };
  }

  function think(game, opts) {
    opts = Object.assign({}, opts || {}, { _baseHist: game.hist.length });
    return bestMove(game, opts);
  }

  // 強さの段階。Elo は AI どうしの総当たりから計算した値（checks/rate.js、でたらめ = 0）。結果は checks/rate_report.txt
  var V2W = { dist: 40, turns: 20, mirror: 20 };   // checks/match.js で合わせた重み（2026-11-16）
  // Elo は 2026-11-17 の総当たり（12 段階、1 組 100 局、2,100 局、Colab の CPU で 3 時間 8 分、checks/rate_report_v3.txt）で書き直した。
  // 4 手読みは 1 手 5 秒の上限つき。でたらめ = 0 の、このゲームの中だけの物差し。
  var LEVELS = [   // 2026-11-15 の総当たり（1 組 100 局、1,500 局）の結果。弱い順
    { id: 'random', name: 'でたらめ', maxDepth: 1, blunder: 1, elo: 0 },
    { id: 'd1a', name: 'ひよこ', maxDepth: 1, noise: 300, blunder: 0.4, elo: 313 },
    { id: 'd1b', name: 'みならい', maxDepth: 1, noise: 60, blunder: 0.15, elo: 423 },
    { id: 'd2a', name: 'うっかり屋', maxDepth: 2, noise: 80, blunder: 0.25, elo: 501 },
    { id: 'd1', name: 'かけだし', maxDepth: 1, elo: 551 },
    { id: 'd2b', name: 'ときどきうっかり', maxDepth: 2, noise: 80, blunder: 0.1, elo: 653 },
    { id: 'd2n', name: 'ふつう', maxDepth: 2, noise: 80, elo: 755 },
    { id: 'd2', name: 'しっかり', maxDepth: 2, elo: 801 },
    { id: 'd4', name: 'つよい', maxDepth: 4, elo: 879 },
    // 2026-11-16 追加：引き分けの調べ（光とファラオの距離・光の曲がる回数・鏡の数）を評価に足した段階。
    // 画面の保存が段階の番号を使うので、新しい段階は後ろに足す（並びは Elo 順に画面で並べ替える）
    { id: 'd2w', name: 'かしこい', maxDepth: 2, w: V2W, elo: 794 },
    { id: 'd3w', name: 'つよつよ', maxDepth: 3, w: V2W, elo: 902 },
    // 2026-11-16 追加：4 手読み＋新しい評価＋手の並べ方（キラームーブ＋履歴）。
    // つよつよに 60 局で 48 勝 9 分 3 敗（得点率 0.875、SPRT で「強くなった」）。Elo はまだ総当たりで測っていないので見込み
    { id: 'd4wo', name: 'つやつや', maxDepth: 4, w: V2W, order: true, elo: 1054 },
    // 2026-11-18 ろけっとの評価の重みを ev3w（SPSA 1 周目、Classic で 800 回）に替えた。200ms の SPRT で ev3 に +42 [13, 72]（H1）
    // 2026-11-18 追加：ろけっと＋ev3（PVS＋null-move＋静止探索＋Texel 法 2 周目の評価）。
    // 深さの上限なしで 1 手 3 秒まで読む。JS 版は Rust 版と同じ手を指す（checks/rust_equiv.js）が、17 倍くらい遅いので、Rust 版の 1 手 80ms ほどにあたると見て、
    // Rust 版で つやつや と 50 組 100 局 指させたら 69 勝 29 分 2 敗（得点率 0.835 → Elo 差 +282）。Elo はつやつやの 1054（これも見込み）に足した見込み
    { id: 'rocket', name: 'ろけっと', maxDepth: 25, timeMs: 3000, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, w3: W3W, mate: 500, elo: 1336 },
    // 2026-11-23 追加：
    // ろけっと＋NN の手直し（Rust 版の nn18,nnq,nnl170 と同じ計算。重みは nn_net.js：2026-11-23 は g2q16、2026-11-24で 3 周目の g3q16 に差し替え）。
    // Elo は見込み：Rust 版の 1 手 200 ms で、NN 入り（v2c）がろけっとに Classic +123、p16 が v2c に +22、g2q16 が p16 に +94 だったのを、少し割り引いて足した
    { id: 'kariage', name: 'かりあげ', maxDepth: 25, timeMs: 3000, w: V2W, order: true, pvs: true, nullR: 2, qs: 2, ev3: true, w3: W3W, mate: 500, nn: true, nnPct: 18, nnL: 170, guess: 1575 }   // 見込みに、g3q16 が g2q16 に Classic +19 だったのを足した
  ];
  function levelOpts(lv, rand) { return { maxDepth: lv.maxDepth, timeMs: lv.timeMs || 5000, noise: lv.noise || 0, blunder: lv.blunder || 0, rand: rand, w: lv.w || null, contempt: lv.contempt || 0, order: !!lv.order,
    pvs: !!lv.pvs, nullR: lv.nullR || 0, qs: lv.qs || 0, ev3: !!lv.ev3, w3: lv.w3 || null, mate: lv.mate || 0, mateL: lv.mateL || 0, nn: !!lv.nn, nnPct: lv.nnPct || 0, nnL: lv.nnL || 0 }; }

  var api = { Game: Game, think: think, LEVELS: LEVELS, W3: W3, mateSearch: mateSearch, levelOpts: levelOpts, PIECES: PIECES, SETUPS: SETUPS, W: W, H: H, SILVER: SILVER, RED: RED,
              tOf: tOf, pOf: pOf, oOf: oOf, enc: enc, LETTER_OF: LETTER_OF, SPHINX_DIRS: SPHINX_DIRS, DR: DR, DC: DC };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Khet = api;
})(this);
