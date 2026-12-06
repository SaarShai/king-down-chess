# Refutation: class firstDoubleStep-cards

Outcome: I found no counter-example. All eight claims of `empty-no-single-ply-meet` stand. The Mercy
pair stays `meets`, as the prover found. The sweep ran 644,005 executed plies, each with one
`pairMeets` check, and found 0 meets. No patch was refused.

Engine: worktree `W` as found on 2026-12-06. Square numbers: a1 = 0.

## 1. Code check of the argument

I read `active.ts` (the whole meet clause), `detect-hooks.ts` (`actsAs`, `lentBy`, the two
detectors), `detect-cards.ts` (`removeCard`, `clearStanding`, `claims`) and these engine parts:
`canSpend`, `markKind`, `spend`, `makeMove` (1209-1290), `genPowerMoves` (1531-1565), the March,
Leap, Vault, Curse, Burn, FireStarter and Control generators, `genPieceRaw` for every piece type,
`genDesigned` (design.ts), `pseudoMoves`, `filterMarks`, `filterHeld`, `filterFree`,
`genHasteFollowUp` and `legalMoves`.

Each route of SPEC 3.4, checked:

- **Same move.** The firstDoubleStep detector needs a carrier move (`actsAs` reads `isCarrier`). Of
  the seven cards only Control is a carrier. `lentBy` can accept a Control move as a pawn move, but
  the detector then needs a pawn on the landing square. Control never moves a pawn
  (engine.ts:1914), and its borrowed moves carry no `promo`. No piece type, design pieces included,
  makes a promotion. So `landed` keeps the mover's type. The promotes detector needs `actsAs(P)` or
  the march tag on a pawn, and Burn's mover is never a pawn (engine.ts:1888).
- **The card's intercept changes a hook move.** The card's off switch (`removeCard`) reads only
  hands, piles, played bits and `drawn`. The seven cards claim no standing effect (`claims` accepts
  only the base card of a mark, a hold, a free move or a draw). The legal set reads the hand in
  `genPowerMoves` and through `markKind`. `genPowerMoves` without the card loses only the card's own
  tagged moves and MirrorB copies of them. `canSpend` turns false only when every other held card
  is played, and then no other card makes moves anyway. An emptied hand falls back to the king
  power, but `setRules` refuses a spendable power beside a hand (rules.ts:852). For an always-on
  power `canSpend` returns false. `pseudoMoves`, `genHasteFollowUp`, `filterFree`, `isAttacked` and
  every piece generator read no hand. So the only live reader is `markKind` (engine.ts:393).

  Correction (repair round, SPEC 13): `markKind` is not the only hand reader. `genPowerMoves`
  (engine.ts:1531-1535) branches on `hand.length`: when a removal empties the dealt hand, the side
  falls back to its king power, and its drawn pile cards (a drawn Haste, for example) are no longer
  read. This channel needs a drawn count above 0 for a side whose dealt hand holds only the removed
  card. `drawn` rises only through a Growth or GrowthB move (engine.ts:1280, 1836), and such a hand
  has none, so a FEN `d` token for that side is unreachable. The rule rests on the state rule: a FEN
  seeds no mark, drawn, free, haste or last that no history gives.
- **`markKind`.** It reads only `handOf(markBy).length`, which counts the dealt hand
  (`RULES.hands`) and no drawn card. A meet needs a marker whose dealt hand holds only copies of the
  card, and a mark in that marker's slot. `makeMove` writes a mark slot only for a mark-tag move of
  that side (engine.ts:1265-1272). Such a side has no mark card, no Mirror and no Growth to draw
  one. The state is unreachable, so the exclusions reading (exclusions.md section 2) rejects it.
  The prover's part E shows the forged state meets. A forged `drawn` count that holds a pile Freeze
  meets the same way, and it is unreachable for the same reason (a draw needs a held Growth).
- **The result differs.** `makeMove` reads the hand only for a tagged move (`spend`, `last`) and
  through `keepsLost` (Sacrifice, Salvation, Mirror), `lapsing` (Rescue) and `tracksLast` (Mirror).
  None of these reads the seven cards. `removeCard` re-indexes the played bits, so a carrier's spent
  bit commutes.
- **Same piece.** The hook's squares (`touched`) are the start-rank pawn, plus the victims of a
  capture-promotion. Every capture of every card, Control's borrowed moves included, takes an enemy
  only: each generator, `genDesigned` too, tests the victim's colour. Control drops swaps and shoves.
  Curse moves an enemy. March skips the start rank. Burn's victims stand in the capital (ranks 4-5)
  and FireStarter's on the enemy back rank. Neither zone holds a 7th-rank pawn or a last-rank
  victim.

## 2. Construction attempts

Script: `(scratch folder)/fds-refute/refute.mts`. Output:
`(scratch folder)/fds-refute/out.txt`. Run from `W` with
`node_modules/.bin/tsx`. On every board each legal move is the executed move. The script calls
`pairMeets` on each move and `runInvariants` (full) on each meet. Configurations:

- **A.** Four boards (two with White to move, their colour mirrors with Black to move, castling
  rights on two). Each of the seven cards, alone or beside a mate card: Haste, Rage, RageB, Rally,
  Mimic, Control, MirrorB, Mirror (the opponent has played Haste, so the Mirror copies a carrier),
  Freeze, Growth and GrowthB (the card in the pile, `drawn` 0 and 1). Hand variants: the card only
  in the mover's hand, the card in both hands, the reversed order, and the card played with the mate
  unplayed. King and lab variants: plain kings, March with `marchUses: 0`, Leap with `leapUses: 0`,
  Mercy for both kings, Darkness for the mover, Holy Light for the opponent, `classicChess`,
  `pawnCapitalCapture`.
- **B.** Follow-up plies: the second move of a Rally, the free move after a GrowthB, the second move
  of a Haste on a start-rank pawn.
- **C.** `secondPlayerDoubleFirstTurn`, with Black on ply 1.
- **D.** promotes|Burn on a promotion board and its mirror, with the same mate, king and lab
  variants, Burn played beside March or Haste, and March-card promotions beside Burn.

Result: 644,005 plies, 644,005 pair checks, **0 meets**, 0 refused patches, 0 start positions with
no move.

Sanity check (`sanity.mts`): with the card and Haste or Mimic in the mover's hand, both colours, the
card is active on every ply (47 to 94 plies per board). The hook is active on 2 to 4 plies. Both
items are active together on those plies, and still no meet. So the sweep exercises the pair.

## 3. Verdicts

| Pair | Claim | Verdict |
|---|---|---|
| firstDoubleStep\|Burn | empty-no-single-ply-meet | kept |
| firstDoubleStep\|Control | empty-no-single-ply-meet | kept |
| firstDoubleStep\|Curse | empty-no-single-ply-meet | kept |
| firstDoubleStep\|FireStarter | empty-no-single-ply-meet | kept |
| firstDoubleStep\|Leap | empty-no-single-ply-meet | kept |
| firstDoubleStep\|March | empty-no-single-ply-meet | kept |
| firstDoubleStep\|Vault | empty-no-single-ply-meet | kept |
| promotes\|Burn | empty-no-single-ply-meet | kept |
| firstDoubleStep\|Mercy | meets | unchanged (not judged) |

## 4. Caveats for the lead

- All eight exclusions depend on the reachability reading (exclusions.md section 2). If the lead
  admits forged marks, all eight pairs meet through `markKind`, with the prover's part E as the
  witness.
- Control, Leap and Vault meet across plies only through a capture of the double-stepped pawn. If a
  capture does not count as an interaction, their label is `empty-no-interaction`. The single-ply
  result is the same either way.
- No tool code changed and no test ran. Timings come from a shared machine and are not final.
