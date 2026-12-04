// 反射盤のエンジン（Rust 版）の入り口。1 行 1 問で、標準入力から読み、標準出力に答える。
// 入力: <maxDepth> <timeMs> <w 0/1> <dist> <turns> <mirror> <order 0/1> <noise> <blunder> <contempt> <randSeed> <手の数> <手...>
//   手は Classic の初期配置から指した順に "from,to,rot,swap"（rot は 1 / -1 / 0 / f、swap は 0 / 1）。
//   最初から指し直すので、同じ局面のくり返しの数も JavaScript 版と同じになる。
// 行の頭に x:pvs,null2,lmr,tt20,qs2,ext,lmr2（と、初期配置 imhotep / dynasty）を付けると、枝を見切る技を入れる（Prune）。
// 出力: <手> <点数> <読めた深さ> <ノード数> <かかったミリ秒>
use hanshaban::*;
use std::io::{self, BufRead, Write};
use std::time::Instant;

fn main() {
    let stdin = io::stdin(); let mut out = io::stdout().lock();
    if let Ok(v) = std::env::var("WIN_TT") { if let Ok(n) = v.parse::<usize>() { hanshaban::TT_CAP.store(n, std::sync::atomic::Ordering::Relaxed); } }
    for line in stdin.lock().lines() {
        let line = line.unwrap(); let mut t: Vec<&str> = line.split_whitespace().collect();
        if t.is_empty() { continue; }
        // 行の頭に "x:pvs,null2,lmr" のように書くと、枝を見切る技を入れる（null の後ろの数字が浅く読む手数）
        let mut prune = Prune::default(); let mut setup = "classic";
        hanshaban::NOPASS.store(false, std::sync::atomic::Ordering::Relaxed);
        if t[0].starts_with("x:") {
            for f in t[0][2..].split(',') {
                if f == "pvs" { prune.pvs = true; } else if f == "lmr" { prune.lmr = true; } else if f == "lmr2" { prune.lmr2 = true; } else if f == "ext" { prune.ext = true; } else if f == "ev3" { prune.ev3 = true; }
                else if let Some(b) = f.strip_prefix("tt") { prune.tt_bits = b.parse().unwrap_or(20); }
                else if let Some(b) = f.strip_prefix("tb") { prune.tt_bits = b.parse().unwrap_or(22); prune.tt2 = true; }
                else if f == "qtt" { prune.qtt = true; }
                else if let Some(q) = f.strip_prefix("qs") { prune.qs = q.parse().unwrap_or(2); }
                else if f == "imhotep" || f == "dynasty" || f == "classic" { setup = f; }   // 初期配置（既定は classic）
                else if let Some(v) = f.strip_prefix("w3=") {
                    // ev3 の重みを 12 個、/ でつないで渡す（並びは matP, matA, kOwnOwn, kOwnOpp, kOppOwn, kOppOpp, thrP, dist, turns, mirror, guard, expo）
                    let a: Vec<i32> = v.split('/').map(|x| x.parse().unwrap()).collect();
                    if a.len() == 12 { let mut w = [0i32; 12]; w.copy_from_slice(&a); prune.w3 = Some(w); prune.ev3 = true; }
                }
                else if let Some(v) = f.strip_prefix("asp") { prune.asp = v.parse().unwrap_or(50); }
                else if let Some(v) = f.strip_prefix("dp") { prune.dp = v.parse().unwrap_or(100); }
                else if let Some(v) = f.strip_prefix("matel") { prune.mate_l = v.parse().unwrap_or(13); }
                else if let Some(v) = f.strip_prefix("mate") { prune.mate = v.parse().unwrap_or(0); }
                else if let Some(v) = f.strip_prefix("pcr") { prune.pc_r = v.parse().unwrap_or(3); }
                else if let Some(v) = f.strip_prefix("pc") { prune.pc = v.parse().unwrap_or(0); }
                else if let Some(v) = f.strip_prefix("dc") { prune.dc = v.parse().unwrap_or(0); }
                else if let Some(v) = f.strip_prefix("rep") { prune.rep = v.parse().unwrap_or(0); }
                else if let Some(r) = f.strip_prefix("null") { prune.null_r = r.parse().unwrap_or(2); }
                else if let Some(v) = f.strip_prefix("gk") { prune.gk = v.parse().unwrap_or(4); }
                else if let Some(v) = f.strip_prefix("rfp") { prune.rfp = v.parse().unwrap_or(100); }
                else if let Some(v) = f.strip_prefix("rz") { prune.rz = v.parse().unwrap_or(300); }
                else if let Some(v) = f.strip_prefix("fm") { prune.fm = v.parse().unwrap_or(200); }
                else if f == "cm" { prune.cm = true; }
                else if f == "nopass" { hanshaban::NOPASS.store(true, std::sync::atomic::Ordering::Relaxed); }   // ルールの変種：ファラオのパスなし
                else if let Some(v) = f.strip_prefix("xc") { prune.xc = v.parse().unwrap_or(200); }
                else if let Some(v) = f.strip_prefix("xs") { prune.xs = v.parse().unwrap_or(16); }
                else if let Some(v) = f.strip_prefix("sb") { prune.sb = v.parse().unwrap_or(50); }
                else if let Some(v) = f.strip_prefix("bd") { prune.bd = v.parse().unwrap_or(50); }
                else if f == "bb" { prune.bb = true; }
                else if let Some(v) = f.strip_prefix("ds") { prune.ds = v.parse().unwrap_or(200); }
                else if let Some(v) = f.strip_prefix("sq") { prune.sq = v.parse().unwrap_or(20); }
                else if f == "nn" { prune.nn = true; }
                else if f == "nnq" { prune.nnq = true; }   // 整数の NN ＋ 盤の部分の差分更新（2026-11-21 5at。nn と一緒に使う）
                else if f == "nnx" { prune.nnx = true; }   // NN の手直しを覚えておく表を使わない（毎回計算する。速さの比べ用）
                else if f == "nn2" { prune.nn_sel = 1; }   // 2 つめの重み（HANSHABAN_NN2）を使う（2026-11-22、NN どうしの SPRT 用）
                else if let Some(v) = f.strip_prefix("nnl") { prune.nnl = v.parse().unwrap(); }   // nnl<M>：手直しを ±M で切り、静止探索の立ち点で NN を遅らせる
                else if let Some(v) = f.strip_prefix("nn") { prune.nn = true; prune.nn_pct = v.parse().unwrap_or(100); }   // nn<k>：手直しを k% にして足す
                else if let Some(v) = f.strip_prefix("po") { prune.po = v.parse().unwrap_or(1); }
                else if f == "gh" { prune.gh = true; } else if f == "gm" { prune.gm = true; }
                else if let Some(v) = f.strip_prefix("rv=") { let a: Vec<i32> = v.split('/').map(|x| x.parse().unwrap()).collect(); if a.len() == 2 { prune.rv = Some([a[0], a[1]]); } }
            }
            t.remove(0);
        }
        if t[0] == "quit" { break; }
        // 確かめ用："e: <手の数> <手...>" → その局面の evaluate（V2W）と evaluate3（W3）
        // 確かめ用："r: <配置> <手の数> <手...>" → 手番側から見た near_opp near_own（逆読み）
        if t[0] == "r:" {
            let n: usize = t[2].parse().unwrap(); let mut g = Game::from_rows(setup_rows(t[1]));
            for i in 0..n { let m = Move::parse(t[3 + i]).unwrap(); g.make(m); }
            let (a, b) = g.rev_feats();
            writeln!(out, "{} {}", a, b).unwrap(); out.flush().unwrap(); continue;
        }
        // 確かめ用："p: <配置> <深さ> <手の数> <手...>" → perft（深さまでの手の並びを全部数える。勝負がついた局面はそこで 1 と数える）
        if t[0] == "p:" {
            let (d, n): (i32, usize) = (t[2].parse().unwrap(), t[3].parse().unwrap()); let mut g = Game::from_rows(setup_rows(t[1]));
            for i in 0..n { let m = Move::parse(t[4 + i]).unwrap(); g.make(m); }
            fn perft(g: &mut Game, d: i32) -> u64 { if d == 0 || g.winner >= 0 { return 1; } let ms = g.moves(); let mut s = 0; for m in ms { g.make(m); s += perft(g, d - 1); g.unmake(); } s }
            let t0 = Instant::now(); let c = perft(&mut g, d);
            writeln!(out, "{} {}", c, t0.elapsed().as_millis()).unwrap(); out.flush().unwrap(); continue;
        }
        // 確かめ用："q: <配置> <手の数> <手...>" → 途中のすべての局面で、光の速い版と前の版が同じ答えか（ok か ng 局面の番号）
        if t[0] == "q:" {
            let n: usize = t[2].parse().unwrap(); let mut g = Game::from_rows(setup_rows(t[1])); let mut bad = -1i32;
            for i in 0..=n { if !g.check_fast() && bad < 0 { bad = i as i32; } if i < n { let m = Move::parse(t[3 + i]).unwrap(); g.make(m); } }
            writeln!(out, "{}", if bad < 0 { "ok".to_string() } else { format!("ng {}", bad) }).unwrap(); out.flush().unwrap(); continue;
        }
        if t[0] == "e:" {
            let n: usize = t[1].parse().unwrap(); let mut g = Game::new();
            for i in 0..n { let m = Move::parse(t[2 + i]).unwrap(); g.make(m); }
            writeln!(out, "{} {}", g.evaluate(Some(&V2W)), g.evaluate3(&W3)).unwrap(); out.flush().unwrap(); continue;
        }
        // NN の確かめ："n: <盤 160 桁の 16 進> <手番>" → 入力の番号（小さい順、空白区切り） | NN の出力
        if t[0] == "n:" {
            let hx = t[1].as_bytes(); let turn: u8 = t[2].parse().unwrap();
            let mut b = [0u8; N]; for q in 0..N { b[q] = u8::from_str_radix(std::str::from_utf8(&hx[2 * q..2 * q + 2]).unwrap(), 16).unwrap(); }
            let g = Game::from_cells(b, turn); let mut buf = Vec::new(); g.nn_feats(&mut buf);
            let mut v: Vec<u16> = buf.clone(); v.sort();
            let o = match hanshaban::nn_net() { Some(net) => format!("{}", g.nn_logit(net, &mut buf)), None => "none".to_string() };
            writeln!(out, "{} | {}", v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(" "), o).unwrap(); out.flush().unwrap(); continue;
        }
        // 安全な手の数の確かめ："c: <手の数> <手...>" → <安全な手> <手の総数>
        if t[0] == "c:" {
            let n: usize = t[1].parse().unwrap();
            let mut g = Game::from_rows(setup_rows(setup));
            for i in 0..n { let m = Move::parse(t[2 + i]).unwrap(); g.make(m); }
            let (a, b) = hanshaban::safe_count(&mut g);
            writeln!(out, "{} {}", a, b).unwrap(); out.flush().unwrap(); continue;
        }
        // 読み切り："w: <手数の上限> <千ノード> <秒> <手の数> <手...>" → win <最初の手> <手数> | nowin <上限> | unknown <勝てないと証明できた深さ>、ノード数、ミリ秒
        if t[0] == "w:" {
            let (lmax, bud, sec, n): (i32, u64, u64, usize) = (t[1].parse().unwrap(), t[2].parse().unwrap(), t[3].parse().unwrap(), t[4].parse().unwrap());
            let mut g = Game::from_rows(setup_rows(setup));
            for i in 0..n { let m = Move::parse(t[5 + i]).unwrap(); g.make(m); }
            let t0 = Instant::now();
            let (r, nodes) = solve_win(&mut g, lmax, bud * 1000, t0 + std::time::Duration::from_secs(sec));
            let ms = t0.elapsed().as_millis();
            match r {
                Ok(Some(r)) => writeln!(out, "win {} {} {} {}", r.mv.text(), r.plies, nodes, ms).unwrap(),
                Ok(None) => writeln!(out, "nowin {} {} {}", lmax, nodes, ms).unwrap(),
                Err(d) => writeln!(out, "unknown {} {} {}", d, nodes, ms).unwrap(),
            }
            out.flush().unwrap(); continue;
        }
        // 詰めの確かめ用："m: <手数の上限> <千ノード> <手の数> <手...>" → 詰みの最初の手 手数 ノード数 ミリ秒（詰まなければ none）
        if t[0] == "m:" {
            let (lmax, bud, n): (i32, u64, usize) = (t[1].parse().unwrap(), t[2].parse().unwrap(), t[3].parse().unwrap());
            let mut g = Game::from_rows(setup_rows(setup));
            for i in 0..n { let m = Move::parse(t[4 + i]).unwrap(); g.make(m); }
            let t0 = Instant::now();
            match mate_search(&mut g, lmax, bud * 1000, t0 + std::time::Duration::from_secs(600)) {
                Some(r) => writeln!(out, "{} {} {} {}", r.mv.text(), r.plies, r.nodes, t0.elapsed().as_millis()).unwrap(),
                None => writeln!(out, "none 0 0 {}", t0.elapsed().as_millis()).unwrap(),
            }
            out.flush().unwrap(); continue;
        }
        // NN 版のデータ用（2026-11-21）："x:<設定> b: <深さ> <盤 160 桁の 16 進> <手番>" → 決まった深さで読んだ点数（手番側から）と、その場の評価（evaluate3、手番側から）
        if t[0] == "b:" {
            let d: i32 = t[1].parse().unwrap(); let hx = t[2].as_bytes(); let turn: u8 = t[3].parse().unwrap();
            let mut b = [0u8; N]; for q in 0..N { b[q] = u8::from_str_radix(std::str::from_utf8(&hx[2 * q..2 * q + 2]).unwrap(), 16).unwrap(); }
            let mut g = Game::from_cells(b, turn);
            let w3 = prune.w3.clone().unwrap_or(W3);
            let st = g.evaluate3(&w3);
            let o = Opts { max_depth: d, time_ms: 36_000_000, w: None, order: true, noise: 0.0, blunder: 0.0, contempt: 0.0, prune };
            let mut rand = Rng::new(1);
            let r = if g.moves().is_empty() { None } else { Some(think(&mut g, &o, &mut rand)) };
            match r { Some(r) => writeln!(out, "{} {}", r.score + 0.0, st).unwrap(), None => writeln!(out, "none {}", st).unwrap() }
            out.flush().unwrap(); continue;
        }
        let f = |i: usize| -> f64 { t[i].parse().unwrap() };
        let o = Opts {
            max_depth: f(0) as i32, time_ms: f(1) as u64,
            w: if f(2) != 0.0 { Some(Weights { dist: f(3) as i32, turns: f(4) as i32, mirror: f(5) as i32 }) } else { None },
            order: f(6) != 0.0, noise: f(7), blunder: f(8), contempt: f(9), prune,
        };
        let mut rand = Rng::new(f(10) as u32);
        let n = f(11) as usize; let mut g = Game::from_rows(setup_rows(setup));
        let mut ok = true;
        for i in 0..n {
            let m = Move::parse(t[12 + i]);
            match m { Some(m) if g.moves().contains(&m) => { g.make(m); } _ => { ok = false; break; } }
        }
        if !ok { writeln!(out, "error 合法でない手 {}", line).unwrap(); out.flush().unwrap(); continue; }
        let t0 = Instant::now();
        let r = think(&mut g, &o, &mut rand);
        writeln!(out, "{} {} {} {} {}", r.mv.text(), r.score + 0.0, r.depth, r.nodes, t0.elapsed().as_millis()).unwrap();
        out.flush().unwrap();
    }
}
