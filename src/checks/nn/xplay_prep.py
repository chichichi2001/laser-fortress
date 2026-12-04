# rs_sprt.js の棋譜（xplay_<組み合わせ>_<配置>_s<種の番号>.games.jsonl）を、w12_fort_scan.js が読む形に直す（2026-12-02）。
# python3 xplay_prep.py <棋譜のフォルダ> <出力のフォルダ>
#   writer＝組み合わせ（X・N・S）、setup＝配置、idx＝種 × 2 ＋（A が先手なら 0、後手なら 1）、moves・plies・winner はそのまま。
import json, sys, glob, os
src, dst = sys.argv[1:3]; os.makedirs(dst, exist_ok=True)
for f in sorted(glob.glob(os.path.join(src, 'xplay_*.games.jsonl'))):
    b = os.path.basename(f).replace('.games.jsonl', ''); _, tag, setup, _ = b.split('_')
    with open(os.path.join(dst, b + '.jsonl'), 'w') as o:
        for l in open(f):
            r = json.loads(l)
            o.write(json.dumps(dict(writer=tag, setup=setup, idx=r['seed'] * 2 + (0 if r['a_silver'] else 1), moves=r['moves'], plies=r['plies'], winner=r['winner'], depth=r['depth_a'])) + '\n')
