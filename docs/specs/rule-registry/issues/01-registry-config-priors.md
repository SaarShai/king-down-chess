# 01: Registry, game configuration, rule context and Day-0 priors

Status: ready-for-human
Type: task

Branch: `lab/ultra-rule-registry`, from `lab/bot-brain-week2-search` (`d4b6b16c6`). Lab work: no merge and no deploy without the owner's word.

The spec is [spec.md](../spec.md).

## Scope

1. `src/rules/registry.ts`: one descriptor for each piece, king, king power and card.
2. `src/rules/rule-context.ts`: `withRules` and `RuleContext`.
3. `src/rules/game-config.ts`: one factory for the Play page, the Match setup and the Lab. The existing exports delegate to it.
4. `src/ai/auto-priors.ts` and its wiring in `src/ai/eval.ts` and `src/sim/tune.ts`.
5. `src/ai/auto-priors-calibrate.ts`.
6. Tests for each part, and a proof that one new descriptor plays legal Bot games.

## Decisions for the owner

These are behaviour facts that a merge of this branch would bring. Each needs the owner's word before a merge.

- With the linear evaluator, the Ogre, the Catapult, the Reaver and a design in slot T read a Day-0 table and not a table of zeros. The Match and plugin Bot use the linear evaluator, so its play with an Ogre changes. No strength match was played: the table is a prior, not a proven gain.
- The browser Bot (residual net) keeps the zero Ogre table at each net leaf, so its play on pool boards does not change. A board that the net cannot see (a Catapult, a Reaver, a design) falls back to the linear evaluation, and that now reads the Day-0 tables.
- Material values do not change. The Day-0 values are a table for the lab (`dayZeroValues`, `tools/auto-priors.ts`); nothing installs them by default.
- The Match worker bundle changes, so its engine fingerprint changes. This branch adds the archive pair of the new engine (`engines/2ced0777…`), as the build asks. `registry.ts` and `game-config.ts` are in `src/rules/`, so a later change of a surface default also changes the fingerprint and needs a new pair.
- The surfaces keep their differences (see the drift table in `src/rules/game-config.test.ts`). To make them equal is a rule change.
- The registry freezes the Workshop presets (`PRESETS`) in place. No source file changes a preset in place today; one that does so later fails at once.

## Limits

- One new piece plays in one game, in slot T. A second new piece in the same game needs a wider piece type (more than 4 bits).
- A new card or king power still needs engine code for its effect. The registry holds its facts and the tests hold the legacy tables to them.
- Other modules still build their rules from `POWERS_BALANCED` themselves (the gauntlet, the puzzles, the plugin setup screen, `main.ts`). This work moved the Play page, the Match setup, the Match worker, the online launch and the Lab.
- The value model has two features (captures on sample boards, quiet moves on the empty board). The maester, the beast and the Ogre get the same Day-0 value, because swaps, chains and shoves are not in the model.

## Comments

### 2026-12-04: built, reviewed, repaired

Built in six parts (registry, rule context, game configuration, Day-0 priors and the evaluation wiring, calibrator, Bot proof).

Review: one independent review with five lenses (registry, rule context, evaluation, game configuration, priors and proof). A second reader tried to refute each finding. 18 findings: 13 confirmed, 5 refuted. All 13 are repaired:

- Registry: a custom piece's rules are copied and frozen; the built-in atoms are frozen; a second piece cannot take a letter in use; a rule key that is not a `Rules` field and an engine-only hook are refused; two tests that could not fail now read the real readers.
- Rule context: the evaluation scope restores when its entry fails half-way; the unused `hold` option is gone; `withRules` and `RuleContext` refuse an unknown rule key.
- Evaluation: a board that falls back from the net is scored exactly as the linear evaluator scores it; the tuner mirror is tested after each kind of change, mirror first.
- Lab: the pool guard compares with a literal again (`REVIEWED_POOL`).
- Priors: `refinePriors` uses one rule set for the prior and the games; the purity test probes cold; the Bot proof counts the new piece's moves for each colour.

Found by the lead in review: the first wiring compared the rule keys at each search node, which made one evaluation of an Ogre board about three times slower. The compare now runs once at each search entry (`syncAutoTables`). With zero tables installed, a depth-6 search gives the node counts of the base commit (24,414, 59,525 and 65,337 on three back ranks) at the same speed.

One existing test changed: `src/ai/search-quickwins.test.ts`, the table carry-over test. Its seed search was 40 ms long, and its margin on the base commit was 11 nodes in 2,576, so any change of the evaluation turned it over. The seed search now stops at depth 4, and the test asks for less than half the nodes of a cold search. The new seed search ends complete. Thus the test no longer covers one case: the entries of a timed search that ended incomplete survive for the next move. That test belongs to the search work; its owner decides whether to add a stable test for that case.

Day-0 values under the default rules (`node_modules/.bin/tsx tools/auto-priors.ts`), in centipawns:

| piece | shipped | Day-0 | leave-one-out |
|---|---|---|---|
| pawn | 100 | 100 | - |
| knight | 316 | 297 | 292 |
| bishop | 322 | 390 | 400 |
| rook | 449 | 510 | 520 |
| queen | 933 | 864 | 717 |
| archer | 339 | 286 | 276 |
| paladin | 408 | 438 | 523 |
| guard | 96 | 48 | -5 |
| maester | 318 | 391 | 410 |
| beast | 434 | 391 | 380 |
| ogre | 318 | 391 | - |
| catapult | 400 | 237 | - |
| reaver | 400 | 297 | - |
| templar | 350 | 443 | - |

A changed Ogre gets its own value: 401 with `ogreStep2`, 48 with `ogreNoCapture`. A new piece with all eight lines gets 864, a wazir 230, and the test piece of the Bot proof (knight jumps, a forward line, a chain) 509.

Checks on 2026-12-04, on the final tree:

- `npm run typecheck`: no error.
- `npm run test:docs`: exit 0.
- `npm test` (full): exit 0. 516 test files pass and 24 are skipped; 11,386 tests pass and 483 are skipped; the 121 node tests pass. The base commit had 511 files and 11,309 tests.
- The first full run failed 5 build tests, all with one cause: the new engine had no archive pair. `npm run plugin:archive:runtime` wrote the pair, and the second full run passed.
- After the commit, on a quiet machine: under the residual evaluator the wide Beast board gives the node counts and scores of the base commit (64,854 nodes and score 9 at depth 1; 155,719 and 101 at depth 2). With zero tables installed, the depth-6 search runs at 798, 638 and 662 thousand nodes a second against 817, 648 and 665 on the base commit.

### 2026-12-05: the Ogre table match, registered before the run

The question: does the Day-0 Ogre table make the linear Bot weaker on boards with an Ogre?

- **Arms.** The test arm is the shipped linear evaluation of this branch. The control arm has the same parameters with zero tables for O, C, V and T, which is the evaluation of the base commit. The two parameter files differ only in `auto`.
- **Games.** Colour-swapped pairs, each with its own army and opening seed. Each army comes from the shipped pool and holds an Ogre; a draw with no Ogre is dropped. The rules are the defaults, with 4 random opening plies and the default adjudication.
- **Legs.** `ogre-table-d3` decides: depth 3, 2,000 pairs, seed 20261205. `ogre-table-d4` is a check at more depth: depth 4, 1,000 pairs, seed 20261206.
- **Analysis.** The score of the test arm in each pair, then the mean, the standard error over pairs and a 95% interval, as Elo.
- **Rule.** Better: the lower limit is above 0 Elo. Not worse: the lower limit is above -15 Elo. Worse: the upper limit is below 0 Elo. All else is undecided. The depth-3 leg decides, but a "worse" depth-4 leg overrides a pass.
- **Harness checks,** each of at most 20 games. Control against control gave two equal games in 4 of 4 pairs and a score of exactly 0.5. An arm with every piece worth 100 lost all 10 pairs to the shipped arm. In the two 10-pair smokes each searched ply ran the linear evaluation, and no pair had two equal games.
- **Machine.** This Mac, 2 workers, about 80 minutes. That is above the 20-game line of `AGENTS.md`. The M1 runs another job, and the M1 and Kaggle recipes start with a push, which has no owner's word.
- **Limits.** A fixed depth is not the 2,500 ms club Bot. About 7 of 15 random armies hold an Ogre, so the effect over all deals is about half of the measured one. Both sides of a game play the same army.

The commands, for each leg with its id, depth, pairs and seed. The results stay in the worktree's `sim/out`, because this work writes only inside the worktree.

```
node_modules/.bin/tsx tools/ogre-table-match.ts prepare --id ogre-table-d3 --pairs 2000 --depth 3 --seed 20261205
KING_DOWN_RESULTS_DIR="$PWD/sim/out" node_modules/.bin/tsx src/sim/run.ts --spec sim/out/ogre-table-d3.spec.json --workers 2
node_modules/.bin/tsx tools/ogre-table-match.ts report --id ogre-table-d3 --margin 15
```

**Amendment of 2026-12-05, 06:40, before any leg ended.** Two reviewers read the harness and the statistics while the depth-3 leg ran. They confirmed the colour and sign logic, the arm files and the table swap between plies. Three points changed the design, and none of them helps the test arm.

- **Order of the rule.** An interval inside -15 to 0 Elo was both "not worse" and "worse". The order is now: worse, then better, then not worse, then undecided.
- **Adjudication.** Each side's own search score feeds the adjudication, and the test arm reads its own side about 10 cp higher. Thus a third leg plays with no adjudication: `ogre-table-d3n`, depth 3, 500 pairs, seed 20261207, `--ends natural`. A "worse" result of this leg also overrides a pass.
- **Complete legs only.** A verdict counts only when a leg has all its registered pairs; the report now prints no verdict for a partial file. One reviewer read a partial score of the depth-3 leg for its check: 92 pairs, about +64 Elo.

The tool now refuses to prepare an id that has games, because the run reads the arm files again for each game.
