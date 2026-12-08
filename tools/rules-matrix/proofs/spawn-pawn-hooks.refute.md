# Class spawn-pawn-hooks: refutation pass

Outcome: no counter-example from a start that moves build. The eight hook pairs keep
`empty-no-single-ply-meet`, but only under one premise that the claim must state: no mark comes from a FEN
token. The four Mercy pairs stay `meets`, unchanged (not judged here).

Engine: worktree `W` at `b987c519d`. `git status --short src` is empty. Scripts:
`(scratch folder)/spawn-refute/` (`lib.mts`, `fenmark.mts`, `wardfen.mts`,
`routes.mts`, `routes-run.mts`, `routes2.mts`, `walk.mts`). Run them from `W` with `node_modules/.bin/tsx <script>`.

## 1. Verdicts

| Pair | Verdict |
|---|---|
| `hook:firstDoubleStep\|card:Spawn`, `Spawn2`, `SpawnK`, `SpawnK2` | empty-no-single-ply-meet (kept, premise added) |
| `hook:promotes\|card:Spawn`, `Spawn2`, `SpawnK`, `SpawnK2` | empty-no-single-ply-meet (kept, premise added) |
| `card:Spawn\|power:Mercy`, `SpawnK`, `Spawn2`, `SpawnK2` | meets (prover's result, not judged) |

## 2. The argument, checked against the engine

1. **Same move.** Confirmed. Spawn moves are `drop: P` with `from === to` (engine.ts:1959-1980). The
   detectors need `from !== to` (`promotes`) or `|to - from| === 16` (`firstDoubleStep`)
   (detect-hooks.ts:138-150).
2. **Intercept.** Confirmed. Every hand read of engine.ts is one of 335-345, 358-376, 393, 402-407, 1271,
   1284, 1532-1550, 1607, 1834, 2057, 2267, 2346, 2375-2390. The ones that touch a non-Spawn move are
   `markKind` (393) and `filterHeld` (2057). They change only when the marking side's dealt hand becomes
   empty. A mark comes only from the mover's own mark-tag move (engine.ts:1265-1272). That move needs a
   held Freeze, IceWall, Firewall or Rescue card, or a Mirror or MirrorB card. Each of those cards stays
   in `RULES.hands` after play. A power side has no hand, and `setRules` refuses a Freeze or IceWall king
   beside a hand (rules.ts:848-852; probed: 8 of 8 refused).
3. **Carriers.** The argument did not name them. Haste, Rage, RageB, Rally and a Mirror or MirrorB copy
   of one carry pawn moves. Control and Mimic never carry a pawn move: they skip a pawn mover
   (engine.ts:1782, 1914) and never lend the pawn type (engine.ts:1779, 1917).
4. **Commutation.** Confirmed by execution: no tagged hook move has `resultDiffers` (section 3).
5. **Same piece.** Confirmed. `touched` of a drop is its empty `to` square (active.ts:139-146).

## 3. Probes

| Probe | Cases | Plies judged | Meets | Invariant failures |
|---|---|---|---|---|
| `routes.mts`: marks by moves (Freeze; Growth and GrowthB draw; Mirror; MirrorB; Rescue), carriers (6 cards, both hand orders, Spawn drawn from the pile, both colours, Mirror and MirrorB copies) | 344 | 5,356 moves, 10,712 pair checks | 0 | 0 |
| `routes2.mts`: IceWall, Firewall and Freeze on the marker's side, Mirror copies of Freeze and IceWall, with and without `markFree` | 72 | 1,166 moves, 2,332 pair checks | 0 | 0 |
| `walk.mts` seeds 1, 7, 99: random hands, `cards` and `both` with non-spendable kings, lab keys `markFree`, `markTurns`, `classicChess`, `secondPlayerDoubleFirstTurn`, `marchUses: 0`, `leapUses: 0`, piles | 587 games | 13,819 plies, 27,638 pair checks | 0 | see note |
| prover's `hooks.mts`, rerun | 224 plies | 224 | 0 | 0 (output identical to `hooks.out`) |

`routes.mts` has 560 tagged hook moves with an active Spawn intercept. None has `resultDiffers`, and none
gives `intercepted`. 88 of its cases stop before the target ply: IceWall and Firewall cannot mark an
enemy pawn, and Control and Mimic have no pawn route. `routes2.mts` judges the ward routes on the
marker's own piece instead. Control and Mimic rest on point 3 of section 2.

Note: the walk passes `heldBefore: 0` and no turn context on every ply. It reports 176 plies with
invariant failures (seed 1: 10, seed 7: 88, seed 99: 78), with the checks `key.fen-legal`, `term.hold`,
`check.legal-all-safe`, `term.held-exit` and `key.fen-status`. For seed 7, all 88 occur under lab keys
(80 of them with `secondPlayerDoubleFirstTurn`), and none under a product patch. Seeds 1 and 99 are not
split by patch. The failures are not classified against `findings.ts`. The walk only supports the result.

## 4. The premise, and a defect to fix

`fenmark.mts` and `wardfen.mts` give a meet for all eight pairs when the start holds a FEN mark token for
a side whose deck holds only the Spawn card. Examples: `4k3/8/8/8/8/8/4P3/4K3 w - - 0 1 me2b` (8 of 8
drops meet), and the ward `2r4k/3P4/8/8/8/8/8/K7 w - - 0 1 mc8bi` with `promotes` (Spawn 8/8, Spawn2 28/28,
SpawnK 2/2, SpawnK2 1/1). Each has 0 invariant failures.

In these starts, the hand count changes the pawn move, not the Spawn card. The off switch empties the
hand, and `markKind` (engine.ts:393) then reads the king power. This is the leak family of SPEC 12
notes 1-3. These starts are not witnesses. Neither is a reason to drop the exclusion.

What keeps the pair composer from these starts:

- `pairwise.ts:296` reads only `l` (reserve) tokens from a block's `field7`.
- `witnesses.json` holds no mark token. Only `ln` and `lN` appear in it.

Risk: `status-witness.ts:188-189` (`markRules`) puts a mark for any side with a hand. It does not check
that the hand holds a mark card. It feeds only status cells, not the pair universe. A change that lets
the pair composer reuse those starts would turn these eight exclusions into leak witnesses.
Recommendation: state the premise in the exclusion rule. Also add a start check: a mark token needs a
mark card, or a Mirror or MirrorB, in the marking side's deck.
