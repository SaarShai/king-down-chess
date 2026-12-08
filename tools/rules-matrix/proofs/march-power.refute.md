# Class march-power: refutation pass

Outcome: no counter-example from an admitted start. The 9 hook pairs keep `empty-no-single-ply-meet`
with no condition. The 16 card pairs keep it because of the recorded state rule of `exclusions.md:55-56`
("A FEN does not seed a mark for a side that holds no mark card"). The prover's argument does not name
that rule, and without it all 16 card pairs meet, under the product patch too (section 3). Each card
exclusion must cite that rule. `card:Freeze|power:March` stays `meets` (not judged here).

Engine: worktree `W` at `b987c519d`. `git status --short src` is empty. Scripts:
`(scratch folder)/march-refute/` (`lib.mts`, `fenmark.mts`,
`fenward.mts`, `sweep.mts`). Run them from `W` with `node_modules/.bin/tsx <script> [seed trials]`.

## 1. Verdicts

| Pair | Verdict |
|---|---|
| the 16 card pairs (Burn, Control, Curse, FireStarter, Leap, Mimic, MorphB, MorphS, Morph, Salvation, SkyLift, Spawn2, SpawnK2, SpawnK, Spawn, Vault) | empty-no-single-ply-meet (kept; the argument must add the state rule) |
| the 9 hook pairs (afterCaptureStep, chain, firstDoubleStep, jumpsFriends, kingSwap, lob, selfRemove, shot, zoneMode) | empty-no-single-ply-meet (kept) |
| `card:Freeze\|power:March` | meets (prover's result, not judged) |

## 2. The argument, checked against the engine

1. **Cited lines.** Each cited line holds the stated test (`sed -n`): 422, 562, 733, 796, 913, 924, 1010,
   1019, 1077, 1082, 1721, 1736, 1755, 1757, 1764, 1782, 1785, 1807, 1888, 1894, 1895, 1914, 1917, 1951,
   1959-1982, 2002, 2005.
2. **What March changes.** Confirmed. `marchAlways` (engine.ts:384) is read only at 782 and 796, both
   inside `case P` of `genPieceRaw`. Counted March is the power move at 1732-1742. `makeMove`, `epAfter`
   (2195) and `isAttacked` read no March. Control and Mimic never borrow the pawn type (1779, 1917). The
   king name `Mud`, which the off switch also clears, is read nowhere in the engine.
3. **March of the side not to move.** Confirmed for admitted starts. `pseudoMoves` (2233) generates
   only the side to move. Curse steps an enemy piece by its own one-square rule (1800-1816), not by the
   enemy's generator. One exception needs a FEN token: an `h` (follow-up) token on a piece of the other
   side makes `genHasteFollowUp` (2077) generate that side's moves. The sweep saw this only on such
   corrupt starts, with no meet.
4. **Card removal changes only the card's moves.** This is the hole. The hand reads are `handOf`,
   `heldCount` and `cardAt` (engine.ts:335-376, 393, 1271, 1284, 1534-1550, 1607, 1834, 2057, 2268-2274,
   2375). `markKind` (393) and `filterHeld` (2057) change a non-card move when a side's dealt hand
   becomes empty, and `removeCard` (detect-cards.ts:128) empties a hand of one card. A mark from a move
   needs a Freeze, IceWall, Firewall or Rescue card, or a Mirror or MirrorB copy, and that card stays in
   `RULES.hands`. `setRules` refuses a Freeze or IceWall king beside a hand (rules.ts:850-852). So only a
   FEN mark token (`readPowerField`, setup.ts:156-160) reaches the state, and `exclusions.md:55-56`
   does not admit that start.
   Correction (repair round, SPEC 13): a second channel exists. `genPowerMoves` (engine.ts:1531-1535)
   branches on `hand.length`: when the removal empties the dealt hand, the side falls back to its king
   power, and its drawn pile cards (a drawn Haste that carries a March step, for example) are no longer
   read. This needs a drawn count above 0 for a side whose dealt hand holds only the class card.
   `drawn` rises only through a Growth or GrowthB move (engine.ts:1280, 1836), so a FEN `d` token for
   that side is unreachable. The exclusion rests on the state rule: a FEN seeds no mark, drawn, free,
   haste or last that no history gives.
5. **Helper cards.** The argument does not name them. SPEC 9 note 5 admits a helper that claims no
   standing effect. A helper carries March steps (Haste, Rage, RageB, Rally, Strike) or adds moves on the
   free ply, but the class card's removal does not change a helper's moves: no class card claims a
   standing effect (`clearStanding` returns null for all 16), and `canSpend` (376) changes only when no
   unplayed card stays, which then offers no card move at all. The sweep confirms this (section 4).
6. **Hooks.** Confirmed. A hook has no off switch, so it meets only by `direct` or `intercepted`. Every
   class hook needs a mover of type A, L, M, S, C, V or T (or their lend), or a start-rank pawn for
   `firstDoubleStep`. Victims are enemies (562, 733, 913, 924, 1010, 1077, 1082); the `kingSwap` partner
   is the own king; `touched` (active.ts:139) leaves out a jumped friend. A `RULES.design` in the T slot
   turns `zoneMode` off (detect-hooks.ts:260). Its friend swap and push never reach Control or Mimic,
   because both drop `swap` and `shove` (1926, 1792).

## 3. Without the state rule: FEN mark tokens

Both scripts give the class card X to a side whose deck holds only X, and put a mark of that side in
the FEN. The off switch of X empties that hand, and `markKind` (engine.ts:393) then reads the king power,
so the mark stops binding. Each judged move runs the invariants at level `full`.

| Script | Patch | FEN | Moves per card | Meets per card | Invariant failures |
|---|---|---|---|---|---|
| `fenmark.mts` | White March, Black hand `[X]`, `marchUses: 3` (lab) | `4k3/8/8/8/8/P3P3/8/4K3 w - - 0 1 me3b` | 7 | 7, all 16 cards | 0 |
| `fenmark.mts` | the same with `marchUses: 0` (product) | the same | 7 | 0 | 0 |
| `fenward.mts` | product: Black March, White hand `[X]` | `4k3/8/5p2/4N3/8/8/8/4K3 b - - 0 1 me1wa` | 5 | 5, all 16 cards | 0 |
| `fenward.mts` | the same, no token | `4k3/8/5p2/4N3/8/8/8/4K3 b - - 0 1` | 6 | 0 | 0 |

- `me3b` (Black freezes e3): the off set gains `e3-e5!M`, a `march`-tagged move. Reason: "the intercept
  test of card:X changes a move of power:March" (active.ts:202).
- `me1wa` (a White ward on every White piece, Firewall's shape): Black's capture `f6xe5` is barred. The
  off set gains it, and it acts on the pawn f6, whose `f6-f4` is legal only with March. Reason: "the same
  piece: f6 (intercept and intercept)". This one needs no lab key.

Neither start can come from moves: the marking side holds no mark card. The meet comes from the hand
count, not from the card. That is the leak family of SPEC 12 notes 1-3, the same case as
`spawn-pawn-hooks.refute.md` section 4. The pair composer reads only `l` tokens (pairwise.ts:296, 624),
so no current witness uses these starts. The risk stays: `status-witness.ts` puts a mark for a side with
any hand (reported there). If the lead drops the state rule, the 16 card pairs become `meets` with the
`fenward.mts` start.

## 4. Probes

| Probe | Trials | Distinct starts | Plies judged | March active | Item active | Meets | Lemma violations |
|---|---|---|---|---|---|---|---|
| prover's `lines.ts`, rerun | 32 lines | - | all | - | - | Freeze lines only | 0 invariant failures; output identical to `lines.out` |
| `sweep.mts` seeds 11, 22, 33, 44 | 4 x 3,000 | 4,737 | 376,346 | 123,926 | 75,798 | 0 | 0 |
| `sweep.mts` seed 55 with FEN state tokens | 3,000 | 1,176 | 86,621 | 27,624 | 17,915 | 24 (all `card:FireStarter`; the stored first has a `wa` mark token) | 423 |
| `sweep.mts` seed 3, `ONLY=card:Freeze` (harness check) | 200 | 60 | 4,766 | 1,323 | 2,589 | 0 | 72 (fact 2, Freeze) |

`sweep.mts` walks the 25 class items in turn. Each trial draws a random board and turn, March on White,
Black or both, `marchUses` 0 or 3, the class card on a random side, zero to two helper cards from all 36
(Mirror, MirrorB and Rescue in 15% of trials), Growth with a pile in 20%, a random non-spendable king on
the other side, and each of 14 lab keys with chance 0.15 (`strikePawns`, `classicChess`,
`markTurns: 2`, `markFree: false`, `pawnCapitalCapture`, `guardReserve`, `maesterSwapAny`,
`maesterSwapEnemy`, `paladinReturn`, `catapultCapture`, `promotionSet`, `hasteCaptures`,
`strikeCaptures`, `paladinJumpsFriends`). About 37% of trials are refused by `setRules` (a hand beside
counted March). It walks four plies and judges up to 24 legal moves on each. Every item gets at least
2,335 judged plies per seed. On every judged ply it asserts:

1. each move that March's intercept changes starts on an own pawn of the mover;
2. no move that the card's intercept changes touches an own pawn, carries the `march` tag, or lies in
   March's `onlyOn`;
3. a class hook move touches no own pawn that has a move in March's changed set.

The FEN-state run shows that `pairMeets` finds the section 3 route on its own (the stored first meet
is a `wa` token start). The run keeps only the first meet and the first 20 violations, so the other
meets and violations are not classified one by one. The Freeze run shows the assertions
find Freeze's known route. The sweep is evidence only; the verdicts rest on section 2.

## 5. Deviations and limits

- The first sweep used the generator `seed * 1103515245` in doubles. That product passes 2^53, and the
  generator fell into a short cycle (15,337 distinct states in 100,000 draws from seed 11). I replaced
  it with mulberry32 and reran all sweeps; the table gives the rerun. The prover's `probe.ts`,
  `lemma.ts` and `cross.ts` use the same generator, so their counts (321,368 and 38,076 plies) hold
  fewer distinct cases than stated. No verdict rests on them.
- The Freeze harness run gives 0 meets in 200 trials with the new generator (48 in 80 with the old).
  The 72 fact-2 violations show that the route is seen; the ply that meets needs the free-ply helper,
  which random draws seldom give.
- The sweep runs no invariants (speed). `fenmark.mts` and `fenward.mts` run them at level `full` on every
  judged move.
- The 423 violations of the FEN-state run all come from starts with a FEN state token, which the
  plain sweeps never draw (0 violations there). The 20 stored ones are fact 2 on Burn starts with a
  mark token of a side with no mark card.
