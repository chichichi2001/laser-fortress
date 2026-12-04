# 選び直しの局面（docs/reselection.md）を 1 つのファイルにまとめる（2026-12-02 に v0.1 用に書き、2026-12-03 に v0.3 用に書き直した）。
# python3 repick_prep.py <段階 1 の select_adv.js の出力のフォルダ> <W12 S200 の select_adv.js の出力のフォルダ> > data/repick_positions.jsonl
#   段階 1：g200_prep.py の出力（g200_<配置>_s<種>.jsonl）に select_adv.js（MIN_ADV は既定の 1）を走らせたもの。名前はそのまま。
#     A（NN 版）が先手なのは idx が偶数のとき。守る側がろけっと（＝攻める側が NN 版）の局面だけを層 N にする。
#   W12：rt<k>/S200_<配置>.games.jsonl に select_adv.js を走らせ、rt<k>_S200_<配置>.jsonl という名前にしたもの。両方の守る側を層 S にする。
#   open4＝配置と開始の 4 手（ブートストラップの群に使う）。
import json, sys, glob, os
gdir, wdir = sys.argv[1:3]
rows = []
KEEP = ('setup', 'def', 'size', 'adv', 'ply', 'held', 'moves')
for f in sorted(glob.glob(os.path.join(gdir, 'g200_*.jsonl'))):
    stem = os.path.basename(f)[:-6]
    for l in open(f):
        r = json.loads(l); a_side = 0 if r['idx'] % 2 == 0 else 1
        if r['def'] != 1 - a_side: continue
        rows.append(dict(layer='N', src='%s#%d' % (stem, r['idx']), **{k: r[k] for k in KEEP}))
for f in sorted(glob.glob(os.path.join(wdir, 'rt*_S200_*.jsonl'))):
    stem = os.path.basename(f)[:-6]
    for l in open(f):
        r = json.loads(l)
        rows.append(dict(layer='S', src='W12/%s#%d' % (stem, r['idx']), **{k: r[k] for k in KEEP}))
rows.sort(key=lambda r: (r['layer'], r['setup'], r['src'], r['def']))
for i, r in enumerate(rows):
    out = dict(pi=i, tier='repick'); out.update(r); out['open4'] = r['setup'] + ':' + ' '.join(r['moves'][:4]); print(json.dumps(out))
