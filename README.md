# laser-fortress

Code, networks and game records for the paper
*Defensive Formations in a Laser Board Game* (Chisa Honda, draft for ACG 2027). The paper calls the measured groups "defensive formations"; scripts and file names still use "fortress" (fort, fadv, fctl) for the same thing.

The development history before publication was squashed; the full record is kept in a private repository. The plan documents written before the experiments are in `plans/` (see below).

The game is a two-player laser board game on a 10 × 8 board, played with the rules and the three common initial
setups (Classic, Imhotep, Dynasty) of Khet (a trademark of its owner). This repository is not affiliated with the
trademark owner. Inside the code the game and the engines carry the author's own names (反射盤, "hanshaban").

## Layout

| Path | What it is |
|---|---|
| `engine-rs/` | The Rust alpha-beta engine (search-only engine and network version; search options are passed as a flag string, see below). |
| `src/engine.js` | Rules in JavaScript. Every match script uses it as the referee (laser, threefold repetition, 200-ply adjudication). |
| `src/checks/rs_sprt.js`, `sprt.js` | Engine-versus-engine matches with the SPRT described in Section 2.3 of the paper. |
| `src/checks/nn/` | Network data and training (`harvest.js`, `hold_split.js`, `laser_feats.js`, `train_nn2.py`), the fortress experiment (`buhen.js`, `buhen_play.js`), infiltration counts (`swaps.js`, `assass_follow.js`), the error decomposition (`decomp.js`) and the sibling-ranking measure (`rankcheck.js`, `boot_rank.py`). |
| `src/checks/draw_puzzles.js`, `conv/` | Fixed-depth scans on the 101 test positions from the author's games (Section 3.2). |
| `src/checks/tune/`, `spsa.js` | Texel fitting and SPSA tuning of the 12 evaluation weights. |
| `src/checks/fortress/` | Exploratory fortress analysis (proof-number search, rising moves). |
| `src/khetai_bridge/` | Bridge to the public engine khetai (Section 2.3, "A public engine"). khetai itself is not included; see its README. The search loop in `ai_harness.c` follows khetai's own entry point (MIT License, see `KHETAI_LICENSE.txt`). |
| `nn/models/` | Network weights used in the paper (`net_<name>.txt`) and training logs. |
| `src/checks/runs/`, `src/khetai_bridge/runs/` | Game records (`*.games.jsonl`) and test summaries (`*.summary.json`) of every match, including experiments not reported in the paper. |
| `src/checks/runs_local/` | Fixed-depth scans (`scan2/`, `eqd4_*`) and the inputs and outputs of the ranking measure (`rank/`). |
| `paper/fig/` | Script for Fig. 1 (board), and scripts for figures of earlier drafts (survival curves; `docs/fig_factor.pdf`). |

Comments in the code are in Japanese.

## Network names

`v2c` round 1 (128 units), `g2q16` round 2, `g3q16` round 3 (the network version in Sections 4–5), `c3q16` round-2 data with
context inputs (plies since the last capture, ply count), `t25q16` / `t50q16` round-2 data with 25% / 50% of a depth-4 search score mixed into the target,
`g4q16` / `g4q32` / `g4n128` round 4 with 16 / 32 / 128 first-layer units. "q16" networks were pruned from 128 to 16 units.

## Build

```
(cd engine-rs && cargo build --release)    # no external crates
node src/test.js                            # rule tests, should print ALL PASS
```

The engine reads a flag string. The network version used in the paper is

```
pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500,nn18,nnq,nnl170
```

with `HANSHABAN_NN=nn/models/net_g3q16.txt`; the search-only engine is the same string without `nn18,nnq,nnl170`.
`nn<k>` sets the factor in percent; `nn2` makes one side read `HANSHABAN_NN2` instead.

## Threefold repetition

The referee (`src/engine.js`, and the same rule in `engine-rs/`) declares a draw at the third occurrence of the same position with the same side to move, counting the initial position and, in the formation replays, the moves leading to the start position. A position includes each piece's stored orientation. A scarab's orientations o and o+2 reflect the beam the same way but are stored as different, so a position can look the same three times before the draw is called. In the 7,560 games of the strength comparison of Section 5.3, 75 (1.0%) went on past a third look-alike repetition; scoring those games as draws at that point changes D from 17.8 to 16.5 Elo. In the 9,963 recorded formation replays (9,935 of them in the sets of the paper), a look-alike third repetition came after the start of the replay and before the first break in 13 games, none in the 357 and 617 sets. In 15 more games, 4 of them in the 357 set and 7 in the 617 set, the start position had already looked the same three times in its source game, and the group was later broken in the replay. Counting all 28 groups as not broken changes no break rate in Table 1 by more than 1 percentage point (at most 0.8).

## Data fields

- Position files (`src/checks/nn/data/*_positions.jsonl`): `pi` position number; `setup`; `moves` from the initial setup; `def` the defending side; `src` the source: for engine positions `<file>#<i>` where `i` is the game's `i` field (not the line number), for the human positions the problem id (for example `senusret3_36`), for the reselected positions of layer N `g200_<setup>_s<seed>#<k>` with k = 2 × opening seed + (0 if the network version played first, else 1), and for layer S `W12/<run>#<idx>`; `tier` the set: `yurui` / `futsuu` / `katai` = Loose / Medium / Hard of `docs/breaking_details.md`, `hito` = the human test set, `adv` = attacker ahead (617), `ctl` = matched positions (582), `repick` = reselected, with the layer (`N` or `S`) in `layer`.
- Replay files (`buhen_*`, `fadv_*`, `fctl_*`, `repick_*`): `att` the attacker, `rocket` = search-only engine and `nn` = network version; `att_ms` its time per move (newer files); `broken`; `brokenAt` the ply of the first break counted from the start position (1-based), −1 if not broken; `brokenBy` whose laser (`att` or `def`, empty if not broken); `winner`: 0 or 1 a side, 2 a draw, −1 no result within 80 plies; `score` the attacker's score (1 for a win, 0 for a loss, 0.5 for a draw or no result).
- Match files (`*.games.jsonl` of `rs_sprt.js`): `i` game number, `seed` opening seed, `a_silver` true if engine A plays side 0, `score` the score of A (1, 0.5, 0), `depth_a` / `depth_b` mean search depths.
- Engine nicknames in names and comments: `rocket` (ろけっと) is the search-only engine and `kariage` (かりあげ) the network version; `buhen` is the name of the formation experiment.
- `answer_Q69` and `Q66`–`Q68` in some outputs refer to the questions of the plan documents in `plans/`.

## Where each result comes from

| Paper | Records | Script |
|---|---|---|
| Section 2.3, "A public engine" (khetai ladder; the paper gives the main numbers, the full table is in the summaries) | `src/khetai_bridge/runs/timeodds2_*` | `src/khetai_bridge/match.js` with `RUST_ENGINE=engine-rs/target/release/hanshaban` (see its README) |
| Fig. 1 (board) | `src/checks/nn/data/buhen_positions.jsonl` (position 287) | `paper/fig/dump_board.js` → `paper/fig/board.json`, `paper/fig/make_figs.py board` |
| Section 3.2 (changes tried against fortresses; a table in earlier drafts) | `src/checks/runs/sen3_*.jsonl`, `seti1_*.jsonl`, `sq_classic.summary.json` | see "Changes tried against fortresses" below |
| Section 4.3, SPRTs at 200 ms and 1 s (Table 1 of earlier drafts) | `src/checks/runs/tc200ms_g3q16_vs_rocket_*`, `tc1s_g3q16_vs_rocket_*` | `src/checks/rs_sprt.js` |
| Table 1 (fortress breaking) | `src/checks/nn/data/buhen_positions.jsonl`, `src/checks/runs/buhen_play2_part*.jsonl` (with moves) | `src/checks/nn/buhen.js`, `buhen_play.js`, `buhen_infil.js`, `buhen_table.py` (with `src/checks/runs_local/buhen_valid.json`), `buhen_kinds.js`; the "Engine, selected" row and the 3 s column from `table2_rows.py` (output in `src/checks/runs_local/table2_rows.json`); the three selection levels of earlier drafts in `docs/breaking_details.md` |
| Section 5.3, Table 3 (by setup and the "All" row) and the 1 s and 3 s columns of Table 1 (slower search-only attacker) | `src/checks/runs/buhen_ctl1000_part*.jsonl` (1 s), `buhen_ctl3000_part0.jsonl` (3 s), `tc200ms_b1000ms_g3q16_vs_rocket_*` (strength) | `src/checks/nn/buhen_play.js` with `ATTS=rocket ATT_MS=1000` (or `3000`), `src/checks/rs_sprt.js` with `B_MS=1000 NOSTOP=1`, `src/checks/nn/ctl_table.py` (output in `src/checks/runs_local/ctl_table.json`; the split by setup from `ctl_setup.py` in `ctl_setup.json`) |
| Section 5.4 and the "Attacker ahead" row of Table 1 (positions with the attacker ahead) | `src/checks/nn/data/fadv_positions.jsonl`, `src/checks/runs/fadv_play_part*.jsonl` (network and search-only at 200 ms), `fadv_ctl1000_part*.jsonl`, `fadv_ctl3000_part*.jsonl` | `src/checks/nn/select_adv.js` (selection), `buhen_play.js`, `fadv_table.py` (output in `src/checks/runs_local/fadv_table.json`) |
| Table 2 (game results of the attacker on both fortress sets) | the run files of Table 1, Section 5.3 and Section 5.4 | `src/checks/nn/wdl_table.py` (output in `src/checks/runs_local/wdl_table.json`) |
| Survival of fortresses by ply (repository only, `paper/fig/fig_surv.pdf`) | the run files of Table 1, Section 5.3 and Section 5.4 | `src/checks/nn/surv_table.py` (output in `src/checks/runs_local/surv.json`), `paper/fig/make_figs.py` |
| Section 5.4, matched positions without a fortress (the matched row of Table 1) | `src/checks/nn/data/fctl_positions.jsonl`, `src/checks/runs/fctl_play_part*.jsonl`, `fctl_ctl1000_part*.jsonl`, `fctl_ctl3000_part*.jsonl` (and the `fadv_*` files) | `src/checks/nn/select_ctl.js` (candidates), `match_ctl.py` (matching), `buhen_play.js`, `fctl_table.py` (output in `src/checks/runs_local/fctl_table.json`), `fctl_extra.py` (the slower engines' gains, `fctl_extra.json`) |
| Section 5.5, Table 5 (who holds fortresses in ordinary games) and the later-match Elo in Table 3 | `src/checks/runs/xplay_{X,N,S}_{classic,imhotep,dynasty}_s{31,32,33}.games.jsonl` | `src/checks/nn/xplay_prep.py`, `w12_fort_scan.js`, `xplay_table.py` (output in `src/checks/runs_local/xplay_table.json`) |
| Section 5.2, breaks of the group still connected to the pharaoh; Section 5.5, groups held for 10 turns whether hittable or not (checks added after review) | the run files of Table 1 and Section 5.4; the `xplay_*` games | `src/checks/nn/check_w1w4.js` (`w1` replays each game, output in `src/checks/runs_local/w1w4/`, summarised by `w1_table.py` into `w1_table.json`; `w4` scans the inputs made by `xplay_prep.py`, output in `w1w4/group_scan/`, then `xplay_table.py` gives `xplay_group_table.json`) |
| Section 5.3, strength against the 200 ms search-only engine; Limitations | `src/checks/runs/g200_*_s3[456].games.jsonl`, `src/checks/runs/s1000v200_*` | `docs/strength200.md`; `src/checks/nn/strength_table.py` → `src/checks/runs_local/strength_table.json` |
| Section 4.3, Elo by setup against the 200 ms search-only engine, and the "vs 200 ms" column of Table 3 (added after review) | `src/checks/runs/g200_*_s3[456].games.jsonl`, `src/checks/runs/s1000v200_*` | `src/checks/nn/strength_setup.py` (output in `src/checks/runs_local/strength_setup.json`) |
| Section 5.3, Table 4: break rates by setup against a search-only engine of the same strength (added after review; exploratory) | the `buhen_*`, `fadv_*` and `repick_*` run files; `src/checks/runs_local/strength_setup.json` | `src/checks/nn/elo_matched.py` (output in `src/checks/runs_local/elo_matched.json`) |
| Section 2.2, the 12 evaluation features | | `docs/evaluation_features.md` |
| Section 5.4, positions with the attacker at least two pieces ahead (exploratory) | the `fadv_*` and `repick_*` run files | `src/checks/nn/fadv_table.py` (`adv2` in `src/checks/runs_local/fadv_table.json`), `src/checks/nn/adv2_repick.py` (output in `src/checks/runs_local/adv2_repick.json`) |
| Section 5.4, last paragraph, and the two reselected rows of Table 1: positions reselected by the attacker that failed in the source games | `src/checks/runs/g200_*.games.jsonl` (7,560 new games), `src/checks/runs/w12_s200/` (3,000 self-play games), `src/checks/runs/repick_*.jsonl` (replays) | `docs/reselection.md` (design fixed before the replays, commands and results); `src/checks/nn/repick_table.py` → `src/checks/runs_local/repick_table.json` |
| Limitations, selected versus matched positions | the `fadv_*` and `fctl_*` run files | `src/checks/nn/fdef_table.py` (output in `src/checks/runs_local/fdef_table.json`) |
| Procedural details and secondary numbers of Section 5 (moved out of the paper) | the run files above | `docs/breaking_details.md` |
| Infiltration (in earlier drafts, no longer in the paper; details in `docs/infiltration.md`) | `src/checks/runs/tc1s_g3q16_vs_rocket_*` | `src/checks/nn/swaps.js`, `assass_follow.js`, `assass_fortress.js`, `paper/fig/` |
| Factor landscape (`docs/fig_factor.pdf`; Fig. 1 of earlier drafts) | `src/checks/runs_local/scan2/`, `eqd4_*` | `src/checks/draw_puzzles.js play --depth 4` |
| Choosing a network (moved out of the paper to `docs/choosing_networks.md`) | `src/checks/runs/cut_*`, `src/checks/runs_local/rank/` | `src/checks/rs_sprt.js`, `src/checks/nn/rankcheck.js`, `decomp.js`, `boot_rank.py` |

The SPRT results of Section 4.3 (Table 1 of earlier drafts) are recomputed from the recorded games: when the record file holds every game up to the point where the test stopped, `rs_sprt.js` only re-tallies it (if the file stops earlier, it plays the missing games). It rewrites the `.summary.json` (only `minutes` changes), so run it on a copy if you want to compare. For example, Classic at 200 ms:

```
cd src
SETUP=classic HANSHABAN_NN2=../nn/models/net_g3q16.txt node checks/rs_sprt.js 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500,nn18,nnq,nnl170,nn2' 'pvs,null2,qs2,w3=100/80/77/493/-633/-148/-2/-19/-9/58/5/-28,mate500' 200 0 20 1200 1 checks/runs/tc200ms_g3q16_vs_rocket_classic
```

For example, the ranking column of the table in `docs/choosing_networks.md`:

```
cd src
node checks/nn/rankcheck.js score checks/runs_local/rank/ref4.jsonl checks/runs_local/rank/nn_g2q16.jsonl checks/runs_local/rank/nn_g3q16.jsonl
```

`buhen_valid.json` lists the 256 engine positions that still meet the selection rule after a fix to the fortress test (a swapped defending piece shot on its new square was missed). It was made by running the corrected `buhen.js` in `games` mode on the 3,034 source games with the settings of each level (`MIN_SIZE=5 STABLE=10`, `MIN_SIZE=5 STABLE=20`, `MIN_SIZE=7 STABLE=20`) and keeping the sampled positions that were selected again at the same ply; the seven dropped are positions 29, 43, 81, 109, 113, 241 and 253. The 263 engine positions were sampled from the output of the earlier `buhen.js` with seed 20261124; the sampling code was not kept, and the sample itself is `src/checks/nn/data/buhen_positions.jsonl`. `buhen_table.py` reports the break rates by selection level of earlier drafts on these and the 101 human positions; the collapsed row "Engine, selected" and the 3 s column of the current Table 1 come from `table2_rows.py`, except the 3 s value of the matched row, which comes from `fctl_table.py` (`control.so3000.broken`).
The first run of the fortress experiment (`buhen_play_part*.jsonl`) kept only the outcome of each game, not its
moves; it was repeated with the moves saved (`buhen_play2_part*.jsonl`), and the paper reports the repeated run.
The slower-attacker files hold one game per position (the search-only engine as attacker), so they are joined with
the network version's games in `buhen_play2_part*.jsonl` by position number. For example:

```
cd src/checks/nn
python3 ctl_table.py data/buhen_positions.jsonl ../runs_local/buhen_valid.json ../runs
```
The training positions (about 2.2 million) and the held-out position lists are not in this repository because of
their size. The self-play game records they were taken from are in `src/checks/runs/self_*`.

## Changes tried against fortresses (Section 3.2)

Each change was proposed after looking at the two games against the author and is a flag of the Rust engine
(described in the comments of `engine-rs/src/lib.rs`). Each was tried with the setting below (`ds` with two);
`dc18,rep94` are the values of an earlier SPSA run. The paper describes the four marked with *; the others did not help either.

Test sets, all at 200 ms per move, the changed engine playing the side to move against the unchanged engine, played to the end
(200 plies at most): the 42 positions of the first game (`sen3_*`), the 59 of the second (`seti1_*`), and a
conversion set of 214 positions (`conv_*`: 15 attacking positions from the author's games, 94 attacking and 105
defending positions from engine games checked to be drawn). Results are wins / draws / losses of the changed engine.

| Change | Flag | First game (42) | Second game (59) | Conversion set (214) | SPRT (Elo, 95%) |
|---|---|---|---|---|---|
| none (200 ms) | | 19 / 18 / 5 | 19 / 30 / 10 | 64 / 89 / 61 | |
| none, both sides 1 s | | 12 / 23 / 7 | | | |
| * anti-repetition when no capture for 16 plies | `xs16` | 14 / 16 / 12 | | 46 / 92 / 76 | |
| * discount material by the defender's edge-facing pyramids | `bd50` | 16 / 11 / 15 | | 47 / 77 / 90 | |
| * shrink the score towards a draw without captures | `ds200` | 16 / 18 / 8 | | | Classic −17 [−43, +10], Imhotep −29 [−61, +3], Dynasty +1 [−14, +16], all H0 |
| same, faster | `ds100` | 8 / 19 / 15 | | | |
| * prefer the move that leaves the fewest safe replies | `sq20` | 17 / 14 / 11 | 23 / 12 / 24 | | Classic −56 [−100, −14], H0 |
| encourage exchanges when ahead | `sb50` | 16 / 22 / 4 | | 68 / 81 / 65 | |
| anti-repetition and exchanges | `xs16,sb50` | 8 / 18 / 16 | | 41 / 84 / 89 | |
| contempt and repetition penalty | `dc18,rep94` | | | 68 / 73 / 73 | −12 [−36, +12], H0 (on an earlier evaluation, `ev3`) |
| reverse reading from the pharaoh | `rv=80/-52` | | | 55 / 84 / 75 | |

The records are in `src/checks/runs/` (`sen3_*.jsonl`, `seti1_*.jsonl`, `conv_*.jsonl`, `ds_*.summary.json`,
`sq_classic.summary.json`, `spsa_check_dcrep.summary.json`).

## How this code was written

The engine code and most experiment scripts were written by an AI model (Claude, Anthropic) under the author's
direction, and the author did not read every line. All strength claims in the paper rest on the game records in this
repository. Before submission, the central numbers were recomputed from the records by separate AI models that were
given the paper's and the docs' descriptions of each computation and the records, but not this code.

## License

Code: MIT (see `LICENSE`). Game records, positions and network weights: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The draft of the paper in `paper/` is not covered by these licenses.
