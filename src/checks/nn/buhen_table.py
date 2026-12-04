# 表 3 と 5.3 節の数を、buhen_play2 の結果から出す（2026-11-26、外部の査読を受けて書き直し）。
# python3 buhen_table.py <局面.jsonl> <buhen_infil.js の出力> <buhen_play2_part*.jsonl>... [--valid valid.json]
#   valid.json：{"ok": [...]}。直した要塞の判定で、選んだ長さだけ要塞が続いたエンジンの局面の番号。人の局面はすべて入れる。
#   区間：もとの対局が同じか、局面（配置と手順）が同じ局面をまとめたまとまりを選び直す（人の局面はもとの 2 局でまとめる）。
#   パーセンタイル法、4,000 回、種 1。
import json, sys, random
args = sys.argv[1:]; valid = None
if '--valid' in args:
    i = args.index('--valid'); valid = set(json.load(open(args[i + 1]))['ok']); args = args[:i] + args[i + 2:]
posf, infilf, *games = args
pos = {json.loads(l)['pi']: json.loads(l) for l in open(posf)}
by = {}
for f in games:
    for l in open(f):
        d = json.loads(l); by.setdefault(d['pi'], {})[d['att']] = d
for l in open(infilf):
    d = json.loads(l); by[d['pi']][d['att']]['infil'] = d['infil']
keep = sorted(p for p in by if pos[p]['tier'] == 'hito' or valid is None or p in valid)   # 局面の番号の順（2026-11-27：まとまりの並びを ctl_table.py とそろえ、ブートストラップの区間が同じ実装で出るようにした）
par = {}
def f(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
for p in keep:
    s = pos[p]['src']; g = ('G', s.split('_')[0]) if pos[p]['tier'] == 'hito' else ('G', s)
    b = ('B', pos[p]['setup'], ' '.join(pos[p]['moves'])); par[f(('P', p))] = f(g); par[f(b)] = f(g)
def boot(ps, stat):
    groups = {}
    for p in ps: groups.setdefault(f(('P', p)), []).append(p)
    G = list(groups.values()); random.seed(1); B = []
    for _ in range(4000):
        q = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(stat(q))
    B.sort(); return B[100], B[3899], len(G)
br = lambda q, a: sum(by[p][a]['broken'] for p in q)
att = lambda q, a: sum(by[p][a]['broken'] and by[p][a]['brokenBy'] == 'att' for p in q)
inf = lambda q, a: sum(by[p][a].get('infil') is True for p in q)
out = {}
for t in ['yurui', 'futsuu', 'katai', 'hito', 'all']:
    ps = [p for p in keep if t == 'all' or pos[p]['tier'] == t]
    d = lambda q: (br(q, 'nn') - br(q, 'rocket')) / len(q)
    row = dict(n=len(ps), nn=br(ps, 'nn'), rocket=br(ps, 'rocket'), diff=round(100 * d(ps), 1))
    if t != 'hito': lo, hi, ng = boot(ps, d); row.update(lo=round(100 * lo), hi=round(100 * hi), groups=ng)
    out[t] = row
ps = keep
out['attacker'] = dict(nn=att(ps, 'nn'), rocket=att(ps, 'rocket'))
out['wins'] = dict(nn=sum(by[p]['nn']['score'] == 1 for p in ps), rocket=sum(by[p]['rocket']['score'] == 1 for p in ps))
out['infil'] = dict(nn=inf(ps, 'nn'), rocket=inf(ps, 'rocket'))
for g in ['senusret3', 'seti1']:
    q = [p for p in ps if pos[p]['tier'] == 'hito' and pos[p]['src'].startswith(g)]; out[g] = dict(n=len(q), nn=br(q, 'nn'), rocket=br(q, 'rocket'))
out['distinct'] = len(set((pos[p]['setup'], ' '.join(pos[p]['moves'])) for p in ps))
print(json.dumps(out, ensure_ascii=False, indent=1))
