# 要塞の局面での勝ち・引き分け（80 手で決着しないものを含む）・負けと、攻める側の点の差（2026-11-27、二度目の Fable の査読の求めに答えて）。
# python3 wdl_table.py <buhen_positions.jsonl> <buhen_valid.json> <357 の runs> <fadv_positions.jsonl> <617 の runs>
#   357：ctl_table.py と同じ局面（buhen_valid.json の ok と人の局面すべて）とまとまり。617：fadv_table.py と同じ。
#   攻め手：NN 版 200 ms、探索だけ 200 ms・1 秒・3 秒。点は攻める側から見たもの（勝ち 1、引き分けと決着なし 1/2、負け 0）。
#   区間：NN 版 200 ms の点 − その攻め手の点を、まとまりで選び直す（局面の番号の順、パーセンタイル法、4,000 回、random.seed(1)）。
import json, sys, random, glob, os
pos357f, validf, runs357, pos617f, runs617 = sys.argv[1:6]
def load(runs, pat, att):
    d = {}
    for f in sorted(glob.glob(os.path.join(runs, pat))):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att: d[r['pi']] = r
    return d
def table(pos, keep, A, gkey):
    par = {}
    def f(x):
        while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
        return x
    for p in keep:
        g = gkey(pos[p]); b = ('B', pos[p]['setup'], ' '.join(pos[p]['moves'])); par[f(('P', p))] = f(g); par[f(b)] = f(g)
    groups = {}
    for p in keep: groups.setdefault(f(('P', p)), []).append(p)
    G = list(groups.values())
    sc = lambda d, q: sum(d[p]['score'] for p in q) / len(q)
    out = dict(n=len(keep), groups=len(G))
    for k, d in A.items():
        o = dict(win=sum(d[p]['score'] == 1 for p in keep), draw=sum(d[p]['score'] == 0.5 for p in keep), loss=sum(d[p]['score'] == 0 for p in keep), score=round(sc(d, keep), 3))
        if k != 'nn200':
            random.seed(1); B = []
            for _ in range(4000):
                q = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(sc(A['nn200'], q) - sc(d, q))
            B.sort(); o['nn200_minus'] = [round(sc(A['nn200'], keep) - sc(d, keep), 3), round(B[100], 3), round(B[3899], 3)]
        out[k] = o
    return out
pos = {json.loads(l)['pi']: json.loads(l) for l in open(pos357f)}
valid = set(json.load(open(validf))['ok'])
keep = sorted(p for p in pos if pos[p]['tier'] == 'hito' or p in valid)
A = {'nn200': load(runs357, 'buhen_play2_part*.jsonl', 'nn'), 'so200': load(runs357, 'buhen_play2_part*.jsonl', 'rocket'),
     'so1000': load(runs357, 'buhen_ctl1000_part*.jsonl', 'rocket'), 'so3000': load(runs357, 'buhen_ctl3000_part*.jsonl', 'rocket')}
for k, d in A.items(): assert all(p in d for p in keep), k
res = {'set357': table(pos, keep, A, lambda x: ('G', x['src'].split('_')[0]) if x['tier'] == 'hito' else ('G', x['src']))}
pos = {json.loads(l)['pi']: json.loads(l) for l in open(pos617f)}
keep = sorted(pos)
A = {'nn200': load(runs617, 'fadv_play_part*.jsonl', 'nn'), 'so200': load(runs617, 'fadv_play_part*.jsonl', 'rocket'),
     'so1000': load(runs617, 'fadv_ctl1000_part*.jsonl', 'rocket'), 'so3000': load(runs617, 'fadv_ctl3000_part*.jsonl', 'rocket')}
for k, d in A.items(): assert all(p in d for p in keep), k
res['set617'] = table(pos, keep, A, lambda x: ('G', x['src']))
print(json.dumps(res, ensure_ascii=False, indent=1))
