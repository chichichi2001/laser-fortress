# Infiltration by the scarab (moved out of the paper in draft v33)

This section was in drafts up to v32. The figure is `paper/fig/fig_infil.pdf`.

The author had the impression that the network version attacks fortresses by swapping a scarab into the defender's group. We call a swap an *infiltration* when the scarab ends next to the enemy pharaoh, and count it as *successful* when the infiltrating side's laser removes a piece of the pharaoh's group (followed through later moves) within that ply and the next five; the rate after other moves uses the same rule for every other move of that side.

In the 192 games of the equal-time 1 s match of Table 1 of an earlier draft (Section 4.3 now), the network version played 0.88 infiltrations per game, the search-only engine 0.28. A third of the network version's infiltrations succeeded, against 8.5% after its other moves (search-only engine: 17% and 2.6%). `paper/fig/fig_infil.pdf` shows an example.

Infiltration is not, however, how most fortresses fell. In the fortress games of Table 1 of the paper, an infiltration by the attacker came within the six plies up to the breaking move in 12% of the network version's breaks by the attacker and in 11% of the search-only engine's; the network version made 77 more breaks by the attacker than the search-only engine, and 10 more of them had an infiltration in that window. The count, fixed before looking, does not show which move caused a break.

Note (added with draft v33, after a review): an engine plays an infiltration when its search already sees a capture, so the high success rate reflects which swaps were chosen, not that infiltration itself works.
