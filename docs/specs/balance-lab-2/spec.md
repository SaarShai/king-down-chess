# Balance Lab 2.0: the 11-card pipeline

Status: ready-for-human (branch `feat/balance-lab-2`; not pushed; no long run started)

The design lead's brief (Option 4, part C, 2026-11-29) asks for a lab that measures the shipped rules with the eleven fair-band cards. This spec records what the branch builds and how to run it. It changes no rule, price or tracker file.

## Context

The lab plays one context only:

- Pool `QOLRRBBNNAAGMMS`, the far2 Archer, the Guard next to its king.
- All 17 readings of `POWERS_BALANCED`. `marchUses: 0` makes March always on, so March may stand beside a hand.
- The eleven fair-band cards: Freeze, Strike, Flight, Sacrifice, Salvation, Firewall, Burn, Control, Mimic, Vault, SkyLift.
- Kings beside a hand: only the five always-on powers (Spirit:HolyLight, Spirit:Mercy, Shadow:DeathTouch, Shadow:Darkness, Mud:March). `setRules` refuses a hand beside a spendable power; a test calls `setRules` for every arm of every mode.

Common random numbers: pair p of every arm of a mode plays army p, opening seed p, card deal p and drawn king p. Each arm plays colour-swapped pairs. A mirror arm plays two independent games instead, because a swapped mirror replays the first game.

## Modes

Every game is one `playGame` with `multiPv`, so each record keeps the score trace (`cp`) and the decision gap (`gap`). The Browne metrics (`leadMetrics`) come from the same records as the scores.

| Mode | Arms | What it measures |
|---|---:|---|
| `hold-cal` | 44 | The unspent-use value of each card. Nine cards sweep 0, 0.5, 2 and 4 times the search's default hold. Sacrifice and Salvation sweep `sacrificeShare` 0, 0.25, 0.75 and 1 against 0.5. Each arm plays a one-card hand against the same hand at the default value (`powerHoldSides`). `tournament.ts` cannot do this: its `~h<N>` tag sets the hold of a king power only. |
| `cards4` | 2 | A four-card hand from the eleven against a plain king, and the four-card mirror. |
| `pairs55` | 55 | Each two-card hand (`card:A+B`) against a plain king, for synergies. |
| `powers-x-cards` | 60 | Each always-on power beside each card (and beside a four-card deal), against a plain king with the same cards. This is the R7 measurement of the balance blueprint. |
| `eval-parity` | 1 | The residual net against the linear evaluation, with a four-card deal and one drawn always-on power on both sides. Each side has its own `EvalParams` file, so one game plays both evaluators. |

## Statistics

`src/balance/lab2/stats.ts` computes, for each arm:

- the subject's score, with a Wilson 95% interval (a draw counts as half a win: an approximation) and a percentile bootstrap over pairs; the worth interval uses the wider of the two;
- Elo and pawns (64 Elo a pawn, the card reports' calibration, about 25% scale error);
- draw rate (Wilson), White's score, plies and full moves, end reasons;
- card play rate and dead-card rate, per card and per side;
- mean Browne metrics: drama, late uncertainty, lead change, killer move, permanence, decision cost;
- for `eval-parity`: evaluator agreement on adjacent plies (Pearson r, mean difference, sign agreement outside the dead band).

Per mode: Bradley–Terry ratings with a first-move term and a weak prior, each schedule component centred on 0.

A verdict follows docs/balance/FRAMEWORK.md. Pass needs the whole worth interval inside the band; fail needs it wholly outside; a crossing interval or fewer than 30 pairs is no-data. The single-card band is the documented 0.7–3 pawns. A hand of k cards uses k times that band: this is a lab assumption, not an approved criterion. Hold, power and mirror arms report without a verdict.

The certification artifact has the shape of `docs/balance/target-contexts.json`: `{ reason, contexts }`, each context `{ sourceHash, specKey, reason }`. Only a passing arm becomes a context. `sourceHash` is `sourceId()` of the engine; `specKey` hashes the arm and every run input. Each record carries both, as `src/balance/dataset.ts` reads them. The lab never writes `docs/balance/target-contexts.json`; a source review copies a context there.

## Commands

```sh
npx tsx tools/balance-lab-2.ts smoke --workers 2 --think-ms 80 --report <file> --artifact <file>
npx tsx tools/balance-lab-2.ts run --mode pairs55 --limit 4 --think-ms 80
npx tsx tools/balance-lab-2.ts report --id <run id> --md <file> --artifact <file>
npx tsx tools/balance-lab-2.ts --emit-commands --ref 7b086674f
```

`run` refuses more than 20 games or more than 2 workers on this Mac. `--machine m1` or `--machine kaggle` lifts the cap for those machines. `--shard k/N` plays the pairs with `pairId % N === k`; both games of a pair stay in one shard. A run resumes by game id; its header file must match.

`--emit-commands` prints:

- three Kaggle pushes of `tournament.ts` at `7b086674f` (on origin/main now): `cards4` against none, the `cards4` mirror, and the 55 pairs. Each carries the 17 balanced readings as `--rule` flags, because `tournament.ts` applies only the rules it is given. These runs keep no score trace, so they give scores, draws and lengths, but no Browne metrics.
- M1 commands for `hold-cal`, `powers-x-cards` and `eval-parity`. These run this lab, so they need `feat/balance-lab-2` pushed first. The entry is `src/balance/lab2/index.ts`, because the M1 checkout holds `src/` only.

## Checks

- `npm run typecheck`
- `KINGDOWN_TEST_FILE='{src/balance/lab2/**/*.test.ts,tools/balance-lab-2.test.ts}' npm test`
- `npm run test:docs`
- The smoke run: 4 games for each of the 5 modes, 20 games, 2 workers, 80 ms a move. See [the smoke report](smoke-report.md).

## Open decisions

- The k-card band (k times 0.7–3 pawns) is a lab assumption. The owner may set a band for hands.
- The M1 and Kaggle runs need the owner's word: the push of this branch, and the start of each run.
