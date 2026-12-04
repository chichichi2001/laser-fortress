# Split of the slower-attacker comparison by initial setup (exploratory; counting fixed before looking).
# python3 ctl_setup.py <positions.jsonl> <buhen_valid.json> <runs folder>
# Network version at 200 ms (buhen_play2, att=nn) minus search-only at 1 s (buhen_ctl1000, att=rocket), per setup,
# with the same grouped percentile bootstrap as Table 3 (4,000 resamples, seed 1).
import json, glob, os, random, sys
posf, validf, runs = sys.argv[1:4]
pos = {json.loads(l)['pi']: json.loads(l) for l in open(posf)}
valid = set(json.load(open(validf))['ok'])
keep = [p for p in pos if pos[p]['tier'] == 'hito' or p in valid]
def load(pat, att):
    d = {}
    for f in glob.glob(os.path.join(runs, pat)):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att: d[r['pi']] = r
    return d
nn = load('buhen_play2_part*.jsonl', 'nn'); r1 = load('buhen_ctl1000_part*.jsonl', 'rocket')
par = {}
def f(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
for p in keep:
    s = pos[p]['src']; g = ('G', s.split('_')[0]) if pos[p]['tier'] == 'hito' else ('G', s)
    b = ('B', pos[p]['setup'], ' '.join(pos[p]['moves'])); par[f(('P', p))] = f(g); par[f(b)] = f(g)
rate = lambda d, q: sum(d[p]['broken'] for p in q) / len(q)
out = {}
for st in ['classic', 'imhotep', 'dynasty']:
    ps = [p for p in keep if pos[p]['setup'] == st]
    groups = {}
    for p in ps: groups.setdefault(f(('P', p)), []).append(p)
    G = list(groups.values()); random.seed(1); B = []
    for _ in range(4000):
        q = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(rate(nn, q) - rate(r1, q))
    B.sort()
    out[st] = dict(n=len(ps), groups=len(G), nn=round(100 * rate(nn, ps), 1), r1000=round(100 * rate(r1, ps), 1),
                   diff=round(100 * (rate(nn, ps) - rate(r1, ps)), 1), lo=round(100 * B[100], 1), hi=round(100 * B[3899], 1))
print(json.dumps(out, indent=1))
