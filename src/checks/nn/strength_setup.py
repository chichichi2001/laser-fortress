# 200 ms の探索だけのエンジンに対する強さを配置ごとに出す（2026-12-05、v43 への査読の指摘を受けてあとから足した探索的な分析。凍結した strength_table.py は「配置ごとの Elo は出さない」としていた）。
# python3 strength_setup.py <棋譜のフォルダ> > ../runs_local/strength_setup.json
#   データと点の数え方は strength_table.py と同じ（g200_* と s1000v200_*、開始＝（配置、seed）、開始の点は 2 局の平均、Elo＝−400 log10(1/s − 1)）。
#   配置ごとに、その配置の 630 の開始だけを使う。区間：random.seed(1) のあと 4,000 回、配置の順は classic・imhotep・dynasty、
#   配置ごとに開始を seed の小さい順に並べ、random.choice で開始の数だけ引き直す。並べて 0 から数えて 100 番と 3,899 番。
#   負けの数：ネットワーク版側・1 秒側それぞれの A の負け（score 0）の局数。
import json, sys, os, math, random, collections
src = sys.argv[1]
SETUPS = ['classic', 'imhotep', 'dynasty']; SEEDS = ['34', '35', '36']
def load(pre):
    pts, loss = {}, collections.Counter()
    for st in SETUPS:
        for sd in SEEDS:
            by = collections.defaultdict(dict)
            for l in open(os.path.join(src, f'{pre}_{st}_s{sd}.games.jsonl')):
                r = json.loads(l); by[r['seed']][r['a_silver']] = r['score']; loss[st] += r['score'] == 0
            assert len(by) == 210 and all(len(v) == 2 for v in by.values())
            for k, v in by.items(): pts[(st, k)] = (v[True] + v[False]) / 2
    return pts, loss
N, lossN = load('g200'); S, lossS = load('s1000v200')
assert set(N) == set(S)
elo = lambda s: -400 * math.log10(1 / s - 1)
def stats(keys):
    en = elo(sum(N[k] for k in keys) / len(keys)); es = elo(sum(S[k] for k in keys) / len(keys))
    return es - en, en, es
random.seed(1); out = {}
for st in SETUPS:
    keys = sorted(k for k in N if k[0] == st); B = []
    for _ in range(4000):
        B.append(stats([random.choice(keys) for _ in keys]))
    pt = stats(keys); o = {'openings': len(keys), 'games_per_side': 2 * len(keys)}
    for i, name in enumerate(['D', 'elo_network_vs_s200', 'elo_s1000_vs_s200']):
        v = sorted(b[i] for b in B); o[name] = dict(point=round(pt[i], 1), lo=round(v[100], 1), hi=round(v[3899], 1))
    o['losses'] = {'network': lossN[st], 's1000': lossS[st]}
    out[st] = o
print(json.dumps(out, ensure_ascii=False, indent=1))
