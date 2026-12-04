//! 反射盤のエンジン（Rust 版、2026-11-17）
//! JavaScript 版（src/engine.js）を、同じ局面で同じ手・同じ点数・同じノード数になるように移したもの。
//! 盤: 10 列 x 8 行。index = r*10 + c。r=0 が上（赤の側）、r=7 が下（銀の側）。
//! 向き: 0=北 1=東 2=南 3=西。手番: 0=銀（先手） 1=赤。

use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

/// 置換表などの鍵（もともと Zobrist のでたらめな数）を、軽く混ぜるだけのハッシュ。
/// Rust の標準（SipHash）は悪意のある入力に備えた頑丈で遅いもの。表を引く順番は答えに関係しないので、答えは変わらない。
#[derive(Default)]
pub struct KeyHasher(u64);
impl Hasher for KeyHasher {
    fn finish(&self) -> u64 { self.0 }
    fn write(&mut self, b: &[u8]) { for &x in b { self.0 = (self.0 ^ x as u64).wrapping_mul(0x100000001b3); } }
    fn write_u128(&mut self, x: u128) { self.0 = ((x as u64) ^ ((x >> 64) as u64).rotate_left(29)).wrapping_mul(0x9E3779B97F4A7C15); }
}
type FastMap<K, V> = HashMap<K, V, BuildHasherDefault<KeyHasher>>;
use std::time::{Duration, Instant};

pub const W: usize = 10;
pub const H: usize = 8;
pub const N: usize = W * H;
const DR: [i32; 4] = [-1, 0, 1, 0];
const DC: [i32; 4] = [0, 1, 0, -1];
pub const SILVER: u8 = 0;
pub const RED: u8 = 1;

// ---- 駒の性質の表（JavaScript 版の PIECES と同じ） ----
#[derive(Clone, Copy, PartialEq)]
enum Face { Kill, Block, Reflect(u8) }
#[derive(Clone, Copy, PartialEq)]
enum RotKind { Quarter, Half, Pass, Sphinx, None }
struct PieceDef { value: i32, rotate: RotKind, can_move: bool, swappable: bool, swapper: bool, king: bool, faces: [Face; 4] }

use Face::*;
const PIECES: [PieceDef; 6] = [
    PieceDef { value: 0, rotate: RotKind::None, can_move: false, swappable: false, swapper: false, king: false, faces: [Block; 4] },
    // 1 ピラミッド
    PieceDef { value: 100, rotate: RotKind::Quarter, can_move: true, swappable: true, swapper: false, king: false, faces: [Reflect(1), Reflect(0), Kill, Kill] },
    // 2 スカラベ
    PieceDef { value: 0, rotate: RotKind::Half, can_move: true, swappable: false, swapper: true, king: false, faces: [Reflect(1), Reflect(0), Reflect(3), Reflect(2)] },
    // 3 アヌビス
    PieceDef { value: 140, rotate: RotKind::Quarter, can_move: true, swappable: true, swapper: false, king: false, faces: [Block, Kill, Kill, Kill] },
    // 4 ファラオ（回すのは実質パス）
    PieceDef { value: 0, rotate: RotKind::Pass, can_move: true, swappable: false, swapper: false, king: true, faces: [Kill; 4] },
    // 5 スフィンクス
    PieceDef { value: 0, rotate: RotKind::Sphinx, can_move: false, swappable: false, swapper: false, king: false, faces: [Block; 4] },
];
const SPHINX_DIRS: [[u8; 2]; 2] = [[0, 3], [2, 1]];

#[inline] pub fn enc(t: u8, p: u8, o: u8) -> u8 { t * 16 + p * 4 + o }
#[inline] pub fn t_of(c: u8) -> u8 { c >> 4 }
#[inline] pub fn p_of(c: u8) -> u8 { (c >> 2) & 3 }
#[inline] pub fn o_of(c: u8) -> u8 { c & 3 }

pub const CLASSIC: [&str; 8] = [
    "L2 -- -- -- A2 X2 A2 P1 -- --",
    "-- -- P2 -- -- -- -- -- -- --",
    "-- -- -- p3 -- -- -- -- -- --",
    "P0 -- p2 -- S2 S3 -- P1 -- p3",
    "P1 -- p3 -- s1 s0 -- P0 -- p2",
    "-- -- -- -- -- -- P1 -- -- --",
    "-- -- -- -- -- -- -- p0 -- --",
    "-- -- p3 a0 x0 a0 -- -- -- l0",
];

/// Imhotep と Dynasty（2026-11-17）。出どころと読み方は src/engine.js の SETUPS の説明を見る（JS 版と同じ表）
pub const IMHOTEP: [&str; 8] = [
    "L2 -- -- -- A2 X2 A2 S3 -- --",
    "-- -- -- -- -- -- -- -- -- --",
    "-- -- -- p3 -- -- P0 -- -- --",
    "P0 p2 -- -- p1 S3 -- -- P1 p3",
    "P1 p3 -- -- s1 P3 -- -- P0 p2",
    "-- -- -- p2 -- -- P1 -- -- --",
    "-- -- -- -- -- -- -- -- -- --",
    "-- -- s1 a0 x0 a0 -- -- -- l0",
];
pub const DYNASTY: [&str; 8] = [
    "L2 -- -- -- P2 A2 P1 -- -- --",
    "-- -- -- -- -- X2 -- -- -- --",
    "P0 -- -- -- P2 A2 S3 -- -- --",
    "P1 -- S2 -- p3 -- p2 -- -- --",
    "-- -- -- P0 -- P1 -- s0 -- p3",
    "-- -- -- s1 a0 p0 -- -- -- p2",
    "-- -- -- -- x0 -- -- -- -- --",
    "-- -- -- p3 a0 p0 -- -- -- l0",
];
/// 名前から初期配置（classic・imhotep・dynasty）
pub fn setup_rows(name: &str) -> &'static [&'static str; 8] { match name { "imhotep" => &IMHOTEP, "dynasty" => &DYNASTY, _ => &CLASSIC } }

fn forbidden() -> [[bool; N]; 2] {
    let mut f = [[false; N]; 2];
    for r in 0..H { f[SILVER as usize][r * W] = true; f[RED as usize][r * W + 9] = true; }
    f[SILVER as usize][8] = true; f[SILVER as usize][7 * W + 8] = true;
    f[RED as usize][1] = true; f[RED as usize][7 * W + 1] = true;
    f
}

// Zobrist（32bit を 2 本、JavaScript 版と同じ並びで作る）
struct Zob { z1: Vec<[u32; N]>, z2: Vec<[u32; N]>, t1: u32, t2: u32 }
fn zob() -> &'static Zob {
    use std::sync::OnceLock;
    static Z: OnceLock<Zob> = OnceLock::new();
    Z.get_or_init(|| {
        let mut z1 = vec![[0u32; N]; 96];
        let mut z2 = vec![[0u32; N]; 96];
        // 2026-11-23：もとは h1 と h2 を同じ xorshift32 の続きの値から作っていたので、h2 が h1 から決まり、鍵が実質 32 ビットしかなかった。
        // splitmix64 の 1 つの値の上と下の 32 ビットを z1・z2 にする（JS 版と同じ）。HANSHABAN_OLDZ があれば前の作り方（くらべる SPRT 用）
        if std::env::var("HANSHABAN_OLDZ").is_ok() {
            let mut s: u32 = 1234567;
            let mut rnd = || { s ^= s << 13; s ^= s >> 17; s ^= s << 5; s };
            for c in 0..96 { for q in 0..N { z1[c][q] = rnd(); z2[c][q] = rnd(); } }
            let t1 = rnd(); let t2 = rnd();
            return Zob { z1, z2, t1, t2 };
        }
        let mut st: u64 = 1234567;
        let mut sm = || { st = st.wrapping_add(0x9E3779B97F4A7C15); let mut x = st; x = (x ^ (x >> 30)).wrapping_mul(0xBF58476D1CE4E5B9); x = (x ^ (x >> 27)).wrapping_mul(0x94D049BB133111EB); x ^ (x >> 31) };
        for c in 0..96 { for q in 0..N { let v = sm(); z1[c][q] = (v >> 32) as u32; z2[c][q] = v as u32; } }
        let v = sm(); let t1 = (v >> 32) as u32; let t2 = v as u32;
        Zob { z1, z2, t1, t2 }
    })
}

/// カウンタームーブの手に足す点（キラームーブ 2e9・1e9 と、置換表の手 4e9 との並び）
const CM_BONUS: f64 = 5e8;
const KILL: u8 = 4;
const BLOCK: u8 = 5;
/// 光の計算の表：next[q][d] = q から向き d に 1 マス進んだマス（盤の外なら -1）、
/// act[cell][d] = 向き d で進んできた光がその駒に当たったら（新しい向き 0〜3 / KILL / BLOCK）
/// ray[q][d] = q から向き d に進んだときに通るマス全部（q は含まない、盤の端まで）。box3[q] = q のまわり 3×3（q を含む）。
/// 向き 1（東）・2（南）はマスの番号が増える向き、0（北）・3（西）は減る向き（2026-11-19、ビットボードの案A）
struct Tables { next: [[i8; 4]; N], act: [[u8; 4]; 96], row: [i32; N], col: [i32; N], ray: [[u128; 4]; N], box3: [u128; N] }
fn tables() -> &'static Tables {
    use std::sync::OnceLock;
    static T: OnceLock<Tables> = OnceLock::new();
    T.get_or_init(|| {
        let mut t = Tables { next: [[-1; 4]; N], act: [[BLOCK; 4]; 96], row: [0; N], col: [0; N], ray: [[0; 4]; N], box3: [0; N] };
        for q in 0..N {
            let (r, c) = ((q / W) as i32, (q % W) as i32); t.row[q] = r; t.col[q] = c;
            for d in 0..4 {
                let (r2, c2) = (r + DR[d], c + DC[d]);
                if r2 >= 0 && r2 < H as i32 && c2 >= 0 && c2 < W as i32 { t.next[q][d] = (r2 * W as i32 + c2) as i8; }
            }
        }
        for q in 0..N { for d in 0..4 { let mut x = q; while t.next[x][d] >= 0 { x = t.next[x][d] as usize; t.ray[q][d] |= 1u128 << x; } } }
        for q in 0..N { for x in 0..N { if (t.row[q] - t.row[x]).abs() <= 1 && (t.col[q] - t.col[x]).abs() <= 1 { t.box3[q] |= 1u128 << x; } } }
        for cell in 0..96usize {
            let ty = cell >> 4; if ty == 0 || ty > 5 { continue; }
            let o = cell & 3;
            for d in 0..4 {
                let rel = ((d + 2) % 4 + 4 - o) % 4;
                t.act[cell][d] = match PIECES[ty].faces[rel] { Kill => KILL, Block => BLOCK, Reflect(a) => ((a as usize + o) % 4) as u8 };
            }
        }
        t
    })
}

/// 手。to = -1 なら回転。rot: 1 / -1（向き）、0（ファラオのパス）、FLIP（スフィンクス）
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Move { pub from: u8, pub to: i8, pub rot: i8, pub swap: bool }
pub const FLIP: i8 = 2;
impl Move {
    fn same(&self, o: &Move) -> bool { self.from == o.from && self.to == o.to && self.rot == o.rot }
    fn id(&self) -> usize {
        let rc: i32 = if self.rot == FLIP { 3 } else { self.rot as i32 + 2 };
        ((self.from as i32 * 81 + (self.to as i32 + 1)) * 8 + (rc & 7) + if self.swap { 4 } else { 0 }) as usize
    }
    pub fn text(&self) -> String { format!("{},{},{},{}", self.from, self.to, if self.rot == FLIP { "f".to_string() } else { self.rot.to_string() }, self.swap as u8) }
    pub fn parse(s: &str) -> Option<Move> {
        let p: Vec<&str> = s.split(',').collect();
        if p.len() != 4 { return None; }
        Some(Move { from: p[0].parse().ok()?, to: p[1].parse().ok()?, rot: if p[2] == "f" { FLIP } else { p[2].parse().ok()? }, swap: p[3] == "1" })
    }
}

type Key = u128;
/// 盤から数え直さずに済むように覚えておく量（put のたびに足し引きする）
#[derive(Clone, Copy)]
struct Inc { mat: [i32; 2], mirrors: [i32; 2], king: [i32; 2], np: [i32; 2], na: [i32; 2], occ: u128 }
impl Inc {
    #[inline] fn add(&mut self, c: u8, q: usize, sign: i32) {
        let (t, p) = (t_of(c) as usize, p_of(c) as usize);
        self.mat[p] += sign * PIECES[t].value;
        if t == 1 || t == 2 { self.mirrors[p] += sign; }
        if t == 1 { self.np[p] += sign; } else if t == 3 { self.na[p] += sign; }
        if PIECES[t].king { self.king[p] = if sign > 0 { q as i32 } else { -1 }; }
        if sign > 0 { self.occ |= 1u128 << q; } else { self.occ &= !(1u128 << q); }
    }
}
struct Rec { inc: Inc, h1: u32, h2: u32, cap: i32, cap_cell: u8, winner: i8, moved: [(u8, u8); 2], nmoved: u8, key: Key }

#[derive(Clone, Copy)]
pub struct Weights { pub dist: i32, pub turns: i32, pub mirror: i32 }
pub const V2W: Weights = Weights { dist: 40, turns: 20, mirror: 20 };

pub struct Game {
    pub b: [u8; N],
    pub turn: u8,
    /// -1 = 続行, 0/1 = 勝者, 2 = 引き分け
    pub winner: i8,
    h1: u32, h2: u32,
    hist: Vec<Rec>,
    root_key: Key,
    forb: [[bool; N]; 2],
    inc: Inc,
    sphinx: [usize; 2],
    /// NN の 1 層目の、盤の部分の和（差分更新、2026-11-21 5at）。nn_enable で作る。ないときは何もしない
    nnacc: Option<Box<NnAcc>>,
}
/// 1 層目の盤の部分の和（b1 も入れる）。[手番の側が銀のとき, 赤のとき]。
/// 指すたびに「どのマスが何から何に変わったか」だけを積み、和は NN を使うときに、和がわかっているいちばん近い手から足し直す
/// （静止探索では、取る手かどうかを見るためだけに指して戻す手が多いので、そこで和を作らないように）
pub struct NnAcc { i: usize, st: std::cell::RefCell<NnSt> }
struct NnSt { ents: Vec<NnEnt>, top: usize }
#[derive(Clone, Copy)]
struct NnEnt { acc: [[i16; 128]; 2], ok: bool, n: u8, ch: [(u8, u8, u8); 3] }
impl NnAcc {
    fn cur(&self, me: usize) -> [i16; 128] {
        let mut s = self.st.borrow_mut(); let top = s.top;
        if !s.ents[top].ok {
            let mut k = top; while !s.ents[k].ok { k -= 1; }
            let nq = nn_q_i(self.i).unwrap(); let h = nq.h;
            for i in k + 1..=top {
                let mut acc = s.ents[i - 1].acc; let e = s.ents[i];
                for c in 0..e.n as usize {
                    let (q, old, new) = e.ch[c]; let q = q as usize;
                    for m in 0..2usize {
                        let a = &mut acc[m];
                        if old != 0 { let f = nn_bf(old, q, m as u8); sub_row(&mut a[..h], &nq.w1[f * h..f * h + h]); }
                        if new != 0 { let f = nn_bf(new, q, m as u8); add_row(&mut a[..h], &nq.w1[f * h..f * h + h]); }
                    }
                }
                s.ents[i].acc = acc; s.ents[i].ok = true;
            }
        }
        s.ents[top].acc[me]
    }
}

struct Trace { hit: i32, best: i32, turns: i32, near: i32 }

impl Game {
    pub fn new() -> Game { Game::from_rows(&CLASSIC) }
    pub fn from_rows(rows: &[&str]) -> Game {
        let mut b = [0u8; N];
        for r in 0..H {
            for (c, s) in rows[r].split_whitespace().enumerate() {
                if s == "--" { continue; }
                let ch = s.chars().next().unwrap();
                let p = if ch.is_ascii_uppercase() { RED } else { SILVER };
                let t = match ch.to_ascii_uppercase() { 'P' => 1, 'S' => 2, 'A' => 3, 'X' => 4, 'L' => 5, _ => panic!("駒の文字が変: {}", s) };
                b[r * W + c] = enc(t, p, s[1..].parse().unwrap());
            }
        }
        let z = zob();
        let (mut h1, mut h2) = (0u32, 0u32);
        for q in 0..N { if b[q] != 0 { h1 ^= z.z1[b[q] as usize][q]; h2 ^= z.z2[b[q] as usize][q]; } }
        let mut inc = Inc { mat: [0; 2], mirrors: [0; 2], king: [-1; 2], np: [0; 2], na: [0; 2], occ: 0 };
        for q in 0..N { if b[q] != 0 { inc.add(b[q], q, 1); } }
        let mut g = Game { b, turn: SILVER, winner: -1, h1, h2, hist: Vec::with_capacity(256), root_key: 0, forb: forbidden(), inc, sphinx: [0; 2], nnacc: None };
        // スフィンクスは動かず、取られず、入れ替えもできないので、場所は最初に 1 回だけ探す
        for p in 0..2u8 { g.sphinx[p as usize] = g.find_sphinx(p); }
        g.root_key = g.key();
        g
    }
    /// 盤（80 マスの駒の番号）と手番から局面を作る（NN 版のデータ用、2026-11-21）。手の歴史は空
    pub fn from_cells(b: [u8; N], turn: u8) -> Game {
        let z = zob();
        let (mut h1, mut h2) = (0u32, 0u32);
        for q in 0..N { if b[q] != 0 { h1 ^= z.z1[b[q] as usize][q]; h2 ^= z.z2[b[q] as usize][q]; } }
        let mut inc = Inc { mat: [0; 2], mirrors: [0; 2], king: [-1; 2], np: [0; 2], na: [0; 2], occ: 0 };
        for q in 0..N { if b[q] != 0 { inc.add(b[q], q, 1); } }
        let mut g = Game { b, turn: SILVER, winner: -1, h1, h2, hist: Vec::with_capacity(256), root_key: 0, forb: forbidden(), inc, sphinx: [0; 2], nnacc: None };
        for p in 0..2u8 { g.sphinx[p as usize] = g.find_sphinx(p); }
        if turn != SILVER { g.turn = turn; let z = zob(); g.h1 ^= z.t1; g.h2 ^= z.t2; }
        g.root_key = g.key();
        g
    }
    /// NN の入力の光の道：p の光が通るマス（スフィンクスのマスは入れない）、終わり方（0＝盤の外、1＝駒を取る、2＝止められる）とそのマス
    fn nn_laser(&self, p: u8) -> (u128, u8, usize) {
        let tb = tables();
        let mut q = self.sphinx[p as usize]; let mut d = o_of(self.b[q]) as usize; let mut mask = 0u128;
        for _ in 0..400 {
            let (nq, m) = self.seg(q, d); mask |= m;
            if nq < 0 { return (mask, 0, 0); }
            q = nq as usize;
            let a = tb.act[self.b[q] as usize][d];
            if a == KILL { return (mask, 1, q); }
            if a == BLOCK { return (mask, 2, q); }
            d = a as usize;
        }
        (mask, 0, 0)
    }
    /// NN の入力の番号を並べる（順番は問わない、重なりなし）
    pub fn nn_feats(&self, out: &mut Vec<u16>) {
        out.clear(); let me = self.turn;
        for q in 0..N { let c = self.b[q]; if c != 0 { out.push(nn_bf(c, q, me) as u16); } }
        self.nn_laser_feats(out);
    }
    /// NN の入力のうち、光の道の分（3200〜3839）を out に足す
    pub fn nn_laser_feats(&self, out: &mut Vec<u16>) {
        let me = self.turn; let flip = me == RED;
        let cq = |q: usize| if flip { 79 - q } else { q };
        for side in [me, 1 - me] {
            let mine = side == me; let (mut mask, end, hq) = self.nn_laser(side);
            let base = if mine { 3200 } else { 3280 };
            while mask != 0 { let q = mask.trailing_zeros() as usize; mask &= mask - 1; if q < N { out.push((base + cq(q)) as u16); } }
            if end == 1 { let own = p_of(self.b[hq]) == side; out.push(((if mine { if own { 3360 } else { 3440 } } else if own { 3520 } else { 3600 }) + cq(hq)) as u16); }
            if end == 2 { out.push(((if mine { 3680 } else { 3760 }) + cq(hq)) as u16); }
        }
    }
    /// NN の入力のうち、局面のまわりの分（2026-11-23）：3840＋「最後に駒が取られてからの手数」の段、3848＋「何手目か」の段。
    /// 重みの入力の数が 3856 のときだけ使う（train_nn2.py の CTX=1 と同じ段の切り方）
    pub fn nn_ctx(&self) -> (usize, usize) {
        let n = self.plies_since_capture(); let p = self.hist.len();
        let nb = if n == 0 { 0 } else if n <= 2 { 1 } else if n <= 4 { 2 } else if n <= 8 { 3 } else if n <= 16 { 4 } else if n <= 32 { 5 } else if n <= 64 { 6 } else { 7 };
        let pb = if p <= 10 { 0 } else if p <= 20 { 1 } else if p <= 40 { 2 } else if p <= 60 { 3 } else if p <= 90 { 4 } else if p <= 130 { 5 } else if p <= 180 { 6 } else { 7 };
        (nb, pb)
    }
    #[inline] fn nn_ctx_feats(&self, nf: usize, out: &mut Vec<u16>) { if nf > 3840 { let (nb, pb) = self.nn_ctx(); out.push((3840 + nb) as u16); out.push((3848 + pb) as u16); } }
    /// 測る用：1 層目だけ
    pub fn nn_l1_q(&self, buf: &mut Vec<u16>) -> i32 {
        let a = self.nnacc.as_deref().unwrap(); let nq = nn_q_i(a.i).unwrap();
        let mut z1 = a.cur(self.turn as usize);
        buf.clear(); self.nn_laser_feats(buf);
        let h = nq.h;
        for &f in buf.iter() { let f = f as usize; add_row(&mut z1[..h], &nq.w1[f * h..f * h + h]); }
        z1.iter().map(|&x| x.max(0) as i32).sum()
    }
    /// 整数にした NN の出力（差分更新の和を使う。nn_enable のあとだけ）。2 層目からは f32
    pub fn nn_logit_q(&self, net: &NnNet, buf: &mut Vec<u16>) -> f32 {
        let a = self.nnacc.as_deref().unwrap(); let nq = nn_q_i(a.i).unwrap();
        let mut z1 = a.cur(self.turn as usize);
        buf.clear(); self.nn_laser_feats(buf); self.nn_ctx_feats(net.nf, buf);
        let h = nq.h;
        for &f in buf.iter() { let f = f as usize; add_row(&mut z1[..h], &nq.w1[f * h..f * h + h]); }
        // 2 層目も整数で：a（0〜2048）と W2 を 4096 倍した i16 の内積を i32 で足す（出力ごとに 128 個並んだ形にしておく）
        let mut a = [0i16; 128]; for (x, &z) in a[..h].iter_mut().zip(z1[..h].iter()) { *x = z.clamp(0, NQ_S as i16); }
        let z2 = nn_l2(nq, &a);
        let mut out = net.b3;
        for j in 0..32 { let z = net.b2[j] + z2[j] as f32 * (1.0 / (NQ_S * NQ_S2)); out += z.clamp(0.0, 1.0) * net.w3[j]; }
        out
    }
    /// 確かめる用：差分更新の積み（ents）と、指した手の記録（hist）の後ろを並べる
    pub fn nn_debug(&self) -> String {
        let a = self.nnacc.as_deref().unwrap(); let s = a.st.borrow(); let top = s.top; let hl = self.hist.len();
        let mut o = format!("top {} hist {} |", top, hl);
        for i in 1..=top { let e = &s.ents[i]; let r = &self.hist[hl - top + i - 1];
            o += &format!(" [{} ok{} n{} {:?} / moved {:?} cap {} {}]", i, e.ok as u8, e.n, &e.ch[..e.n as usize], &r.moved[..r.nmoved as usize], r.cap, r.cap_cell); }
        o
    }
    /// 確かめる用：差分更新を使わず、整数の 1 層目を一から足す（nn_logit_q と同じ答えになるはず）
    pub fn nn_logit_q_full(&self, net: &NnNet, wi: usize, buf: &mut Vec<u16>) -> f32 {
        let nq = nn_q_i(wi).unwrap(); let h = nq.h;
        self.nn_feats(buf); self.nn_ctx_feats(net.nf, buf);
        let mut z1 = [0i16; 128]; z1[..h].copy_from_slice(&nq.b1[..h]);
        for &f in buf.iter() { let f = f as usize; add_row(&mut z1[..h], &nq.w1[f * h..f * h + h]); }
        let mut a = [0i16; 128]; for (x, &z) in a[..h].iter_mut().zip(z1[..h].iter()) { *x = z.clamp(0, NQ_S as i16); }
        let z2 = nn_l2(nq, &a);
        let mut out = net.b3;
        for j in 0..32 { let z = net.b2[j] + z2[j] as f32 * (1.0 / (NQ_S * NQ_S2)); out += z.clamp(0.0, 1.0) * net.w3[j]; }
        out
    }
    /// NN の出力（logit の手直しの分、手番の側から）
    pub fn nn_logit(&self, net: &NnNet, buf: &mut Vec<u16>) -> f32 {
        self.nn_feats(buf); self.nn_ctx_feats(net.nf, buf);
        let mut z1 = net.b1;
        let h = net.h;
        for &f in buf.iter() { let f = f as usize; if f >= net.nf { continue; } let row = &net.w1[f * h..f * h + h]; for i in 0..h { z1[i] += row[i]; } }
        let mut z2 = net.b2;
        for i in 0..h { let a = z1[i].clamp(0.0, 1.0); if a == 0.0 { continue; } let row = &net.w2[i * 32..i * 32 + 32]; for j in 0..32 { z2[j] += a * row[j]; } }
        let mut out = net.b3; for j in 0..32 { out += z2[j].clamp(0.0, 1.0) * net.w3[j]; }
        out
    }
    #[inline] pub fn key(&self) -> Key { ((self.h1 as u128) << 33) | ((self.h2 as u128) << 1) | self.turn as u128 }
    #[inline] fn put(&mut self, q: usize, cell: u8) {
        let z = zob(); let old = self.b[q];
        if old != 0 { self.h1 ^= z.z1[old as usize][q]; self.h2 ^= z.z2[old as usize][q]; self.inc.add(old, q, -1); }
        self.b[q] = cell;
        if cell != 0 { self.h1 ^= z.z1[cell as usize][q]; self.h2 ^= z.z2[cell as usize][q]; self.inc.add(cell, q, 1); }
        if let Some(a) = self.nnacc.as_deref_mut() {
            let s = a.st.get_mut(); let top = s.top; let e = &mut s.ents[top];
            e.ch[e.n as usize] = (q as u8, old, cell); e.n += 1;
        }
    }
    /// NN の盤の部分の和を作って、差分更新を始める（重みがなければ何もしない）
    pub fn nn_enable(&mut self) { self.nn_enable_i(0) }
    /// どちらの重みで差分更新しているか（0＝HANSHABAN_NN、1＝HANSHABAN_NN2）
    pub fn nn_which(&self) -> Option<usize> { self.nnacc.as_deref().map(|a| a.i) }
    pub fn nn_enable_i(&mut self, wi: usize) {
        let Some(nq) = nn_q_i(wi) else { return; };
        let mut cur = [nq.b1; 2];
        for me in 0..2usize { for q in 0..N { let c = self.b[q]; if c == 0 { continue; } let f = nn_bf(c, q, me as u8); let h = nq.h; add_row(&mut cur[me][..h], &nq.w1[f * h..f * h + h]); } }
        let mut ents = Vec::with_capacity(256); ents.push(NnEnt { acc: cur, ok: true, n: 0, ch: [(0, 0, 0); 3] });
        self.nnacc = Some(Box::new(NnAcc { i: wi, st: std::cell::RefCell::new(NnSt { ents, top: 0 }) }));
    }
    pub fn nn_on(&self) -> bool { self.nnacc.is_some() }
    fn find_sphinx(&self, p: u8) -> usize {
        for q in 0..N { let c = self.b[q]; if c != 0 && t_of(c) == 5 && p_of(c) == p { return q; } }
        usize::MAX
    }
    /// レーザーの道筋。king を渡すと、道筋と相手のファラオの最短距離と曲がった回数も数える。
    /// q から向き d に進んで、最初に駒があるマス（なければ −1）と、そこまでに通るマス（駒のマスを含む。なければ盤の端まで）
    #[inline] fn seg(&self, q: usize, d: usize) -> (i32, u128) {
        let tb = tables(); let r = tb.ray[q][d]; let h = r & self.inc.occ;
        if h == 0 { return (-1, r); }
        let nq = if d == 1 || d == 2 { h.trailing_zeros() } else { 127 - h.leading_zeros() } as usize;
        (nq as i32, r & !tb.ray[nq][d])
    }
    /// 光の道筋（2026-11-19、ビットボードの案A）：何もないマスは 1 マスずつ見ずに、次の駒まで一気に飛ぶ。答えは trace_slow と同じ
    /// king を渡したときの「道筋とファラオの最短距離」「ファラオのまわり 3×3 を通るマスの数」も、飛んだ区間ごとにまとめて数える
    #[inline]
    fn trace(&self, p: u8, king: Option<(i32, i32)>) -> Trace {
        let tb = tables();
        let mut q = self.sphinx[p as usize];
        let mut d = o_of(self.b[q]) as usize;
        let (mut best, mut turns, mut near) = (99, 0, 0);
        let (kr, kc, track) = match king { Some((r, c)) => (r, c, true), None => (0, 0, false) };
        let kbox = if track { tb.box3[(kr * W as i32 + kc) as usize] } else { 0 };
        for _ in 0..400 {
            let (nq, m) = self.seg(q, d);
            if track && m != 0 {
                near += (m & kbox).count_ones() as i32;
                // 区間（1 列か 1 行）の両端とファラオの距離から、区間の中で一番近い距離を出す
                let first = if d == 1 || d == 2 { m.trailing_zeros() } else { 127 - m.leading_zeros() } as usize;
                let last = if d == 1 || d == 2 { 127 - m.leading_zeros() } else { m.trailing_zeros() } as usize;
                let dd = if d % 2 == 0 {   // 縦に進む：列は同じ
                    let (r1, r2) = (tb.row[first].min(tb.row[last]), tb.row[first].max(tb.row[last]));
                    (tb.col[first] - kc).abs() + if kr < r1 { r1 - kr } else if kr > r2 { kr - r2 } else { 0 }
                } else {
                    let (c1, c2) = (tb.col[first].min(tb.col[last]), tb.col[first].max(tb.col[last]));
                    (tb.row[first] - kr).abs() + if kc < c1 { c1 - kc } else if kc > c2 { kc - c2 } else { 0 }
                };
                if dd < best { best = dd; }
            }
            if nq < 0 { return Trace { hit: -1, best, turns, near }; }
            q = nq as usize;
            let a = tb.act[self.b[q] as usize][d];
            if a == KILL { return Trace { hit: q as i32, best, turns, near }; }
            if a == BLOCK { return Trace { hit: -1, best, turns, near }; }
            d = a as usize; turns += 1;
        }
        Trace { hit: -1, best, turns, near }
    }
    #[inline]
    fn trace_lm(&self, p: u8, king: Option<(i32, i32)>) -> (Trace, u128, u128) {
        let tb = tables();
        let mut q = self.sphinx[p as usize];
        let mut d = o_of(self.b[q]) as usize;
        let (mut best, mut turns, mut near) = (99, 0, 0);
        let (kr, kc, track) = match king { Some((r, c)) => (r, c, true), None => (0, 0, false) };
        let kbox = if track { tb.box3[(kr * W as i32 + kc) as usize] } else { 0 };
        let (mut lv, mut lh): (u128, u128) = (0, 0); let occ = self.inc.occ;
        for _ in 0..400 {
            let (nq, m) = self.seg(q, d);
            if d % 2 == 0 { lv |= m & !occ; } else { lh |= m & !occ; }
            if track && m != 0 {
                near += (m & kbox).count_ones() as i32;
                // 区間（1 列か 1 行）の両端とファラオの距離から、区間の中で一番近い距離を出す
                let first = if d == 1 || d == 2 { m.trailing_zeros() } else { 127 - m.leading_zeros() } as usize;
                let last = if d == 1 || d == 2 { 127 - m.leading_zeros() } else { m.trailing_zeros() } as usize;
                let dd = if d % 2 == 0 {   // 縦に進む：列は同じ
                    let (r1, r2) = (tb.row[first].min(tb.row[last]), tb.row[first].max(tb.row[last]));
                    (tb.col[first] - kc).abs() + if kr < r1 { r1 - kr } else if kr > r2 { kr - r2 } else { 0 }
                } else {
                    let (c1, c2) = (tb.col[first].min(tb.col[last]), tb.col[first].max(tb.col[last]));
                    (tb.row[first] - kr).abs() + if kc < c1 { c1 - kc } else if kc > c2 { kc - c2 } else { 0 }
                };
                if dd < best { best = dd; }
            }
            if nq < 0 { return (Trace { hit: -1, best, turns, near }, lv, lh); }
            q = nq as usize;
            let a = tb.act[self.b[q] as usize][d];
            if a == KILL { return (Trace { hit: q as i32, best, turns, near }, lv, lh); }
            if a == BLOCK { return (Trace { hit: -1, best, turns, near }, lv, lh); }
            d = a as usize; turns += 1;
        }
        (Trace { hit: -1, best, turns, near }, lv, lh)
    }
    /// 前の（1 マスずつ進む）光の道筋。速い版と同じ答えになるかの確かめ用（"q:" で比べる）
    fn trace_slow(&self, p: u8, king: Option<(i32, i32)>) -> Trace {
        let tb = tables();
        let mut q = self.sphinx[p as usize];
        let mut d = o_of(self.b[q]) as usize;
        let (mut best, mut turns, mut near) = (99, 0, 0);
        let (kr, kc, track) = match king { Some((r, c)) => (r, c, true), None => (0, 0, false) };
        for _ in 0..400 {
            let nq = tb.next[q][d];
            if nq < 0 { return Trace { hit: -1, best, turns, near }; }
            q = nq as usize;
            if track {
                let (ar, ac) = ((tb.row[q] - kr).abs(), (tb.col[q] - kc).abs());
                if ar + ac < best { best = ar + ac; }
                if ar <= 1 && ac <= 1 { near += 1; }
            }
            let cell = self.b[q];
            if cell == 0 { continue; }
            let a = tb.act[cell as usize][d];
            if a == KILL { return Trace { hit: q as i32, best, turns, near }; }
            if a == BLOCK { return Trace { hit: -1, best, turns, near }; }
            d = a as usize; turns += 1;
        }
        Trace { hit: -1, best, turns, near }
    }
    /// 逆読みの 2 つの特徴（手番側から）：(near_opp, near_own)
    pub fn rev_feats(&self) -> (i32, i32) { let me = self.turn; (self.rev_near(me, self.inc.king[1 - me as usize]), self.rev_near(1 - me, self.inc.king[me as usize])) }
    /// ファラオのマス k からの逆読みの空きマス：(縦向きの光で当たるマス, 横向きの光で当たるマス)
    fn rev_map(&self, k: i32) -> (u128, u128) {
        let tb = tables(); let occ = self.inc.occ;
        let (mut rv, mut rh): (u128, u128) = (0, 0);
        if k < 0 { return (0, 0); }
        for e in 0..4usize {
            let mut q = k as usize; let mut dir = e;
            for _ in 0..200 {
                let (nq, m) = self.seg(q, dir); let fwd = (dir + 2) % 4;
                let empty = m & !occ; if fwd % 2 == 0 { rv |= empty; } else { rh |= empty; }
                if nq < 0 { break; }
                q = nq as usize; let cell = self.b[q];
                let mut na = 4; for a in 0..4usize { if tb.act[cell as usize][a] == fwd as u8 { na = a; break; } }
                if na == 4 { break; }
                dir = (na + 2) % 4;
            }
        }
        (rv, rh)
    }
    /// ev3 の評価に逆読みを足したもの（rv）。評価で追う光の空きマスを使い回し、光をもう一度は追わない。答えは evaluate3 ＋ rev_near と同じ
    pub fn evaluate3_rv(&self, wt: &[i32; 12], rw: &[i32; 2]) -> i32 {
        let me = self.turn as usize; let inc = &self.inc; let mut f = [0i32; 12];
        f[0] = inc.np[me] - inc.np[1 - me]; f[1] = inc.na[me] - inc.na[1 - me];
        let mut lm = [(0u128, 0u128); 2];
        for p in 0..2usize {
            let ps = if p == me { 1 } else { -1 };
            let k = inc.king[1 - p];
            let (tr, lv, lh) = self.trace_lm(p as u8, if k >= 0 { Some((k / W as i32, k % W as i32)) } else { None });
            lm[p] = (lv, lh);
            if tr.hit >= 0 {
                let hc = self.b[tr.hit as usize]; let hp = p_of(hc) as usize;
                if PIECES[t_of(hc) as usize].king {
                    if p == me { f[if hp == me { 2 } else { 3 }] += 1; } else { f[if hp == me { 4 } else { 5 }] += 1; }
                } else { f[6] += ps * if hp == p { -1 } else { 1 }; }
            }
            if k >= 0 {
                let best = if tr.best == 99 { 12 } else { tr.best };
                f[7] += ps * best; f[8] += ps * tr.turns.min(4); f[9] += ps * inc.mirrors[p];
                f[11] += -ps * tr.near;
            }
            let mk = inc.king[p];
            if mk >= 0 {
                let (r, c) = (mk / W as i32, mk % W as i32); let mut n = 0;
                for dr in -1..=1 { for dc in -1..=1 {
                    if dr == 0 && dc == 0 { continue; }
                    let (rr, cc) = (r + dr, c + dc);
                    if rr < 0 || rr > 7 || cc < 0 || cc > 9 { continue; }
                    let x = self.b[(rr * W as i32 + cc) as usize]; if x != 0 && p_of(x) as usize == p { n += 1; }
                } }
                f[10] += ps * n;
            }
        }
        let mut e: i32 = (0..12).map(|i| f[i] * wt[i]).sum();
        let near = |p: usize, k: i32| -> i32 { if k < 0 { return 0; } let (rv, rh) = self.rev_map(k); let (lv, lh) = lm[p]; ((lv & rh).count_ones() + (lh & rv).count_ones()) as i32 };
        e += rw[0] * near(me, inc.king[1 - me]) + rw[1] * near(1 - me, inc.king[me]);
        e
    }
    /// 逆読み：p の光が、相手のファラオ k の逆読みの空きマスを直角に横切る数（ビットボード版。答えは rev_near_slow と同じ）
    pub fn rev_near(&self, p: u8, k: i32) -> i32 {
        if k < 0 { return 0; }
        let tb = tables(); let occ = self.inc.occ;
        let (mut rv, mut rh): (u128, u128) = (0, 0);
        for e in 0..4usize {
            let mut q = k as usize; let mut dir = e;
            for _ in 0..200 {
                let (nq, m) = self.seg(q, dir); let fwd = (dir + 2) % 4;
                let empty = m & !occ; if fwd % 2 == 0 { rv |= empty; } else { rh |= empty; }
                if nq < 0 { break; }
                q = nq as usize; let cell = self.b[q];
                let mut na = 4; for a in 0..4usize { if tb.act[cell as usize][a] == fwd as u8 { na = a; break; } }
                if na == 4 { break; }
                dir = (na + 2) % 4;
            }
        }
        let (mut lv, mut lh): (u128, u128) = (0, 0);
        let mut q = self.sphinx[p as usize]; let mut d = o_of(self.b[q]) as usize;
        for _ in 0..400 {
            let (nq, m) = self.seg(q, d); let empty = m & !occ;
            if d % 2 == 0 { lv |= empty; } else { lh |= empty; }
            if nq < 0 { break; }
            q = nq as usize;
            let a = tb.act[self.b[q] as usize][d];
            if a == KILL || a == BLOCK { break; }
            d = a as usize;
        }
        ((lv & rh).count_ones() + (lh & rv).count_ones()) as i32
    }
    /// p の光の道筋（スフィンクスのマスから、当たった・止まったマスまで）のマスの集まり（ビットの並び）と、当たった駒のマス（なければ −1）。
    /// 動かす前のマスも動かした先のマスもこの道筋に乗っていない手は、指しても p の光の道筋が変わらない（2026-11-18、静止探索の手の絞り込み用）。ビットボード版
    pub fn laser_mask(&self, p: u8) -> (u128, i32) {
        let tb = tables();
        let mut q = self.sphinx[p as usize];
        let mut mask: u128 = 1u128 << q;
        let mut d = o_of(self.b[q]) as usize;
        for _ in 0..400 {
            let (nq, m) = self.seg(q, d); mask |= m;
            if nq < 0 { return (mask, -1); }
            q = nq as usize;
            let a = tb.act[self.b[q] as usize][d];
            if a == KILL { return (mask, q as i32); }
            if a == BLOCK { return (mask, -1); }
            d = a as usize;
        }
        (mask, -1)
    }
    /// 確かめ用：速い版と前の版（trace・rev_near・laser_mask）が、この局面で同じ答えか
    pub fn check_fast(&self) -> bool {
        for p in 0..2u8 {
            let kq = self.inc.king[1 - p as usize];
            for k in [None, if kq >= 0 { Some((kq / W as i32, kq % W as i32)) } else { None }] {
                let (a, b) = (self.trace(p, k), self.trace_slow(p, k));
                if a.hit != b.hit || a.best != b.best || a.turns != b.turns || a.near != b.near { return false; }
            }
            if self.laser_mask(p) != self.laser_mask_slow(p) { return false; }
            if self.rev_near(p, self.inc.king[1 - p as usize]) != self.rev_near_slow(p, self.inc.king[1 - p as usize]) { return false; }
        }
        for rw in [[80, -52], [1, 0], [0, 1]] {
            let me = self.turn as usize;
            let a = self.evaluate3_rv(&W3, &rw);
            let b = self.evaluate3(&W3) + rw[0] * self.rev_near_slow(me as u8, self.inc.king[1 - me]) + rw[1] * self.rev_near_slow(1 - me as u8, self.inc.king[me]);
            if a != b { return false; }
        }
        true
    }
    /// （確かめ用の前の版）逆読み：p の光が、相手のファラオ k の逆読みの空きマスを直角に横切る数
    pub fn rev_near_slow(&self, p: u8, k: i32) -> i32 {
        if k < 0 { return 0; }
        let tb = tables();
        // 逆読み：k から 4 方向。空きマスごとに、そこを通ってファラオへ向かう前向きの光の向きが縦か横か
        let (mut rv, mut rh): (u128, u128) = (0, 0);
        for e in 0..4usize {
            let mut q = k as usize; let mut dir = e;
            for _ in 0..200 {
                let nq = tb.next[q][dir]; if nq < 0 { break; }
                q = nq as usize; let fwd = (dir + 2) % 4; let cell = self.b[q];
                if cell == 0 { if fwd % 2 == 0 { rv |= 1u128 << q; } else { rh |= 1u128 << q; } continue; }
                let mut na = 4; for a in 0..4usize { if tb.act[cell as usize][a] == fwd as u8 { na = a; break; } }
                if na == 4 { break; }
                dir = (na + 2) % 4;
            }
        }
        // p の光が通る空きマス（縦に進む・横に進む）
        let (mut lv, mut lh): (u128, u128) = (0, 0);
        let mut q = self.sphinx[p as usize]; let mut d = o_of(self.b[q]) as usize;
        for _ in 0..400 {
            let nq = tb.next[q][d]; if nq < 0 { break; }
            q = nq as usize; let cell = self.b[q];
            if cell == 0 { if d % 2 == 0 { lv |= 1u128 << q; } else { lh |= 1u128 << q; } continue; }
            let a = tb.act[cell as usize][d];
            if a == KILL || a == BLOCK { break; }
            d = a as usize;
        }
        ((lv & rh).count_ones() + (lh & rv).count_ones()) as i32
    }
    /// （確かめ用の前の版）p の光の道筋（スフィンクスのマスから、当たった・止まったマスまで）のマスの集まり（ビットの並び）と、当たった駒のマス（なければ −1）。
    /// 動かす前のマスも動かした先のマスもこの道筋に乗っていない手は、指しても p の光の道筋が変わらない（2026-11-18、静止探索の手の絞り込み用）
    pub fn laser_mask_slow(&self, p: u8) -> (u128, i32) {
        let tb = tables();
        let mut q = self.sphinx[p as usize];
        let mut mask: u128 = 1u128 << q;
        let mut d = o_of(self.b[q]) as usize;
        for _ in 0..400 {
            let nq = tb.next[q][d];
            if nq < 0 { return (mask, -1); }
            q = nq as usize; mask |= 1u128 << q;
            let cell = self.b[q];
            if cell == 0 { continue; }
            let a = tb.act[cell as usize][d];
            if a == KILL { return (mask, q as i32); }
            if a == BLOCK { return (mask, -1); }
            d = a as usize;
        }
        (mask, -1)
    }
    pub fn moves(&self) -> Vec<Move> { let mut out = Vec::with_capacity(64); self.moves_into(&mut out); out }
    /// 手の一覧を、渡された入れ物に入れる（探索では入れ物を使い回す）
    pub fn moves_into(&self, out: &mut Vec<Move>) {
        out.clear();
        if self.winner >= 0 { return; }
        let p = self.turn;
        for q in 0..N {
            let c = self.b[q];
            if c == 0 || p_of(c) != p { continue; }
            let def = &PIECES[t_of(c) as usize];
            if def.can_move {
                let (r, cc) = ((q / W) as i32, (q % W) as i32);
                for dr in -1..=1 { for dc in -1..=1 {
                    if dr == 0 && dc == 0 { continue; }
                    let (r2, c2) = (r + dr, cc + dc);
                    if r2 < 0 || r2 >= H as i32 || c2 < 0 || c2 >= W as i32 { continue; }
                    let q2 = (r2 as usize) * W + c2 as usize; let tgt = self.b[q2];
                    if self.forb[p as usize][q2] { continue; }
                    if tgt == 0 { out.push(Move { from: q as u8, to: q2 as i8, rot: 0, swap: false }); continue; }
                    if def.swapper && PIECES[t_of(tgt) as usize].swappable && !self.forb[p_of(tgt) as usize][q] {
                        out.push(Move { from: q as u8, to: q2 as i8, rot: 0, swap: true });
                    }
                } }
            }
            match def.rotate {
                RotKind::Quarter => { out.push(Move { from: q as u8, to: -1, rot: 1, swap: false }); out.push(Move { from: q as u8, to: -1, rot: -1, swap: false }); }
                RotKind::Half => out.push(Move { from: q as u8, to: -1, rot: 1, swap: false }),
                RotKind::Sphinx => out.push(Move { from: q as u8, to: -1, rot: FLIP, swap: false }),
                RotKind::Pass => if !NOPASS.load(std::sync::atomic::Ordering::Relaxed) { out.push(Move { from: q as u8, to: -1, rot: 0, swap: false }) },
                RotKind::None => {}
            }
        }
    }
    /// moves_into と同じ順番で、マスの集まり mask に「動かす前のマス」か「動かした先のマス」が乗っている手だけを作る（2026-11-18、静止探索用）。
    /// moves_into の手から、その条件で選んだものとまったく同じ並びになる
    pub fn moves_into_touching(&self, out: &mut Vec<Move>, mask: u128) {
        out.clear();
        if self.winner >= 0 { return; }
        let p = self.turn;
        for q in 0..N {
            let c = self.b[q];
            if c == 0 || p_of(c) != p { continue; }
            let def = &PIECES[t_of(c) as usize];
            let on = mask >> q & 1 == 1;
            if def.can_move {
                let (r, cc) = ((q / W) as i32, (q % W) as i32);
                for dr in -1..=1 { for dc in -1..=1 {
                    if dr == 0 && dc == 0 { continue; }
                    let (r2, c2) = (r + dr, cc + dc);
                    if r2 < 0 || r2 >= H as i32 || c2 < 0 || c2 >= W as i32 { continue; }
                    let q2 = (r2 as usize) * W + c2 as usize;
                    if !on && mask >> q2 & 1 == 0 { continue; }
                    let tgt = self.b[q2];
                    if self.forb[p as usize][q2] { continue; }
                    if tgt == 0 { out.push(Move { from: q as u8, to: q2 as i8, rot: 0, swap: false }); continue; }
                    if def.swapper && PIECES[t_of(tgt) as usize].swappable && !self.forb[p_of(tgt) as usize][q] {
                        out.push(Move { from: q as u8, to: q2 as i8, rot: 0, swap: true });
                    }
                } }
            }
            if !on { continue; }
            match def.rotate {
                RotKind::Quarter => { out.push(Move { from: q as u8, to: -1, rot: 1, swap: false }); out.push(Move { from: q as u8, to: -1, rot: -1, swap: false }); }
                RotKind::Half => out.push(Move { from: q as u8, to: -1, rot: 1, swap: false }),
                RotKind::Sphinx => out.push(Move { from: q as u8, to: -1, rot: FLIP, swap: false }),
                RotKind::Pass => if !NOPASS.load(std::sync::atomic::Ordering::Relaxed) { out.push(Move { from: q as u8, to: -1, rot: 0, swap: false }) },
                RotKind::None => {}
            }
        }
    }
    /// 指して、動いた側のレーザーを撃つ。取られた駒のマス（なければ -1）を返す
    pub fn make(&mut self, m: Move) -> i32 {
        let mut rec = Rec { inc: self.inc, h1: self.h1, h2: self.h2, cap: -1, cap_cell: 0, winner: self.winner, moved: [(0, 0); 2], nmoved: 0, key: 0 };
        if let Some(a) = self.nnacc.as_deref_mut() {
            let s = a.st.get_mut(); s.top += 1; let top = s.top;
            if s.ents.len() <= top { let e = s.ents[0]; s.ents.push(e); }
            let e = &mut s.ents[top]; e.ok = false; e.n = 0;
        }
        let p = self.turn;
        if m.to == -1 {
            let q = m.from as usize; let c = self.b[q]; let o = o_of(c); let t = t_of(c);
            let no = if m.rot == FLIP { let ds = SPHINX_DIRS[p_of(c) as usize]; if o == ds[0] { ds[1] } else { ds[0] } }
                     else { ((o as i32 + m.rot as i32 + 4) % 4) as u8 };
            rec.moved[0] = (m.from, c); rec.nmoved = 1;
            self.put(q, enc(t, p_of(c), no));
        } else {
            let (f, t) = (m.from as usize, m.to as usize); let a = self.b[f]; let z = self.b[t];
            rec.moved = [(m.from, a), (m.to as u8, z)]; rec.nmoved = 2;
            self.put(f, if m.swap { z } else { 0 });
            self.put(t, a);
        }
        let tr = self.trace(p, None);
        if tr.hit >= 0 {
            let hc = self.b[tr.hit as usize];
            rec.cap = tr.hit; rec.cap_cell = hc;
            self.put(tr.hit as usize, 0);
            if PIECES[t_of(hc) as usize].king { self.winner = (1 - p_of(hc)) as i8; }
        }
        self.turn = 1 - p;
        let z = zob(); self.h1 ^= z.t1; self.h2 ^= z.t2;
        let k = self.key();
        rec.key = k;
        self.hist.push(rec);
        if self.winner < 0 && self.rep_count(k) >= 3 { self.winner = 2; }
        tr.hit
    }
    pub fn unmake(&mut self) {
        let rec = self.hist.pop().expect("取り消す手がない");
        self.turn = 1 - self.turn;
        if rec.cap >= 0 { self.b[rec.cap as usize] = rec.cap_cell; }
        for i in (0..rec.nmoved as usize).rev() { let (q, c) = rec.moved[i]; self.b[q as usize] = c; }
        self.h1 = rec.h1; self.h2 = rec.h2; self.winner = rec.winner; self.inc = rec.inc;
        // 差分更新を始める前の手まで戻したら、和が合わなくなるので、差分更新をやめる
        if let Some(a) = self.nnacc.as_deref_mut() { let s = a.st.get_mut(); if s.top == 0 { self.nnacc = None; } else { s.top -= 1; } }
    }
    pub fn plies(&self) -> usize { self.hist.len() }
    /// 最後に駒が取られてから何手たったか（一度も取られていなければ、始めからの手数）
    pub fn plies_since_capture(&self) -> usize { let mut n = 0; for r in self.hist.iter().rev() { if r.cap >= 0 { break; } n += 1; } n }
    /// 局面 k が今までに何回出たか（今の局面も含む）。2026-11-19：ハッシュ表（seen）をやめて、指した手の記録を後ろからさかのぼって数える。
    /// 駒が取られると駒の数が減って前の局面には戻れないので、取った手まででやめる。手番も鍵に入っているので、1 手おきに見ればよい
    pub fn rep_count(&self, k: Key) -> u32 {
        let h = &self.hist; let mut n = 0u32; let mut i = h.len();
        // 今の局面（h の最後）と同じ手番の局面だけ：最後、その 2 つ前、…
        while i > 0 {
            let r = &h[i - 1];
            if r.key == k { n += 1; }
            if r.cap >= 0 { return n; }
            if i >= 2 && h[i - 2].cap >= 0 { return n; }   // 1 つ前の手で取っていたら、それより前には戻れない
            if i < 2 { break; }
            i -= 2;
        }
        // 取る手が一度もなければ、始めの局面も数える（始めの局面は手番が銀なので、i が 0 で終わったときだけ同じ手番）
        if i == 0 && self.root_key == k { n += 1; }
        n
    }
    /// side のファラオに、相手の光が今当たっているか（相手がパスしても勝てる＝チェスの王手にあたる）
    pub fn king_threatened(&self, side: u8) -> bool {
        let k = self.inc.king[side as usize]; if k < 0 { return false; }
        self.trace(1 - side, None).hit == k
    }
    /// 直前の手で光に取られた駒（なければ None）
    pub fn last_capture(&self) -> Option<u8> { self.hist.last().and_then(|r| if r.cap >= 0 { Some(r.cap_cell) } else { None }) }

    /// ベンベン（2026-11-19 作者の命名）：q のピラミッドのやられ面のうち、隣が盤の外になっている面の数（0〜2。ピラミッドでなければ 0）。
    /// 2 なら隅に収まっていて、光は盤の外からは来ないので、どの光にも取られない（スカラベでずらされない限り）。
    #[inline] pub fn benben(&self, q: usize) -> u8 {
        let c = self.b[q]; if c == 0 || t_of(c) != 1 { return 0; }
        let (r, cc, o) = ((q / W) as i32, (q % W) as i32, o_of(c) as usize);
        let mut n = 0;
        for rel in 2..4 { let d = (rel + o) % 4; let (rr, c2) = (r + DR[d], cc + DC[d]); if rr < 0 || rr >= H as i32 || c2 < 0 || c2 >= W as i32 { n += 1; } }
        n
    }
    /// 各色の、やられ面を 1 つ以上壁に向けたピラミッドの数
    pub fn benben_count(&self) -> [i32; 2] {
        let mut n = [0i32; 2];
        for q in 0..N { if self.benben(q) > 0 { n[p_of(self.b[q]) as usize] += 1; } }
        n
    }
    /// Texel 法の 2 周目で合わせた重みの評価（2026-11-17、checks/tune/features3.js と同じ特徴。手番側から見て）
    /// 重みの並び：matP, matA, kOwnOwn, kOwnOpp, kOppOwn, kOppOpp, thrP, dist, turns, mirror, guard, expo
    pub fn evaluate3(&self, wt: &[i32; 12]) -> i32 {
        let me = self.turn as usize; let inc = &self.inc; let mut f = [0i32; 12];
        f[0] = inc.np[me] - inc.np[1 - me]; f[1] = inc.na[me] - inc.na[1 - me];
        for p in 0..2usize {
            let ps = if p == me { 1 } else { -1 };
            let k = inc.king[1 - p];
            let tr = self.trace(p as u8, if k >= 0 { Some((k / W as i32, k % W as i32)) } else { None });
            if tr.hit >= 0 {
                let hc = self.b[tr.hit as usize]; let hp = p_of(hc) as usize;
                if PIECES[t_of(hc) as usize].king {
                    if p == me { f[if hp == me { 2 } else { 3 }] += 1; } else { f[if hp == me { 4 } else { 5 }] += 1; }
                } else { f[6] += ps * if hp == p { -1 } else { 1 }; }
            }
            if k >= 0 {
                let best = if tr.best == 99 { 12 } else { tr.best };
                f[7] += ps * best; f[8] += ps * tr.turns.min(4); f[9] += ps * inc.mirrors[p];
                f[11] += -ps * tr.near;   // この光が相手（1-p）のファラオの近くを通る回数＝相手側の expo（相手から見て＋）
            }
            let mk = inc.king[p];
            if mk >= 0 {
                let (r, c) = (mk / W as i32, mk % W as i32); let mut n = 0;
                for dr in -1..=1 { for dc in -1..=1 {
                    if dr == 0 && dc == 0 { continue; }
                    let (rr, cc) = (r + dr, c + dc);
                    if rr < 0 || rr > 7 || cc < 0 || cc > 9 { continue; }
                    let x = self.b[(rr * W as i32 + cc) as usize]; if x != 0 && p_of(x) as usize == p { n += 1; }
                } }
                f[10] += ps * n;
            }
        }
        (0..12).map(|i| f[i] * wt[i]).sum()
    }
    /// 局面の点数（手番側から見て）。w があれば v2 の項も足す。
    /// JavaScript 版は光を両方 2 回ずつなぞり、盤を 2 回数えていたが、同じ値を 1 回ずつで出す
    pub fn evaluate(&self, w: Option<&Weights>) -> i32 {
        let me = self.turn as usize; let inc = &self.inc;
        let mut s = inc.mat[me] - inc.mat[1 - me];
        for p in 0..2u8 {
            let k = inc.king[1 - p as usize];
            let extra = w.is_some() && k >= 0;
            let tr = self.trace(p, if extra { Some((k / W as i32, k % W as i32)) } else { None });
            let my = if p as usize == me { 1 } else { -1 };
            if let (true, Some(w)) = (extra, w) {
                let best = if tr.best == 99 { 12 } else { tr.best };
                s += my * (-w.dist * best + w.turns * tr.turns.min(4) + w.mirror * inc.mirrors[p as usize]);
            }
            if tr.hit >= 0 {
                let hc = self.b[tr.hit as usize];
                let wt = if PIECES[t_of(hc) as usize].king { 400 } else { 40 };
                let sign = if p_of(hc) == p { -1 } else { 1 };
                s += my * sign * wt;
            }
        }
        s
    }
}

// ---- 探索（negamax + アルファベータ + 反復深化 + 置換表、JavaScript 版と同じ順番） ----
pub const WIN: f64 = 100000.0;
struct Ent { depth: i32, score: f64, flag: u8, mv: Option<Move>, gen: u32 }

/// 枝を見切る技（2026-11-17）。どれも既定は「入れない」で、入れないときは JS 版と同じ答えになる。
/// pvs：2 番目以降の手を狭い窓で軽く確かめる。null_r：パス（ファラオを回す）を null_r 手浅く読んで、十分よければ切り上げる（0 なら使わない）。
/// lmr：並べ方の 4 番目以降で、駒を取らない手を 1 手浅く読む（よかったら読み直す）。
/// 2026-11-17 午後に足した技（どれも既定は「入れない」）：
/// tt_bits：置換表を 2^tt_bits 件の決まった大きさの箱にする（0 なら今までどおり、いくらでも増える表）。
/// qs：静止探索。読みの末端で、相手の駒を光で取る手だけを、あと qs 手まで読む（0 なら使わない。2009 年の修士論文の Qn 制限つき）。
/// ext：脅威の延長。手番の側のファラオに相手の光が当たっている局面では、読みを 1 手深くする（根から 20 手目まで）。
/// lmr2：作り直した LMR。lmr の条件に加えて、相手のファラオに光を向ける手・キラームーブ・自分が狙われている局面の手は浅くしない。
#[derive(Clone, Copy, Default, Debug)]
pub struct Prune { pub pvs: bool, pub null_r: i32, pub lmr: bool, pub tt_bits: u32, pub qs: i32, pub ext: bool, pub lmr2: bool, pub ev3: bool, pub w3: Option<[i32; 12]>, pub dc: i32, pub rep: i32, pub pc: i32, pub pc_r: i32, pub qtt: bool, pub mate: i32, pub mate_l: i32, pub asp: i32, pub dp: i32, pub gk: i32, pub gh: bool, pub gm: bool, pub rv: Option<[i32; 2]>, pub tt2: bool, pub rfp: i32, pub rz: i32, pub fm: i32, pub cm: bool, pub po: i32, pub xc: i32, pub xs: i32, pub sb: i32, pub bd: i32, pub bb: bool, pub ds: i32, pub sq: i32, pub nn: bool, pub nn_pct: i32, pub nnq: bool, pub nnl: i32, pub nnx: bool, pub nn_sel: usize }
/// 浅いところの見切り（2026-11-19、チェスのエンジンで定番のもの）。どれも、窓が狭い局面（読みの本筋でない）・根でない・自分のファラオに光が当たっていないときだけ。
///   rfp<m>：reverse futility（static null move）。残り 3 手以下で、その場の点数 − m×残りの手数 が beta 以上なら、読まずにその場の点数を返す。
///   rz<m>：razoring。残り 2 手以下で、その場の点数 ＋ m×残りの手数 が alpha に届かなければ、静止探索だけで確かめ、やはり届かなければそれを返す。
///   fm<m>：futility（手ごと）。残り 1 手で、その場の点数 ＋ m が alpha に届かなければ、駒を取らない手（2 手目から）は読まない。
/// 要塞崩し（2026-11-19。作者が負けている側で 15 手ほとんど損せず粘れた局から）：
///   xs<N>：最後に駒が取られてから N 手以上たち、根のその場の点数が +200 以上なら「進んでいない」とみなし、
///     引き分けの罰（contempt ＋150）と、同じ局面に戻る手の罰（rep を 50 以上）を入れて読む。さらに、最後に読み切った深さで一番いい手から 30 点以内の手のうち、
///     同じ局面に戻らない手から、乱数で選ぶ（同じ手順を回り続けないため）。
///   bd<k>：リードしている側の駒得を、相手のベンベン（やられ面を壁に向けたピラミッド）1 枚につき k 点割り引く（2026-11-19 作者）。
///   nn：その場の評価に NN の手直しを足す（重みは HANSHABAN_NN。2026-11-21 作者）。
///   sq<M>：一番手から M 点以内で、相手の安全な手が一番少なくなる手に切り替える（読み直して確かめる。2026-11-20 作者）。
///   ds<H>：駒を取らない手が続くほど評価を 0 へ縮める（倍率 (H−n)/H、最小 1/4。2026-11-20 作者）。
///   bb：隅で無敵のベンベンを動かす・回す手を、LMR でさらに 1 手浅く読む（同上）。
///   sb<k>：駒の交換を勧める。駒の数の差の点数に、k/100 ×（盤から消えたピラミッドとアヌビスの割合、始めを 18 枚として）を掛けて足す。勝っている側は取り合うほど得になる。
/// xc<N>：クロスチェック（2026-11-19、航空の「別の目で確かめる」考え方から）。指す手を決めたら、指す前に、
///   その手のあと相手に詰み（詰めの探索の王手の連続、13 手まで、N 千ノードまで）がないかを確かめる。あれば、最後に読み切った深さでの点数の順に、次の手を確かめる（4 手まで）。
///   読みは持ち時間の 9 割、確かめは残りの 1 割を、手の数で分けて使う。どの手も詰まされるなら、もとの手を指す。
/// po<n>：光の道に触れる手を先に読む（2026-11-19）。手を並べるとき、動かす前か後のマスが、どちらかの光の道筋に乗っている手に点を足す
///   （n＝1：キラームーブより下・履歴より上、n＝2：履歴に足す小さな点、n＝3：自分の光の道筋だけ、n＝4：相手の光の道筋だけ（3・4 の点は 1 と同じ））。
/// cm：カウンタームーブ（2026-11-19）。「相手の手 X のあと、この手で切れた」を X ごとに 1 つ覚え、手を並べるときにキラームーブの次に読む。
/// tb<bits>：決まった大きさの置換表（tt<bits> と同じ箱）を、2 つずつの組にして使う（2026-11-19）。同じ局面があればそこに、なければ、前の think の記録か、浅い記録のほうを上書きする（tt は、いつも上書き）。
/// rv=a/b：ファラオからの逆読み（2026-11-19）。評価（ev3）に a×near_opp ＋ b×near_own を足す。
///   near_opp：自分の光が、相手のファラオの逆読みの空きマスを直角に横切る数（そこに鏡を置けば王手になりうる）。near_own は相手の光と自分のファラオで同じもの。
///   JS 版は checks/tune/features_rev.js（同じ数になることを checks/tune/rev_equiv.js で確かめる）。
/// gomi（2026-11-19）：1 手ごとに捨てていたものを、同じ側の次の手に持ち越す。
///   gk<n>：置換表を持ち越す（n 百万件を超えたら、その手の前に空にする。既定 4）。前の手の記録のうち、勝ち負けの点数（±(WIN−1000) より外）は根からの手数がずれるので、手の並べ方にだけ使い、点数は使わない。
///   gh：キラームーブ（2 手ぶんずらす）と履歴（半分に薄める）を持ち越す。
///   gm：詰めの探索の置換表のうち「詰まない」と分かった記録だけを持ち越す（「詰む」の記録は、同じ局面 3 回の引き分けが通り道で変わるので持ち越さない）。
///   持ち越しは手番の色ごとに分ける（SPRT では 1 つのプロセスが両方の側を指すため）。今の局面の手数が前より少なければ、新しい局とみなして捨てる。
/// asp<w>：アスピレーション窓（2026-11-18）。深さ 2 からは、前の深さの答え ± w の窓で読み、外れたら全部の窓で読み直す。
/// dp<m>：delta pruning。静止探索で、取る駒の価値（ピラミッド 100、アヌビス 140）に m を足しても alpha に届かない取る手は、読まない（ファラオを取る手は必ず読む）。
/// mate<N>（matel<L>）：手を選ぶ前に、詰めの探索（mate_search）を N 千ノードまで回す（2026-11-18）。L は読む手数の上限（既定 13）。
/// qtt：静止探索でも置換表を使う（2026-11-18）。静止探索の答えは「深さ q − 3」（q＝残りの静止探索の手数、0〜qs）として覚え、
/// ふつうの探索の答え（深さ 1 以上）は上書きしない。同じ局面にまた来たら、覚えた深さが今の q − 3 以上なら使う
/// pc<m>（pcr<r>）：ProbCut（Buro 1995 の形、2026-11-17）。狭い窓の局面で、深さ r+1 以上なら、
/// 同じ局面を r 手浅く読む。浅い読みでも beta+m に届けば beta を返して切り、alpha−m に届かなければ alpha を返して切る。r の既定は 3。m が 0（既定）なら何もしない。
/// dc<a>：式の contempt（2026-11-17）。引き分けの罰 = contempt + a/100 × max(0, 考えている側から見た点数)（点数は 1 つ前の反復の答え、最初は今の評価。上限 1000）。勝っているときほど引き分けを嫌う。
/// rep<b>：読みの中で、前に出た局面にもう一度入ったら（同じ局面 2 回目）、そこで引き分けとみなし、さらに b だけ罰する。
/// どちらも 0（既定）なら、今までと同じ手・点数・ノード数になる。
/// ev3 で使う重み（外から w3=a/b/… で渡せば、そちらを使う。SPSA で合わせるため、2026-11-17）（Texel 法の 2 周目、600 手まで指した結果のラベルで合わせたもの。fit_y.json）
pub const W3: [i32; 12] = [100, 100, 94, 400, -884, -200, -10, -34, 3, 46, 10, -32];

/// 決まった大きさの置換表の 1 件。gen（何回目の think の記録か）が今の think と違う記録は、空とみなす（毎回空にする手間を省く）
#[derive(Clone, Copy)]
struct Slot { key: Key, score: f64, depth: i16, flag: u8, gen: u16, mv: Option<Move> }
const EMPTY: Slot = Slot { key: 0, score: 0.0, depth: 0, flag: 0, gen: 0, mv: None };
/// gomi で持ち越すもの（手番の色ごと）
#[derive(Default)]
struct Keep { plies: usize, gen: u32, tt: FastMap<Key, Ent>, killers: Vec<[Option<usize>; 2]>, hist: Vec<f64>, mtt: FastMap<Key, MEnt> }
/// ルールの変種（2026-11-19）：true なら、ファラオをその場で回す手（パス）を指せない（ファラオは動くだけ）。
/// 作者の気づき：パスがあると、守る側は形を作ったらファラオを回し続けるだけで崩れない（ブヘン）。チェスのツークツワンクが起きない。
/// NN 版（2026-11-21）：その場の評価の手直しをする小さな NN。
/// 重みは環境変数 HANSHABAN_NN に書いたファイル（文字の数を空白区切りで：NNV1 入力数 128 32 K、W1（入力ごとに 128）、b1、W2（128 行 × 32）、b2、W3（32）、b3）。
/// 入力は checks/nn/train_nn2.py・laser_feats.js と同じ（手番の側から見た盤の 3,200 個と、光の道の 640 個）。
/// h：1 層目の数（128 まで、16 の倍数。2026-11-22 もじゃカットで変えられるように）。b1 は h より後ろが 0
pub struct NnNet { pub k: f32, pub h: usize, pub nf: usize, w1: Vec<f32>, b1: [f32; 128], w2: Vec<f32>, b2: [f32; 32], w3: [f32; 32], b3: f32 }
/// 重みは 2 つまで持てる：0＝HANSHABAN_NN、1＝HANSHABAN_NN2（技 nn2 で 1 を使う。2 つの NN を戦わせる SPRT 用、2026-11-22）
static NN_NET: [std::sync::OnceLock<Option<NnNet>>; 2] = [std::sync::OnceLock::new(), std::sync::OnceLock::new()];
const NN_CACHE_N: usize = 1 << 18;
thread_local! {
    static NN_CACHE: std::cell::RefCell<Vec<(Key, i32)>> = std::cell::RefCell::new(vec![(Key::MAX, 0); NN_CACHE_N]);
    static NN_BUF: std::cell::RefCell<Vec<u16>> = std::cell::RefCell::new(Vec::with_capacity(128));
    static NN_CHK: bool = std::env::var("NN_CHECK").is_ok();   // 確かめる用（2026-11-23）：手直しのたびに一から計算して比べる
    static NN_BAD: std::cell::Cell<u64> = std::cell::Cell::new(0);
    static NN_BAD2: std::cell::Cell<u64> = std::cell::Cell::new(0);
}
pub fn nn_net() -> Option<&'static NnNet> { nn_net_i(0) }
pub fn nn_net_i(wi: usize) -> Option<&'static NnNet> {
    NN_NET[wi].get_or_init(|| {
        let path = std::env::var(if wi == 0 { "HANSHABAN_NN" } else { "HANSHABAN_NN2" }).ok()?;
        let txt = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("NN の重みが読めない {}: {}", path, e));
        let mut it = txt.split_ascii_whitespace();
        assert_eq!(it.next(), Some("NNV1"), "NN の重みのファイルの形が違う");
        let nf: usize = it.next().unwrap().parse().unwrap(); let h1: usize = it.next().unwrap().parse().unwrap(); let h2: usize = it.next().unwrap().parse().unwrap();
        assert!([16, 32, 64, 128].contains(&h1) && h2 == 32, "1 層目は 16・32・64・128 のどれか、2 層目は 32 だけ");
        let mut f = || -> f32 { it.next().expect("NN の重みが足りない").parse().unwrap() };
        let k = f();
        let w1: Vec<f32> = (0..nf * h1).map(|_| f()).collect();
        let mut b1 = [0f32; 128]; for x in b1[..h1].iter_mut() { *x = f(); }
        let w2: Vec<f32> = (0..h1 * 32).map(|_| f()).collect();
        let mut b2 = [0f32; 32]; for x in b2.iter_mut() { *x = f(); }
        let mut w3 = [0f32; 32]; for x in w3.iter_mut() { *x = f(); }
        let b3 = f();
        Some(NnNet { k, h: h1, nf, w1, b1, w2, b2, w3, b3 })
    }).as_ref()
}
/// 整数にした 1 層目（2026-11-21 5at）：W1・b1 を NQ_S 倍して i16 に丸める。和の最悪でも 6.3 × 2048 ≈ 1.3 万で、i16 に入る
pub struct NnQ { h: usize, w1: Vec<i16>, b1: [i16; 128], w2t: Vec<i16>, w2p: Vec<i16> }
pub const NQ_S: f32 = 2048.0;
/// 2 層目の重みの倍率（|W2| は 0.36 まで → 1456 まで。内積は 2048 × 1456 × 128 ≈ 3.8 億で i32 に入る）
pub const NQ_S2: f32 = 4096.0;
static NN_Q: [std::sync::OnceLock<Option<NnQ>>; 2] = [std::sync::OnceLock::new(), std::sync::OnceLock::new()];
pub fn nn_q() -> Option<&'static NnQ> { nn_q_i(0) }
pub fn nn_q_i(wi: usize) -> Option<&'static NnQ> {
    NN_Q[wi].get_or_init(|| {
        let n = nn_net_i(wi)?;
        let h = n.h;
        // i16 に入るかを確かめる（1 層目は、重みの絶対値の上から 60 個の和＋|b1| で最悪の場合を見る）
        let q16 = |x: f32, s: f32| { let v = (x * s).round(); assert!(v.abs() < 32000.0, "NN の重みが i16 に入らない"); v as i16 };
        for i in 0..h { let mut c: Vec<f32> = (0..n.nf).map(|f| n.w1[f * h + i].abs()).collect(); c.sort_by(|a, b| b.partial_cmp(a).unwrap()); let worst: f32 = c[..60].iter().sum::<f32>() + n.b1[i].abs(); assert!(worst * NQ_S < 32000.0, "1 層目の和が i16 に入らないかもしれない"); }
        let w1 = n.w1.iter().map(|&x| q16(x, NQ_S)).collect();
        let mut b1 = [0i16; 128]; for i in 0..h { b1[i] = q16(n.b1[i], NQ_S); }
        let mut w2t = vec![0i16; 32 * 128]; for i in 0..h { for j in 0..32 { w2t[j * 128 + i] = q16(n.w2[i * 32 + j], NQ_S2); } }
        // AVX2 用の並べ方：入力の組 p（2p と 2p+1）ごとに、ymm 4 本ぶん（出力 8 個 × 4）。ymm k の中は、出力 8k+m について (w(2p, 8k+m), w(2p+1, 8k+m))
        let mut w2p = vec![0i16; 64 * 64];
        for p in 0..64 { for k in 0..4 { for m in 0..8 { let j = 8 * k + m;
            w2p[p * 64 + k * 16 + 2 * m] = w2t[j * 128 + 2 * p]; w2p[p * 64 + k * 16 + 2 * m + 1] = w2t[j * 128 + 2 * p + 1]; } } }
        Some(NnQ { h, w1, b1, w2t, w2p })
    }).as_ref()
}
/// ゲームの JS 版に渡す形（2026-11-23）：整数にした W1・b1・W2 と、小数の b2・W3・b3・K をビットのまま書き出す（JS 版と答えをぴったり合わせるため）
pub fn nn_dump_q(wi: usize) -> Option<String> {
    let n = nn_net_i(wi)?; let q = nn_q_i(wi)?; let h = q.h;
    let ints = |v: &[i16]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",");
    let bits = |v: &[f32]| v.iter().map(|x| x.to_bits().to_string()).collect::<Vec<_>>().join(",");
    let mut w2 = Vec::with_capacity(32 * h); for j in 0..32 { w2.extend_from_slice(&q.w2t[j * 128..j * 128 + h]); }
    Some(format!("{{\"h\":{},\"nf\":{},\"k\":{},\"w1\":[{}],\"b1\":[{}],\"w2\":[{}],\"b2\":[{}],\"w3\":[{}],\"b3\":{}}}",
        h, n.nf, n.k.to_bits(), ints(&q.w1), ints(&q.b1[..h]), ints(&w2), bits(&n.b2), bits(&n.w3), n.b3.to_bits()))
}
/// 2 層目の内積（i32、まだ倍率で割っていない）。AVX2 があれば、入力を 2 つずつ組にして 32 個の出力をまとめて足す（NNUE と同じやり方）
#[cfg(all(target_arch = "x86_64", target_feature = "avx2"))]
#[inline] fn nn_l2(nq: &NnQ, a: &[i16; 128]) -> [i32; 32] {
    use std::arch::x86_64::*;
    unsafe {
        let mut acc = [_mm256_setzero_si256(); 4];
        let w = nq.w2p.as_ptr();
        for p in 0..nq.h / 2 {
            let pair = (a[2 * p] as u16 as u32 | ((a[2 * p + 1] as u16 as u32) << 16)) as i32;
            if pair == 0 { continue; }
            let x = _mm256_set1_epi32(pair);
            for k in 0..4 { let wv = _mm256_loadu_si256(w.add(p * 64 + k * 16) as *const __m256i); acc[k] = _mm256_add_epi32(acc[k], _mm256_madd_epi16(x, wv)); }
        }
        let mut out = [0i32; 32];
        for k in 0..4 { _mm256_storeu_si256(out.as_mut_ptr().add(k * 8) as *mut __m256i, acc[k]); }
        out
    }
}
#[cfg(not(all(target_arch = "x86_64", target_feature = "avx2")))]
#[inline] fn nn_l2(nq: &NnQ, a: &[i16; 128]) -> [i32; 32] {
    let mut out = [0i32; 32];
    for j in 0..32 { let row = &nq.w2t[j * 128..j * 128 + 128]; let mut acc = 0i32; for i in 0..128 { acc += a[i] as i32 * row[i] as i32; } out[j] = acc; }
    out
}
/// 1 層目の行を足す・引く（長さをそろえた切れ端で渡すと、まとめて計算される）
/// 長さ（16・32・64・128）ごとに、長さが決まった形で計算させる（長さが実行時に決まる形だと 1 割ほど遅かった）
#[inline(always)] fn add_n<const H: usize>(a: &mut [i16], row: &[i16]) { let a: &mut [i16; H] = (&mut a[..H]).try_into().unwrap(); let row: &[i16; H] = row[..H].try_into().unwrap(); for j in 0..H { a[j] = a[j].wrapping_add(row[j]); } }
#[inline(always)] fn sub_n<const H: usize>(a: &mut [i16], row: &[i16]) { let a: &mut [i16; H] = (&mut a[..H]).try_into().unwrap(); let row: &[i16; H] = row[..H].try_into().unwrap(); for j in 0..H { a[j] = a[j].wrapping_sub(row[j]); } }
#[inline(always)] fn add_row(a: &mut [i16], row: &[i16]) { match row.len() { 128 => add_n::<128>(a, row), 64 => add_n::<64>(a, row), 32 => add_n::<32>(a, row), _ => add_n::<16>(a, row) } }
#[inline(always)] fn sub_row(a: &mut [i16], row: &[i16]) { match row.len() { 128 => sub_n::<128>(a, row), 64 => sub_n::<64>(a, row), 32 => sub_n::<32>(a, row), _ => sub_n::<16>(a, row) } }
/// 盤の入力の番号（手番の側が me のときの見え方）。nn_feats と同じ
#[inline] fn nn_bf(c: u8, q: usize, me: u8) -> usize {
    let flip = me == RED; let (t, p, o) = (t_of(c) as usize, p_of(c), o_of(c) as usize);
    let pr = if p == me { 0 } else { 1 }; let o2 = if flip { (o + 2) % 4 } else { o }; let cq = if flip { 79 - q } else { q };
    cq * 40 + (t - 1) * 8 + pr * 4 + o2
}
pub static NOPASS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
thread_local! {
    static KEEP: std::cell::RefCell<[Option<Keep>; 2]> = std::cell::RefCell::new([None, None]);
    static FIXED_TT: std::cell::RefCell<Vec<Slot>> = std::cell::RefCell::new(Vec::new());
    static TT_GEN: std::cell::Cell<u16> = std::cell::Cell::new(0);
}
pub struct Opts { pub max_depth: i32, pub time_ms: u64, pub noise: f64, pub blunder: f64, pub w: Option<Weights>, pub contempt: f64, pub order: bool, pub prune: Prune }
impl Default for Opts { fn default() -> Opts { Opts { max_depth: 6, time_ms: 1000, noise: 0.0, blunder: 0.0, w: None, contempt: 0.0, order: false, prune: Prune::default() } } }

/// JavaScript 版のでたらめ（xorshift、0〜1）と同じ列
pub struct Rng(u32);
impl Rng {
    pub fn new(seed: u32) -> Rng { Rng(if seed == 0 { 1 } else { seed }) }
    pub fn next(&mut self) -> f64 { let mut s = self.0; s ^= s << 13; s ^= s >> 17; s ^= s << 5; self.0 = s; s as f64 / 4294967296.0 }
}

struct Searcher<'a> {
    g: &'a mut Game, tt: FastMap<Key, Ent>, nodes: u64, noise: f64, seed: u32, w: Option<Weights>, contempt: f64, order: bool,
    killers: Vec<[Option<usize>; 2]>, hist: Vec<f64>, bufs: Vec<Vec<Move>>, keys: Vec<Vec<f64>>, deadline: Instant, stopped: bool, root_turn: u8, prune: Prune,
    ftt: Vec<Slot>, gen: u16, tgen: u32,
    lastm: Vec<usize>, cmt: Vec<u32>,
}

impl<'a> Searcher<'a> {
    #[inline] fn eval_now(&self) -> f64 {
        if self.prune.ev3 {
            let mut e = self.eval_base();
            if self.prune.nn { e += self.nn_corr(); }
            e as f64
        } else { self.g.evaluate(self.w.as_ref()) as f64 }
    }
    /// NN の手直し（割合をかけたあと。nnl<M> なら ±M で切る）
    #[inline] fn nn_corr(&self) -> i32 {
        // NN の手直し：K × NN の出力を、その場の評価に足す（train_nn2.py の BASE=static と同じ形）
        let wi = self.prune.nn_sel;
        let net = nn_net_i(wi).expect("nn を入れるときは HANSHABAN_NN（nn2 なら HANSHABAN_NN2）に重みのファイルを書く");
        // 同じ局面の手直しは覚えておく（局面の鍵で引く 2^18 個の表。手直しは盤と手番だけで決まるので、手順によらない）
        // 整数版（nnq）の答えは小数版と少しちがうので、鍵の 100 ビット目を変えて分けておく
        let q = self.prune.nnq && self.g.nn_on();
        let key = self.g.key() ^ if q { 1u128 << 100 } else { 0 } ^ ((wi as u128) << 101)
            ^ if net.nf > 3840 { let (nb, pb) = self.g.nn_ctx(); ((nb as u128) << 104) | ((pb as u128) << 108) } else { 0 };   // まわりの入力があれば、その段も鍵に入れる
        let corr = if self.prune.nnx {
            NN_BUF.with(|b| (net.k * if q { self.g.nn_logit_q(net, &mut b.borrow_mut()) } else { self.g.nn_logit(net, &mut b.borrow_mut()) }).round() as i32)
        } else {
        let c = NN_CACHE.with(|t| { let t = t.borrow(); let x = t[(key as usize) & (NN_CACHE_N - 1)]; if x.0 == key { Some(x.1) } else { None } });
        match c { Some(v) => v, None => {
            let v = NN_BUF.with(|b| (net.k * if q { self.g.nn_logit_q(net, &mut b.borrow_mut()) } else { self.g.nn_logit(net, &mut b.borrow_mut()) }).round() as i32);
            NN_CACHE.with(|t| t.borrow_mut()[(key as usize) & (NN_CACHE_N - 1)] = (key, v)); v } } };
        if NN_CHK.with(|c| *c) {
            let full = NN_BUF.with(|b| (net.k * self.g.nn_logit_q_full(net, wi, &mut b.borrow_mut())).round() as i32);
            let inc = if q { NN_BUF.with(|b| (net.k * self.g.nn_logit_q(net, &mut b.borrow_mut())).round() as i32) } else { full }; if full != corr && inc == full { NN_BAD2.with(|c| { let n = c.get() + 1; c.set(n); if n <= 3 || n % 1000 == 0 { eprintln!("表から引いた手直しが合わない（{} 回目）：表 {} 一から {} 鍵 {:x}", n, corr, full, key); } }); }
            if full != inc { NN_BAD.with(|c| { let n = c.get() + 1; c.set(n); if n <= 3 { eprintln!("NN の差分更新が合わない：差分 {} 一から {} q={} 鍵 {:x}\n  {}", inc, full, q, key, self.g.nn_debug()); } }); }
        }
        let c = if self.prune.nn_pct > 0 && self.prune.nn_pct != 100 { corr * self.prune.nn_pct / 100 } else { corr };
        if self.prune.nnl > 0 { c.clamp(-self.prune.nnl, self.prune.nnl) } else { c }
    }
    /// その場の評価の、NN の手直しより前の分（ev3 のときだけ使う）
    #[inline] fn eval_base(&self) -> i32 {
        {
            let w3 = self.prune.w3.as_ref().unwrap_or(&W3);
            let mut e = if let Some(rw) = self.prune.rv { self.g.evaluate3_rv(w3, &rw) } else { self.g.evaluate3(w3) };
            if self.prune.sb > 0 {
                let inc = &self.g.inc; let me = self.g.turn as usize;
                let m = (inc.np[me] - inc.np[1 - me]) * w3[0] + (inc.na[me] - inc.na[1 - me]) * w3[1];
                let gone = (18 - (inc.np[0] + inc.np[1] + inc.na[0] + inc.na[1])).max(0);
                e += m * self.prune.sb * gone / (100 * 18);
            }
            if self.prune.bd > 0 {
                // bd<k>：リードしている側の駒得を、相手のベンベン 1 枚につき k 点（駒得の分まで）割り引く
                let inc = &self.g.inc; let me = self.g.turn as usize;
                let m = (inc.np[me] - inc.np[1 - me]) * w3[0] + (inc.na[me] - inc.na[1 - me]) * w3[1];
                if m != 0 {
                    let bc = self.g.benben_count();
                    if m > 0 { e -= m.min(self.prune.bd * bc[1 - me]); } else { e += (-m).min(self.prune.bd * bc[me]); }
                }
            }
            if self.prune.ds > 0 {
                // ds<H>（2026-11-20）：駒を取らない手が続くほど、点数を 0（引き分け）へ縮める。
                // 倍率＝(H − n) / H、n＝最後に駒が取られてからの手数（H×3/4 で止める＝最小 1/4 倍）。チェスのエンジンの 50 手ルールに合わせた縮め方と同じ考え
                let h = self.prune.ds; let cap = h * 3 / 4;
                let mut n = 0i32; for r in self.g.hist.iter().rev() { if r.cap >= 0 || n >= cap { break; } n += 1; }
                e = e * (h - n) / h;
            }
            e
        }
    }
    /// rep：今の局面が前に出ていたら（2 回目以上）、引き分けとみなした点数（contempt に b を足して罰する）
    #[inline] fn rep_draw(&self) -> Option<f64> {
        if self.prune.rep == 0 { return None; }
        let g = &*self.g;
        if g.rep_count(g.key()) < 2 { return None; }
        let c = self.contempt + self.prune.rep as f64;
        Some(if g.turn == self.root_turn { -c } else { c })
    }
    fn noise_at(&self) -> f64 {
        if self.noise == 0.0 { return 0.0; }
        let mut x = (self.g.h1 ^ self.seed).wrapping_mul(0x9E3779B1) ^ self.g.h2;
        x = (x ^ (x >> 15)).wrapping_mul(0x85EBCA6B); x ^= x >> 13;
        (x as f64 / 4294967296.0 - 0.5) * 2.0 * self.noise
    }
    #[inline] fn slot(&self, k: Key) -> usize { ((((k as u64) ^ ((k >> 64) as u64)).wrapping_mul(0x9E3779B97F4A7C15)) >> (64 - self.prune.tt_bits)) as usize }
    fn tt_get(&self, k: Key) -> Option<(i32, f64, u8, Option<Move>)> {
        if self.prune.tt_bits == 0 { return self.tt.get(&k).map(|e| if e.gen != self.tgen && e.score.abs() > WIN - 1000.0 { (-1000, 0.0, e.flag, e.mv) } else { (e.depth, e.score, e.flag, e.mv) }); }
        let i = self.slot(k);
        if self.prune.tt2 { let j = i ^ 1; let e = &self.ftt[j]; if e.gen == self.gen && e.key == k { return Some((e.depth as i32, e.score, e.flag, e.mv)); } }
        let e = &self.ftt[i];
        if e.gen == self.gen && e.key == k { Some((e.depth as i32, e.score, e.flag, e.mv)) } else { None }
    }
    fn tt_put(&mut self, k: Key, depth: i32, score: f64, flag: u8, mv: Option<Move>) {
        if self.prune.tt_bits == 0 { self.tt.insert(k, Ent { depth, score, flag, mv, gen: self.tgen }); return; }
        let mut i = self.slot(k);
        if self.prune.tt2 {
            let j = i ^ 1; let (a, b) = (&self.ftt[i], &self.ftt[j]);
            let live = |e: &Slot| e.gen == self.gen;
            i = if live(a) && a.key == k { i } else if live(b) && b.key == k { j }
                else if !live(a) { i } else if !live(b) { j } else if b.depth < a.depth { j } else { i };
        }
        self.ftt[i] = Slot { key: k, score, depth: depth as i16, flag, gen: self.gen, mv };   // tt はいつも上書き、tb は組の中で選ぶ
    }
    /// 静止探索：読みの末端から、相手の駒を光で取る手だけを q 手まで読む。何もしない（その場の点数）より悪ければ、取らない
    fn qsearch(&mut self, mut alpha: f64, beta: f64, ply: usize, q: i32) -> f64 {
        self.nodes += 1;
        if self.nodes & 1023 == 0 && Instant::now() > self.deadline { self.stopped = true; return 0.0; }
        let g = &*self.g;
        if g.winner == 2 { return if g.turn == self.root_turn { -self.contempt } else { self.contempt }; }
        if g.winner >= 0 { let v = WIN - ply as f64; return if g.winner as u8 == g.turn { v } else { -v }; }
        if let Some(v) = self.rep_draw() { return v; }
        let qtt = self.prune.qtt; let qd = q - 3; let a0 = alpha;
        let k = if qtt { g.key() } else { 0 };
        if qtt {
            if let Some((ed, es, ef, _)) = self.tt_get(k) {
                if ed >= qd {
                    if ef == 0 { return es; }
                    if ef == 1 && es >= beta { return es; }
                    if ef == 2 && es <= alpha { return es; }
                }
            }
        }
        // nnl<M>（遅延評価、2026-11-21 5at）：手直しは ±M に収まるので、手直しの前の点数が窓から M より遠ければ NN を呼ばない。
        // 上に外れたら下の端（e−M、それでも beta 以上）、下に外れたら上の端（e+M、alpha 以下）を立ち点にする（どちらも本当の点の正しい境目）
        let stand = if self.prune.nnl > 0 && self.prune.nn && self.prune.ev3 && q > 0 {
            let e = self.eval_base() as f64 + self.noise_at(); let m = self.prune.nnl as f64;
            if e - m >= beta { e - m } else if e + m <= alpha { e + m } else { e + self.nn_corr() as f64 }
        } else { self.eval_now() + self.noise_at() };
        if q <= 0 || stand >= beta {
            if qtt { self.qtt_put(k, qd, stand, if q <= 0 { 0 } else { 1 }); }
            return stand;
        }
        if stand > alpha { alpha = stand; }
        let mut best = stand;
        if self.bufs.len() <= ply { self.bufs.resize_with(ply + 1, || Vec::with_capacity(64)); self.keys.resize_with(ply + 1, || Vec::with_capacity(64)); }
        let mut ms = std::mem::take(&mut self.bufs[ply]);
        let mover = g.turn;
        // 今の光が相手の駒に当たっていないなら、光の道筋に触れない手は取る手にならないので、はじめから作らない（答えは同じ）
        let (mask, shit) = g.laser_mask(mover);
        let static_takes = shit >= 0 && p_of(g.b[shit as usize]) != mover;
        if static_takes { g.moves_into(&mut ms); } else { g.moves_into_touching(&mut ms, mask); }
        for i in 0..ms.len() {
            self.g.make(ms[i]);
            let takes = match self.g.last_capture() { Some(c) => p_of(c) != mover, None => false };
            if !takes { self.g.unmake(); continue; }
            if self.prune.dp > 0 && self.g.winner < 0 {
                let c = self.g.last_capture().unwrap();
                if stand + PIECES[t_of(c) as usize].value as f64 + self.prune.dp as f64 <= alpha { self.g.unmake(); continue; }
            }
            let sc = -self.qsearch(-beta, -alpha, ply + 1, q - 1);
            self.g.unmake();
            if self.stopped { self.bufs[ply] = ms; return 0.0; }
            if sc > best { best = sc; }
            if sc > alpha { alpha = sc; }
            if alpha >= beta { break; }
        }
        self.bufs[ply] = ms;
        if qtt { let f = if best <= a0 { 2 } else if best >= beta { 1 } else { 0 }; self.qtt_put(k, qd, best, f); }
        best
    }
    /// 静止探索の答えを置換表に書く。もっと深い答え（ふつうの探索の答えなど）があれば上書きしない
    fn qtt_put(&mut self, k: Key, qd: i32, score: f64, flag: u8) {
        if let Some((ed, _, _, _)) = self.tt_get(k) { if ed > qd { return; } }
        self.tt_put(k, qd, score, flag, None);
    }
    fn search(&mut self, depth: i32, mut alpha: f64, beta: f64, ply: usize, allow_null: bool) -> f64 {
        self.nodes += 1;
        if self.nodes & 1023 == 0 && Instant::now() > self.deadline { self.stopped = true; return 0.0; }
        let g = &*self.g;
        if g.winner == 2 { return if g.turn == self.root_turn { -self.contempt } else { self.contempt }; }
        if g.winner >= 0 { let v = WIN - ply as f64; return if g.winner as u8 == g.turn { v } else { -v }; }
        if let Some(v) = self.rep_draw() { return v; }
        let pr = self.prune;
        let in_check = (pr.ext || pr.lmr2) && g.king_threatened(g.turn);
        let depth = if pr.ext && in_check && ply < 20 { depth + 1 } else { depth };   // 脅威の延長
        if depth <= 0 {
            if pr.qs > 0 { return self.qsearch(alpha, beta, ply, pr.qs); }
            return self.eval_now() + self.noise_at();
        }
        let g = &*self.g;
        let k = g.key(); let mut tt_move = None;
        if let Some((ed, es, ef, em)) = self.tt_get(k) {
            tt_move = em;
            if ed >= depth {
                if ef == 0 { return es; }
                if ef == 1 && es >= beta { return es; }
                if ef == 2 && es <= alpha { return es; }
            }
        }
        // 浅いところの見切り（rfp・rz・fm）：その場の点数を 1 回だけ出して使う
        let mut stat = f64::NAN;
        if (pr.rfp > 0 || pr.rz > 0 || pr.fm > 0) && ply > 0 && depth <= 3 && beta - alpha <= 1.0 + 1e-9 && beta.abs() < WIN - 1000.0 && alpha.abs() < WIN - 1000.0
            && !self.g.king_threatened(self.g.turn) {
            stat = self.eval_now();
            if pr.rfp > 0 && stat - pr.rfp as f64 * depth as f64 >= beta { return stat; }
            if pr.rz > 0 && depth <= 2 && pr.qs > 0 && stat + pr.rz as f64 * depth as f64 <= alpha {
                let v = self.qsearch(alpha, alpha + 1.0, ply, pr.qs);
                if self.stopped { return 0.0; }
                if v <= alpha { return v; }
            }
        }
        // ProbCut：浅い読みで、深い読みの結果を確率的に見積もって切る
        let pcr = if pr.pc_r > 0 { pr.pc_r } else { 3 };
        if pr.pc > 0 && ply > 0 && depth > pcr && beta - alpha <= 1.0 + 1e-9 && beta.abs() < WIN - 1000.0 && alpha.abs() < WIN - 1000.0 {
            let m = pr.pc as f64;
            let hi = beta + m;
            let v = self.search(depth - pcr, hi - 1.0, hi, ply, true);
            if self.stopped { return 0.0; }
            if v >= hi { return beta; }
            let lo = alpha - m;
            let v = self.search(depth - pcr, lo, lo + 1.0, ply, true);
            if self.stopped { return 0.0; }
            if v <= lo { return alpha; }
        }
        let g = &*self.g;
        if self.bufs.len() <= ply { self.bufs.resize_with(ply + 1, || Vec::with_capacity(64)); self.keys.resize_with(ply + 1, || Vec::with_capacity(64)); }
        let mut ms = std::mem::take(&mut self.bufs[ply]);
        g.moves_into(&mut ms);
        if ms.is_empty() { self.bufs[ply] = ms; return 0.0; }
        // null-move：パス（ファラオを回す手、ほかの手と同じく光も撃つ）を null_r 手浅く、狭い窓で読む。
        // それでも beta に届くなら、この局面は深く読まずに切り上げる。読みの本筋（窓が広い局面）・根に近いところ・2 回続けてはしない
        if pr.null_r > 0 && allow_null && ply > 0 && depth > pr.null_r && beta - alpha <= 1.0 + 1e-9 && beta.abs() < WIN - 1000.0 {
            let pass = ms.iter().copied().find(|m| m.to == -1 && m.rot == 0);
            if let Some(pm) = pass {
                if self.eval_now() >= beta {
                    self.g.make(pm);
                    if pr.cm && ply + 1 < self.lastm.len() { self.lastm[ply + 1] = pm.id(); }
                    let sc = -self.search(depth - 1 - pr.null_r, -beta, -beta + 1.0, ply + 1, false);
                    self.g.unmake();
                    if self.stopped { self.bufs[ply] = ms; return 0.0; }
                    if sc >= beta { self.bufs[ply] = ms; return beta; }
                }
            }
        }
        if self.order { self.order_moves(&mut ms, tt_move, ply); }
        else if let Some(t) = tt_move { to_front(&mut ms, &t); }
        let (mut best, mut best_m, a0) = (f64::NEG_INFINITY, None, alpha);
        let kl = if self.killers.len() > ply { self.killers[ply] } else { [None, None] };
        for i in 0..ms.len() {
            let m = ms[i];
            let walled = pr.bb && i >= 1 && depth >= 3 && !m.swap && self.g.benben(m.from as usize) == 2;
            let hit = self.g.make(m);
            if pr.cm && ply + 1 < self.lastm.len() { self.lastm[ply + 1] = m.id(); }
            if pr.fm > 0 && depth == 1 && i > 0 && hit < 0 && !stat.is_nan() && stat + pr.fm as f64 <= alpha && self.g.winner < 0 {
                self.g.unmake(); if stat + (pr.fm as f64) > best { best = stat + pr.fm as f64; } continue;
            }
            let red = if pr.lmr && i >= 3 && depth >= 3 && hit < 0 { 1 }
                else if pr.lmr2 && i >= 3 && depth >= 3 && hit < 0 && !in_check
                    && kl[0] != Some(m.id()) && kl[1] != Some(m.id())
                    && !self.g.king_threatened(self.g.turn) { 1 }   // 相手のファラオに光を向ける手は浅くしない
                else { 0 };
            // bb：隅で無敵のベンベンを動かす・回す手（駒を取らないもの）は、さらに 1 手浅く読む
            let red = if walled && hit < 0 && !(pr.lmr2 && in_check) { red + 1 } else { red };
            let mut sc;
            if i == 0 || (!pr.pvs && red == 0) {
                sc = -self.search(depth - 1, -beta, -alpha, ply + 1, true);
            } else if pr.pvs {
                // 狭い窓（alpha と alpha+1 の間）で、LMR ならさらに 1 手浅く。alpha を超えたら読み直す
                sc = -self.search(depth - 1 - red, -alpha - 1.0, -alpha, ply + 1, true);
                if !self.stopped && sc > alpha && red > 0 { sc = -self.search(depth - 1, -alpha - 1.0, -alpha, ply + 1, true); }
                if !self.stopped && sc > alpha && sc < beta { sc = -self.search(depth - 1, -beta, -alpha, ply + 1, true); }
            } else {
                // LMR だけ（PVS なし）：広い窓のまま 1 手浅く読み、alpha を超えたら普通の深さで読み直す
                sc = -self.search(depth - 1 - red, -beta, -alpha, ply + 1, true);
                if !self.stopped && sc > alpha { sc = -self.search(depth - 1, -beta, -alpha, ply + 1, true); }
            }
            self.g.unmake();
            if self.stopped { self.bufs[ply] = ms; return 0.0; }
            if sc > best { best = sc; best_m = Some(m); }
            if sc > alpha { alpha = sc; }
            if alpha >= beta { if self.order { self.note_cutoff(m, depth, ply); } break; }
        }
        self.bufs[ply] = ms;
        let flag = if best <= a0 { 2 } else if best >= beta { 1 } else { 0 };
        self.tt_put(k, depth, best, flag, best_m);
        best
    }
    /// 置換表の手 → キラームーブ → 履歴の点数の高い順。同点は元の順（安定な挿入ソート、入れ物は使い回す）
    fn order_moves(&mut self, ms: &mut Vec<Move>, tt_move: Option<Move>, ply: usize) {
        let kl = if ply < self.killers.len() { self.killers[ply] } else { [None, None] };
        let mut keys = std::mem::take(&mut self.keys[ply]);
        keys.clear();
        let me = self.g.turn; let pmask = match self.prune.po { 1 | 2 => self.g.laser_mask(0).0 | self.g.laser_mask(1).0, 3 => self.g.laser_mask(me).0, 4 => self.g.laser_mask(1 - me).0, _ => 0 };
        let pbonus = if self.prune.po == 2 { 50.0 } else { 3e8 };
        for m in ms.iter() {
            let id = m.id(); let mut key = self.hist[id];
            if pmask != 0 { let t = if m.to >= 0 { (1u128 << m.from) | (1u128 << m.to as u8) } else { 1u128 << m.from }; if pmask & t != 0 { key += pbonus; } }
            if kl[0] == Some(id) { key += 2e9; } else if kl[1] == Some(id) { key += 1e9; }
            if self.prune.cm && kl[0] != Some(id) && kl[1] != Some(id) && ply < self.lastm.len() && self.lastm[ply] != usize::MAX && self.cmt[self.lastm[ply]] == id as u32 + 1 { key += CM_BONUS; }
            if let Some(t) = tt_move { if m.same(&t) { key += 4e9; } }
            keys.push(key);
        }
        for i in 1..ms.len() {
            let (k, m) = (keys[i], ms[i]); let mut j = i;
            while j > 0 && keys[j - 1] < k { keys[j] = keys[j - 1]; ms[j] = ms[j - 1]; j -= 1; }
            keys[j] = k; ms[j] = m;
        }
        self.keys[ply] = keys;
    }
    fn note_cutoff(&mut self, m: Move, depth: i32, ply: usize) {
        let id = m.id();
        if self.killers.len() <= ply { self.killers.resize(ply + 1, [None, None]); }
        let kl = &mut self.killers[ply];
        if kl[0] != Some(id) { kl[1] = kl[0]; kl[0] = Some(id); }
        self.hist[id] += (depth * depth) as f64;
        if self.prune.cm && ply < self.lastm.len() && self.lastm[ply] != usize::MAX { let pm = self.lastm[ply]; self.cmt[pm] = id as u32 + 1; }
    }
}

/// t と同じ手を先頭に出し、ほかの手の順番は変えない（JavaScript 版の安定な並べ替えと同じ）
fn to_front(ms: &mut [Move], t: &Move) { if let Some(i) = ms.iter().position(|m| m.same(t)) { ms[..=i].rotate_right(1); } }

pub struct Think { pub mv: Move, pub score: f64, pub depth: i32, pub nodes: u64, pub blunder: bool }


// ---- 詰めの探索（2026-11-18） ----
// 証明数探索の深さ優先版（df-pn、Nagai 2002）に、脅威空間探索（Allis 1994）の手の絞り方を合わせた、詰将棋と同じ形の探索。
//   攻める側（はじめの手番の側）：その場で勝つ手（指したあとの自分の光が相手のファラオを撃つ）と、
//     「王手」になる手だけを読む。反射盤では、指した直後に自分の光が撃たれるので、指したあとの光の道筋がファラオに届いていることはふつうない（届いていれば、もう勝っている。光が駒を取って道が開いたときだけは起こる）。
//     そこで王手を「受ける側がパス（ファラオを回すだけの手）をしたら、攻める側にその場で勝つ手がある」形と決める。
//     指したあと自分が負ける手・引き分けになる手は読まない。
//   受ける側：全部の手を読む。1 つでも、受ける側が勝つ手・引き分けになる手があれば、攻める側の負け（詰まない）。
//     受けたあとも、攻める側にその場で勝つ手が残っていれば、そこで攻める側の勝ち。
// 証明数 pn＝攻める側の勝ちを示すのに、あといくつの末端を調べる必要があるか、反証数 dn＝負けを示すのに要る数。0 なら決まり。
// 手数の上限 rem（残りの手数）で区切り、置換表は（局面, rem）ごとに持つ（同じ局面でも残りの手数が違えば別の答え）。
// 手数の上限を 1, 3, 5, … と増やし、最初に詰みが見つかった手数で返すので、見つかる詰みはその上限の中でいちばん短いもの
// （毎手探し直すと、詰みまでの手数が必ず 2 手ずつ減っていくので、勝ちきれる）。
// 注意：置換表は手順の違い（同じ局面 3 回の引き分けの数）を見ないので、ごくまれに引き分けで逃げられる手順を見落とすことがある（GHI 問題）。
const PINF: u32 = 1 << 30;
/// 読み切りの置換表の上限（件数）。環境変数 WIN_TT で変えられる（main.rs）
pub static TT_CAP: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(40_000_000);
#[derive(Clone, Copy)] struct MEnt { pn: u32, dn: u32 }
pub struct MateResult { pub mv: Move, pub plies: i32, pub nodes: u64 }
struct Mate<'a> { g: &'a mut Game, att: u8, tt: FastMap<Key, MEnt>, nodes: u64, budget: u64, deadline: Instant, stop: bool, all: bool, h2: FastMap<Key, ()> }
#[inline] fn mkey(k: Key, rem: i32) -> Key { k ^ ((rem as u128 & 0xff) << 72) }
#[inline] fn sat(a: u32, b: u32) -> u32 { let c = a as u64 + b as u64; if c >= PINF as u64 { PINF } else { c as u32 } }
impl<'a> Mate<'a> {
    /// 指す。all（読み切り）のときは、同じ局面 3 回の引き分けを「根より前の対局で 2 回以上出た局面に来たとき」だけにする。
    /// こうすると答えが手順によらなくなる（置換表が正しい）。読みの中で同じ局面に戻る手順は、勝つ側にとっては遠回りで、
    /// 戻らない短い手順が必ずあるので、「N 手以内に必ず勝てるか」の答えは本当のルールと同じになる。
    #[inline] fn mk(&mut self, m: Move) {
        self.g.make(m);
        if self.all && self.g.winner == 2 && !self.h2.contains_key(&self.g.key()) { self.g.winner = -1; }
        else if self.all && self.g.winner < 0 && self.h2.contains_key(&self.g.key()) { self.g.winner = 2; }
    }
    /// 攻める側の手番で、その場で勝つ手があるか（光の道筋に触れる手だけを試せばよい。道筋がもうファラオに届いていれば、パスで勝てる）
    fn has_win(&mut self) -> bool {
        let att = self.att;
        let (mask, hit) = self.g.laser_mask(att);
        if hit >= 0 { let c = self.g.b[hit as usize]; if PIECES[t_of(c) as usize].king && p_of(c) != att { return true; } }
        let mut v = Vec::with_capacity(16);
        self.g.moves_into_touching(&mut v, mask);
        for &m in &v {
            self.nodes += 1;
            self.g.make(m);
            let w = self.g.winner;
            self.g.unmake();
            if w == att as i8 { return true; }
        }
        false
    }
    /// 受ける側の手番で、王手がかかっているか（受ける側がパスしたら、攻める側にその場で勝つ手がある）
    fn threat(&mut self) -> bool {
        let def = 1 - self.att;
        let k = self.g.inc.king[def as usize];
        if k < 0 { return false; }
        let pm = Move { from: k as u8, to: -1, rot: 0, swap: false };
        self.nodes += 1;
        self.g.make(pm);
        let r = if self.g.winner >= 0 { false } else { self.has_win() };
        self.g.unmake();
        r
    }
    fn get(&self, k: Key, rem: i32) -> (u32, u32) { match self.tt.get(&mkey(k, rem)) { Some(e) => (e.pn, e.dn), None => (1, 1) } }
    fn put(&mut self, k: Key, rem: i32, pn: u32, dn: u32) {
        // 読み切り（all）では表が大きくなりすぎるので、上限を超えたら、答えの決まった（pn か dn が 0 の）ものだけ残す。ほかは調べ直せばよいので、答えは変わらない
        if self.all && self.tt.len() >= TT_CAP.load(std::sync::atomic::Ordering::Relaxed) {
            self.tt.retain(|_, e| e.pn == 0 || e.dn == 0);
            if self.tt.len() * 10 >= TT_CAP.load(std::sync::atomic::Ordering::Relaxed) * 8 { self.tt.clear(); }
        }
        self.tt.insert(mkey(k, rem), MEnt { pn, dn });
    }
    /// 今の局面（手番が攻める側なら OR、受ける側なら AND）を、しきい値まで調べる。答えは (pn, dn)
    fn mid(&mut self, rem: i32, thpn: u32, thdn: u32) -> (u32, u32) {
        let k = self.g.key();
        let or = self.g.turn == self.att;
        let att = self.att; let def = 1 - att;
        // 子の一覧：(手, 子の局面, 種類 0＝まだ 1＝攻める側の勝ち 2＝攻める側の負け)
        let ms = self.g.moves();
        let mut ch: Vec<(Move, Key, u8)> = Vec::with_capacity(ms.len());
        if or {
            if rem < 1 { self.put(k, rem, PINF, 0); return (PINF, 0); }
            for &m in &ms {
                self.nodes += 1;
                self.mk(m);
                let w = self.g.winner;
                if w == att as i8 { self.g.unmake(); self.put(k, rem, 0, PINF); return (0, PINF); }
                if w >= 0 { self.g.unmake(); continue; }
                if rem >= 3 && (self.all || self.threat()) { ch.push((m, self.g.key(), 0)); }
                self.g.unmake();
            }
            if ch.is_empty() { self.put(k, rem, PINF, 0); return (PINF, 0); }
        } else {
            if ms.is_empty() { self.put(k, rem, PINF, 0); return (PINF, 0); }
            for &m in &ms {
                self.nodes += 1;
                self.mk(m);
                let w = self.g.winner;
                if w == def as i8 || w == 2 { self.g.unmake(); self.put(k, rem, PINF, 0); return (PINF, 0); }
                if w == att as i8 { ch.push((m, 0, 1)); self.g.unmake(); continue; }
                // 受けたあとも、攻める側にその場で勝つ手が残っている（残り 1 手あれば勝ち）
                if rem >= 2 && self.has_win() { ch.push((m, 0, 1)); self.g.unmake(); continue; }
                if rem < 2 { self.g.unmake(); self.put(k, rem, PINF, 0); return (PINF, 0); }   // 受けられて、もう攻める手数がない
                ch.push((m, self.g.key(), 0));
                self.g.unmake();
            }
        }
        loop {
            // 子の pn・dn をまとめる
            let (mut pn, mut dn) = if or { (PINF, 0u32) } else { (0u32, PINF) };
            let (mut bi, mut b1, mut b2) = (usize::MAX, PINF, PINF);   // いちばんよい子と、その値・2 番目の値
            let mut bother = 0u32;
            for (i, &(_, ck, kind)) in ch.iter().enumerate() {
                let (cp, cd) = match kind { 1 => (0, PINF), 2 => (PINF, 0), _ => self.get(ck, rem - 1) };
                if or {
                    if cp < pn { pn = cp; }
                    dn = sat(dn, cd);
                    if kind == 0 && cp < PINF { if cp < b1 { b2 = b1; b1 = cp; bi = i; bother = cd; } else if cp < b2 { b2 = cp; } }
                } else {
                    pn = sat(pn, cp);
                    if cd < dn { dn = cd; }
                    if kind == 0 && cd < PINF && cp > 0 { if cd < b1 { b2 = b1; b1 = cd; bi = i; bother = cp; } else if cd < b2 { b2 = cd; } }
                }
            }
            if pn == 0 || dn == 0 || pn >= thpn || dn >= thdn || bi == usize::MAX || self.stop {
                self.put(k, rem, pn, dn);
                return (pn, dn);
            }
            if self.nodes >= self.budget || (self.nodes & 1023 == 0 && Instant::now() > self.deadline) {
                self.stop = true; self.put(k, rem, pn, dn); return (pn, dn);
            }
            // 子に渡すしきい値
            let (cpn, cdn) = if or {
                let c_pn = thpn.min(sat(b2, 1));
                let c_dn = if thdn >= PINF { PINF } else { thdn - dn + bother };
                (c_pn, c_dn)
            } else {
                let c_dn = thdn.min(sat(b2, 1));
                let c_pn = if thpn >= PINF { PINF } else { thpn - pn + bother };
                (c_pn, c_dn)
            };
            let m = ch[bi].0;
            self.mk(m);
            self.mid(rem - 1, cpn, cdn);
            self.g.unmake();
        }
    }
}
/// 今の手番の側が、王手の連続で max_plies 手以内に勝てるか。勝てるなら、いちばん短い詰みの最初の手と手数
pub fn mate_search(g: &mut Game, max_plies: i32, budget: u64, deadline: Instant) -> Option<MateResult> {
    let mut tt = FastMap::default(); mate_search_tt(g, max_plies, budget, deadline, &mut tt)
}
/// mate_search と同じ。置換表を外から渡す（gomi の gm で、前の手の「詰まない」記録を使うため）。終わったら表を返す
fn mate_search_tt(g: &mut Game, max_plies: i32, budget: u64, deadline: Instant, tt: &mut FastMap<Key, MEnt>) -> Option<MateResult> {
    if g.winner >= 0 { return None; }
    let att = g.turn;
    let mut s = Mate { g, att, tt: std::mem::take(tt), nodes: 0, budget, deadline, stop: false, all: false, h2: FastMap::default() };
    let r = mate_loop(&mut s, max_plies);
    *tt = std::mem::take(&mut s.tt);
    r
}
/// 読み切り（2026-11-19）：mate_search と同じ証明数探索で、攻める側の手を王手に絞らず全部読む。
/// 今の手番の側が max_plies 手以内に必ず勝てるか。Ok(Some)＝勝てる（最初の手と手数）、Ok(None)＝max_plies 手以内では勝てないと証明できた、Err(深さ)＝予算切れ（そこまでの深さでは勝てないと証明済み）
pub fn solve_win(g: &mut Game, max_plies: i32, budget: u64, deadline: Instant) -> (Result<Option<MateResult>, i32>, u64) {
    if g.winner >= 0 { return (Ok(None), 0); }
    let att = g.turn;
    // 根より前に 2 回以上出た局面（そこに来たら 3 回目で引き分け）
    let mut h2: FastMap<Key, ()> = FastMap::default();
    { let mut cnt: FastMap<Key, u32> = FastMap::default();
      for r in g.hist.iter().rev() { *cnt.entry(r.key).or_insert(0) += 1; if r.cap >= 0 { break; } }
      if g.hist.iter().all(|r| r.cap < 0) { *cnt.entry(g.root_key).or_insert(0) += 1; }
      for (k, c) in cnt { if c >= 2 { h2.insert(k, ()); } } }
    let mut s = Mate { g, att, tt: FastMap::default(), nodes: 0, budget, deadline, stop: false, all: true, h2 };
    let mut l = 1; let mut proved = 0;
    while l <= max_plies {
        let (pn, _) = s.mid(l, PINF, PINF);
        if pn == 0 {
            let ms = s.g.moves();
            for &m in &ms {
                s.mk(m);
                let w = s.g.winner;
                let ok = if w == att as i8 { true } else if w >= 0 { false } else { let ck = s.g.key(); s.get(ck, l - 1).0 == 0 };
                s.g.unmake();
                if ok { return (Ok(Some(MateResult { mv: m, plies: l, nodes: s.nodes })), s.nodes); }
            }
            return (Err(-1), s.nodes);
        }
        if s.stop { return (Err(proved), s.nodes); }
        proved = l; l += 2;
    }
    (Ok(None), s.nodes)
}
/// 手番の側（守る側）の手のうち、指したあと相手がすぐにはこちらのファラオを撃てない手の数と、手の総数（2026-11-20 の sq 用）
pub fn safe_count(g: &mut Game) -> (u32, u32) {
    let def = g.turn; let att = 1 - def; let ms = g.moves(); let n = ms.len() as u32; let mut safe = 0u32;
    let far = Instant::now() + Duration::from_secs(3600);
    for &m in &ms {
        g.make(m);
        let ok = if g.winner >= 0 { g.winner != att as i8 } else {
            let mut mt = Mate { g: &mut *g, att, tt: FastMap::default(), nodes: 0, budget: u64::MAX, deadline: far, stop: false, all: false, h2: FastMap::default() };
            !mt.has_win() };
        g.unmake();
        if ok { safe += 1; }
    }
    (safe, n)
}
fn mate_loop(s: &mut Mate, max_plies: i32) -> Option<MateResult> {
    let att = s.att;
    let mut l = 1;
    while l <= max_plies {
        let (pn, _) = s.mid(l, PINF, PINF);
        if pn == 0 {
            // 勝ちの子を探す（その場で勝つ手、または詰みの子）
            let ms = s.g.moves();
            for &m in &ms {
                s.g.make(m);
                let w = s.g.winner;
                let ok = if w == att as i8 { true } else if w >= 0 { false } else { let ck = s.g.key(); s.get(ck, l - 1).0 == 0 };
                s.g.unmake();
                if ok { return Some(MateResult { mv: m, plies: l, nodes: s.nodes }); }
            }
            return None;   // ここには来ないはず
        }
        if s.stop { return None; }
        l += 2;
    }
    None
}

/// time_ms だけ考えて一番いい手を返す（JavaScript 版の think と同じ）
pub fn think(g: &mut Game, o: &Opts, rand: &mut Rng) -> Think {
    let base = g.plies();
    let mut root = g.moves();
    let seed = (rand.next() * 4294967296.0) as u32;
    if o.blunder > 0.0 && rand.next() < o.blunder {
        let i = (rand.next() * root.len() as f64) as usize;
        return Think { mv: root[i], score: 0.0, depth: 0, nodes: 0, blunder: true };
    }
    let root_turn = g.turn;
    // gomi：同じ色の前の手から持ち越したもの（新しい局なら捨てる）
    let gomi = o.prune.gk > 0 || o.prune.gh || o.prune.gm;
    let mut keep: Keep = if gomi {
        let k = KEEP.with(|c| c.borrow_mut()[root_turn as usize].take());
        match k { Some(k) if k.plies < base => k, _ => Keep::default() }
    } else { Keep::default() };
    keep.plies = base; keep.gen = keep.gen.wrapping_add(1);
    // 詰めの探索（mate>0 のとき）：持ち時間の 2 割まで、N 千ノードまで
    if o.prune.mate > 0 {
        let dl = Instant::now() + Duration::from_millis(o.time_ms / 5);
        let ml = if o.prune.mate_l > 0 { o.prune.mate_l } else { 13 };
        let mut mtt = if o.prune.gm { std::mem::take(&mut keep.mtt) } else { FastMap::default() };
        if mtt.len() > 4_000_000 { mtt.clear(); }
        let r = mate_search_tt(g, ml, o.prune.mate as u64 * 1000, dl, &mut mtt);
        if o.prune.gm { mtt.retain(|_, e| e.pn == PINF); keep.mtt = mtt; }
        if let Some(r) = r {
            if gomi { KEEP.with(|c| c.borrow_mut()[root_turn as usize] = Some(keep)); }
            return Think { mv: r.mv, score: WIN - r.plies as f64, depth: r.plies, nodes: r.nodes, blunder: false };
        }
    }
    let mut ftt = Vec::new(); let mut gen = 0u16;
    if o.prune.tt_bits > 0 {
        ftt = FIXED_TT.with(|t| std::mem::take(&mut *t.borrow_mut()));
        let n = 1usize << o.prune.tt_bits;
        if ftt.len() != n { ftt = vec![EMPTY; n]; }
        gen = TT_GEN.with(|c| { let mut v = c.get().wrapping_add(1); if v == 0 { v = 1; } c.set(v); v });
        if gen == 1 { for e in ftt.iter_mut() { *e = EMPTY; } }   // 札が一周したら、念のため空にする
    }
    let mut tt0 = FastMap::default(); let mut kill0 = Vec::new(); let mut hist0 = vec![0.0; 52000];
    if o.prune.gk > 0 { tt0 = std::mem::take(&mut keep.tt); if tt0.len() > o.prune.gk as usize * 1_000_000 { tt0.clear(); } }
    if o.prune.gh && keep.hist.len() == 52000 {
        kill0 = std::mem::take(&mut keep.killers); let n = kill0.len().min(2); kill0.drain(..n);   // 2 手進んだので、2 手ぶんずらす
        hist0 = std::mem::take(&mut keep.hist); for h in hist0.iter_mut() { *h *= 0.5; }
    }
    let tgen = keep.gen;
    // xs：進んでいないかの判定（根のその場の点数で）
    let stuck = o.prune.xs > 0 && g.plies_since_capture() >= o.prune.xs as usize && {
        let w3 = o.prune.w3.as_ref().unwrap_or(&W3); (if o.prune.ev3 { g.evaluate3(w3) } else { g.evaluate(o.w.as_ref()) }) >= 200 };
    let mut pr0 = o.prune; if stuck { if pr0.rep < 50 { pr0.rep = 50; } }
    if o.prune.nn && o.prune.nnq && g.nn_which() != Some(o.prune.nn_sel) { g.nn_enable_i(o.prune.nn_sel); }
    let mut s = Searcher { g, tt: tt0, nodes: 0, noise: o.noise, seed, w: o.w, contempt: o.contempt, order: o.order,
        killers: kill0, hist: hist0, bufs: Vec::new(), keys: Vec::new(), deadline: Instant::now() + Duration::from_millis(if o.prune.xc > 0 { o.time_ms * 9 / 10 } else if o.prune.sq > 0 { o.time_ms * 85 / 100 } else { o.time_ms }), stopped: false, root_turn, prune: pr0, ftt, gen, tgen, lastm: vec![usize::MAX; 256], cmt: if o.prune.cm { vec![0; 52000] } else { Vec::new() } };
    let (mut best, mut best_score, mut reached) = (root[0], 0.0, 0);
    let mut root_sc: Vec<(Move, f64)> = Vec::new();   // xc：最後に読み切った深さでの、根の手ごとの点数
    let dyn_c = |sc: f64| o.contempt + o.prune.dc as f64 / 100.0 * sc.max(0.0).min(1000.0);
    if o.prune.dc != 0 { let e = s.eval_now(); s.contempt = dyn_c(e); }
    if stuck { s.contempt += 150.0; }
    for d in 1..=o.max_depth {
        if o.prune.dc != 0 && reached > 0 { s.contempt = dyn_c(best_score) + if stuck { 150.0 } else { 0.0 }; }
        let b = best; to_front(&mut root, &b);
        // アスピレーション窓：前の深さの答えのまわりだけを読み、外れたら全部の窓で読み直す
        let use_asp = o.prune.asp > 0 && d >= 2 && reached > 0 && best_score.abs() < WIN - 1000.0;
        let (lo0, hi0) = if use_asp { (best_score - o.prune.asp as f64, best_score + o.prune.asp as f64) } else { (f64::NEG_INFINITY, f64::INFINITY) };
        let (mut cur, mut cur_score) = (root[0], f64::NEG_INFINITY);
        let mut win = (lo0, hi0);
        let mut sc_now: Vec<(Move, f64)> = Vec::new();
        loop {
            let (lo, hi) = win;
            let mut alpha = lo; cur_score = f64::NEG_INFINITY; cur = root[0];
            sc_now.clear();
            for i in 0..root.len() {
                let m = root[i];
                s.g.make(m);
                if o.prune.cm { s.lastm[1] = m.id(); }
                let sc = -s.search(d - 1, -hi, -alpha, 1, true);
                s.g.unmake();
                if s.stopped { break; }
                if o.prune.xc > 0 || stuck || o.prune.sq > 0 { sc_now.push((m, sc)); }
                if sc > cur_score { cur_score = sc; cur = m; }
                if sc > alpha { alpha = sc; }
                if alpha >= hi { break; }
            }
            if s.stopped { break; }
            if (cur_score <= lo || cur_score >= hi) && (lo > f64::NEG_INFINITY || hi < f64::INFINITY) { win = (f64::NEG_INFINITY, f64::INFINITY); continue; }
            break;
        }
        if s.stopped { while s.g.plies() > base { s.g.unmake(); } break; }
        best = cur; best_score = cur_score; reached = d;
        if o.prune.xc > 0 || stuck || o.prune.sq > 0 { root_sc = sc_now.clone(); }
        if best_score.abs() > WIN - 100.0 { break; }
    }
    // xs：進んでいないとき、一番いい手から 30 点以内で、同じ局面に戻らない手から乱数で選ぶ
    if stuck && best_score < WIN - 1000.0 && !root_sc.is_empty() {
        let mut ok: Vec<(Move, f64)> = Vec::new();
        for &(m, sc) in &root_sc {
            if sc < best_score - 30.0 { continue; }
            s.g.make(m); let rep = s.g.winner < 0 && s.g.rep_count(s.g.key()) >= 2; s.g.unmake();
            if !rep { ok.push((m, sc)); }
        }
        if !ok.is_empty() { let i = ((rand.next() * ok.len() as f64) as usize).min(ok.len() - 1); best = ok[i].0; best_score = ok[i].1; }
    }
    // sq<M>（2026-11-20）：一番手から M 点以内の手のうち、相手の安全な手（指したあとすぐにはファラオを撃たれない手）が
    // 一番少なくなる手に切り替える。候補は、根で読んだ点数（上限のこともある）が一番手−M 以上の手。切り替える前に、その手を同じ深さで読み直して、本当に一番手−M 以上かを確かめる
    if o.prune.sq > 0 && best_score.abs() < WIN - 1000.0 && reached >= 2 && root_sc.len() > 1 {
        let thr = best_score - o.prune.sq as f64;
        s.stopped = false; s.deadline = Instant::now() + Duration::from_millis((o.time_ms * 15 / 100).max(1));
        s.g.make(best); let (sb, _) = safe_count(&mut *s.g); s.g.unmake();
        let mut cands: Vec<(u32, Move)> = Vec::new();
        for &(m, sc) in &root_sc {
            if m.same(&best) || sc < thr { continue; }
            s.g.make(m);
            let fine = s.g.winner < 0 && s.g.rep_count(s.g.key()) < 2;
            let c = if fine { safe_count(&mut *s.g).0 } else { u32::MAX };
            s.g.unmake();
            if c < sb { cands.push((c, m)); }
        }
        cands.sort_by_key(|x| x.0);
        for &(_, m) in cands.iter().take(3) {
            s.g.make(m);
            let sc = -s.search(reached - 1, -(thr + 1.0), -(thr - 1.0), 1, true);
            s.g.unmake();
            if s.stopped { while s.g.plies() > base { s.g.unmake(); } break; }
            if sc >= thr { best = m; best_score = sc; break; }
        }
    }
    // xc：クロスチェック。勝ちが見えているとき（詰みを見つけたとき）はしない
    if o.prune.xc > 0 && best_score < WIN - 1000.0 && root.len() > 1 {
        let mut cands: Vec<(Move, f64)> = if root_sc.is_empty() { vec![(best, best_score)] } else { root_sc.clone() };
        cands.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        if let Some(i) = cands.iter().position(|c| c.0.same(&best)) { let c = cands.remove(i); cands.insert(0, c); }
        cands.truncate(4);
        let per = (o.time_ms / 10).max(1) / cands.len() as u64;
        for (k, &(m, sc)) in cands.iter().enumerate() {
            s.g.make(m);
            let safe = if s.g.winner >= 0 { s.g.winner as u8 == root_turn || s.g.winner == 2 }
                else { mate_search(&mut *s.g, 13, o.prune.xc as u64 * 1000, Instant::now() + Duration::from_millis(per.max(1))).is_none() };
            s.g.unmake();
            if safe { if k > 0 { best = m; best_score = sc; } break; }
        }
    }
    let nodes = s.nodes;
    if o.prune.tt_bits > 0 { let t = std::mem::take(&mut s.ftt); FIXED_TT.with(|c| *c.borrow_mut() = t); }
    if gomi {
        if o.prune.gk > 0 { keep.tt = std::mem::take(&mut s.tt); }
        if o.prune.gh { keep.killers = std::mem::take(&mut s.killers); keep.hist = std::mem::take(&mut s.hist); }
        KEEP.with(|c| c.borrow_mut()[root_turn as usize] = Some(keep));
    }
    Think { mv: best, score: best_score, depth: reached, nodes, blunder: false }
}
