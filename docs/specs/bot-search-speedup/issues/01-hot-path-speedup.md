# Search hot-path speedup, no change in play

Status: ready-for-human

The search finds the same moves with the same scores and the same node counts, in about half the CPU time.
A merge needs an independent review (docs/CHANGES.md).

## What changed

1. `quiesce` (out of check) tests the legality of quiet moves only until it finds one legal move.
   Before, it made the full legal list and then removed the quiet moves.
   `genLegal` is now `genCandidates` plus `legalCandidate`; its callers see no change.
2. The search keeps the net's two accumulators through `write` and `undo` (`nnueToggle`).
   A leaf reads them with `evalBoardAcc` / `nnueEvalAcc` and does not rebuild them.
   The sums are the same integers, so the evaluation is the same.
3. `squareOf` (a plain loop) replaces `Uint8Array.indexOf` / `includes` for the king and catapult look-ups
   in `findKing`, `isAttacked` and the search. It gives the same first square, two to four times faster.

## Checks

- 16-position benchmark, depth 4, residual net: the same best move, score and node count in each position.
  Search CPU time 4175 ms to 2050 ms (median of 3 interleaved runs), 2.04x the nodes per second.
- 495-position dump (10 rule sets: default, Haste/Freeze with `markFree`, always-on powers, three card deals,
  double first turn, classic chess, a design): the same legal lists, perft 2, quiescence scores,
  search legal lists (fast legality on and off) and depth-3 search results, linear and residual.
- New net test: kept accumulators give `nnueEval`'s answer after random adds and removes.
- `npm run typecheck`; `KINGDOWN_TEST_FILE='src/{rules,ai}/**/*.test.ts' npm test`: 26 files, 823 tests passed.

The benchmark, the dump and the report are outside the repo, in the lane's run folder (`lane-aa-search-speed`).

## Comments
