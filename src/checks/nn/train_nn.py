# NN 版の段階 2：小さな NN を学ばせる（2026-11-21）
#   python3 checks/nn/train_nn.py <組の置き場（chunk_*.tsv）> <出力の置き場> [問題の盤.tsv]
# numpy だけで書く（Colab の CPU で回す。手元でも同じものが動く）。
# 入力：手番の側から見た盤。赤の手番の局面は、盤を 180 度回して色を入れ替え、向きを 2 つ回す（ゲームの決まりはこの入れ替えでぴったり同じになる。
#   Rust の深さ 3 の点数とその場の評価が 263 局面すべてで同じことを確かめた）。マスごとに「駒の種類 5 × 自分か相手か 2 × 向き 4」＝40 通り、80 マスで 3,200 個の 0/1。
# NN：3,200 → 128（0〜1 で切る）→ 32（0〜1 で切る）→ 1。出力は「手番の側の期待得点」（勝ち 1、引き分け 0.5、負け 0）の logit。
# 答え：λ×sigmoid(深さ 4 の点数 / K) ＋ (1−λ)×その局面を通った局の得点（λ＝0.5）。K は点数と結果がいちばん合うように探す。点数は ±2,000 で切る（詰みの点数もここに入る）。
# 検証用：盤の文字列の CRC で 20 個に 1 個を取り分ける（学びには使わない）。
import sys, os, glob, json, zlib, time
import numpy as np
LAM = float(os.environ.get('LAM', '0.5')); EPOCHS = int(os.environ.get('EPOCHS', '12')); BS = int(os.environ.get('BS', '8192'))
H1, H2 = 128, 32; NF = 3200; PAD = NF; MAXA = 32
SHUF = os.environ.get('SHUFFLE_LABELS') == '1'   # 動作の確かめ用：答えをでたらめに並べ替える
rng = np.random.default_rng(20261121)
# VALSET＝ファイル（「盤<TAB>手番」の一覧）を渡すと、その局面を検証用にする（局を丸ごと取り分ける。hold_split.js）
HOLD = set(l.rstrip('\n') for l in open(os.environ['VALSET'])) if os.environ.get('VALSET') else None

def feats(hexb, turn):
    a = [int(hexb[2*q:2*q+2], 16) for q in range(80)]
    out = []
    for q in range(80):
        c = a[q]
        if not c: continue
        t, p, o = c >> 4, (c >> 2) & 3, c & 3
        if turn == 1: q2, p2, o2 = 79 - q, 1 - p, (o + 2) % 4
        else: q2, p2, o2 = q, p, o
        out.append(q2 * 40 + (t - 1) * 8 + p2 * 4 + o2)
    out += [PAD] * (MAXA - len(out))
    return out

def load(d):
    X, sc, res, cnt, val, bucket = [], [], [], [], [], []
    for f in sorted(glob.glob(os.path.join(d, 'chunk_*.tsv'))):
        for l in open(f):
            s, b, t, n, p, w, dr, lo, s4, st = l.rstrip('\n').split('\t')
            if s4 == 'none': continue
            w, dr, lo = int(w), int(dr), int(lo); k = w + dr + lo
            if k == 0: continue
            X.append(feats(b, int(t))); sc.append(max(-2000.0, min(2000.0, float(s4)))); res.append((w + 0.5 * dr) / k); cnt.append(k)
            val.append((b + '\t' + t) in HOLD if HOLD is not None else zlib.crc32(b.encode() + t.encode()) % 20 == 0)
    return np.array(X, np.int32), np.array(sc, np.float32), np.array(res, np.float32), np.array(cnt, np.float32), np.array(val, bool)

sig = lambda x: 1.0 / (1.0 + np.exp(-x))

class Net:
    def __init__(s):
        s.W1 = (rng.standard_normal((NF + 1, H1)) * 0.05).astype(np.float32); s.W1[PAD] = 0
        s.b1 = np.full(H1, 0.1, np.float32)
        s.W2 = (rng.standard_normal((H1, H2)) * (1 / np.sqrt(H1))).astype(np.float32); s.b2 = np.zeros(H2, np.float32)
        s.W3 = (rng.standard_normal((H2, 1)) * (1 / np.sqrt(H2))).astype(np.float32); s.b3 = np.zeros(1, np.float32)
        s.ps = ['W1', 'b1', 'W2', 'b2', 'W3', 'b3']
        s.m = {k: np.zeros_like(getattr(s, k)) for k in s.ps}; s.v = {k: np.zeros_like(getattr(s, k)) for k in s.ps}; s.t = 0
    def fwd(s, X):
        z1 = s.W1[X].sum(1) + s.b1; a1 = np.clip(z1, 0, 1)
        z2 = a1 @ s.W2 + s.b2; a2 = np.clip(z2, 0, 1)
        out = (a2 @ s.W3 + s.b3)[:, 0]
        return out, (X, z1, a1, z2, a2)
    def grads(s, X, y, wt):
        out, (X, z1, a1, z2, a2) = s.fwd(X); p = sig(out)
        L = (wt * (p - y) ** 2).sum() / wt.sum()
        g_out = (2 * wt * (p - y) * p * (1 - p) / wt.sum())[:, None]
        g = {'W3': a2.T @ g_out, 'b3': g_out.sum(0)}
        g_a2 = g_out @ s.W3.T; g_z2 = g_a2 * ((z2 > 0) & (z2 < 1))
        g['W2'] = a1.T @ g_z2; g['b2'] = g_z2.sum(0)
        g_a1 = g_z2 @ s.W2.T; g_z1 = (g_a1 * ((z1 > 0) & (z1 < 1))).astype(s.W1.dtype)
        g['b1'] = g_z1.sum(0)
        gW1 = np.zeros_like(s.W1); np.add.at(gW1, X.reshape(-1), np.repeat(g_z1, X.shape[1], axis=0)); gW1[PAD] = 0
        g['W1'] = gW1
        return L, g
    def step(s, g, lr):
        s.t += 1; b1, b2 = 0.9, 0.999
        for k in s.ps:
            s.m[k] = b1 * s.m[k] + (1 - b1) * g[k]; s.v[k] = b2 * s.v[k] + (1 - b2) * g[k] ** 2
            mh = s.m[k] / (1 - b1 ** s.t); vh = s.v[k] / (1 - b2 ** s.t)
            setattr(s, k, (getattr(s, k) - lr * mh / (np.sqrt(vh) + 1e-8)).astype(getattr(s, k).dtype))
        s.W1[PAD] = 0
    def predict(s, X, bs=65536):
        return np.concatenate([sig(s.fwd(X[i:i + bs])[0]) for i in range(0, len(X), bs)])

def gradcheck():
    global NF, PAD
    net = Net(); X = rng.integers(0, NF, (5, 6)).astype(np.int32); X[:, -1] = PAD; X[0, 1] = X[0, 0]
    for k in net.ps: setattr(net, k, getattr(net, k).astype(np.float64))
    y = rng.random(5); wt = np.ones(5)
    _, g = net.grads(X, y, wt); worst = 0
    for k in net.ps:
        P = getattr(net, k); idx = [tuple(rng.integers(0, n) for n in P.shape) for _ in range(5)]
        if k == 'W1': idx = [(int(X[0, 0]), 3), (int(X[1, 2]), 7)]
        for i in idx:
            o = P[i]; P[i] = o + 1e-6; l1 = net.grads(X, y, wt)[0]; P[i] = o - 1e-6; l2 = net.grads(X, y, wt)[0]; P[i] = o
            num = (l1 - l2) / 2e-6; worst = max(worst, abs(num - g[k][i]) / max(1e-6, abs(num) + abs(g[k][i])))
    return worst

if __name__ == '__main__':
    if sys.argv[1] == 'gradcheck': print('傾きの確かめ（数値で出した傾きとの相対差の最大）:', gradcheck()); sys.exit()
    d, outd = sys.argv[1], sys.argv[2]; os.makedirs(outd, exist_ok=True)
    t0 = time.time(); X, sc, res, cnt, val = load(d)
    print(f'局面 {len(X)}（検証 {val.sum()}）、読み込み {time.time() - t0:.0f} 秒', flush=True)
    if SHUF: res = rng.permutation(res); sc = rng.permutation(sc)
    tr = ~val
    # K：sigmoid(点数 / K) が、学び用の局の得点にいちばん合う K（局の数で重みづけ）
    Ks = np.arange(100, 2001, 10, dtype=np.float32)
    errs = [float((cnt[tr] * (sig(sc[tr] / k) - res[tr]) ** 2).sum() / cnt[tr].sum()) for k in Ks]
    K = float(Ks[int(np.argmin(errs))]); print('K =', K, flush=True)
    y = (LAM * sig(sc / K) + (1 - LAM) * res).astype(np.float32)
    wt = np.minimum(cnt, 20).astype(np.float32)   # 何局にも出た局面は少し重く（20 局で頭打ち）
    net = Net(); idx = np.where(tr)[0]; hist = []
    def vmetrics():
        pv = net.predict(X[val]); w = cnt[val]
        return {'nn_vs_result': float((w * (pv - res[val]) ** 2).sum() / w.sum()),
                'score_vs_result': float((w * (sig(sc[val] / K) - res[val]) ** 2).sum() / w.sum()),
                'nn_vs_target': float((w * (pv - y[val]) ** 2).sum() / w.sum()),
                'const_vs_result': float((w * (float((cnt[tr] * res[tr]).sum() / cnt[tr].sum()) - res[val]) ** 2).sum() / w.sum())}
    for ep in range(EPOCHS):
        lr = 1e-3 * (0.5 ** (ep // 4)); rng.shuffle(idx); tl = 0; nb = 0; t1 = time.time()
        for i in range(0, len(idx), BS):
            b = idx[i:i + BS]; L, g = net.grads(X[b], y[b], wt[b]); net.step(g, lr); tl += L; nb += 1
        m = vmetrics(); m.update(epoch=ep + 1, train_loss=float(tl / nb), sec=round(time.time() - t1)); hist.append(m)
        print(json.dumps(m, ensure_ascii=False), flush=True)
        print(f'学び {ep + 1}/{EPOCHS} 件 終わり', file=sys.stderr, flush=True)
    # 点数ごとの見比べ（検証用の局面）：ろけっとの点数の 100 点刻みごとに、本当の局の得点・ろけっとの点数から見た得点・NN の得点
    pv = net.predict(X[val]); table = []
    for lo in range(-1000, 1000, 100):
        mk = (sc[val] >= lo) & (sc[val] < lo + 100)
        if mk.sum() < 50: continue
        w = cnt[val][mk]
        table.append({'score_from': lo, 'n': int(mk.sum()), 'result': float((w * res[val][mk]).sum() / w.sum()),
                      'score_says': float((w * sig(sc[val][mk] / K)).sum() / w.sum()), 'nn_says': float((w * pv[mk]).sum() / w.sum())})
    summ = {'positions': int(len(X)), 'val': int(val.sum()), 'K': K, 'lam': LAM, 'epochs': EPOCHS, 'hist': hist, 'calibration': table,
            'shuffled_labels': SHUF}
    # 問題集の局面（センウセレト3世・セティ1世）：NN の得点
    if len(sys.argv) > 3 and os.path.exists(sys.argv[3]):
        pr = []
        for l in open(sys.argv[3]):
            i_, b, t = l.rstrip('\n').split('\t'); pr.append((i_, feats(b, int(t))))
        pp = net.predict(np.array([f for _, f in pr], np.int32))
        summ['problems'] = [{'id': i_, 'nn': float(v), 'nn_cp': float(K * np.log(v / (1 - v)))} for (i_, _), v in zip(pr, pp)]
    json.dump(summ, open(os.path.join(outd, 'train_v1.json'), 'w'), ensure_ascii=False, indent=1)
    net_out = {'arch': [NF, H1, H2, 1], 'K': K, 'clip': [0, 1], 'input': '手番の側から見た盤（赤の手番は 180 度回して色を入れ替え、向きを 2 つ回す）。マス q（0〜79）の駒（種類 t＝1〜5、自分 0／相手 1、向き o）→ q*40+(t-1)*8+p*4+o',
               'W1': net.W1[:NF].round(6).tolist(), 'b1': net.b1.round(6).tolist(), 'W2': net.W2.round(6).tolist(), 'b2': net.b2.round(6).tolist(),
               'W3': net.W3[:, 0].round(6).tolist(), 'b3': float(net.b3[0])}
    json.dump(net_out, open(os.path.join(outd, 'net_v1.json'), 'w'))
    print('終わり：', json.dumps({k: summ[k] for k in ['positions', 'val', 'K']}), json.dumps(hist[-1]))
