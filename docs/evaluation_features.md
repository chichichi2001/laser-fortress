# Features of the search-only engine's evaluation

The evaluation of the search-only engine (Section 2.2) is a weighted sum of 12 features, all from the side to move:

1–2. Material: pyramids and anubis pieces, counted separately.
3–6. Which laser currently hits which pharaoh (four features: own or enemy laser, own or enemy pharaoh).
7. Which other pieces the beams hit.
8. How close each beam comes to the enemy pharaoh.
9. The number of reflections.
10. The number of mirror pieces.
11. The number of friendly pieces around the pharaoh.
12. How often the enemy beam passes next to the pharaoh.

Scores are in units in which a pyramid is worth about 100 and an anubis about 80. The weights were fitted to game outcomes by logistic regression and then tuned by SPSA; the values are in the engine flag `w3=...` (README, "Build") and the feature code is `src/checks/tune/features3.js` (the same features as `engine-rs/src/lib.rs`).
