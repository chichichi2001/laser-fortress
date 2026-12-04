# buhen_infil.js の出力をまとめる（2026-11-26、先に決めた数え方）。区間はもとの対局（src）をまとめて選び直すブートストラップ
import json, sys, random
rows = [json.loads(l) for l in open(sys.argv[1])]
only = set(json.loads(l)['pi'] for l in open(sys.argv[2])) if len(sys.argv) > 2 else None
by = {}
for r in rows:
    if only is not None and r['pi'] not in only: continue
    by.setdefault(r['pi'], {})[r['att']] = r
P = [p for p in by if 'nn' in by[p] and 'rocket' in by[p]]
def cnt(ps, a):
    br = sum(by[p][a]['broken'] for p in ps); att = sum(by[p][a]['brokenBy'] == 'att' for p in ps)
    inf = sum(by[p][a]['infil'] is True for p in ps); return br, att, inf
def stats(ps):
    n = len(ps); bn, an, inn = cnt(ps, 'nn'); br, ar, ir = cnt(ps, 'rocket')
    d = an - ar; di = inn - ir
    return dict(n=n, broken_nn=bn, broken_rocket=br, att_nn=an, att_rocket=ar, infil_nn=inn, infil_rocket=ir,
                share_nn=inn / an if an else float('nan'), share_rocket=ir / ar if ar else float('nan'),
                diff_att=d, diff_infil=di, share_of_diff=di / d if d else float('nan'))
S = stats(P); print(json.dumps(S))
groups = {}
for p in P: groups.setdefault(by[p]['nn']['src'], []).append(p)
G = list(groups.values()); random.seed(1); B = []
for _ in range(4000):
    ps = [p for g in (random.choice(G) for _ in G) for p in g]; B.append(stats(ps))
for k in ['share_nn', 'share_rocket', 'share_of_diff']:
    v = sorted(b[k] for b in B if b[k] == b[k]); print(k, round(S[k], 3), [round(v[int(0.025 * len(v))], 3), round(v[int(0.975 * len(v)) - 1], 3)])
v = sorted((b['broken_nn'] - b['broken_rocket']) / b['n'] for b in B); print('break diff', round((S['broken_nn'] - S['broken_rocket']) / S['n'], 3), [round(v[100], 3), round(v[3899], 3)], 'groups', len(G))
