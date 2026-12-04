// NN の計算のどこに時間がかかるかを測る・整数版が小数版と合うかを確かめる（2026-11-21、5at）。HANSHABAN_NN に重み。
use hanshaban::*;
use std::time::Instant;
fn main() {
    let net = nn_net().expect("HANSHABAN_NN");
    let mut rng = Rng::new(7); let mut pos: Vec<Game> = Vec::new();
    let mut buf = Vec::new(); let mut buf2 = Vec::new();
    let (mut maxd, mut sumd, mut nd, mut maxc) = (0f32, 0f64, 0usize, 0i32); let mut cs: Vec<i32> = Vec::new();
    for setup in ["classic", "imhotep", "dynasty"] {
        for gi in 0..60 {
            let mut g = Game::from_rows(setup_rows(setup));
            g.nn_enable();
            let n = 4 + (rng.next() * 60.0) as usize;
            for _ in 0..n {
                if g.winner >= 0 { break; }
                // ときどき、何手か指して戻す（戻したあとも和が合うか）
                if rng.next() < 0.3 { let k = 1 + (rng.next() * 4.0) as usize; let mut made = 0; for _ in 0..k { if g.winner >= 0 { break; } let mv = g.moves(); g.make(mv[(rng.next() * mv.len() as f64) as usize]); made += 1; } for _ in 0..made { g.unmake(); } }
                let mv = g.moves(); let m = mv[(rng.next() * mv.len() as f64) as usize]; g.make(m);
                if g.winner >= 0 { break; }
                let a = g.nn_logit(net, &mut buf); let b = g.nn_logit_q(net, &mut buf2);
                let d = (a - b).abs(); if d > maxd { maxd = d; } sumd += d as f64; nd += 1;
                let ca = (net.k * a).round() as i32; let cb = (net.k * b).round() as i32; if (ca - cb).abs() > maxc { maxc = (ca - cb).abs(); } cs.push(ca.abs());
            }
            if g.winner < 0 && gi % 1 == 0 { pos.push(g); }
        }
    }
    println!("整数版と小数版：{} 局面、logit の差 最大 {:.5} 平均 {:.6}、手直し（K 倍、100%）の差 最大 {} 点", nd, maxd, sumd / nd as f64, maxc);
    cs.sort(); let pc = |p: f64| cs[((cs.len() - 1) as f64 * p) as usize];
    println!("手直しの大きさ（K 倍、100%）：50% {}  90% {}  99% {}  99.9% {}  最大 {}", pc(0.5), pc(0.9), pc(0.99), pc(0.999), cs[cs.len() - 1]);
    let reps = 2000;
    let mut nf = 0usize; for g in &pos { g.nn_feats(&mut buf); nf += buf.len(); }
    println!("局面 {}  入力の平均 {:.1} 個", pos.len(), nf as f64 / pos.len() as f64);
    let t = Instant::now(); let mut s = 0usize;
    for _ in 0..reps { for g in &pos { g.nn_feats(&mut buf); s += buf.len(); } }
    let tf = t.elapsed().as_nanos() as f64 / (reps * pos.len()) as f64;
    let t = Instant::now(); let mut acc = 0f32;
    for _ in 0..reps { for g in &pos { acc += g.nn_logit(net, &mut buf); } }
    let tl = t.elapsed().as_nanos() as f64 / (reps * pos.len()) as f64;
    let t = Instant::now();
    for _ in 0..reps { for g in &pos { acc += g.nn_logit_q(net, &mut buf); } }
    let tq = t.elapsed().as_nanos() as f64 / (reps * pos.len()) as f64;
    let t = Instant::now();
    for _ in 0..reps { for g in &pos { buf.clear(); g.nn_laser_feats(&mut buf); s += buf.len(); } }
    let tlz = t.elapsed().as_nanos() as f64 / (reps * pos.len()) as f64;
    let t = Instant::now(); let mut ss = 0i64;
    for _ in 0..reps { for g in &pos { ss += g.nn_l1_q(&mut buf) as i64; } }
    println!("1 層目まで {:.0} ns ({})", t.elapsed().as_nanos() as f64 / (reps * pos.len()) as f64, ss % 7);
    println!("光の道の入力だけ {:.0} ns", tlz);
    let w3 = [100, 80, 77, 493, -633, -148, -2, -19, -9, 58, 5, -28];
    let t = Instant::now(); let mut e = 0i64;
    for _ in 0..reps { for g in &pos { e += g.evaluate3(&w3) as i64; } }
    let te = t.elapsed().as_nanos() as f64 / (reps * pos.len()) as f64;
    println!("入力を並べる {:.0} ns  小数版 NN {:.0} ns  整数版 NN（差分更新の和から）{:.0} ns  evaluate3 {:.0} ns   ({} {} {})", tf, tl, tq, te, s % 7, acc as i32 % 7, e % 7);
}
