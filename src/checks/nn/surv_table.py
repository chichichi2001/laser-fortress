# 要塞が何手目まで残ったか（サバイバル曲線、2026-11-27、二度目の Fable の査読の「天井では？」に答える）。
# python3 surv_table.py <buhen_positions.jsonl> <buhen_valid.json> <357 の runs> <fadv_positions.jsonl> <617 の runs> > surv.json
#   それぞれの攻め手と局面の集まりで、t 手目（指し始めから両者合わせて、0〜80）の終わりにまだ崩れていない割合。
#   80 手より前に対局が終わって崩れなかった局面は、最後まで崩れていないものとして数える（その数も出す）。
import json, sys, glob, os
b357, validf, r357, f617, r617 = sys.argv[1:6]
def load(runs, pat, att):
    d = {}
    for f in sorted(glob.glob(os.path.join(runs, pat))):
        for l in open(f):
            r = json.loads(l)
            if r['att'] == att: d[r['pi']] = r
    return d
pos = {json.loads(l)['pi']: json.loads(l) for l in open(b357)}
valid = set(json.load(open(validf))['ok'])
sets = {'357': (sorted(p for p in pos if pos[p]['tier'] == 'hito' or p in valid), r357, 'buhen_play2', 'buhen_ctl1000', 'buhen_ctl3000'),
        '617': (sorted(json.loads(l)['pi'] for l in open(f617)), r617, 'fadv_play', 'fadv_ctl1000', 'fadv_ctl3000')}
out = {}
for s, (keep, runs, play, c1, c3) in sets.items():
    A = {'nn200': load(runs, play + '_part*.jsonl', 'nn'), 'so200': load(runs, play + '_part*.jsonl', 'rocket'),
         'so1000': load(runs, c1 + '_part*.jsonl', 'rocket'), 'so3000': load(runs, c3 + '_part*.jsonl', 'rocket')}
    out[s] = {}
    for a, d in A.items():
        assert all(p in d for p in keep), s + a
        br = [d[p]['brokenAt'] for p in keep if d[p]['broken']]; n = len(keep)
        out[s][a] = dict(n=n, ended_unbroken=sum((not d[p]['broken']) and d[p]['plies'] < 80 for p in keep),
                         surv=[round(1 - sum(b <= t for b in br) / n, 4) for t in range(81)])
print(json.dumps(out))
