# Strength against the 200 ms search-only engine (Section 5.3; Limitations)

The defender in all formation experiments is the search-only engine at 200 ms per move. This experiment compares two attackers against that engine in ordinary games: the network version at 200 ms and the search-only engine at 1 s. The question, the quantity, the reading of each answer and the paper sentences for each answer were fixed before the 1 s games were played. The analysis script was written and frozen before those games too.

## Material

- **Network version at 200 ms vs search-only at 200 ms:** `src/checks/runs/g200_<setup>_s<34|35|36>.games.jsonl`, 3,780 games. These games were played for `docs/reselection.md`.
- **Search-only at 1,000 ms vs search-only at 200 ms:** `src/checks/runs/s1000v200_<setup>_s<34|35|36>.games.jsonl`, 3,780 new games, played with `src/checks/rs_sprt.js` with `NOSTOP=1` and `B_MS=200`.
  - Seeds and pair numbers match the network-version games, so every game has the same four random opening plies and the same colours as its counterpart.
  - The conditions of each run (flags, times, engine commit, `lscpu`) are in `s1000v200_conditions_s<seed>_<setup>.json`.

## Quantity (fixed in advance)

- **Score:** the score of an opening is the mean of its two colour-swapped games, from the 1 s side or the network side.
- **Elo:** −400 log10(1/s − 1), where s is the mean of the opening scores.
- **D:** Elo(1 s vs 200 ms) − Elo(network vs 200 ms).
- **Interval:** a bootstrap over openings within each setup (both sides resampled with the same openings). There are 4,000 resamples, using Python `random` with seed 1: setups in the order classic, imhotep, dynasty, openings in increasing seed, each drawn with `random.choice`. The interval is taken from sorted values 100 and 3,899 (0-based).

## Result

| | Elo against search-only 200 ms |
|---|---|
| Network version, 200 ms | 171 (162 to 180) |
| Search-only, 1 s | 189 (180 to 198) |

D = +18 (+5 to +31).

The mean search depth of the 200 ms engine differed by at most 0.12 plies between the two sets, per setup. Six of the nine 1 s runs ran on AMD EPYC 7B12 CPUs and three on Intel Xeon 2.20 GHz.

## Reproduce

```
cd src/checks/nn
python3 g200_prep.py ../runs /tmp/s_in s1000v200 && node check_games.js /tmp/s_in/*.jsonl
python3 strength_table.py ../runs
```
