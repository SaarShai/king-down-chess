# 01 · Net v2, one board routine in the search, the trainer contract

Status: ready-for-human
Size: L
Change class: B (search and evaluation code; one independent review, see Review)

Spec: [../spec.md](../spec.md). Data contract: [../format.md](../format.md).
Branch `lab/ultra-nnue-v2`, from `lab/bot-brain-week2-search`. Lab work: nothing here ships.

## Scope

- `src/ai/nnue/net-v2.ts`: the v2 net. It reads the v1 inputs, the cards in hand, the charges, the
  roles of each piece and 8 rule flags. `embedV1` gives the v1 number bit for bit.
- `src/ai/eval.ts`, `src/ai/search.ts`: a v2 blob in `EvalParams.net` selects the v2 net. v1 stays
  the default. The search keeps the v2 sums through `apply` and `undo`.
- `src/ai/search.ts`: one board routine (`moveSquares`) for `apply` and `applyQuiet`; the fixes of
  the audit against `makeMove` (spec, "Search fixes").
- `tools/nnue-v2-export.ts`: the positions for training and the parity fixture.
- Outside the repository, `runs/tools/nnue-v2/`: the PyTorch trainer `train_nnue_v2.py`, its README,
  its run receipts.

## Plan

1. [x] Measure the premise and record a search baseline.
2. [x] Three audits of `apply`, `undo`, `applyQuiet`, `undoQuiet` against `makeMove`; verify each
   finding with a script.
3. [x] `net-v2.ts` and its tests.
4. [x] `moveSquares`, the audit fixes, the property test `src/ai/apply-parity.test.ts`.
5. [x] Wire the v2 net into `eval.ts` and `search.ts`.
6. [x] The exporter, the format, the parity fixture, the receipt test.
7. [x] The trainer; the parity run and a smoke train on a Colab GPU.
8. [x] One independent review; fix the confirmed findings.
9. [x] `npm test`.

## Measured before the change

Depth-3 searches, leaf counts by `withEvaluatorTrace`:

- Card mode: the v1 net runs at each leaf. It has no card input.
- A board with a Catapult, a Reaver or a Templar: 98% or more of the leaves play the linear
  evaluation. The Ogre has v1 rows and plays the net.
- Baseline for the search: 75 positions (pieces, powers, cards, powers with cards, Ogre, lab
  pieces, classic chess, guard reserve, held powers), depth 4, linear and residual. Nodes 988,440
  and 967,388. Digest of all moves, scores and node counts:
  `d20f89f2274c20e3f000bb20445a07d5fa5bf413b3580fef0e1d814c0dfd692b`.

## Checks

The search by default (v1, linear and residual):

- The baseline digest is the same after each step and after the review fixes.
- Speed, base against this branch, in one process, the arms in turn, CPU time, 105 roots at depth 3
  (pieces, an Ogre army, king powers, cards, classic chess). The two arms gave the same score and
  node count at each root, and so did the real modules. One run of 21 rounds, machine load 18 to
  30. Time of this branch divided by time of the base (best round, median round): linear 0.998 and
  0.989; residual 0.988 and 0.979. So the branch is not slower. Measure again on a quiet machine
  before the Week-4 equal-clock gate.
- The identity v2 net against the v1 residual net on the 67 baseline positions without a Catapult,
  Reaver or Templar: the same move, score and node count in each. In the speed run above, its time
  divided by the time of the v1 residual net was 0.991 (best) and 0.992 (median).
- Earlier speed runs are void. Their copies of the search loaded a second instance of the rules
  module, so both arms searched under the default rules. The run above shares one instance; a check
  line compares it with the real modules.

`src/ai/apply-parity.test.ts` (12 tests):

- v1 kernel against `makeMove`, ply by ply, down and up: the key, the board, the side to move, the
  net sums, the leaf value, and the state beside the key (move number, en-passant square, waiting
  guards, used and drawn pairs, reserve). 180 games, 7,584 plies under the residual net and 1,536
  under the linear one; 629 power or card moves; 3,414 plies with a lab piece; castles, en-passant
  captures, Earth Quakes and multi-captures are counted and asserted. 60,115 checks of
  `applyQuiet` and `undoQuiet`; 1,896 legal lists.
- One test for each search fix of the spec; each failed on the old code.
- v2, a dense random net: 8,860 plies, 1,265 power or card moves, 420 card draws, 737 plies with a
  Catapult, Reaver or Templar. At each ply the kept sums equal `nnue2Refresh` of the engine
  position, and the search's context equals `net2CtxOf`.
- v2, the identity net `embedV1(shipped)`: the leaf equals the v1 residual leaf at each snapshot.
  Pieces 1,024 plies, powers 1,520, cards 1,920.
- Two arms (v1 and v2) in turn, ply by ply: the same move, score and node count as clean searches,
  in both orders, with and without a table reset.
- A board with a Catapult, a Reaver and a Templar: 0 fallback leaves under v2.
- Mutations that the tests catch: a context update moved into a setter; the power-row update left
  out; the table identity put back to the v1 blob; the shove written after the from and to writes;
  one sum update left out.

`src/ai/nnue/net-v2.test.ts` (11 tests): the byte budget (a blob is 141,296 base64 characters; the
source file is at most 142,000 bytes); the v1 number bit for bit; each piece type 1 to 15 without
a crash; kept sums equal fresh sums through 12,381 plies; colour symmetry; the rounding and the
clamps against a BigInt reference; the roles and signatures under changed rules; the pinned
default signatures; cards and charges; the blob checks.

Parity of the trainer with the TypeScript net (`tools/nnue-v2-parity-receipt.json`):

- Fixture: 10,000 synthetic records, 15 rule views, each piece type, random cards, charges and
  powers, random high board bits. Hidden values below 0: 335,506; above `QA`: 133,249.
- The stored output is the real net code. An independent reader in `tools/nnue-v2-export.ts`
  (written from the format only, BigInt output) gives the same 10,000 numbers.
- The trainer's integer forward: 0 mismatches of 10,000 with numpy on this machine, and with
  PyTorch 2.14.1 on the CPU and on the GPU (Tesla T4) of a Colab session. The receipt holds the
  three digests and the sha256 of the trainer file.
- Mutations: one output weight changed in a copy gives 8,704 mismatches; one board byte gives 1.
- A trained blob (the smoke train, all groups) on 1,443 real positions: the trainer's integers
  equal the independent TypeScript reader, 0 mismatches.
- The weights file that the trainer writes is byte for byte the text of `net2Source`; 141,505 and
  141,508 bytes in the two smoke runs.

`tools/nnue-v2-export.test.ts` (8 tests): the format; determinism of the fixture and of the data
(bytes and meta text); the coverage counters; the receipt; the rounding; a real position through
the record writer; the validation rule.

Smoke train (12 self-play games, 1,443 records, validation = 3 games): the path runs from the
exporter to an exported weights file. The new rows alone did not beat the v1 net on the 3
validation games. All groups were 3.3% better at epoch 2 and worse after it. 12 games show nothing
about strength. A real data run needs the owner's go-ahead (the local limit is 20 games).

`npm test`: see the last comment.

## Review

One independent review: five reviewers (net module, search and evaluation, trainer, exporter,
repository rules and documents), then one verifier for each, who tried to refute each finding.
49 findings: 48 confirmed (1 blocker, 9 should-fix, 38 nits), 1 refuted.

Fixed:

- Blocker: the validation games followed the preset cycle, so with 5 presets each validation game
  played the first preset. The validation bit now marks whole rounds of the preset list.
- The type signature hashed each prefixed rule, defaults too, so a new rule at its default value
  would turn trained type rows off. It now hashes only the rules that differ from the defaults.
- The trainer: a refused run left export files behind; a v2 init blob with other signatures was
  accepted; an empty or short fixture passed parity; no receipt named the trainer file; records
  with values out of range were accepted; an init net of kind `full` was accepted.
- The receipt test depended on a Workshop preset; the fixture now has its own design literal.
- The data contract was outside the repository; it is now `docs/specs/nnue-v2/format.md`.
- The spec did not list the changes to the default search; it does now ("Search fixes").
- The test probes of the search could be imported by product code; `tools/game-boundary.test.ts`
  blocks them.
- Smaller ones: the v2 tables are allocated at the first load, not at import; `loadNet2` refuses a
  signature for a type without rules; a design is a blocker only when only a king takes it;
  `setEvalParams` keeps the old net version when the evaluator check throws; the quiet filter and
  the record use the same hold term; the meta file holds no clock time; `--game-base`; test
  timeouts; state restored after each exporter test; the property test also compares the state
  beside the key and runs a share under the linear evaluator.

Not changed, with the reason:

- Training drops the type row of a knight, bishop, rook or queen at random although the net never
  turns those rows off: this is how the role rows learn to speak alone for a piece that has only
  roles.
- `evalBoard` (no kept sums; one caller, a study tool that uses v1) gives a v2 net the power rows
  only. Its comment says so. The search leaf (`evalBoardAcc`) has all rows.
- A design that is changed in place (not replaced) leaves the role table stale. `setRules`
  replaces it.
- No test evaluates a board-only v1 blob through `embedV1` (the layout is tested; no such blob
  ships).
- The exporter repeats two filter limits of `src/sim/gen.ts` (private there); a comment names them.
- `buildFixture` and `buildData` leave their blob in the v2 tables. No evaluator reads it: only
  `setEvalParams` with a v2 blob makes v2 active.
- The trainer does not refuse a non-zero signature slot of a type 0 to 6; the TypeScript loader
  does.
- A hand-built drop by a side with no waiting guard, on a position that has a waiting array: the
  engine counts down to -1, the search keeps 0. No generator makes that move.

## Open, for the owner of the rules (`src/rules` did not change here)

1. A 9-card hand passes `setRules`; `positionKey` has keys for 8 cards; the search throws.
2. `waitIndex` stops at 3, so positions with 3, 4 or 5 waiting guards share a key. A game can end
   in a false repetition draw under `guardReserve`.
3. The en-passant key is built from a partial position.
4. The order of `ALL_CARDS` depends on `USES_RULE`: a new king power moves the keys of each
   card-only Mirror.
5. The effects of each power tag are written twice: in `makeMove` and in the search's `apply`. The
   property test holds them equal; one source would be better.

## Does not do

- No v2 weights ship. No product path loads a v2 blob.
- No change under `src/rules`, so the engine fingerprint of the worker bundle is the same.
- No real training run. The Week-4 equal-clock gate of the training program decides on v2.
- The teacher of the data exporter is the shipped v1 residual net. On a board with a Catapult,
  Reaver or Templar it plays the linear evaluation.

## Comments

### 2026-12-04 · built on `lab/ultra-nnue-v2`

Evidence outside Git, in `runs/tools/nnue-v2/`: `bench/` (the baseline and its script), `out/` (the
parity receipts, the mutation receipts, the smoke-train outputs, the session logs), `data/` (the
fixture and the smoke data), `scratch/lead/` (the speed run `absearch2-1.txt`, the clock probe
`clockprobe2-1.txt`, the logs of `npm test`), `scratch/wf1/` and `scratch/wf2/` (the audits and the
review, with each verdict).

`npm test`, three full runs on a machine that other work also loaded
(`scratch/lead/npm-test-1.log` to `npm-test-3.log`):

- Run 3, the final files: 0 failures. 514 test files passed and 24 skipped; 11,340 tests passed and
  483 skipped (the skips are the suite's own).
- Run 1: 2 failures. The receipt test, because the receipt still said `pending` for the backend
  (the PyTorch run ended during this run; the receipt was then completed). And the sound-cue test
  of `tools/plugin-real-host.test.ts`, which this branch does not touch; alone it passes (10 of 10).
- Run 2: 1 failure, "runs wide-board Beast search under live clocks" in
  `src/ai/search-quickwins.test.ts`: depth 1 where it expects depth 2 in 2,500 ms of wall time.
  The base and this branch search that position with the same node counts (64,854 at depth 1,
  155,719 at depth 2) and the same CPU time, about 1.1 s for the two depths
  (`scratch/lead/clockprobe2-1.txt`). So the test fails when the workers of the suite share the
  cores. It is not changed here.
