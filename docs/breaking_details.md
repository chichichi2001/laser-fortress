# Breaking formations: details moved out of Section 5

The paper keeps the definitions and the conclusions of Section 5. The procedural details and secondary numbers below were in earlier drafts and are kept here. No number changed when they were moved.

## Selection of the engine positions (Section 5.1)

Positions come from 3,034 games between search-only engines at 200 ms per move, at three levels of selection:

| Level | Rule | Sampled | After the corrected capture test |
|---|---|---|---|
| Loose | held 10 turns, at least 5 pieces | 100 at random from 1,903 | 97 |
| Medium | held 20 turns, at least 5 pieces | 100 of 754 | 98 |
| Hard | held 20 turns, at least 7 pieces | all 63 | 61 |

Plies are counted from the initial setup, random opening plies included. Counting starts at ply 20 (a run already under way is counted from there), the last position of a game is not counted, and from each game and defending side we took the first position of the first run of the required length. The levels do not order difficulty.

Bootstrap: 4,000 resamples drawn with Python's `random` module, seed 1. A group joins, directly or through other positions, the engine positions that share a source game or the same setup and moves up to the position; the human positions form one group per human game. Groups are listed in the order of their first position number, and each resample draws as many groups as there are with `random.choice`; the interval is the 101st and 3,900th of the sorted values. The rate is computed over the positions of the drawn groups.

## Break rates by level (rows of Table 2 in earlier drafts, Table 1 now)

| Positions | n | Network 200 ms | Search-only 200 ms | 1 s | Difference |
|---|---|---|---|---|---|
| Loose | 97 | 68% | 44% | 66% | +24 [10, 37] |
| Medium | 98 | 69% | 43% | 65% | +27 [14, 38] |
| Hard | 61 | 74% | 49% | 77% | +25 [12, 38] |

The collapsed row "Engine, selected" (256) and the 3 s column are computed by `src/checks/nn/table2_rows.py` (run as `python3 table2_rows.py ../runs ../runs_local/buhen_valid.json`; output `src/checks/runs_local/table2_rows.json`).

## Other counts (Section 5.2)

- Counting only breaks by the attacker's laser: 61% (network) against 39% (search-only, 200 ms).
- Counting only breaks in which the removed piece was still connected to the defender's pharaoh: 38% against 22%; 42% for the 1 s and 40% for the 3 s search-only attacker.
- Material in the 256 engine positions: attacker ahead in 53, level in 89, behind in 114.
- Survival curves: the share still standing fell by 8 to 15 percentage points over the last 20 of the 80 plies, in both the 357 set and the 617 set; the network version's lead grew over the first 60 plies in both sets.

## Strength measurements (Section 5.3)

- First match, network (200 ms) against search-only at 1 s: 120 games per setup in colour-swapped pairs, without sequential stopping; +3 Elo (−26 to +32).
- Later match (1,260 games, Section 5.5): −4 (−18 to +10), bootstrap over openings.
- Against search-only at 200 ms, 3,780 games each from the same openings: search-only 1 s +189 Elo, network +171; difference 18 (+5 to +31). See `docs/strength200.md`.
- Breaks, network minus 1 s: −1 point (−9 to +7) on the 357 set, −1 (−6 to +3) on the 617 set.

## Positions with the attacker ahead (Section 5.4)

The 617 positions contain 544 distinct ones; the repeats were mostly reached early in their games. The same four attackers played each position.

## Matched pairs (Section 5.4)

Pairs share the setup, the material difference (capped at 3) and the group size (capped at 7), and are at most six plies apart (582 pairs).

- Network minus search-only 200 ms: +16 points on the formation side, +7 on the matched side; difference +9 (+2 to +16), the quantity fixed in advance. In game score the difference was −1 (−4 to +3).
- Gain of the 1 s search-only engine over the 200 ms one, formation side minus matched side: +6 (−2 to +14); at 3 s, +7 (0 to +13).
- The network's gain exceeded that of the 1 s engine by 3 points (−4 to +10).

## Reselected positions (Section 5.4)

See `docs/reselection.md`. Exploratory: the difference between the two gains without the setup weights was 9 points (+2 to +15); on the positions the network version had failed to break, the search-only engine at 1 s broke 81%, against 70% for the network version and 60% for the search-only engine at 200 ms.
