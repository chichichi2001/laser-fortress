# 要塞の定義は崩しにくい局面を選べているか（2026-11-27、3 回目の査読の W1 に答える。区間を出す前に書いた）。
# python3 fdef_table.py <fadv_positions.jsonl> <fctl_positions.jsonl> <runs のフォルダ>
#   fctl_table.py と同じ 582 組・同じまとまり・同じ選び直し（4,000 回、random.seed(1)、パーセンタイル法）。
#   攻め手ごと（NN 版 200 ms、探索だけ 200 ms・1 秒・3 秒）に、組にした要塞の局面 − 対照の局面 を出す：
#     崩す割合の差（主な量）、点の差、勝ちの割合の差。どれもパーセントポイント。
import json, sys, runpy, io, contextlib
with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path(__file__.replace('fdef_table.py', 'fctl_table.py'))
AF, AC, pairs, boot, brk, sco = g['AF'], g['AC'], g['pairs'], g['boot'], g['brk'], g['sco']
win = lambda d, ps: sum(d[p]['score'] == 1 for p in ps) / len(ps)
out = {}
for k in ['nn200', 'so200', 'so1000', 'so3000']:
    o = {}
    for mname, m in [('broken', brk), ('score', sco), ('win', win)]:
        st = lambda q, m=m, k=k: m(AF[k], [a for a, _ in q]) - m(AC[k], [b for _, b in q])
        lo, hi = boot(st)
        o[mname] = dict(diff=round(100 * st(pairs), 1), lo=lo, hi=hi)
    out[k] = o
print(json.dumps(out, indent=1))
