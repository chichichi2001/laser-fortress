# 選び直した局面のうち、攻める側が 2 枚以上駒得（adv >= 2）の局面での崩す割合を層ごとに出す（2026-12-05、v43 への査読の質問を受けてあとから足した探索的な分析。区間は出さない）。
# python3 adv2_repick.py <棋譜のフォルダ> > ../runs_local/adv2_repick.json
#   局面：data/repick_positions.jsonl。指し直し：repick_play_part*.jsonl（NN 版・探索だけ 200 ms）、repick_ctl1000_part*.jsonl（探索だけ 1 秒）。
#   617 局面の同じ分け方は fadv_table.py の adv2。
import json, sys, os, glob, collections
src = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__))
P = {}
for l in open(os.path.join(here, 'data', 'repick_positions.jsonl')):
    r = json.loads(l); P[r['pi']] = r
br = collections.defaultdict(dict)
for f in sorted(glob.glob(os.path.join(src, 'repick_play_part*.jsonl')) + glob.glob(os.path.join(src, 'repick_ctl1000_part*.jsonl'))):
    for l in open(f):
        r = json.loads(l); br[f"{'nn' if r['att'] == 'nn' else 'so'}{r['att_ms']}"][r['pi']] = r['broken']
out = {}
for lay in ['S', 'N']:
    keys = sorted(p for p in P if P[p]['adv'] >= 2 and P[p]['layer'] == lay)
    out[lay] = {'n': len(keys), **{k: round(100 * sum(v[p] for p in keys) / len(keys), 1) for k, v in sorted(br.items())}}
print(json.dumps(out, indent=1))
