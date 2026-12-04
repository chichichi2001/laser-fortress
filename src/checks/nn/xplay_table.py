# XPLAY_PLAN.md v0.2（2026-12-01 18:04 凍結）の Q63・Q64・Q65 と記録を計算する（2026-12-02、凍結のあとに書いた。数え方は設計のとおり）。
# python3 xplay_table.py <rs_sprt の棋譜のフォルダ（xplay_*.games.jsonl）> <w12_fort_scan.js の出力のフォルダ（xplay_*.jsonl）>
#   棋譜：rs_sprt.js の出力。a_silver が真なら A は先手（0）。X では A がネットワーク版、B が探索だけ 1 秒。N・S は両方同じエンジン。
#   要塞：w12_fort_scan.js（select_adv.js の cluster・narrow、5 駒以上、20 手目から、最後の局面は数えない、10 回続く）。
#         入力は棋譜を writer・setup・idx（＝種 × 2 ＋（A が先手なら 0、後手なら 1））の形に直したもの。
import json, sys, glob, os, math, random, collections
gdir, fdir = sys.argv[1:3]
SETUPS = ['classic', 'imhotep', 'dynasty']
G = {}   # (tag, setup, seed, a_silver) -> 棋譜
for f in glob.glob(os.path.join(gdir, 'xplay_*.games.jsonl')):
    _, tag, setup, s = os.path.basename(f).replace('.games.jsonl', '').split('_')
    for l in open(f):
        r = json.loads(l); G[(tag, setup, r['seed'], r['a_silver'])] = r
F = {}   # (tag, setup, seed, a_silver) -> [先手の守る側に 10 ターン続いた要塞があったか, 後手の]
for f in glob.glob(os.path.join(fdir, 'xplay_*.jsonl')):
    for l in open(f):
        r = json.loads(l); seed, a_sil = r['idx'] // 2, r['idx'] % 2 == 0
        F[(r['writer'], r['setup'], seed, a_sil)] = [1 if s['first10'] else 0 for s in r['sides']]
assert len(G) == 3780 and set(G) == set(F), (len(G), len(F))
UNITS = {st: sorted({(k[2] // 100000, k[2] % 100000) for k in G if k[1] == st}) for st in SETUPS}
assert all(len(u) == 210 for u in UNITS.values())
def games(st, unit):
    seed = unit[0] * 100000 + unit[1]
    return [(tag, st, seed, a) for tag in 'XNS' for a in (True, False)]
def stats(sample):
    # sample: {setup: [unit, ...]}
    sc = {}; cell = collections.defaultdict(lambda: [0, 0])   # (守る側, 攻める側) -> [1 の数, 守る側の数]
    cell_st = collections.defaultdict(lambda: [0, 0])
    for st in SETUPS:
        xs = []
        for u in sample[st]:
            for key in games(st, u):
                tag, _, _, a_sil = key; r = G[key]
                if tag == 'X': xs.append(r['score'])
                a_side = 0 if a_sil else 1
                for p in (0, 1):
                    if tag == 'X': d = 'N' if p == a_side else 'S'; att = 'S' if d == 'N' else 'N'
                    else: d = att = tag
                    v = F[key][p]
                    cell[(d, att)][0] += v; cell[(d, att)][1] += 1
                    cell_st[(st, d, att)][0] += v; cell_st[(st, d, att)][1] += 1
        sc[st] = sum(xs) / len(xs)
    sbar = sum(sc.values()) / 3
    elo = -400 * math.log10(1 / sbar - 1)
    f = {k: v[0] / v[1] for k, v in cell.items()}
    E_att = 0.5 * ((f[('N', 'N')] - f[('N', 'S')]) + (f[('S', 'N')] - f[('S', 'S')]))
    E_def = 0.5 * ((f[('N', 'N')] - f[('S', 'N')]) + (f[('N', 'S')] - f[('S', 'S')]))
    out = dict(elo=elo, E_att=100 * E_att, E_def=100 * E_def, D=100 * (f[('S', 'N')] - f[('N', 'S')]), NN_minus_SS=100 * (f[('N', 'N')] - f[('S', 'S')]))
    for st in SETUPS:
        out['elo_' + st] = -400 * math.log10(1 / sc[st] - 1)
        g = {(d, a): cell_st[(st, d, a)][0] / cell_st[(st, d, a)][1] for d in 'NS' for a in 'NS'}
        out['E_att_' + st] = 100 * 0.5 * ((g[('N', 'N')] - g[('N', 'S')]) + (g[('S', 'N')] - g[('S', 'S')]))
        out['E_def_' + st] = 100 * 0.5 * ((g[('N', 'N')] - g[('S', 'N')]) + (g[('N', 'S')] - g[('S', 'S')]))
    return out, f, sc
point, f, sc = stats(UNITS)
random.seed(1); B = collections.defaultdict(list)
for _ in range(4000):
    smp = {st: [random.choice(UNITS[st]) for _ in UNITS[st]] for st in SETUPS}
    o, _, _ = stats(smp)
    for k, v in o.items(): B[k].append(v)
res = {'point': {k: round(v, 2) for k, v in point.items()},
       'ci95': {k: [round(sorted(v)[100], 2), round(sorted(v)[3899], 2)] for k, v in B.items()},
       'cells_pct': {d + '_def_' + a + '_att': round(100 * f[(d, a)], 1) for d in 'NS' for a in 'NS'},
       'network_score_by_setup': {st: round(v, 3) for st, v in sc.items()}}
# 記録：勝ち負け・手数・読みの深さ
rec = {}
for tag in 'XNS':
    R = [G[k] for k in G if k[0] == tag]
    rec[tag] = dict(games=len(R), A_win=sum(r['score'] == 1 for r in R), A_loss=sum(r['score'] == 0 for r in R), draw_or_cut=sum(r['score'] == 0.5 for r in R),
                    cut_200=sum(r['winner'] == -1 and r['plies'] >= 200 for r in R), mean_plies=round(sum(r['plies'] for r in R) / len(R), 1),
                    depth_A=round(sum(r['depth_a'] for r in R) / len(R), 2), depth_B=round(sum(r['depth_b'] for r in R) / len(R), 2),
                    depth_by_part={s: [round(sum(G[k]['depth_a'] for k in G if k[0] == tag and k[2] // 100000 == s) / 420, 2), round(sum(G[k]['depth_b'] for k in G if k[0] == tag and k[2] // 100000 == s) / 420, 2)] for s in (31, 32, 33)})
res['record'] = rec
print(json.dumps(res, ensure_ascii=False, indent=1))
