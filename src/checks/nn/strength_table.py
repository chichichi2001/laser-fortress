# docs/strength200.md の数を出す（2026-12-04、対局の前に書いて凍結した）。
# python3 strength_table.py <棋譜のフォルダ> > ../runs_local/strength_table.json
#   ネットワーク版側：g200_<配置>_s<34|35|36>.games.jsonl（A＝NN 版 200 ms、B＝探索だけ 200 ms）。
#   1 秒側：s1000v200_<配置>_s<34|35|36>.games.jsonl（A＝探索だけ 1,000 ms、B＝探索だけ 200 ms）。
#   点は A から見た rs_sprt.js の score（勝ち 1、引き分け 0.5、負け 0）。開始＝（配置、seed）。1 つの開始の 2 局（色の入れ替え）の平均がその開始の点。
#   Elo＝−400 log10(1/s − 1)、s は開始の点の平均。D＝Elo(1 秒側) − Elo(ネットワーク版側)。
#   区間：配置の中で開始を重複ありで引き直し（配置ごとの開始の数を保つ）、1 回の標本で両方の側を同じ開始で数える。
#     random.seed(1) のあと 4,000 回、配置の順は classic・imhotep・dynasty、開始は seed の小さい順、random.choice で引く。並べて 0 から数えて 100 番と 3,899 番。
#   答え：下の端 > 0 ならア、区間が 0 を含めば（端がちょうど 0 も）イ、上の端 < 0 ならウ。
#   確かめ（外れたら止まる）：両方の側の 9 ファイルがそろい、どれも 420 局、どの開始にも両方の色の局がちょうど 1 局ずつ、2 つの側の開始の集まりが同じ。
#   記録：配置ごとの depth_b（探索だけ 200 ms 側の平均の深さ）を両方の側で並べる（差が 0.3 手を超えたら限界の節に書く）。配置ごとの Elo は出さない。
import json, sys, os, math, random, collections
src = sys.argv[1]
SETUPS = ['classic', 'imhotep', 'dynasty']; SEEDS = ['34', '35', '36']
def load(pre):
    pts, dep = {}, collections.defaultdict(list)
    for st in SETUPS:
        for sd in SEEDS:
            f = os.path.join(src, f'{pre}_{st}_s{sd}.games.jsonl')
            R = [json.loads(l) for l in open(f)]
            assert len(R) == 420, f
            by = collections.defaultdict(dict)
            for r in R:
                assert r['a_silver'] not in by[r['seed']], (f, r['seed'])
                by[r['seed']][r['a_silver']] = r['score']; dep[st].append(r['depth_b'])
            assert all(len(v) == 2 for v in by.values()) and len(by) == 210, f
            for k, v in by.items(): pts[(st, k)] = (v[True] + v[False]) / 2
    return pts, {st: round(sum(v) / len(v), 3) for st, v in dep.items()}
N, depN = load('g200'); S, depS = load('s1000v200')
assert set(N) == set(S)
elo = lambda s: -400 * math.log10(1 / s - 1)
def stats(keys):
    sn = sum(N[k] for k in keys) / len(keys); ss = sum(S[k] for k in keys) / len(keys)
    return elo(ss) - elo(sn), elo(sn), elo(ss)
by_setup = {st: sorted(k for k in N if k[0] == st) for st in SETUPS}
allk = [k for st in SETUPS for k in by_setup[st]]
random.seed(1); B = []
for _ in range(4000):
    q = [random.choice(by_setup[st]) for st in SETUPS for _ in by_setup[st]]
    B.append(stats(q))
def ci(i):
    v = sorted(b[i] for b in B); return v[100], v[3899]
pt = stats(allk); out = {'n_openings': len(allk), 'games_per_side': 2 * len(allk)}
for i, name in enumerate(['D', 'elo_network_vs_s200', 'elo_s1000_vs_s200']):
    lo, hi = ci(i); out[name] = dict(point=round(pt[i], 1), lo=round(lo, 1), hi=round(hi, 1))
lo, hi = ci(0); out['answer_Q69'] = 'ア' if lo > 0 else ('ウ' if hi < 0 else 'イ')
out['depth_b'] = {st: {'g200': depN[st], 's1000v200': depS[st], 'diff': round(depS[st] - depN[st], 3)} for st in SETUPS}
print(json.dumps(out, ensure_ascii=False, indent=1))
