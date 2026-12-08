# Repair the last edge cases of the rule base

Type: task

Status: claimed

Branch `feat/framework-edge-fixes` starts at `98a87811d`. It repairs four items that the rule base review left open. The proofs are in the run folder `runs/tools/framework-edge-fixes/` (names below are relative to it).

## Scope

1. **Tests.** A clean-must-pass test now fails when its check does not apply (`NOT_APPLICABLE`). Optional witness moves prove that a check with no not-applicable branch had something to judge. `fixed-G2-drop` needs `G@a1` once and `Ke1-e2!H` once. The second Beast test says "captured Beast". Proofs: `proofs/tests/`.
2. **Guard shove.** Under `guardNoCapital` and `guardNoSecondRank`, the ogre shove and the design push keep a displaced guard off its banned squares. The guard landing oracle judges each displaced piece. Proofs: `proofs/shove/fixed-guard-shove.red.txt`, `proofs/shove/guard-landing.red.txt` and their green files.
3. **March.** A side whose king has the always-on March gets no move from a March card. The finding `cards-a-4-march` leaves the store. Proofs: `proofs/march/fixed-cards-a-4-march.red.txt`, `proofs/march/cards.red.txt` and their green files. An old saved line with such a card move (`e3-e5!M`, or `!M!Y` and `!M!Z` through a Mirror card) still replays to the old positions: `legacyStrikeForLan` reads it through `legacyMarchMove`. Proofs: `proofs/repair4/march-base.out.txt` and `proofs/repair4/r1-cards.red.log`.
4. **Double first turn.** The lab rule `secondPlayerDoubleFirstTurn` reads position state, not the ply count. FEN field 7 writes the state as `s`. The findings B1, G1 and G1-held leave the store. The lab walk floor `card.Morph` follows the documented rule (`proofs/repair4/floors.out.txt`). Proofs: `proofs/double/` (red files per test, `walks-final/`). The en-passant square after Black's first double-turn move was a base defect: the FEN reader dropped it. With token `s` and a rank-6 square the reader now takes Black as the side that made the step, so the FEN round-trips; a rank-3 square that White made reads as before. Proofs: `proofs/repair4/double-ep-equal.out.txt`, `proofs/repair4/double-ep-white.before.txt`, `proofs/repair4/r2-classic-chess.red.log` and `proofs/repair4/r2b-classic-chess.red.log`.
5. **Leap (owner answer "yes, fix Leap", 2026-12-08).** A side whose king has the always-on Leap gets no move from a Leap card. The finding `cards-a-4-leap` leaves the store. The case is lab only. Proofs: `proofs/leap/fixed-cards-a-4-leap.red.txt`, `proofs/leap/twin-cover.base.txt` (421,261 card moves, each with a plain twin) and `proofs/leap/twin-cover.head.txt`.

## Stored files

Five commits write stored files of `tools/rules-matrix/`: one after the four repairs, one after the review repairs, one after the line reference pass (the matrix digest only), one that moves the engine line numbers in `causal-claims.json`, and one after the Leap repair. The branch adds one engine archive pair, `013c6d28…`; each later write replaces the unreleased pair of the write before it (`906460c7…`, then `dba3b9d7…`). The record of each moved row and its cause is `store-diff.md`. The gate logs are in `logs/restamp/`, `logs/restamp2/`, `logs/restamp3/`, `logs/restamp4/` and `logs/final/`. The final proof is in `proofs/final/` and the report is `framework-edge-fixes.md`.

## Open

- **G2-castle** stays a known finding. The owner decides to leave it untouched.
- **The borrowed guard step under Mimic and Control** keeps the guard's landing ban for a non-guard piece. This is a lab rule question for the owner.

## Comments
