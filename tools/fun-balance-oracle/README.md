# Fun & Balance Oracle

Offline measurements from supplied observations. The tool does not play games, search
positions, change rules, choose variants, or issue release recommendations. The examples
are entirely synthetic; their numbers demonstrate the calculations, not game balance or fun.

From the repository root, with dependencies installed:

```sh
./node_modules/.bin/tsx -e "import { measureFixtures } from './tools/fun-balance-oracle/fixtures'; console.log(JSON.stringify(measureFixtures(), null, 2));"
KINGDOWN_TEST_FILE=tools/fun-balance-oracle/oracle.test.ts npm test
```

## Inputs and controls

Import the TypeScript functions below. They consume typed arrays in memory; there is no
manifest loader, simulator, or worker. `Side` is `0` for White and `1` for Black.

| Module | What it measures | What to supply |
| --- | --- | --- |
| `balance.ts` | First-mover and tested-seat score, cap bounds, paired score changes and seed-block uncertainty | A candidate and a plain control with the same seed block, leg, tested seat, and `startGroup` for each match. `startGroup` identifies the shared starting inputs, not a board position. Swap seats (and any policy streams) in the return leg. |
| `fun.ts` | Distinct and viable choices, agency, tension, lead changes, material swings, handovers, completion, comebacks, sustained winning belief, and feature/item use | Every legal action's exact root score in the mover's centipawns and its successor key (include the clock and any other rule state relevant to equivalence), plus material after each action in White's centipawns. Mark held turns and record item holds, legal offers and spends when measured. Use distinct identifiers for native and custom items with the same name. |
| `discovery.ts` | Adjacent-depth skill ladder and control lift, tested-holder score at a chosen depth, and judged “Aha!” lift | Use both colors in each seed block, with both sides owning the tested feature in the ladder and only the holder owning it in equal-depth holder games. For “Aha!”, supply matched sampling protocols on equal-depth mirror games, the naive/mid/deep picks, and mover-relative scores for each distinct pick from the same judge at depth `deep + 1`. For a piece test, track the corresponding plain slot piece in the control as well. |

## Reading the numbers

- A draw is half a point. Adjudications are scored but separated from natural endings
  in the completion counts. Caps have no score: the bounds assign them worst/best
  possible scores. Paired balance reports the finished-leg estimate and a separate
  block estimate that weights each seed equally, even if only one leg finished. It
  reports unmatched legs and single-leg blocks. The paired interval is a normal
  approximation; the first-score interval widens the cap bounds by a seed-block
  concentration margin.
- Choice counts retain the best score per distinct successor. A viable choice is
  within 50 cp of the best; a nontrivial decision also spans at least 100 cp and is
  outside the mate band. The composite `funScore` is a heuristic, not a player rating.
  A comeback means winning after trailing by at least 300 cp. Agony counts the
  final run of actions with the winner above 90% estimated win belief. Both use
  completed games, including adjudications, so early endings can change them.
- Dead items are held, offered and unplayed in completed games the holder did not
  win. Item usage reports first-turn holdings separately for single-side and
  mirrored items. For mirrored items, the score is that of the first spender.
  These are measurements, not trap classifications.
- Discovery drops forced choices and positions both depth extremes rate at least
  600 cp from even. It clamps judge scores to ±600 cp and reports gains over the naive
  pick (40 cp by default; set `gainCp` for another registered protocol). Earlier
  sampling choices such as middlegame start, stride, and per-game cap must match
  across arms. Rule arms use all-move lift; piece arms also report raw and
  piece-conditional lift, separately from how often the piece is moved.
  Intervals resample whole seed blocks with a fixed local resampling seed, not game
  seeds. Discovery control estimates use shared blocks; sample counts show what
  contributed after matching. A ladder step needs finished observations at that step;
  the area comparison uses blocks shared across all steps. Missing rates or fewer
  than two contributing blocks for an interval yield `null`.
