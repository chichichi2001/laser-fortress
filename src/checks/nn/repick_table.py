# 選び直しの実験（docs/reselection.md）の数を出す（2026-12-03、段階 2 の対局の前に書いて凍結した）。
# python3 repick_table.py <data/repick_positions.jsonl> <runs のフォルダ> > ../runs_local/repick_table.json
#   崩す割合：どちらの光で取られても「崩れた」と数える（表 3 と同じ）。局面の数で割る。
#   攻め手：NN 版 200 ms（repick_play の att=nn）、探索だけ 200 ms（repick_play の att=rocket）、記録だけの探索だけ 1 秒（repick_ctl1000）。att_ms も確かめる。
#   g(層)：層の局面すべての崩す割合の NN 版 − 探索だけ 200 ms（配置で重みづけしない）。
#   D：配置ごとの g(S, 配置) − g(N, 配置) を 3 つの配置で等しい重みで平均。選び直しの標本で、ある配置のどちらかの層が 0 局面なら、その回はその配置を抜いて平均。
#   区間：群＝同じもとの対局・同じ局面（配置と手順）・同じ開始（配置と開始の 4 手）のどれかでつながる局面のまとまり（層をまたいでもよい）。
#     すべての群を 1 つの袋に入れ（局面の番号の順に初めて出た順）、random.seed(1) のあと 4,000 回、群の数だけ random.choice で引き、
#     その 1 回の標本から g(N)・g(S)・D をすべて出す。並べて 0 から数えて 100 番と 3,899 番。
#   答え：下の端 > 0 ならア、区間が 0 を含めば（端がちょうど 0 も）イ、上の端 < 0 ならウ。
#   記録だけ（探索的）：配置で重みづけしない D、層 × 配置の表、1 秒の攻め手、攻める側の光で崩した割合、勝ち・負け、駒得ごとの局面の数。
import json, sys, random, glob, os, collections
posf, runs = sys.argv[1:3]
pos = {json.loads(l)['pi']: json.loads(l) for l in open(posf)}
def load(pat, att, ms):
    d = {}
    for f in sorted(glob.glob(os.path.join(runs, pat))):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att:
                assert r['att_ms'] == ms and r['pi'] not in d, (f, r['pi'])
                d[r['pi']] = r
    return d
A = {'nn200': load('repick_play_part*.jsonl', 'nn', 200), 'so200': load('repick_play_part*.jsonl', 'rocket', 200),
     'so1000': load('repick_ctl1000_part*.jsonl', 'rocket', 1000)}
keep = sorted(pos)
for k, d in A.items(): assert sorted(d) == keep, k + ' の局面が合わない'
par = {}
def f(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
for p in keep:
    e = pos[p]; a = f(('P', p))
    for k in (('G', e['src']), ('B', e['setup'], ' '.join(e['moves'])), ('O', e['open4'])): par[f(k)] = a
SETUPS = ['classic', 'imhotep', 'dynasty']
br = {k: {p: 1 if d[p]['broken'] else 0 for p in keep} for k, d in A.items()}
def rate(k, q): return sum(br[k][p] for p in q) / len(q) if q else None
def g_of(q): return rate('nn200', q) - rate('so200', q) if q else None
def stats(q):
    L = {'N': [p for p in q if pos[p]['layer'] == 'N'], 'S': [p for p in q if pos[p]['layer'] == 'S']}
    ds = []
    for s in SETUPS:
        a = [p for p in L['S'] if pos[p]['setup'] == s]; b = [p for p in L['N'] if pos[p]['setup'] == s]
        if a and b: ds.append(g_of(a) - g_of(b))
    return g_of(L['N']), g_of(L['S']), sum(ds) / len(ds), g_of(L['S']) - g_of(L['N'])
groups = {}
for p in keep: groups.setdefault(f(('P', p)), []).append(p)
G = list(groups.values()); random.seed(1); B = []
for _ in range(4000):
    q = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(stats(q))
def ci(i):
    v = sorted(b[i] for b in B); return v[100], v[3899]
def ans(lo, hi): return 'ア' if lo > 0 else ('ウ' if hi < 0 else 'イ')
pt = stats(keep); out = dict(n_positions=len(keep), n_groups=len(G), cross_layer_groups=sum(1 for g in G if len({pos[p]['layer'] for p in g}) > 1))
for i, name, q in ((0, 'g_N', 'Q66'), (1, 'g_S', 'Q67'), (2, 'D', 'Q68')):
    lo, hi = ci(i); out[name] = dict(point=round(100 * pt[i], 1), lo=round(100 * lo, 1), hi=round(100 * hi, 1), answer=ans(lo, hi), question=q)
lo, hi = ci(3); out['explore_D_unweighted'] = dict(point=round(100 * pt[3], 1), lo=round(100 * lo, 1), hi=round(100 * hi, 1))
tab = {}
for lay in ('N', 'S'):
    for s in SETUPS + ['all']:
        q = [p for p in keep if pos[p]['layer'] == lay and (s == 'all' or pos[p]['setup'] == s)]
        row = dict(n=len(q))
        for k, d in A.items():
            row[k] = dict(broken=round(100 * rate(k, q), 1), by_att=round(100 * sum(d[p]['broken'] and d[p]['brokenBy'] == 'att' for p in q) / len(q), 1),
                          win=sum(d[p]['score'] == 1 for p in q), loss=sum(d[p]['score'] == 0 for p in q))
        row['adv'] = dict(collections.Counter(min(pos[p]['adv'], 3) for p in q))
        tab[lay + ':' + s] = row
out['explore_table'] = tab
print(json.dumps(out, ensure_ascii=False, indent=1))
