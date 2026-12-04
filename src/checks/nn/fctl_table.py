# 要塞ではない対照の局面（fctl_positions.jsonl）と、組にした要塞の局面の比べ（2026-11-27、結果を見る前に書いた）。
# python3 fctl_table.py <fadv_positions.jsonl> <fctl_positions.jsonl> <runs のフォルダ>
#   攻め手：NN 版 200 ms、探索だけ 200 ms・1 秒・3 秒。要塞の側は fadv_*、対照の側は fctl_* の結果（局面の番号でつなぐ）。
#   要塞の側は、対照と組にできた 582 局面だけを使う。
#   崩す：はじめの固まりの駒が 1 つでも取られたか（どちらの光でも、表 2 と同じ）。点：攻める側から 1・1/2・0（表 3 と同じ）。
#   主な量：D ＝（NN 版 − 探索だけ 200 ms）の要塞での差 −（同じ差）の対照での差。崩す割合と点の両方で出す。1 秒・3 秒も同じ形で出す。
#   区間：組（要塞の局面と対照の局面）、もとの対局が同じもの、配置と手順が同じものをまとめたまとまりを選び直す
#         （要塞の局面の番号の順、パーセンタイル法、4,000 回、random.seed(1)）。
import json, sys, random, glob, os
fposf, cposf, runs = sys.argv[1:4]
FP = {json.loads(l)['pi']: json.loads(l) for l in open(fposf)}
CP = {json.loads(l)['pi']: json.loads(l) for l in open(cposf)}
def load(pat, att):
    d = {}
    for f in sorted(glob.glob(os.path.join(runs, pat))):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att: d[r['pi']] = r
    return d
ATT = ['nn200', 'so200', 'so1000', 'so3000']
def runs_of(pre):
    return {'nn200': load(pre + '_play_part*.jsonl', 'nn'), 'so200': load(pre + '_play_part*.jsonl', 'rocket'),
            'so1000': load(pre + '_ctl1000_part*.jsonl', 'rocket'), 'so3000': load(pre + '_ctl3000_part*.jsonl', 'rocket')}
AF, AC = runs_of('fadv'), runs_of('fctl')
pairs = sorted((CP[c]['match'], c) for c in CP)   # (要塞の番号, 対照の番号)
for k in ATT:
    assert all(f in AF[k] for f, _ in pairs), 'fadv ' + k
    assert all(c in AC[k] for _, c in pairs), 'fctl ' + k
par = {}
def f_(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
def join(a, b): par[f_(a)] = f_(b)
for fpi, cpi in pairs:
    F, C = FP[fpi], CP[cpi]
    join(('F', fpi), ('C', cpi))
    join(('F', fpi), ('G', F['src'])); join(('C', cpi), ('G', C['src']))
    join(('F', fpi), ('BF', F['setup'], ' '.join(F['moves']))); join(('C', cpi), ('BC', C['setup'], ' '.join(C['moves'])))
groups = {}
for fpi, cpi in pairs: groups.setdefault(f_(('F', fpi)), []).append((fpi, cpi))
G = list(groups.values())
brk = lambda d, ps: sum(d[p]['broken'] for p in ps) / len(ps)
sco = lambda d, ps: sum(d[p]['score'] for p in ps) / len(ps)
def D(q, m, other):
    fs = [a for a, _ in q]; cs = [b for _, b in q]
    return (m(AF['nn200'], fs) - m(AF[other], fs)) - (m(AC['nn200'], cs) - m(AC[other], cs))
def boot(stat):
    random.seed(1); B = []
    for _ in range(4000):
        q = [x for g in (random.choice(G) for _ in G) for x in g]; B.append(stat(q))
    B.sort(); return round(100 * B[100], 1), round(100 * B[3899], 1)
fs = [a for a, _ in pairs]; cs = [b for _, b in pairs]
out = dict(pairs=len(pairs), groups=len(G), distinct_ctl=len(set((CP[c]['setup'], ' '.join(CP[c]['moves'])) for c in cs)))
for name, A, ps in [('fortress_matched', AF, fs), ('control', AC, cs)]:
    out[name] = {k: dict(broken=round(100 * brk(A[k], ps), 1),
                         by_att=round(100 * sum(A[k][p]['broken'] and A[k][p]['brokenBy'] == 'att' for p in ps) / len(ps), 1),
                         win=sum(A[k][p]['score'] == 1 for p in ps), loss=sum(A[k][p]['score'] == 0 for p in ps),
                         score=round(sco(A[k], ps), 3)) for k in ATT}
for other in ['so200', 'so1000', 'so3000']:
    for mname, m in [('broken', brk), ('score', sco)]:
        lo, hi = boot(lambda q, m=m, other=other: D(q, m, other))
        out['D_' + mname + '_nn200_minus_' + other] = dict(diff=round(100 * D(pairs, m, other), 1), lo=lo, hi=hi)
print(json.dumps(out, ensure_ascii=False, indent=1))
