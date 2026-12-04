// NN の重みを、ゲームの JS 版が読む形（整数と f32 のビット）で書き出す（2026-11-23）。HANSHABAN_NN に重み。
// 引数 check <局の数> なら、でたらめに指した局面ごとの手直し（K × 出力を丸めたもの）を書く（JS 版と比べる用）
use hanshaban::*;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() > 1 && a[1] == "check" {
        let net = nn_net().unwrap(); let mut buf = Vec::new(); let mut rng = Rng::new(12345);
        for gi in 0..a[2].parse::<usize>().unwrap() {
            let setup = ["classic", "imhotep", "dynasty"][gi % 3];
            let mut g = Game::from_rows(setup_rows(setup)); g.nn_enable();
            for _ in 0..80 {
                if g.winner >= 0 { break; }
                let v = (net.k * g.nn_logit_q(net, &mut buf)).round() as i32; print!("{} ", v);
                let mv = g.moves(); let m = mv[(rng.next() * mv.len() as f64) as usize]; g.make(m);
            }
            println!();
        }
        return;
    }
    println!("{}", nn_dump_q(0).expect("HANSHABAN_NN"));
}
