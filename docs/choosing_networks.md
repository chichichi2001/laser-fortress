# Choosing a network over rounds of training data (moved out of the paper in draft v33)

This section was in drafts up to v32. References: Tesauro, *Connectionist learning of expert preferences by comparison training*, NIPS 1 (1989), 99–106; Hoki and Kaneko, *Large-scale optimization for evaluation functions with minimax search*, JAIR 49 (2014), 527–568.

The first layer of the network was trained with 128 units and then pruned to 16 (keeping the units with the largest mean activation times outgoing weight norm) and fine-tuned (learning rate 3e-4). The pruned network had the same held-out error, is faster, and passed an SPRT against the unpruned one in all three setups (point estimates +21 to +31 Elo).


The second and third rounds of data each made the network stronger than the previous one in all three setups (the table below). The fourth round, which added 14% more positions, showed no gain that our tests could detect. With the factor 0.18, the 16-unit fourth-round network passed the test against the third-round network in no setup. Raising its factor alone to 0.25 made it pass in all three, but with both networks at 0.25 it passed in none (two tests accepted H0, one ended undecided), so we could not attribute a gain to the new data.

From the second round on, the held-out mean squared error of all networks lay within 0.0009 of each other, and its order did not match playing strength. We also measured how often the evaluation used in search (factor 0.18, with the clip) orders two sibling positions as a depth-4 search of the search-only engine does. We took all children of 1,000 held-out positions (59,282, excluding moves that end the game) and pooled the 988,147 sibling pairs whose search scores differ by at least 30 points, counting a tie in the evaluation as half. Among the networks trained on game outcomes alone, this agreement followed playing strength, although the differences are small, and the context-input network fell below the round-2 network. It also favoured the two networks trained toward a depth-4 score, which were weaker; their target comes from the same kind of search as the measure. Comparison training (Tesauro) and minimax tree optimisation (Hoki and Kaneko) fit an evaluation to such orderings directly; here the ordering serves only as a measure.

**Table.** Held-out mean squared error against game result, sibling-ranking agreement with a depth-4 search, and playing strength against the previous network (200 ms, Elo range over the three setups). Strength uses the factor 0.18 for both networks, except round 4 (16-unit networks of rounds 4 and 3, both at 0.25); the round-2 variants (context inputs: plies since the last capture and ply count; targets mixing in a depth-4 search score) are compared with the round-2 network. Strength ranges are point estimates; a test accepting H0 does not show that a network was weaker. A paired bootstrap over the 1,000 positions separates round 3 from round 2 and the context-input network from round 2, not rounds 4 and 3.

| Network | Held-out error | Ranking agreement | Strength |
|---|---|---|---|
| No network | — | 0.640 | — |
| Round 2 | 0.0990 | 0.674 | +51 to +120 |
| Round 3 | 0.0987 | 0.679 | +19 to +31 |
| Round 2, context inputs | 0.0984 | 0.670 | -15 to +7 |
| Round 2, 25% depth-4 score | 0.0987 | 0.674 | -35 to -7 |
| Round 2, 50% depth-4 score | 0.0993 | 0.676 | -68 to -19 |
| Round 4 | 0.0988 | 0.679 | -5 to +15 |

## The correction factor (moved out of Section 4.1)

`fig_factor.pdf`: score of the attacker on the 101 positions of the human test set when the search adds the network correction with a given factor, both sides searching to a fixed depth of 4 and the defender being the search-only engine, for the networks of rounds 1, 3 and 4 (round 4 with 32 first-layer units). The dash-dotted line is the engine without the network. Bars are 95% bootstrap intervals over positions; neighbouring positions in the test set are similar, so the intervals are too narrow. For the round-1 network, scores were flat for factors between 0.10 and 0.25 and fell sharply at 0.35; the factor 0.18 came from SPSA on that network. For the networks of later rounds the drop disappeared, and even the full correction scored above the engine without the network.
