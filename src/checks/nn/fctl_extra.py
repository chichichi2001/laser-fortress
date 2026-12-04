# 対照の局面の追加の数（2026-11-27、3 回目の査読の W4 を受けて。結果を見たあとに書いた探索的な数）。
# python3 fctl_extra.py <fadv_positions.jsonl> <fctl_positions.jsonl> <runs のフォルダ>
#   探索だけ 1 秒・3 秒 − 200 ms の崩しの得の、要塞と対照の差（差の差）に、fctl_table.py と同じまとまり・同じ選び直しで区間をつける。
import json, sys, runpy
sys.argv = [sys.argv[0]] + sys.argv[1:4]
import io, contextlib
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    g = runpy.run_path(__file__.replace('fctl_extra.py', 'fctl_table.py'))
AF, AC, pairs, boot, brk = g['AF'], g['AC'], g['pairs'], g['boot'], g['brk']
def DD(q, hi, lo='so200'):
    fs = [a for a, _ in q]; cs = [b for _, b in q]
    return (brk(AF[hi], fs) - brk(AF[lo], fs)) - (brk(AC[hi], cs) - brk(AC[lo], cs))
out = {}
for hi in ['so1000', 'so3000']:
    lo_, hi_ = boot(lambda q, hi=hi: DD(q, hi))
    out['D_broken_' + hi + '_minus_so200'] = dict(diff=round(100 * DD(pairs, hi), 1), lo=lo_, hi=hi_)
print(json.dumps(out, indent=1))
