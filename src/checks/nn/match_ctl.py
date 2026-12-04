# 対照の局面を、攻める側が有利な要塞の局面（fadv_positions.jsonl）と組にする（2026-11-27、指す前に書いた）。
# python3 match_ctl.py <fadv_positions.jsonl> <ctl_classic.jsonl> <ctl_imhotep.jsonl> <ctl_dynasty.jsonl> <out.jsonl>
#   候補：select_ctl.js の出力（それぞれの対局と守る側から、20 手目以降で、攻める側がピラミッドかアヌビスを 1 枚以上多く持ち、
#   守る側のファラオにつながる 5 駒以上の固まりが今は当てられないが、10 ターンは続かなかった最初の局面）。
#   組にする条件：配置が同じ、駒得（3 以上は 3 にまとめる）が同じ、固まりの大きさ（7 以上は 7 にまとめる）が同じ、手数の差が 6 以下。
#   要塞の局面を番号の順に見て、条件に合う候補のうち手数がいちばん近いものから、同じ近さなら random.seed(1) で 1 つ選ぶ（同じ候補は 2 度使わない）。
import json, sys, random, collections
F = [json.loads(l) for l in open(sys.argv[1])]
C = [json.loads(l) for f in sys.argv[2:5] for l in open(f)]
random.seed(1); pool = collections.defaultdict(list)
key = lambda x: (x['setup'], min(x['adv'], 3), min(x['size'], 7))
for i, c in enumerate(C): pool[key(c)].append(i)
used = set(); out = []
for f in sorted(F, key=lambda x: x['pi']):
    cand = [i for i in pool[key(f)] if i not in used]
    if not cand: continue
    best = min(abs(C[i]['ply'] - f['ply']) for i in cand)
    if best > 6: continue
    ch = random.choice([i for i in cand if abs(C[i]['ply'] - f['ply']) == best]); used.add(ch)
    out.append(dict(pi=len(out), tier='ctl', match=f['pi'], **C[ch]))
open(sys.argv[5], 'w').write(''.join(json.dumps(x, ensure_ascii=False) + '\n' for x in out))
print('組にできた', len(out), '／', len(F))
