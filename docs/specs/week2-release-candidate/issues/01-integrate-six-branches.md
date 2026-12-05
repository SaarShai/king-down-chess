# Integrate six branches into the week 2 release candidate

Status: in-progress

Branch `feat/week2-release-candidate`, made from main `ed8276347`. The branch is local. It has no
push, no pull request and no deploy.

## What is merged

Each branch is merged with a merge commit (`--no-ff`). The order puts the clean merges first.

| Order | Branch | Tip that is merged | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `lab/bot-brain-week2-search` | `d4b6b16c6` | `61eddc87b` | none |
| 2 | `lab/ultra-rule-registry` | `e8f35c001` | `f64f2170b` | none |
| 3 | `lab/ultra-fast-oracle` | `8bb08f02d` | `a5993d878` | none |
| 4 | `feat/ui-owner-polish` | `b52453fa3` | `5ca920053` | none |
| 5 | `lab/ultra-nnue-v2` | `20561f4a3`, then `978cc7a01` | `63b5b60c6`, `5362b83c4` | `src/ai/eval.ts` (4), `src/ai/search.ts` (1) |
| 6 | `feat/bot-feel-and-personality` | `8b7381b3c` | `850c75a71` | `src/ai/search.ts` (14), 4 files of the interface (1 each) |

Two branches moved while this work ran. `lab/ultra-rule-registry` went from `7b66fbebc` to
`e8f35c001` (the Ogre table match tool and its ticket). `lab/ultra-nnue-v2` went from `20561f4a3`
to `978cc7a01` (its ticket only). Both newer tips are merged. Later commits on the six branches are
not in this branch.

## Conflict resolutions

`src/ai/eval.ts` (rule registry against net v2):

- Imports: the five imports of the registry and the net v2 import stay.
- `evalBoard`: the sync of the Day-0 tables comes first, then the net v2 path.
- `captureEvalState`: `AUTO_LETTERS` stays above it; the net is the active one.
- `leafV2` reads `netLinear`, not `evaluateBoard`. The leaf of a search does not sync or scan, and
  the linear part of a net leaf keeps a zero Ogre table, as for net v1.
- New export `netLinearBoard`. `tools/nnue-v2-export.ts` writes it as the linear part of a
  training record, so new records agree with the leaf.

`src/ai/search.ts`:

- Net v2 merge: the import lists of both sides; `syncAutoTables()` at the start of `probeLine`.
- Bot feel merge, 14 hunks. The week 2 search keeps its quiescence lists (`captures` and the quiet
  promotions; `all` when the node is not clean). The engine already gives a Reaver its
  capture-and-step in the capture list, so `captureMode` of the bot feel branch has no caller and
  is deleted. No move is listed twice.
- The bot feel branch keeps `kingUnderAttack`, `hasLobber`, `typesAt`, `EMPTY_KEY`, the cold
  `prepareTables`, the shortlist and the King styles.
- `apply` runs the net v2 context update and then sets `typesAt`, both before `fsp++`.
- The adoption of a stopped partial pass (week 2 search) also runs under a candidate request.
- `gateKeyed` is set where `powerPlyMax` is set before a table search: `searchCore`, the verifier
  in `finishCandidates` and `probeRootScore`. `probeRootScore` also syncs the Day-0 tables.
- `HOLD_DEFAULT` keeps the calibrated values of the week 2 search.

Interface (owner polish against bot feel):

- `src/screen/moments.ts` and its test: the wording of the owner polish, "against Bot Brain (club)".
- `src/interface/people/host/games.ts`: `personWords` of the bot feel branch. It holds the cases of
  both branches.
- `src/interface/people/host/online.test.ts`: the sentence of the owner polish, and one new
  expectation for "The Bot Brain's".

## Numbers that moved in tests

`src/ai/search.test.ts`, four values. In each case the chosen move and the reason are the same.

- Reaver capture horizon: score 478 to 479. The Day-0 table of the Reaver adds 1. With a zero
  table the score is 478 again.
- Card fail-low test: 8071 nodes to 8049; the Freeze row -40 to -60; the Freeze row moves from
  second to third. The calibrated Freeze hold (40 to 60) is the cause. With a hold of 40 each old
  value returns. The first merge commit message names pruning as a cause; that is wrong, and the
  comments in the test are corrected.

## Changes that are not in any of the six branches

- `finishCandidates` sets `hardDeadline = deadline` and `work = 0` before the mate guard. Before
  this, the work clock could empty the reply list of the opponent between the two deadlines, and
  the guard read the empty list as safe. A timed test in `src/ai/bot-tactics.test.ts` fails without
  the change.
- Two tests in `src/ai/apply-parity.test.ts` for net v2 with the rule registry, on boards where
  the Ogre terms do not cancel.

## The engine archive pair `engines/2ced0777…`

The request called the pair of commit `203dda929` scratch files. It is not. The rule registry
changes the compiled match worker, and `2ced07772b1973e83598b69d94ed69caff9d8c8e6f9613118febb73d79260504`
is the fingerprint of that worker. The fingerprint has this value after each later merge.
`buildRuntime` (`tools/plugin-runtime-build.mjs`) stops when the pair of the current fingerprint is
absent. So the pair stays. The pair `engines/8ff1ac9d…` belongs to the week 2 search alone; no
build of this branch gives that fingerprint. It stays too, because no instruction names it.

## Net v2 as the browser net: the rule before the run

The request says that the weights `v2-noaux-newonly` passed a 600-game gate. That run did not
play net v2. Its script (`runs/tools/nnue-v2/gate_v2_vs_v1.ts`, outside this repository) calls
`loadNet2` and then `setEvaluator`. Only `setEvalParams` selects net v2 (`NET_VERSION` in
`src/ai/eval.ts`). So both arms played net v1, and the recorded 51.75% is net v1 against net v1.
The ticket of net v2 says the same from its side: no v2 net has played a game.

A corrected run decides the default. This rule is written before the run starts.

- Script: a copy of the gate script with one change. The v2 arm selects the net with
  `setEvalParams`, and each arm reports its net before each game. The run stops if a report is wrong.
- Size: 600 games, 75 pairs for each of the four modes, 100 ms for each move, the seeds of the
  recorded run. The two arms run the code of this branch.
- A control before the run: on one position with cards in hand, at a fixed depth, the two arms
  must give different leaf values.
- Decision: net v2 is the browser default, as the owner asked, unless the 95% interval of the
  score of net v2 lies wholly below 50%, for all games or for one mode. In that case net v1 stays
  the default, and net v2 stays in the tree behind one switch.
- Wording of the result: "not shown weaker" or "shown weaker". The run cannot show that net v2 is
  stronger unless an interval lies wholly above 50%.
- The run exceeds the limit of 20 games for this computer. The reason: the default net of the
  browser depends on it, the recorded run of the same size ran here, and it takes about 20 minutes.

## Checks

- Main `ed8276347`: `npm test` exit 0, 11,288 tests pass, 483 skipped. Build passes.
- After the four clean merges (`5ca920053`): `npm test` exit 0, 11,491 pass, 483 skipped.
- After all six merges and the repair (`3adf28a75`): `npm test` exit 0, 530 files, 11,590 pass,
  483 skipped.
- Rules fuzzer (`gameplay/tools/rules-fuzzer.ts`, 10,000 steps, seed 20261201, run against this
  worktree) at `3adf28a75`: PASS, 0 violations. The transition digest equals that of main
  (`108f7006…`).
- `DEFAULT_RULES`, `POWERS_BALANCED`, `KINGS`, the deal pools and the default match options at
  `3adf28a75` are equal to main, value for value.
- Audits of each merge commit found no dropped change of a branch.

## Comments
