# Bot Brain net v2: card inputs, role inputs, rule inputs

Status: ready-for-human

Branch `lab/ultra-nnue-v2`, from `lab/bot-brain-week2-search`. Lab work. Nothing here ships until the
Week-4 equal-clock gate of the training program passes and the owner says so.

## Why

Measured on this branch before the change (depth 3; the numbers are in the ticket):

- In card mode the net runs at each leaf, but it has no card input. The cards reach the score only
  through the flat hold prices of `powerTerm` (`src/ai/search.ts`).
- A board with a Catapult, a Reaver or a Templar plays the linear evaluation at 98% or more of the
  leaves (`hasNetTypes`, `src/ai/eval.ts`). `nnueEval` throws on a type above 12.
- `src/ai/search.ts` wrote the board part of a move two times (`apply`, `applyQuiet`), and the engine
  writes it a third time (`makeMove`).

## Decisions

1. **v1 stays the default.** `src/ai/nnue/net.ts` and `src/ai/nnue/weights.ts` do not change. The
   `Evaluator` names do not change. A net is v2 only when its blob has the v2 header. An arm file
   (`EvalParams.net`) selects it. A parameter set with a v1 blob, or with no net, selects v1, so
   `setEvalParams()` always returns to v1. No product path loads a v2 blob, and the v2 tables are
   allocated only when one loads.
   Note 2026-12-05: for the browser this is no longer true. The week 2 release candidate ships v2
   weights and selects net v2 in the browser through `src/ai/browser-net.ts`. Net v1 is the
   fallback. The match server and the tools stay on net v1. The rule that decides the default and
   the corrected 600-game runs against net v1 are in the ticket
   `docs/specs/week2-release-candidate/issues/01-integrate-six-branches.md`.
   Note 2026-12-08: the browser now plays net v3 through `src/ai/browser-net.ts`
   (`docs/specs/nnue-v3/spec.md`). A v3 blob holds a whole v2 net.
2. **v2 is a superset of v1.** `embedV1` copies a v1 blob into the v2 layout and sets each new row
   to zero. That net gives the v1 number, bit for bit, on each state that v1 can read. A trainer
   starts from it, so a v2 net can only move away from v1 where the data says so.
3. **The size cap is the source file.** The file that holds a v2 blob is at most 142,000 bytes
   (today's `weights.ts` is 134,588). The layout below fills that cap: 141,296 base64 characters,
   and at most 704 bytes of file text around them. A new input row needs the owner's approval of a
   larger cap.
4. **The sums are 32-bit.** The weights are 16-bit integers. The running sums are `Int32Array`, as
   in v1. With `QA = 16384` a 16-bit sum overflows after two active rows.
5. **`src/rules/engine.ts` does not change.** A change there gives the worker bundle a new engine
   fingerprint, and that needs a new engine archive. `makeMove` stays the reference. The search has
   one board routine, and a property test holds it equal to `makeMove`.
6. **The hold prices stay outside the net.** The leaf is
   `linear + clamp(net, ±150) + hold(mine) - hold(theirs)`, as today. The training target is the
   search score minus the linear score minus the hold term, as for the v1 powers net.

## Layout of a v2 blob

Little-endian 16-bit integers, base64. `H = 32`. `QA = 16384`, `QB = 4096`, `SCALE = 400`.

| Part | Integers | Contents |
|---|---:|---|
| Header | 8 | magic `0x4B32`, version 2, `H`, card count 21, charge buckets 3, roles 6, basis 3, rule flags 8 |
| Type signatures | 16 | one for each piece type 0 to 15; 0 = the type row holds under all rules |
| v1 payload | 50,017 | the v1 blob as it is: 1,560 rows, bias, output row, output bias |
| Card rows | 42 x 32 | 21 released cards, mine then theirs |
| Charge rows | 6 x 32 | 3 buckets, mine then theirs |
| Role rows | 36 x 32 | relation (2) x role (6) x basis (3) |
| Rule rows | 8 x 32 | one for each rule flag |
| **Total** | **52,985** | 105,970 bytes, 141,296 base64 characters |

### Card rows

`NET2_CARDS` is the released deal list at the time of this spec, in its order. The list is
append-only: a blob depends on the order. The input value is the count of unplayed copies that the
side holds (dealt or drawn). A card that is not in the list has no row; it still counts as a charge.

### Charge rows

The charges of a side are its unplayed held cards (card mode), or the unspent uses of its counted
king power. An always-on or unlimited power has no charges. Bucket `k` (0, 1, 2) is on when the
side has at least `k + 1` charges.

### Role rows

A piece on a square adds one effective row to each view:

`EFF(relation, type, square) = TYPE(relation, type, square) + sum over the roles of the type of
( R0 + advance * R1 + centre * R2 )`

- `TYPE` is the v1 row. It is zero for the types 13, 14 and 15, which have no v1 row. It is also
  zero when the stored signature of the type is not 0 and differs from the live signature.
- `advance` is 0 to 7: the rank of the piece counted from its owner's first rank.
- `centre` is 0 to 3: 0 on the edge, 3 on d4, e4, d5, e5.
- The effective rows are built when a net loads and when the live rules change. A move costs one
  row add or subtract for each changed square in each view, as in v1.

The roles of a type come from the live rules (`rolesOf`):

| Role | Meaning | Types under the default rules |
|---|---|---|
| leaper | captures on fixed offsets that nothing blocks | knight, maester, beast, ogre, reaver, templar |
| slider | moves or captures along a line until blocked | bishop, rook, queen, paladin, catapult, templar |
| shooter | captures and does not move, or captures over a piece | archer, catapult |
| shover | moves another piece | ogre |
| chain | captures more than one piece in a move | beast |
| blocker | holds a square: it captures nothing, or little can capture it | guard |

The pawn and the king have no role. Their type rows hold under all rules. A rule changes a role
set:

- `beastChains: false` removes `chain`.
- `ogreNoCapture` replaces the Ogre's `leaper` with `blocker`.
- `paladinReturn` adds `shooter`.
- A `guardCaptures` value other than `none` adds `leaper` to the guard. The guard stays a `blocker`,
  except with `guardCaptures: 'any'` and `guardImmune: false`.
- A Workshop design in the slot `T` gets its roles from its squares, lines and rules
  (`designRoles`): a take square gives `leaper`, a shot square `shooter`, a line `slider`, a push
  rule `shover`, a chain rule `chain`; "cannot take anything" or "only a king takes it" gives
  `blocker`. A When of a rule does not count.

### Type signatures

The live signature of a type 7 to 15 is a 15-bit hash (`typeSignature`). It takes each rule whose
name starts with the name of the piece (`archer…`, `paladin…`, `guard…`, `maester…`, `beast…`,
`ogre…`, `catapult…`, `reaver…`) and whose live value differs from the default rules. For the slot
`T` it also takes the design. Under the default rules each signature is thus one fixed number, and
a new rule at its default value changes nothing. The types 0 to 6 have no rules; their signature is
always 0, and a blob with another value there does not load.

A data set records the signatures that its views were read against (`homeSignatures`,
[format.md](format.md)), and the trainer writes them into the blob. When the live signature of a
type differs from the stored one, the type row is off and the piece plays on its role rows only.
Thus weights from old rules do not speak for a changed piece. Only the types 1 to 12 have a type
row, so the net reads only those stored signatures. `embedV1` writes 0 for each type, so the v1
rows hold as they do today.

The hash is on the safe side. `guardReserve` is a guard rule: with a trained blob, a guard-reserve
game turns the guard's type row off, and the flags 5 and 7 are on. A rule that changes only the
start position, such as `guardNextToKing`, counts too.

### Rule rows

Each flag that is on adds its row to the two views.

| Flag | On when |
|---:|---|
| 0 | a side has a hand |
| 1 | a side has a king power |
| 2 | `classicChess` |
| 3 | `secondPlayerDoubleFirstTurn` |
| 4 | `markFree`, or `markTurns` above 1 |
| 5 | `guardReserve` is not `off` |
| 6 | `capitalSanctuary` or `capitalNoCapture` |
| 7 | a type row is off because of its signature, or a design plays |

### Output

`sum = OUT_B * QA + sum of clamp(view, 0, QA) * OUT_W` over the two views, mine first.
`score = floor((sum * 25 + 2^21) / 2^22)`. This is the v1 formula `round(sum * 400 / 2^26)` in
integers only, with halves rounded up. It is exact for each possible sum.

## Search

- One board routine, `moveSquares`, writes the squares of a move. `apply` calls it with the key and
  the net sums, `applyQuiet` (the legality probe) without them.
- With a v2 net the card, charge and power rows live in the kept sums. Only `apply` changes them,
  after its setters, when a move spends a power or a card or draws a card. `undo` selects the
  parent sums, as before; the setters that it runs again do not touch the sums.
- `initPosition` builds the v2 sums at its end, when the hand and power state is loaded.
- The transposition table names the active blob (`activeNetB64`), so a table filled under one net
  is not read under another.
- Test probes (`probeLine`, `probeQuiet`, `searchNet2Ctx`) play a line through `apply` and give the
  key, the board, the sums and the state beside the key at each ply, then undo the line. The
  property test (`src/ai/apply-parity.test.ts`) compares each with a fresh value from the engine's
  `makeMove`. Product code may not import the probes (`tools/game-boundary.test.ts`).

### Search fixes

The audit of `apply`, `undo` and `applyQuiet` against `makeMove` changed the default search in
these cases. Each has a test in `src/ai/apply-parity.test.ts`. Only the first is reachable with
today's move generators; the others harden the search for new rules.

1. Classic chess with `secondPlayerDoubleFirstTurn`: after a still move (a Freeze, for example) on
   Black's doubled first ply, the search kept the en-passant square and `makeMove` dropped it. The
   search now drops it.
2. A mover that removes itself, a Sacrifice and a Salvation book the reserve to the owner of the
   mover. Before, they booked it to the side that moves; a Curse moves an enemy piece.
3. A drop spends a waiting guard only when the side has one.
4. A cleared mark stores 1 turn left; the frames are unsigned.
5. `applyQuiet` writes the captures and the shove of a move that also has pushes.
6. The fast legality test now makes the full test for a move whose from-square does not hold the
   mover's own piece, and for a drop of a shape that the generators do not make.
7. A full undo log, reserve log or frame stack throws. Before, a typed array dropped the write.

## Trainer

`tools/nnue-v2-export.ts` writes the positions for training and the parity fixture, in the format of
[format.md](format.md). `runs/tools/nnue-v2/train_nnue_v2.py` (outside this repository) is the
PyTorch trainer: it reads those files, trains, writes the blob as exact 16-bit integers, and checks
its integer inference against the fixture. In training it turns the type row of a knight, bishop,
rook, queen or lab-era piece off at random, so that the role rows learn to speak alone for a piece
that has only roles. See the README there.

`tools/nnue-v2-parity-receipt.json` records the last PyTorch parity run. A test rebuilds the fixture
and compares its digests with the receipt. The digests change when the net code changes, when a
rule of a fixture view changes its name, or when a default rule changes the roles of a piece. Then
build the fixture again, run the parity command of the README, and copy the new receipt.

## Proof

See the ticket [01](issues/01-net-v2-and-search-kernel.md).
