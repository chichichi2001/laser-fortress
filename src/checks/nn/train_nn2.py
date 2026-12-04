# NN 版 v2（2026-11-21）。v1 からの直し：
#  (a) NN は「ろけっとの点数の手直し」：p＝sigmoid(点数/K ＋ NN の出力)。最後の層を 0 から始めるので、学ぶ前はろけっとの点数とまったく同じ見込み。
#  (b) 光の道を入力に足す（laser_feats.js、3200〜3839）。
#  (c) 検証は局を丸ごと取り分ける（VALSET、hold_split.js）。一番よかった回の重みを残す。
#   python3 checks/nn/train_nn2.py <組の置き場（chunk_*.tsv と laser_*.txt）> <出力の置き場> [問題の盤.tsv]
#   環境変数：VALSET（必須）、LAM（答えのうち点数の割合、既定 0）、EPOCHS（既定 6）、BS（既定 4096）、TAG（出力の名前、既定 v2）
import sys, os, glob, json, time
import numpy as np
BASE = os.environ.get('BASE', 'search')   # 手直しの元：search＝深さ 4 の点数、static＝その場の評価（エンジンの葉で使う形）
LAM = float(os.environ.get('LAM', '0')); LR = float(os.environ.get('LR', '1e-3')); WD = float(os.environ.get('WD', '0')); EV = int(os.environ.get('EVALS', '4')); EPOCHS = int(os.environ.get('EPOCHS', '6')); BS = int(os.environ.get('BS', '4096')); TAG = os.environ.get('TAG', 'v2')
H1, H2 = int(os.environ.get('H1', '128')), 32; NF = 3840   # H1：1 層目の数（2026-11-22 もじゃカットで変えられるように）
# CTX=1（2026-11-23）：局面のまわりの入力を足す。3840+「最後に駒が取られてからの手数」の 8 段、3848+「何手目か」の 8 段
CTX = bool(os.environ.get('CTX'))
if CTX: NF = 3856
def nbk(n): return 0 if n == 0 else 1 if n <= 2 else 2 if n <= 4 else 3 if n <= 8 else 4 if n <= 16 else 5 if n <= 32 else 6 if n <= 64 else 7
def pbk(p): return 0 if p <= 10 else 1 if p <= 20 else 2 if p <= 40 else 3 if p <= 60 else 4 if p <= 90 else 5 if p <= 130 else 6 if p <= 180 else 7
# TEACH=1（同じ日）：答えに混ぜる点数（LAM の分）を「深さ d の点数」の列から取る（K はその列で別に決める）。TEACH なしなら、前と同じく手直しの元の点数を混ぜる
TEACH = bool(os.environ.get('TEACH'))
rng = np.random.default_rng(20261121)
HOLD = set(l.rstrip('\n') for l in open(os.environ['VALSET'])) if os.environ.get('VALSET') else set()
sig = lambda x: 1.0 / (1.0 + np.exp(-x))

def board_feats(hexb, turn):
    out = []
    for q in range(80):
        c = int(hexb[2*q:2*q+2], 16)
        if not c: continue
        t, p, o = c >> 4, (c >> 2) & 3, c & 3
        if turn == 1: q, p, o = 79 - q, 1 - p, (o + 2) % 4
        out.append(q * 40 + (t - 1) * 8 + p * 4 + o)
    return out

def load(d):
    parts, lens_all, sc, res, cnt, val, tch = [], [], [], [], [], [], []
    for f in sorted(glob.glob(os.path.join(d, 'chunk_*.tsv'))):
        las = open(f.replace('chunk_', 'laser_').replace('.tsv', '.txt')).read().split('\n'); flat = []
        for i, l in enumerate(open(f)):
            s, b, t, n, p, w, dr, lo, s4, st = l.rstrip('\n').split('\t')
            if s4 == 'none': continue
            w, dr, lo = int(w), int(dr), int(lo); k = w + dr + lo
            if k == 0: continue
            fs = board_feats(b, int(t)) + [int(x) for x in las[i].split()] + ([3840 + nbk(int(n)), 3848 + pbk(int(p))] if CTX else [])
            flat += fs; lens_all.append(len(fs))
            sc.append(max(-2000.0, min(2000.0, float(s4 if BASE == 'search' else st)))); res.append((w + 0.5 * dr) / k); cnt.append(k); val.append((b + '\t' + t) in HOLD); tch.append(max(-2000.0, min(2000.0, float(s4))))
        parts.append(np.array(flat, np.int32))
    off = np.concatenate([[0], np.cumsum(np.array(lens_all, np.int64))])
    load.teach = np.array(tch, np.float32)
    return np.concatenate(parts), off, np.array(sc, np.float32), np.array(res, np.float32), np.array(cnt, np.float32), np.array(val, bool)

def take(flat, off, idx):
    # 選んだ局面の入力を、続けて並べた形（CSR）で取り出す
    lens = off[idx + 1] - off[idx]; starts = off[idx]
    pos = np.repeat(starts - np.concatenate([[0], np.cumsum(lens)[:-1]]), lens) + np.arange(lens.sum())
    return flat[pos], lens

class Net:
    def __init__(s):
        s.W1 = (rng.standard_normal((NF, H1)) * 0.03).astype(np.float32); s.b1 = np.full(H1, 0.1, np.float32)
        s.W2 = (rng.standard_normal((H1, H2)) * (1 / np.sqrt(H1))).astype(np.float32); s.b2 = np.zeros(H2, np.float32)
        s.W3 = np.zeros((H2, 1), np.float32); s.b3 = np.zeros(1, np.float32)   # 最後の層は 0 から＝学ぶ前はろけっとの点数と同じ
        s.ps = ['W1', 'b1', 'W2', 'b2', 'W3', 'b3']
        s.m = {k: np.zeros_like(getattr(s, k)) for k in s.ps}; s.v = {k: np.zeros_like(getattr(s, k)) for k in s.ps}; s.t = 0
    def fwd(s, fl, lens, base):
        z1 = np.add.reduceat(s.W1[fl], np.concatenate([[0], np.cumsum(lens)[:-1]]), axis=0) + s.b1
        a1 = np.clip(z1, 0, 1); z2 = a1 @ s.W2 + s.b2; a2 = np.clip(z2, 0, 1)
        return base + (a2 @ s.W3 + s.b3)[:, 0], (fl, lens, z1, a1, z2, a2)
    def grads(s, fl, lens, base, y, wt):
        out, (fl, lens, z1, a1, z2, a2) = s.fwd(fl, lens, base); p = sig(out)
        L = float((wt * (p - y) ** 2).sum() / wt.sum())
        g_out = (2 * wt * (p - y) * p * (1 - p) / wt.sum())[:, None]
        g = {'W3': a2.T @ g_out, 'b3': g_out.sum(0)}
        g_z2 = (g_out @ s.W3.T) * ((z2 > 0) & (z2 < 1)); g['W2'] = a1.T @ g_z2; g['b2'] = g_z2.sum(0)
        g_z1 = ((g_z2 @ s.W2.T) * ((z1 > 0) & (z1 < 1))).astype(s.W1.dtype); g['b1'] = g_z1.sum(0)
        gW1 = np.zeros_like(s.W1); np.add.at(gW1, fl, np.repeat(g_z1, lens, axis=0)); g['W1'] = gW1
        return L, g
    def step(s, g, lr):
        s.t += 1; b1, b2 = 0.9, 0.999
        for k in s.ps:
            s.m[k] = b1 * s.m[k] + (1 - b1) * g[k]; s.v[k] = b2 * s.v[k] + (1 - b2) * g[k] ** 2
            setattr(s, k, (getattr(s, k) - lr * (s.m[k] / (1 - b1 ** s.t)) / (np.sqrt(s.v[k] / (1 - b2 ** s.t)) + 1e-8)).astype(getattr(s, k).dtype))

def gradcheck():
    net = Net(); 
    for k in net.ps: setattr(net, k, (getattr(net, k) + rng.standard_normal(getattr(net, k).shape) * 0.1).astype(np.float64))
    fl = rng.integers(0, NF, 14).astype(np.int64); fl[1] = fl[0]; lens = np.array([3, 5, 2, 4]); base = rng.standard_normal(4); y = rng.random(4); wt = np.ones(4)
    _, g = net.grads(fl, lens, base, y, wt); worst = 0
    for k in net.ps:
        P = getattr(net, k); idx = [tuple(rng.integers(0, n) for n in P.shape) for _ in range(4)]
        if k == 'W1': idx = [(int(fl[0]), 3), (int(fl[5]), 7)]
        for i in idx:
            o = P[i]; P[i] = o + 1e-6; l1 = net.grads(fl, lens, base, y, wt)[0]; P[i] = o - 1e-6; l2 = net.grads(fl, lens, base, y, wt)[0]; P[i] = o
            num = (l1 - l2) / 2e-6; worst = max(worst, abs(num - g[k][i]) / max(1e-9, abs(num) + abs(g[k][i])))
    return worst

if __name__ == '__main__':
    if sys.argv[1] == 'gradcheck': print('傾きの確かめ:', gradcheck()); sys.exit()
    d, outd = sys.argv[1], sys.argv[2]; os.makedirs(outd, exist_ok=True)
    t0 = time.time(); flat, off, sc, res, cnt, val = load(d); N = len(sc)
    print(f'局面 {N}（検証 {val.sum()}）、入力の平均 {len(flat) / N:.1f} 個、読み込み {time.time() - t0:.0f} 秒', flush=True)
    tr = ~val
    Ks = np.arange(100, 2001, 10, dtype=np.float32)
    K = float(Ks[int(np.argmin([float((cnt[tr] * (sig(sc[tr] / k) - res[tr]) ** 2).sum()) for k in Ks]))])
    if os.environ.get('KFIX'): K = float(os.environ['KFIX'])   # K を決めて使う（前の重みを測るとき、2026-11-23）
    print('K =', K, flush=True)
    base = (sc / K).astype(np.float32); wt = np.minimum(cnt, 20).astype(np.float32)
    if TEACH:
        tc = load.teach; KT = float(Ks[int(np.argmin([float((cnt[tr] * (sig(tc[tr] / k) - res[tr]) ** 2).sum()) for k in Ks]))])
        print('先生の点数の K =', KT, flush=True)
        y = (LAM * sig(tc / KT) + (1 - LAM) * res).astype(np.float32)
    else:
        y = (LAM * sig(base) + (1 - LAM) * res).astype(np.float32)
    net = Net(); idx = np.where(tr)[0]; vidx = np.where(val)[0]; hist = []; best = None
    # INIT＝前の重み（json）から始める。PRUNE＝n なら、1 層目のニューロンを「平均の出力 × 2 層目へつながる重みの大きさ」で並べて上位 n 個だけ残す（もじゃカット、2026-11-22）
    if os.environ.get('INIT'):
        J = json.load(open(os.environ['INIT']))
        W1 = np.array(J['W1'], np.float32); b1 = np.array(J['b1'], np.float32); W2 = np.array(J['W2'], np.float32)
        net.b2 = np.array(J['b2'], np.float32); net.W3 = np.array(J['W3'], np.float32)[:, None]; net.b3 = np.array([J['b3']], np.float32)
        if os.environ.get('PRUNE'):
            n_keep = int(os.environ['PRUNE']); samp = rng.choice(idx, 100000, replace=False); fl, ln = take(flat, off, samp)
            z1 = np.add.reduceat(W1[fl], np.concatenate([[0], np.cumsum(ln)[:-1]]), axis=0) + b1; a1 = np.clip(z1, 0, 1)
            imp = a1.mean(0) * np.linalg.norm(W2, axis=1); keep = np.sort(np.argsort(-imp)[:n_keep])
            print('はたらきの大きさ（上位 5・下位 5）:', np.round(np.sort(imp)[::-1][:5], 4).tolist(), np.round(np.sort(imp)[:5], 4).tolist(), ' 0 より大きい割合の平均', round(float((a1 > 0).mean()), 3), flush=True)
            W1, b1, W2 = W1[:, keep], b1[keep], W2[keep]
        assert W1.shape[1] == H1, ('H1 と重みの数が合わない', W1.shape)
        net.W1, net.b1, net.W2 = W1, b1, W2
        net.m = {k: np.zeros_like(getattr(net, k)) for k in net.ps}; net.v = {k: np.zeros_like(getattr(net, k)) for k in net.ps}
    def vpred():
        out = []
        for i in range(0, len(vidx), 32768):
            b = vidx[i:i + 32768]; fl, ln = take(flat, off, b); out.append(sig(net.fwd(fl, ln, base[b])[0]))
        return np.concatenate(out)
    wv = cnt[val]; e_sc = float((wv * (sig(base[val]) - res[val]) ** 2).sum() / wv.sum())
    e_const = float((wv * (float((cnt[tr] * res[tr]).sum() / cnt[tr].sum()) - res[val]) ** 2).sum() / wv.sum())
    pv0 = vpred(); e0 = float((wv * (pv0 - res[val]) ** 2).sum() / wv.sum())
    print(json.dumps({'epoch': 0, 'nn_vs_result': e0, 'score_vs_result': e_sc, 'const_vs_result': e_const}), flush=True)
    # 学ぶ前の重みも「一番よかったところ」の候補にする（EPOCHS=0 なら、前の重みを今のデータで測るだけ。2026-11-23）
    best = (e0, 0, {k: getattr(net, k).copy() for k in net.ps}, pv0)
    # 1 回（全部の局面をひととおり）を EV 回に分けて、そのたびに検証する。一番よかったところの重みを残す
    nbat = (len(idx) + BS - 1) // BS; marks = set(int(nbat * (j + 1) / EV) for j in range(EV))
    for ep in range(EPOCHS):
        lr = LR * (0.5 ** (ep // 2)); rng.shuffle(idx); tl = 0; nb = 0; t1 = time.time()
        for bi, i in enumerate(range(0, len(idx), BS)):
            b = idx[i:i + BS]; fl, ln = take(flat, off, b); L, g = net.grads(fl, ln, base[b], y[b], wt[b])
            if WD > 0: g['W1'] = g['W1'] + WD * net.W1; g['W2'] = g['W2'] + WD * net.W2
            net.step(g, lr); tl += L; nb += 1
            if bi + 1 in marks:
                pv = vpred(); e = float((wv * (pv - res[val]) ** 2).sum() / wv.sum()); at = round(ep + (bi + 1) / nbat, 2)
                m = {'epoch': at, 'nn_vs_result': e, 'score_vs_result': e_sc, 'const_vs_result': e_const, 'train_loss': tl / nb, 'sec': round(time.time() - t1)}
                hist.append(m); print(json.dumps(m), flush=True)
                if best is None or e < best[0]: best = (e, at, {k: getattr(net, k).copy() for k in net.ps}, pv)
        print(f'学び {ep + 1}/{EPOCHS} 件 終わり', file=sys.stderr, flush=True)
    for k, v in best[2].items(): setattr(net, k, v)
    pv = best[3]; table = []
    for lo in range(-1000, 1000, 100):
        mk = (sc[val] >= lo) & (sc[val] < lo + 100)
        if mk.sum() < 50: continue
        w = cnt[val][mk]
        table.append({'score_from': lo, 'n': int(mk.sum()), 'result': float((w * res[val][mk]).sum() / w.sum()), 'score_says': float((w * sig(base[val][mk])).sum() / w.sum()), 'nn_says': float((w * pv[mk]).sum() / w.sum())})
    summ = {'tag': TAG, 'positions': int(N), 'val': int(val.sum()), 'K': K, 'lam': LAM, 'best_epoch': best[1], 'best_nn_vs_result': best[0], 'score_vs_result': e_sc, 'const_vs_result': e_const, 'hist': hist, 'calibration': table}
    if os.environ.get('PROBDIR'):
        # 問題集の局面（センウセレト3世・セティ1世）：ろけっとの点数から出した見込みと、NN の見込み
        pf, po, ps_, _, _, _ = load(os.environ['PROBDIR']); ids = open(os.path.join(os.environ['PROBDIR'], 'ids.txt')).read().split()
        pb = (ps_ / K).astype(np.float32); allp = np.arange(len(ps_)); fl, ln = take(pf, po, allp); pn = sig(net.fwd(fl, ln, pb)[0])
        summ['problems'] = [{'id': i_, 'score': float(s_), 'score_says': float(sig(b_)), 'nn': float(n_)} for i_, s_, b_, n_ in zip(ids, ps_, pb, pn)]
    json.dump(summ, open(os.path.join(outd, f'train_{TAG}.json'), 'w'), ensure_ascii=False, indent=1)
    json.dump({'arch': [NF, H1, H2, 1], 'K': K, 'residual': True, 'W1': net.W1.round(6).tolist(), 'b1': net.b1.round(6).tolist(), 'W2': net.W2.round(6).tolist(), 'b2': net.b2.round(6).tolist(), 'W3': net.W3[:, 0].round(6).tolist(), 'b3': float(net.b3[0])}, open(os.path.join(outd, f'net_{TAG}.json'), 'w'))
    print('終わり：', json.dumps({k: summ[k] for k in ['tag', 'K', 'lam', 'best_epoch', 'best_nn_vs_result', 'score_vs_result', 'const_vs_result']}))
