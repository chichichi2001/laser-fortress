# Plans written before the experiments

The paper says in several places that a quantity or a decision rule was fixed before the games were played or before the result was looked at. These files are the written plans behind those statements. They are in Japanese, as they were written. The full development record, with commit times, is kept in a private repository; the copies here are taken from it unchanged except as noted below.

| Paper | File | Fixed |
|---|---|---|
| Section 5.3, the rule on a slower search-only attacker | `roadmap_rules.md` (first two entries) | 2026-11-26 |
| Section 5.4, positions with the attacker ahead (617) | `roadmap_rules.md` | 2026-11-27 |
| Section 5.4, matched positions (582 pairs) | `roadmap_rules.md` | 2026-11-27 |
| Limitations, selected versus matched positions | `roadmap_rules.md` | 2026-11-27 |
| Section 5.4, reselected positions | `REPICK_PLAN.md` (v0.3) | 2026-12-02 |
| Section 5.3, strength against the 200 ms search-only engine | `STRENGTH200_PLAN.md` (v0.2) | 2026-12-04 |
| Section 5.5, who holds formations in ordinary games | `XPLAY_PLAN.md` (v0.2) | 2026-12-01 |

`roadmap_rules.md` holds the entries of the research log that fixed the first four; only the lines that state what was fixed are copied, not the results, except a note on which numbers had already been seen before one rule was written. The three plan documents are complete, including the results that were added after the games.

What was changed in the copies:

- The author's own remarks quoted in the record, and the author's predictions of the results, are replaced by （伏せた） ("withheld"). The predictions of the AI assistant are kept.
- Google Drive file identifiers are removed.
- The author's name and the times of the remarks are kept, so that the order of decisions can be followed. Where the author had no prediction, the plans say so.

Terms in the plans: 要塞 ("fortress") is the defensive formation of the paper; かりあげ and NN 版 are the network version; ろけっと is the search-only engine; Q63 to Q69 are the questions whose answers the outputs in `src/checks/runs_local/` report. Table numbers in the plans are those of the draft at the time (the break-rate table was Table 3 and is now Table 1).
