# 強さをそろえる対照（2026-11-26、対局の前に決めた数え方と決まりどおり）の数を出す。
# python3 ctl_table.py <局面.jsonl> <buhen_valid.json> <runs のフォルダ>
#   崩す割合：表 3 と同じ 357 局面（buhen_valid.json の ok と人の局面すべて）。どちらの光で取られても「崩れた」と数える（表 3 と同じ）。
#   かりあげ 200 ms は buhen_play2 の att=nn、ろけっと 1000 ms は buhen_ctl1000、3000 ms は buhen_ctl3000（どちらも att=rocket）。局面の番号でつなぐ。
#   区間：表 3 と同じまとまり（もとの対局が同じか、配置と手順が同じ局面をまとめる。人の局面はもとの 2 局でまとめる）を選び直す。パーセンタイル法、4,000 回、種 1。
#   強さ：tc200ms_b1000ms_g3q16_vs_rocket_{classic,imhotep,dynasty}.games.jsonl の 360 局をまとめる。2 局ずつ（同じ序盤で先後を入れかえた組）の点の平均を 1 組の点にし、
#   組の点の平均から Elo 差、組の点の標本分散から 95% 区間を出す（rs_sprt.js のまとめと同じ）。点は A（かりあげ）から見たもの。
import json, sys, random, math, glob, os
posf, validf, runs = sys.argv[1:4]
pos = {json.loads(l)['pi']: json.loads(l) for l in open(posf)}
valid = set(json.load(open(validf))['ok'])
def load(pat, att):
    d = {}
    for f in sorted(glob.glob(os.path.join(runs, pat))):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att: d[r['pi']] = r
    return d
nn = load('buhen_play2_part*.jsonl', 'nn'); r200 = load('buhen_play2_part*.jsonl', 'rocket')
r1 = load('buhen_ctl1000_part*.jsonl', 'rocket'); r3 = load('buhen_ctl3000_part*.jsonl', 'rocket')
keep = [p for p in pos if pos[p]['tier'] == 'hito' or p in valid]
assert all(p in nn and p in r1 and p in r3 and p in r200 for p in keep), 'つなげない局面がある'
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
rate = lambda d, q: sum(d[p]['broken'] for p in q) / len(q)
out = dict(n=len(keep))
for name, d in [('kariage200', nn), ('rocket200', r200), ('rocket1000', r1), ('rocket3000', r3)]:
    out[name] = round(100 * rate(d, keep), 1)
for name, d in [('rocket1000', r1), ('rocket3000', r3)]:
    st = lambda q, d=d: rate(nn, q) - rate(d, q)
    lo, hi, ng = boot(keep, st)
    out['kariage200_minus_' + name] = dict(diff=round(100 * st(keep), 1), lo=round(100 * lo, 1), hi=round(100 * hi, 1), groups=ng)
for t in ['yurui', 'futsuu', 'katai', 'hito']:
    q = [p for p in keep if pos[p]['tier'] == t]
    out[t] = dict(n=len(q), kariage200=round(100 * rate(nn, q)), rocket200=round(100 * rate(r200, q)), rocket1000=round(100 * rate(r1, q)), rocket3000=round(100 * rate(r3, q)))
pairs = []; per = {}
for s in ['classic', 'imhotep', 'dynasty']:
    g = [json.loads(l) for l in open(os.path.join(runs, 'tc200ms_b1000ms_g3q16_vs_rocket_' + s + '.games.jsonl'))]
    g.sort(key=lambda x: x['i']); assert len(g) == 120
    pp = [(g[2 * k]['score'] + g[2 * k + 1]['score']) / 2 for k in range(60)]
    assert all(g[2 * k]['seed'] == g[2 * k + 1]['seed'] for k in range(60)), '組の序盤がそろっていない'
    pairs += pp; per[s] = dict(score=round(sum(x['score'] for x in g) / 120, 3), w=sum(x['score'] == 1 for x in g), d=sum(x['score'] == 0.5 for x in g), l=sum(x['score'] == 0 for x in g))
elo = lambda sc: -400 * math.log10(1 / sc - 1)
m = sum(pairs) / len(pairs); v = sum((x - m) ** 2 for x in pairs) / (len(pairs) - 1); se = math.sqrt(v / len(pairs))
out['strength'] = dict(pairs=len(pairs), score=round(m, 3), elo_kariage200_vs_rocket1000=round(elo(m)), elo_95=[round(elo(m - 1.96 * se)), round(elo(m + 1.96 * se))], per_setup=per)
out['elo_rocket1000_vs_kariage200'] = -out['strength']['elo_kariage200_vs_rocket1000']
print(json.dumps(out, ensure_ascii=False, indent=1))
