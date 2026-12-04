# 表 2（v42）の行を出す（2026-12-04、本文の数を表にまとめたときに足した）。
# python3 table2_rows.py <runs のフォルダ> <buhen_valid.json> > ../runs_local/table2_rows.json
#   行：エンジンの 256 局面（以前の Loose・Medium・Hard をまとめたもの）、人の 101 局面、357 局面すべて、攻める側が有利な 617 局面、
#   組にした 582 組の両側（fctl_table.json と同じ数）、選び直しの 2 つの層（repick_table.json と同じ数）。
#   列：崩れた割合（%）。攻め手は NN 版 200 ms・探索だけ 200 ms・1 秒・3 秒。差（NN 版 − 探索だけ 200 ms）の区間は、
#   エンジンの 256 局面だけここで buhen_table.py と同じやり方（同じもとの対局か同じ局面でまとめる、4,000 回、種 1）で出す。ほかの行の区間は既存の出力にある。
import json, sys, glob, os, random
runs, validf = sys.argv[1:3]
D = os.path.dirname(os.path.abspath(__file__))
def load(pats):
    by = {}
    for pat, ms in pats:
        for f in sorted(glob.glob(os.path.join(runs, pat))):
            for l in open(f):
                d = json.loads(l); k = d['att'] if ms == 200 else 's%d' % ms
                by.setdefault(d['pi'], {})[k] = d
    return by
def rates(by, q):
    out = {}
    for k in ('nn', 'rocket', 's1000', 's3000'):
        v = [by[p][k]['broken'] for p in q if k in by[p]]
        if v: out[k] = round(100 * sum(v) / len(v), 1)
    return out
pos = {json.loads(l)['pi']: json.loads(l) for l in open(os.path.join(D, 'data', 'buhen_positions.jsonl'))}
valid = set(json.load(open(validf))['ok'])
by = load([('buhen_play2_part*.jsonl', 200), ('buhen_ctl1000_part*.jsonl', 1000), ('buhen_ctl3000_part*.jsonl', 3000)])
keep = sorted(p for p in by if pos[p]['tier'] == 'hito' or p in valid)
eng = [p for p in keep if pos[p]['tier'] != 'hito']; hum = [p for p in keep if pos[p]['tier'] == 'hito']
par = {}
def f(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
for p in keep:
    s = pos[p]['src']; g = ('G', s.split('_')[0]) if pos[p]['tier'] == 'hito' else ('G', s)
    b = ('B', pos[p]['setup'], ' '.join(pos[p]['moves'])); par[f(('P', p))] = f(g); par[f(b)] = f(g)
groups = {}
for p in eng: groups.setdefault(f(('P', p)), []).append(p)
G = list(groups.values()); random.seed(1); B = []
d = lambda q: (sum(by[p]['nn']['broken'] for p in q) - sum(by[p]['rocket']['broken'] for p in q)) / len(q)
for _ in range(4000):
    q = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(d(q))
B.sort()
out = {'engine256': dict(n=len(eng), **rates(by, eng), diff=round(100 * d(eng), 1), lo=round(100 * B[100], 1), hi=round(100 * B[3899], 1)),
       'human101': dict(n=len(hum), **rates(by, hum)), 'all357': dict(n=len(keep), **rates(by, keep))}
pa = {json.loads(l)['pi'] for l in open(os.path.join(D, 'data', 'fadv_positions.jsonl'))}
bya = load([('fadv_play_part*.jsonl', 200), ('fadv_ctl1000_part*.jsonl', 1000), ('fadv_ctl3000_part*.jsonl', 3000)])
out['ahead617'] = dict(n=len(bya), **rates(bya, sorted(bya)))
print(json.dumps(out, indent=1))
