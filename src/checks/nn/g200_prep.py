# docs/reselection.md 段階 1 の棋譜（g200_<配置>_s<種の番号>.games.jsonl、rs_sprt.js の形）を、select_adv.js が読む形に直す（2026-12-03、xplay_prep.py から）。
# python3 g200_prep.py <棋譜のフォルダ> <出力のフォルダ> [名前の頭（既定 g200）]   ← 2026-12-04：docs/strength200.md の s1000v200 にも使えるように、名前の頭を選べるようにした
#   writer＝G、setup＝配置、idx＝種 × 2 ＋（A＝NN 版が先手なら 0、後手なら 1）、moves・plies・winner、depth_a（NN 版）・depth_b（ろけっと）。
#   種 × 色の組がファイルの中で 1 回ずつ・それぞれの種が 2 回ずつであることを確かめる（外れたら止まる）。
import json, sys, glob, os, collections
src, dst = sys.argv[1:3]; pre = sys.argv[3] if len(sys.argv) > 3 else 'g200'; os.makedirs(dst, exist_ok=True)
for f in sorted(glob.glob(os.path.join(src, pre + '_*.games.jsonl'))):
    b = os.path.basename(f).replace('.games.jsonl', ''); _, setup, _ = b.split('_')
    R = [json.loads(l) for l in open(f)]
    keys = collections.Counter((r['seed'], r['a_silver']) for r in R); seeds = collections.Counter(r['seed'] for r in R)
    assert max(keys.values()) == 1 and set(seeds.values()) == {2}, f
    with open(os.path.join(dst, b + '.jsonl'), 'w') as o:
        for r in R:
            o.write(json.dumps(dict(writer='G', setup=setup, idx=r['seed'] * 2 + (0 if r['a_silver'] else 1), moves=r['moves'], plies=r['plies'], winner=r['winner'], depth_a=r['depth_a'], depth_b=r['depth_b'])) + '\n')
    print(b, len(R), '局', len(seeds), '種')
