# Reselecting fortress positions by the attacker that failed (Section 5.4, last paragraph)

The positions of Sections 5.2 and 5.4 were selected from games in which the search-only engine at 200 ms failed to break the defender's group, which tilts the replays against that engine. This experiment changes only the attacker of the source games. The design, the quantities, the reading of each answer and the paper sentences for each answer were fixed before the replays were played. The analysis script was written and frozen before the replays too.

## Material

- **Layer N:** 7,560 new games between the network version at 200 ms (A) and the search-only engine at 200 ms (B). They were played with `src/checks/rs_sprt.js` with `NOSTOP=1`, seeds 34–39, 210 colour-swapped pairs per setup and seed. The files are `src/checks/runs/g200_<setup>_s<seed>.games.jsonl`.
  - Seeds 34–36 were planned. They gave 292 positions, below the pre-set minimum of 300, so seeds 37–39 were added once, as fixed in advance.
  - Only sides where B defended (A attacked) are used.
- **Layer S:** 3,000 self-play games of the search-only engine at 200 ms, from an earlier, separate project with the same engine code (comments aside) and settings. The files are `src/checks/runs/w12_s200/rt<k>_S200_<setup>.games.jsonl`. Both defending sides are used.
- **Selection:** `src/checks/nn/select_adv.js` with its default `MIN_ADV=1`, the same rule as the 617 positions of Section 5.4. This gives 608 positions in layer N and 629 in layer S, 1,237 in all, in `src/checks/nn/data/repick_positions.jsonl` (sha256 `96b1c3fa594169d98b753d9a1a52a89e70d58226c1730e1b6a60bf0365fbaf59`).
- **Replays:** `src/checks/nn/buhen_play.js`, with the defender always the search-only engine at 200 ms and 80 plies. The attackers are the network version at 200 ms and the search-only engine at 200 ms (`repick_play_part*.jsonl`), plus the search-only engine at 1 s (`repick_ctl1000_part*.jsonl`, exploratory).

## Quantities (fixed in advance)

- **g(layer):** the network version's break rate minus the 200 ms search-only engine's, over the positions of a layer.
- **D:** the mean over the three setups, with equal weights, of g(S, setup) − g(N, setup).
- **Bootstrap:**
  - Groups join positions that share a source game, an identical position, or the same setup and first four (random) plies. There are 1,186 groups, and none spans both layers.
  - All groups go in one bag. Each of 4,000 resamples (Python `random`, seed 1) gives g(N), g(S) and D. The 95% interval is taken from sorted values 100 and 3,899 (0-based).
- **Reading:** if the lower end of the interval is above 0, the answer is "greater than 0". If the interval contains 0, including an end at exactly 0, the answer is "not clear".

## Results

| | positions | network 200 ms | search-only 200 ms | g (95% interval) |
|---|---|---|---|---|
| Layer S (search-only engine failed) | 629 | 70.1% | 51.5% | +18.6 (+13.8 to +23.5) |
| Layer N (network version failed) | 608 | 69.9% | 59.9% | +10.0 (+5.1 to +15.1) |

D = +7.3 (−0.2 to +14.7): not clear.

Exploratory, not fixed in advance:
- D without setup weights was +8.6 (+1.6 to +15.4).
- The 1 s search-only engine broke 81.1% in layer N and 68.5% in layer S.
- Per-setup tables are in `src/checks/runs_local/repick_table.json`.

## Reproduce

```
cd src/checks/nn
python3 g200_prep.py ../runs /tmp/g200_in && node check_games.js /tmp/g200_in/*.jsonl
mkdir -p /tmp/sel_g /tmp/sel_w
for f in /tmp/g200_in/*.jsonl; do b=$(basename $f); node select_adv.js /tmp/sel_g/$b $(echo $b | cut -d_ -f2) $f; done
for f in ../runs/w12_s200/*.games.jsonl; do b=$(basename $f .games.jsonl); node select_adv.js /tmp/sel_w/$b.jsonl ${b##*_} $f; done
python3 repick_prep.py /tmp/sel_g /tmp/sel_w | sha256sum      # 96b1c3fa…
node check_repick.js data/repick_positions.jsonl ../runs/repick_*.jsonl
python3 repick_table.py data/repick_positions.jsonl ../runs
```
