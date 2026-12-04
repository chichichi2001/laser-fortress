# Fortress positions with the attacker ahead (Section 5.4): break rates, wins and losses for four attackers, with grouped bootstrap intervals (written before the games were played).
# python3 fadv_table.py <fadv_positions.jsonl> <runs のフォルダ>
#   崩す割合：どちらの光で取られても「崩れた」と数える（表 3 と同じ）。攻める側の光だけで数えた割合と、勝ち・負けも出す。
#   攻め手：NN 版 200 ms（fadv_play の att=nn）、探索だけ 200 ms（fadv_play の att=rocket）、探索だけ 1 秒（fadv_ctl1000）、3 秒（fadv_ctl3000）。局面の番号でつなぐ。
#   区間：もとの対局が同じか、配置と手順が同じ局面をまとめたまとまりを選び直す。局面の番号の順、パーセンタイル法、4,000 回、random.seed(1)。
#   探索的：駒得 2 枚以上の局面だけ、初期配置ごと。
import json, sys, random, glob, os
posf, runs = sys.argv[1:3]
pos = {json.loads(l)['pi']: json.loads(l) for l in open(posf)}
def load(pat, att):
    d = {}
    for f in sorted(glob.glob(os.path.join(runs, pat))):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att: d[r['pi']] = r
    return d
A = {'nn200': load('fadv_play_part*.jsonl', 'nn'), 'so200': load('fadv_play_part*.jsonl', 'rocket'),
     'so1000': load('fadv_ctl1000_part*.jsonl', 'rocket'), 'so3000': load('fadv_ctl3000_part*.jsonl', 'rocket')}
keep = sorted(pos)
for k, d in A.items(): assert all(p in d for p in keep), k + ' の局面が足りない'
par = {}
def f(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
for p in keep:
    g = ('G', pos[p]['src']); b = ('B', pos[p]['setup'], ' '.join(pos[p]['moves'])); par[f(('P', p))] = f(g); par[f(b)] = f(g)
def boot(ps, stat):
    groups = {}
    for p in ps: groups.setdefault(f(('P', p)), []).append(p)
    G = list(groups.values()); random.seed(1); B = []
    for _ in range(4000):
        q = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(stat(q))
    B.sort(); return B[100], B[3899], len(G)
rate = lambda d, q: sum(d[p]['broken'] for p in q) / len(q)
arate = lambda d, q: sum(d[p]['broken'] and d[p]['brokenBy'] == 'att' for p in q) / len(q)
def block(ps):
    o = dict(n=len(ps))
    if not ps: return o
    for k, d in A.items():
        o[k] = dict(broken=round(100 * rate(d, ps), 1), by_att=round(100 * arate(d, ps), 1),
                    win=sum(d[p]['score'] == 1 for p in ps), loss=sum(d[p]['score'] == 0 for p in ps))
    for k in ['so200', 'so1000', 'so3000']:
        st = lambda q, k=k: rate(A['nn200'], q) - rate(A[k], q)
        lo, hi, ng = boot(ps, st)
        o['nn200_minus_' + k] = dict(diff=round(100 * st(ps), 1), lo=round(100 * lo, 1), hi=round(100 * hi, 1), groups=ng)
    return o
out = {'all': block(keep), 'adv2': block([p for p in keep if pos[p]['adv'] >= 2])}
for s in ['classic', 'imhotep', 'dynasty']: out[s] = block([p for p in keep if pos[p]['setup'] == s])
out['distinct'] = len(set((pos[p]['setup'], ' '.join(pos[p]['moves'])) for p in keep))
print(json.dumps(out, ensure_ascii=False, indent=1))
