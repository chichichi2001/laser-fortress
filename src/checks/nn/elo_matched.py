# 配置ごとに、ネットワーク版と同じ強さの探索だけのエンジンなら崩すはずの割合と比べる（2026-12-05、v46 への査読の指摘を受けてあとから足した探索的な分析）。
# python3 elo_matched.py <棋譜のフォルダ> <buhen_valid.json> <strength_setup.json> > ../runs_local/elo_matched.json
#   仮定：探索だけのエンジンの崩す割合は、200 ms（Elo 0）と 1 s（Elo E1）のあいだで Elo の軸に沿って直線で変わる。
#   Elo は 200 ms の探索だけのエンジンが相手のふつうの対局（strength_setup.json の点の推定、配置ごと）。ネットワーク版は En。
#   差＝ネットワーク版の崩す割合 −（r200 ＋ (r1s − r200) × En / E1）。区間は局面のまとまりを選び直すブートストラップ
#   （4,000 回、random.seed(1) を配置と集まりごとにかけ直す、random.choice）。Elo のぶれは区間に入れていない。
#   まとまり：357 と 617 はもとの対局が同じか配置と手順が同じ局面（人の局面は人の対局ごと）。選び直しは repick_table.py と同じ（open4 も）。
import json, glob, os, random, sys
runs, validf, strf = sys.argv[1:4]; here = os.path.dirname(os.path.abspath(__file__))
E = json.load(open(strf)); SETUPS = ['classic', 'imhotep', 'dynasty']
def positions(name):
    return {json.loads(l)['pi']: json.loads(l) for l in open(os.path.join(here, 'data', name))}
def load(pat, att, ms=None):
    d = {}
    for f in glob.glob(os.path.join(runs, pat)):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att and (ms is None or r.get('att_ms') == ms): d[r['pi']] = r
    return d
def groups_of(pos, keep, with_open4):
    par = {}
    def f(x):
        while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
        return x
    for p in keep:
        e = pos[p]; src = e['src'].split('_')[0] if e.get('tier') == 'hito' else e['src']
        ks = [('G', src), ('B', e['setup'], ' '.join(e['moves']))] + ([('O', e['open4'])] if with_open4 else [])
        for k in ks: par[f(k)] = f(('P', p))
    g = {}
    for p in keep: g.setdefault(f(('P', p)), []).append(p)
    return list(g.values())
def analyse(pos, keep, nn, s2, s1, with_open4):
    out = {}
    for st in SETUPS:
        ps = [p for p in keep if pos[p]['setup'] == st]
        En = E[st]['elo_network_vs_s200']['point']; E1 = E[st]['elo_s1000_vs_s200']['point']; w = En / E1
        rate = lambda d, q: sum(d[p]['broken'] for p in q) / len(q)
        stat = lambda q: rate(nn, q) - (rate(s2, q) + (rate(s1, q) - rate(s2, q)) * w)
        G = groups_of(pos, ps, with_open4); random.seed(1); B = sorted(stat([p for g in (random.choice(G) for _ in G) for p in g]) for _ in range(4000))
        out[st] = dict(n=len(ps), groups=len(G), nn=round(100 * rate(nn, ps), 1), so200=round(100 * rate(s2, ps), 1), so1000=round(100 * rate(s1, ps), 1),
                       weight=round(w, 3), diff=round(100 * stat(ps), 1), lo=round(100 * B[100], 1), hi=round(100 * B[3899], 1))
    return out
res = {}
P = positions('buhen_positions.jsonl'); valid = set(json.load(open(validf))['ok'])
keep = sorted(p for p in P if P[p]['tier'] == 'hito' or p in valid)
res['set357'] = analyse(P, keep, load('buhen_play2_part*.jsonl', 'nn'), load('buhen_play2_part*.jsonl', 'rocket'), load('buhen_ctl1000_part*.jsonl', 'rocket'), False)
P = positions('fadv_positions.jsonl')
res['set617'] = analyse(P, sorted(P), load('fadv_play_part*.jsonl', 'nn'), load('fadv_play_part*.jsonl', 'rocket'), load('fadv_ctl1000_part*.jsonl', 'rocket'), False)
P = positions('repick_positions.jsonl')
nn = load('repick_play_part*.jsonl', 'nn', 200); s2 = load('repick_play_part*.jsonl', 'rocket', 200); s1 = load('repick_ctl1000_part*.jsonl', 'rocket', 1000)
for lay in ['S', 'N']:
    res['repick_' + lay] = analyse(P, sorted(p for p in P if P[p]['layer'] == lay), nn, s2, s1, True)
print(json.dumps(res, indent=1))
