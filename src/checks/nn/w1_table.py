# check_w1w4.js w1 の出力をまとめる（2026-12-02、Fable の 3 回目の査読の W1 への確かめ）。
# python3 w1_table.py <buhen_positions.jsonl> <buhen_valid.json> <357 の w1 出力> <617 の w1 出力> > w1_table.json
#   攻め手ごとに：崩れた割合、攻める側の光で崩れた割合、そのうち取られた駒がその手の直前にファラオにつながっていた割合（in_group_att_break）、
#   80 手のうちに攻める側の光がファラオにつながった駒を一度でも取った割合（att_hits_live_group）。すべて局面の数で割った %。
import json, sys, collections
b357, validf, w357, w617 = sys.argv[1:5]
pos = {json.loads(l)['pi']: json.loads(l) for l in open(b357)}
valid = set(json.load(open(validf))['ok'])
keep = {p for p in pos if pos[p]['tier'] == 'hito' or p in valid}
def kind(r):
    f = r['f']
    if 'ctl1000' in f: return 'so1000'
    if 'ctl3000' in f: return 'so3000'
    return 'nn200' if r['att'] == 'nn' else 'so200'
out = {}
for name, f, k in (('357', w357, keep), ('617', w617, None)):
    c = collections.defaultdict(lambda: collections.Counter())
    for l in open(f):
        r = json.loads(l)
        if k is not None and r['pi'] not in k: continue
        x = c[kind(r)]; x['n'] += 1; x['broken'] += r['broken']; bk = r['bk']
        assert bool(bk) == bool(r['broken'])
        if bk: x['att_break'] += bk['by'] == 'att'; x['in_group_att_break'] += bk['by'] == 'att' and bk['inG']
        x['att_hits_live_group'] += r['hit'] >= 0
    out[name] = {a: dict(n=x['n'], **{q: round(100 * x[q] / x['n'], 1) for q in ('broken', 'att_break', 'in_group_att_break', 'att_hits_live_group')}) for a, x in sorted(c.items())}
print(json.dumps(out, indent=1))
