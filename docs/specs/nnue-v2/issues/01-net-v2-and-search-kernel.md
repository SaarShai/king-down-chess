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
about strength. These smoke runs used side losses of 0.05, the default of that day, which harm
training. The real data run and that finding are in the comment of 2026-12-04 on the first real
training. The defaults are 0 since 2026-12-05 (see the comment of that day).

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
- No v2 net has played a game. The comment of 2026-12-04 on the first real training run gives
  loss numbers only. The Week-4 equal-clock gate of the training program decides on v2.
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

### 2026-12-04 · first real data run and first real training

Nothing ships from this run. The v1 net stays the default, and the trained weights stay outside Git.
Evidence, in `runs/tools/nnue-v2/`: `datarun/` (the scripts, plans, logs and reports), `data/real/`
(the set), `out/real-round1/`, `out/real-diag/` and `out/real-final/` (the training outputs).

**The set.** `tools/nnue-v2-export.ts data` at commit `6cb5a6ad6`, seed 20261205, presets
`pieces,powers,cards,powers-cards,cards,powers-cards,lab`, and `--full-nodes 50000 --fast-nodes 8000
--full-share 0.25 --max-plies 200 --opening-plies 4`. The run has 240 shards of 14 games; shard `k`
holds the games `14k` to `14k + 13` (`--game-base`). Six Colab CPU sessions with 8 processes each
ran an archive of the commit under Node v26.0.0 (`datarun/bundle-6cb5a6ad6.tar.gz`).

- 322,310 records from 3,354 games, with 4 rule views. All 3,360 games ended with a result. Six
  of them (1 powers, 3 cards, 2 powers-cards) gave no record: the exporter's filters left no
  position of them. No shard log holds an error.
- Records by preset: pieces 53,402; powers 49,707; cards 82,622; powers-cards 84,284; lab 52,295.
- 25.1% of the records are full-search records. The mean search depth is 2.51, so the labels are
  shallow. The search score is more than 150 cp from `linear + hold` on 8.1% of the records, and
  65.8 cp from it on average.
- 0.26% of the records repeat a position of the set.
- Shards 216 to 239 are the held-out set: 31,300 records from 335 games. No training run read them.
  12 of these records (0.04%) hold a position that is also in shards 0 to 215.
- Each shard equals the sha256 that its VM wrote (240 of 240). Shard 3 from Colab is byte-equal to
  shard 3 made on the Mac. A run split in two gives the records of one run, but for byte 72 (the
  index into the file's own view table).

**Round 1: the default objective of the trainer made the net worse.** Seven runs of 30 epochs on a
quarter, a half and all of shards 0 to 215. In each run the validation loss rose from epoch 1, and
the best epoch was epoch 0. So each export is the embedded v1 net (one blob sha256 for all seven).
The cause is the two side losses (`--aux-material`, `--aux-control`, 0.05 each). At epoch 0 their
untrained heads add about 0.041 to a main loss of about 0.0005 as the optimiser weighs it (0.001
without the weights), so the optimiser lowers them at the cost of the main loss. A diagnostic round
shows this (12 runs of 10 epochs on shards 0 to 215; validation loss × 10⁻⁴, 10.547 at the start):

| Groups | Side losses | Type dropout | Rate | Best validation loss | Epoch | Change |
|---|---|---|---|---|---|---|
| all | 0.05 (default) | 0 | 0.001 | 10.547 | 0 | 0.00% |
| all | 0 | 0 | 0.001 | 9.917 | 2 | −5.98% |
| all | 0 | 0.15 | 0.001 | 9.863 | 2 | −6.49% |
| all | 0 | 0 | 0.0003 | 9.909 | 4 | −6.05% |
| all | 0 | 0 | 0.0001 | 9.956 | 10 | −5.61% |
| all | 0 | 0 | 0.00003 | 10.142 | 10 | −3.84% |
| all | 0 | 0.15 | 0.0001 | 9.933 | 10 | −5.82% |
| all | 0.001 | 0.15 | 0.0001 | 10.144 | 2 | −3.83% |
| new rows | 0 | 0 | 0.001 | 10.165 | 4 | −3.63% |
| new rows | 0 | 0 | 0.0003 | 10.164 | 10 | −3.63% |
| new rows | 0 | 0 | 0.0001 | 10.224 | 10 | −3.07% |
| new rows | 0 | 0.15 | 0.0001 | 10.205 | 10 | −3.25% |

Rows 1 and 2 differ in the side losses only. The type dropout is not the cause: a run with it and
without side losses gains 6.49%. In one pair (rate 0.0001, dropout 0.15), side losses of 0.001 ended
2 points worse than none; the gap was 0.3 points at epoch 2 and grew after it. The trainer file did
not change (sha256 `9f347864…`, in the parity receipt until 2026-12-05); the runs pass
`--aux-material 0 --aux-control 0`.

**Final round and the held-out set.** The settings were fixed on the validation records of shards
0 to 215 only, before any trained net was scored on the held-out set: all groups with type dropout
0.15 and rate 0.001, and new rows only with rate 0.0003. Two control runs train the v1 groups only
(`v1rows,bias,out`). The held-out set was then scored: the eight final nets and two all-groups nets
of the diagnostic round for the control comparison, and later the clamp and lab-board lines below.
These later lines chose no setting. Loss × 10⁻⁴ as in `format.md`; the interval is 95% from 4,000
resamples of whole games.

| Net | Groups that learn | Shards | Held-out loss | Change against v1 | Interval |
|---|---|---|---|---|---|
| linear evaluation alone | | | 12.562 | +28.09% | +23.57 to +32.90 |
| shipped v1 net | | | 9.808 | | |
| `fin-q-all` | all | 0–53 | 9.574 | −2.39% | −3.85 to −0.94 |
| `fin-h-all` | all | 0–107 | 9.381 | −4.35% | −5.84 to −2.91 |
| `fin-f-all` | all | 0–215 | 9.313 | −5.05% | −6.79 to −3.31 |
| `fin-q-new` | new rows | 0–53 | 9.585 | −2.27% | −3.08 to −1.43 |
| `fin-h-new` | new rows | 0–107 | 9.502 | −3.11% | −4.10 to −2.19 |
| `fin-f-new` | new rows | 0–215 | 9.470 | −3.44% | −4.75 to −2.24 |
| `fin-f-old-lr1e3` | v1 groups (control) | 0–215 | 9.583 | −2.29% | −3.62 to −0.97 |
| `fin-f-old-lr3e4` | v1 groups (control) | 0–215 | 9.585 | −2.27% | −3.33 to −1.21 |
| `diag-all-a0-d0-lr1e3` | all, no dropout | 0–215 | 9.374 | −4.42% | −6.22 to −2.58 |
| `diag-all-a0-d0-lr3e4` | all, no dropout | 0–215 | 9.340 | −4.76% | −6.25 to −3.27 |

What the numbers say:

- More data helped up to half of the set: from a quarter to a half, all groups −2.01% (−2.88 to
  −1.16) and new rows −0.86% (−1.43 to −0.31). From a half to all of it the step is within the
  noise: all groups −0.73% (−1.64 to +0.22), new rows −0.34% (−0.99 to +0.31). No run changed the
  size of the net, so these runs do not tell a small set from a net that is too big
  (`datarun/heldout-extra.json`).
- `fin-f-all` by preset: pieces +1.65% (−2.38 to +5.63), powers −4.37% (−7.47 to −1.37), cards
  −6.96% (−9.76 to −4.31), powers-cards −6.91% (−10.81 to −3.23), lab −7.46% (−12.55 to −2.82).
  There is no gain on the pieces preset.
- About half of the gain is a new fit of the v1 rows to this data, as the control runs show. All
  groups against the v1 groups only, with the same settings (no dropout): −2.55% (−3.52 to −1.64)
  at rate 0.0003 and −2.18% (−3.48 to −0.96) at rate 0.001.
- By preset, that comparison at rate 0.0003: pieces +0.04%, powers −2.39% (−4.13 to −0.76), cards
  −3.33% (−4.96 to −1.64), powers-cards −2.63% (−4.89 to −0.47), lab −4.27% (−7.47 to −1.44). At
  rate 0.001: pieces +0.72%, powers −1.39% (−3.72 to +1.01), cards −2.93% (−5.06 to −0.74),
  powers-cards −2.66% (−5.42 to +0.12), lab −4.27% (−8.43 to −0.48). So the new inputs carry
  signal on the cards and lab presets in both pairs, and on powers and powers-cards in one pair
  only. The intervals are not corrected for five presets.
- The v1 row scores the v1 net on each record. On the 11.4% of the held-out records with a
  Catapult, Reaver or Templar, the engine plays the linear evaluation in place of the v1 net.
  Against that choice of the engine, `fin-f-all` is −6.08% (−7.92 to −4.20). On the boards without
  these pieces it is −4.42% (−6.16 to −2.68).
- In centipawns the gain is small. Mean absolute error of the residual on the held-out set, with
  the engine's ±150 cp clamp on the net output: 49.85 with no net, 30.97 with v1, 30.78 with
  `fin-f-all`, 31.00 with `fin-f-new` (without the clamp: 31.39, 31.18 and 31.38). The loss weighs
  balanced positions more. With the clamp, the loss of `fin-f-all` is −5.09% against v1.
- The all-groups runs overfit after epoch 2 to 4 (training loss 8.7, validation loss 9.9 at the
  best epoch of `fin-f-all`). The export is the best validation epoch.

**Round trip in TypeScript.** For `fin-f-all` and `fin-f-new`: the weights file is the text of
`net2Source` (141,635 and 141,637 bytes), `loadNet2` accepts the blob, and the trainer's integer
forward equals `referenceOutput` on all 4,954 outputs of shards 216 and 239 (0 mismatches;
`datarun/roundtrip/`). The repeat of the `fin-f-all` settings gave the same blob as the diagnostic
run, so a run with one seed repeats on a T4.

Limits:

- A lower loss is not more strength. No game was played with these nets, and the search speed with
  a trained v2 net was not measured.
- The teacher is the shipped v1 net at 50,000 and 8,000 nodes, and it plays the linear evaluation
  on a board with a Catapult, Reaver or Templar.
- Each run used one seed (20261204). The spread between seeds is not measured, and the held-out
  intervals cover resampled games only. So a gap below about 1% between two settings is not shown:
  the best three all-groups runs of the diagnostic round, and the step from a half to all of the set.
- Each run has 10 epochs under a cosine rate. The slower rates and the new-rows runs were best at
  the last epoch, so their rank depends on this budget. The changes in the diagnostic table take the
  best epoch on the validation records that also chose the settings, so they are optimistic. The
  held-out numbers do not have this fault.

Next:

1. Set the trainer's side-loss defaults to 0 and renew the parity receipt (the trainer's sha256
   changes).
2. Repeat `fin-h-all`, `fin-f-all` and `fin-f-new` with 3 seeds, to see if more data still
   helps, before a larger set is made. A deeper teacher is a separate question.
3. The Week-4 equal-clock gate on the pieces preset first, because that preset shows no gain.

### 2026-12-05 · side-loss defaults of the trainer set to 0; parity receipt renewed

Item 1 of the list above is done. Items 2 and 3 are open. The trainer is
`runs/tools/nnue-v2/train_nnue_v2.py`, outside this repository.

- **The change.** The defaults of `--aux-material` and `--aux-control` are 0 (they were 0.05), and
  each flag has a help text. A `diff` shows two changed lines. The sha256 of the file went from
  `9f347864329e65400ab2dcecdac994ead4bc088eaef2dec6317b0cbb0a6bfb21` to
  `991d39601c468b4ee1632e21cfb9683cee7049c7cd8d9c9c5217e768d6d7bfe1`.
- **No training was repeated.** The loss skips the side losses when both weights are 0. So a
  `train` command without the two flags now takes the path of the 2026-12-04 runs that passed both
  flags as 0. The numbers of that comment come from the earlier file. A copy of it is
  `out/old/train_nnue_v2.9f347864.py`.
- **Parity with the new file**, on the same fixture of 10,000 records. With numpy on this machine:
  0 mismatches. With PyTorch 2.14.1 in a Colab session: 0 on the CPU and 0 on the GPU (Tesla T4).
  The three digests did not change.
- **Mutations with the new file.** One changed output weight gives 8,704 mismatches on each
  device. One changed board byte gives 1 on each.
- **The trainer's selftest.** One run on the Colab VM (CPU and T4) passed 10 of 10 checks.
- **The receipt.** In `tools/nnue-v2-parity-receipt.json` the fields `trainerSha256` and `date`
  changed, and no other field. A script copied them from the trainer's own receipt. It refuses a
  receipt with a changed digest, and a receipt of another trainer file. The test of the receipt
  does not read these two fields, so the test did not prove them.

Files, under `runs/tools/nnue-v2/`:

- the session log: `out/colab-parity2-session.log`;
- the receipts: `out/parity-10k-numpy.json`, `out/parity-10k-torch.json`,
  `out/parity-mut-weight.json` and `out/parity-mut-board.json`;
- the torch receipts of the earlier file: `out/old/*.9f347864.json`.

`npm test` on this change: `tools/nnue-v2-export.test.ts`, 8 of 8 tests pass; the docs tests, 16
files, 181 tests pass and 1 is skipped. The full suite did not run again, because the commit
changes one JSON file and this ticket.
