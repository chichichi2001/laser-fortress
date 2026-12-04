# 論文の図を作る（2026-11-25 から）
#   python3 paper/fig/make_figs.py   → paper/fig/fig_infil.pdf（図 1：暗殺の盤面）、paper/fig/fig_share.pdf（図 2：手直しの割合と得点）
# 地味な科学の図にする：飾りなし、色は光の道筋の 1 色だけ、図の中に題は書かない（説明文に書く）、LNCS の本文の幅 12.2 cm。
import json, os, random
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Polygon, Rectangle, Circle, FancyArrowPatch

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.join(HERE, '..', '..', 'src', 'checks', 'runs_local')
plt.rcParams.update({'font.family': 'sans-serif', 'font.sans-serif': ['DejaVu Sans'], 'font.size': 8,
                     'axes.linewidth': 0.6, 'xtick.major.width': 0.6, 'ytick.major.width': 0.6, 'pdf.fonttype': 42})
CM = 1 / 2.54
BEAM = '#b2182b'

# ---------- 図 1 ----------
def corner(d):   # 向き（0 北、1 東、2 南、3 西）→ その側の座標
    return {0: ('y', 1), 1: ('x', 1), 2: ('y', 0), 3: ('x', 0)}[d]

def draw_piece(ax, x0, y0, cell, light):
    t, p, o = cell >> 4, (cell >> 2) & 3, cell & 3
    fc = 'white' if p == 0 else '0.55'
    m = 0.12
    if t == 1:   # ピラミッド：鏡は o と o+1 の向き。直角はその反対の角
        a, b = corner((o + 2) % 4), corner((o + 3) % 4)
        cx = dict([a, b])['x']; cy = dict([a, b])['y']
        P = lambda u, v: (x0 + m + u * (1 - 2 * m), y0 + m + v * (1 - 2 * m))
        tri = [P(cx, cy), P(1 - cx, cy), P(cx, 1 - cy)]
        ax.add_patch(Polygon(tri, closed=True, fc=fc, ec='black', lw=0.6))
        ax.plot([tri[1][0], tri[2][0]], [tri[1][1], tri[2][1]], color='black', lw=1.8, solid_capstyle='butt')
    elif t == 2:   # スカラベ：両面の鏡。o が偶数なら「\」、奇数なら「/」
        ax.add_patch(Rectangle((x0 + 0.22, y0 + 0.22), 0.56, 0.56, fc=fc, ec='black', lw=0.6))
        if o % 2 == 0: ax.plot([x0 + m, x0 + 1 - m], [y0 + 1 - m, y0 + m], color='black', lw=1.8)
        else: ax.plot([x0 + m, x0 + 1 - m], [y0 + m, y0 + 1 - m], color='black', lw=1.8)
    elif t == 3:   # アヌビス：正面（o の向き）だけ盾。鏡（斜めの太線）と見分けられるように、盾は正面に付いた黒い半円にする
        from matplotlib.patches import Wedge
        ax.add_patch(Rectangle((x0 + 0.25, y0 + 0.25), 0.5, 0.5, fc=fc, ec='black', lw=0.6))
        cx, cy, th = {0: (0.5, 0.75, 0), 1: (0.75, 0.5, -90), 2: (0.5, 0.25, 180), 3: (0.25, 0.5, 90)}[o]
        ax.add_patch(Wedge((x0 + cx, y0 + cy), 0.2, th, th + 180, fc='black', ec='black', lw=0.4))
    elif t == 4:   # ファラオ
        ax.add_patch(Circle((x0 + 0.5, y0 + 0.5), 0.32, fc=fc, ec='black', lw=0.9))
        ax.add_patch(Circle((x0 + 0.5, y0 + 0.5), 0.12, fc='black' if p == 0 else 'white', ec='black', lw=0.5))
    elif t == 5:   # スフィンクス（光を出す駒）
        ax.add_patch(Rectangle((x0 + 0.25, y0 + 0.25), 0.5, 0.5, fc=fc, ec='black', lw=0.6))
        dx, dy = {0: (0, 1), 1: (1, 0), 2: (0, -1), 3: (-1, 0)}[o]
        ax.plot([x0 + 0.5, x0 + 0.5 + 0.38 * dx], [y0 + 0.5, y0 + 0.5 + 0.38 * dy], color='black', lw=1.0)

def board(ax, b, shade=()):
    for q in shade:
        r, c = divmod(q, 10); ax.add_patch(Rectangle((c, 7 - r), 1, 1, fc='0.88', ec='none'))
    for i in range(11): ax.plot([i, i], [0, 8], color='0.7', lw=0.4)
    for j in range(9): ax.plot([0, 10], [j, j], color='0.7', lw=0.4)
    for q, cell in enumerate(b):
        if cell: r, c = divmod(q, 10); draw_piece(ax, c, 7 - r, cell, None)
    ax.set_xlim(-0.05, 10.05); ax.set_ylim(-0.05, 8.05); ax.set_aspect('equal'); ax.axis('off')

def cluster(b, p):
    k = next(q for q, c in enumerate(b) if c and (c >> 4) == 4 and ((c >> 2) & 3) == p)
    seen, st = {k}, [k]
    while st:
        q = st.pop(); r, c = divmod(q, 10)
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if (dr or dc) and 0 <= rr < 8 and 0 <= cc < 10:
                    x = rr * 10 + cc
                    if b[x] and ((b[x] >> 2) & 3) == p and x not in seen: seen.add(x); st.append(x)
    return seen

def fig_infil():
    d = json.load(open(os.path.join(HERE, 'example.json')))
    F = {f['label']: f for f in d['frames']}
    att = 0 if d['a_silver'] else 1
    fig, axs = plt.subplots(1, 2, figsize=(12.2 * CM, 5.0 * CM))
    a = F['before']; mv = a['move']
    board(axs[0], a['b'], shade=cluster(a['b'], 1 - att))
    (r1, c1), (r2, c2) = divmod(mv['from'], 10), divmod(mv['to'], 10)
    axs[0].add_patch(FancyArrowPatch((c1 + 0.9, 7 - r1 + 0.5), (c2 + 0.9, 7 - r2 + 0.5), arrowstyle='<->', mutation_scale=7, lw=0.9, color='black'))
    axs[0].text(0, 8.25, 'a', fontweight='bold', fontsize=9)
    s = F['shot']
    board(axs[1], s['b'])
    xs = [p['c'] + 0.5 for p in s['path']]; ys = [7 - p['r'] + 0.5 for p in s['path']]
    axs[1].plot(xs, ys, color=BEAM, lw=1.3)
    r, c = divmod(s['cap'], 10)
    axs[1].plot([c + 0.2, c + 0.8], [7 - r + 0.2, 7 - r + 0.8], color=BEAM, lw=1.3); axs[1].plot([c + 0.2, c + 0.8], [7 - r + 0.8, 7 - r + 0.2], color=BEAM, lw=1.3)
    axs[1].text(0, 8.25, 'b', fontweight='bold', fontsize=9)
    fig.subplots_adjust(left=0.01, right=0.99, top=0.92, bottom=0.02, wspace=0.06)
    fig.savefig(os.path.join(HERE, 'fig_infil.pdf')); fig.savefig('/tmp/fig_infil.png', dpi=200)

# ---------- 図 2 ----------
def load(name):
    return {json.loads(l)['id']: json.loads(l)['result'] for l in open(os.path.join(RUNS, name)) if l.strip()}

def fig_share():
    # 2026-11-26：1 周目（v2c）に、3 周目（g3q16）と 4 周目（g4q32）の地形を重ねた（scan2/summary.json）
    S = json.load(open(os.path.join(RUNS, 'scan2', 'summary.json')))
    fig, ax = plt.subplots(figsize=(10.0 * CM, 4.8 * CM))
    style = {'g1(v2c)': ('o', '-', 'black', 'Round 1'), 'g3q16': ('s', '--', '0.35', 'Round 3'), 'g4q32': ('^', ':', '0.1', 'Round 4')}
    off = {'g1(v2c)': -1.2, 'g3q16': 0.0, 'g4q32': 1.2}
    for k, (mk, ls, col, lab) in style.items():
        pts = S[k]
        xs = [p[0] + off[k] for p in pts]; ys = [p[1] for p in pts]
        ax.errorbar(xs, ys, yerr=[[p[1] - p[2] for p in pts], [p[3] - p[1] for p in pts]], fmt=mk, ls=ls, color=col, ms=3, lw=0.8, elinewidth=0.5, capsize=1.2, label=lab, mfc='white' if k != 'g1(v2c)' else col)
    ax.axhline(S['g1(v2c)'][0][1], color='0.6', lw=0.6, ls='-.')
    ax.set_xlabel('Factor of the network correction used in search'); ax.set_ylabel('Score on human test set')
    ax.set_xticks([0, 10, 18, 25, 35, 50, 100]); ax.set_xticklabels(['0', '0.1', '0.18', '0.25', '0.35', '0.5', '1']); ax.tick_params(axis='x', labelsize=5.5); ax.set_ylim(0.25, 0.97)
    for sp in ('top', 'right'): ax.spines[sp].set_visible(False)
    ax.legend(frameon=False, fontsize=6.5, loc='lower left')
    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(HERE, 'fig_share.pdf')); fig.savefig('/tmp/fig_share.png', dpi=200)


def fig_surv():
    # 2026-11-27：要塞がまだ崩れていない割合を手数ごとに（surv_table.py の出力 surv.json）
    S = json.load(open(os.path.join(RUNS, 'surv.json')))
    fig, axs = plt.subplots(1, 2, figsize=(12.0 * CM, 4.8 * CM), sharey=True)
    style = {'nn200': ('-', 'black', 1.2, 'Network, 200 ms'), 'so200': ('--', 'black', 0.9, 'Search-only, 200 ms'),
             'so1000': (':', '0.3', 1.1, 'Search-only, 1 s'), 'so3000': ('-.', '0.55', 0.9, 'Search-only, 3 s')}
    for ax, (k, title) in zip(axs, [('357', '357 fortress positions'), ('617', '617 positions, attacker ahead')]):
        for a, (ls, col, lw, lab) in style.items():
            ax.step(range(81), S[k][a]['surv'], where='post', ls=ls, color=col, lw=lw, label=lab)
        ax.set_xlim(0, 80); ax.set_ylim(0, 1); ax.set_xticks([0, 20, 40, 60, 80])
        ax.set_xlabel('Plies played from the position'); ax.set_title(title, fontsize=7, pad=3)
        for sp in ('top', 'right'): ax.spines[sp].set_visible(False)
    axs[0].set_ylabel('Fortresses still standing')
    axs[0].legend(frameon=False, fontsize=6, loc='lower left')
    fig.tight_layout(pad=0.3)
    fig.savefig(os.path.join(HERE, 'fig_surv.pdf')); fig.savefig('/tmp/fig_surv.png', dpi=200)

# ---------- 盤の図（2026-12-04、最後の見直しの「盤の図がない」への直し）----------
def fig_board():
    d = json.load(open(os.path.join(HERE, 'board.json')))
    fig, axs = plt.subplots(1, 2, figsize=(12.2 * CM, 4.9 * CM))
    board(axs[0], d['initial'])
    axs[0].text(0, 8.25, 'a', fontweight='bold', fontsize=9)
    p = d['pos']
    board(axs[1], p['b'], shade=cluster(p['b'], p['def']))
    xs = [q['c'] + 0.5 for q in p['path']]; ys = [7 - q['r'] + 0.5 for q in p['path']]
    axs[1].plot(xs, ys, color=BEAM, lw=1.1)
    axs[1].text(0, 8.25, 'b', fontweight='bold', fontsize=9)
    fig.subplots_adjust(left=0.01, right=0.99, top=0.92, bottom=0.02, wspace=0.06)
    fig.savefig(os.path.join(HERE, 'fig_board.pdf')); fig.savefig('/tmp/fig_board.png', dpi=200)

import sys
if sys.argv[1:] == ['board']: fig_board()
else: fig_infil(); fig_share(); fig_surv(); fig_board()
