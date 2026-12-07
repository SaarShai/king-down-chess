# Refutation of class "unexplained": `hook:shove|card:Salvation`

Outcome: the claim `empty-no-single-ply-meet` holds for reachable states. It rests on one premise
that no check enforces: a FEN never seeds a mark for a side that holds no mark card
(`exclusions.md` section 2, line 55). Without that premise the pair meets on ply 0 with 0
invariant failures. The three other pairs of the class stay as the prover gave them (`meets`).

## 1. Route by route against the engine

Checked in `W/src/rules/engine.ts`, `rules.ts`, `tools/rules-matrix/active.ts`, `detect-cards.ts`,
`detect-hooks.ts`.

- **Same move.** Salvation `direct` needs `power: 'salvation'` and no `via`. A shove hook move needs
  no tag or a copy tag (`detect-hooks.ts:38`, `239-240`). Control and Mimic never lend a shove
  (`lentBy` refuses `m.shove`). A Mirror or MirrorB copy of Salvation counts for the Mirror card
  (`playedCard`). Closed.
- **Commutation of an executed shove.** `makeMove` (`1209-1294`) writes `lost` through `loseInto`
  (adds nothing with no capture and no `selfRemove`), `used` through `spend` (re-indexed alike by
  `removeCard`), `last` (left out), a ward bit only for a mark move (`1271`), `drawn` (re-counted alike).
  `lapsing()` reads Rescue only. I found no field that breaks the commutation. Closed.
- **Legal-set difference.** Every hand read in `engine.ts` (grep of `handOf`, `RULES.hands`,
  `RULES.piles`, `heldCount`, `inDeck`, `anyDeck`, `canSpend`, `holdsCard`, `drawsOnLost`,
  `keepsLost`, `tracksLast`, `lapsing`): `canSpend` (`1532`), the card loop (`1534-1550`), Growth
  room (`1834`), `markKind` (`391-396`), `filterHeld` (`2057`), `spend`, `keepsLost`, `tracksLast`,
  plus `insufficientMaterial`/`liveCard` (status only, `2346`, `2375-2390`). Carrier cards (Haste,
  Rage, RageB, Rally, Control, Mimic, Mirror, MirrorB) keep their own unplayed bit, so a Salvation
  removal changes `canSpend` only when Salvation was the last unplayed card, and then no carrier move
  existed. Mirror copies read `pos.last`, which `removeCard` keeps while a Mirror stays.
  `setRules` (`rules.ts:851-852`) admits only non-spendable king powers beside a hand, so an emptied
  hand adds no power move (`canSpend` false, `374-380`). Lab keys `ogreMode`, `ogreShoveFriends`,
  `ogreHop`, `markTurns`, `classicChess` read no hand.
- **The one open channel: `markKind`.** `removeCard` removes every Salvation from both decks. If a
  side's dealt hand holds only Salvation, the removal empties it. `markKind(c, markBy)` then reads the
  king power instead of "has a hand" (`engine.ts:391-396`), so a frozen mark of that side stops
  binding. `filterMarks` (`2040-2043`) blocks the frozen piece's moves and any shove of it. With the
  mark unbound the shoves come back in `onlyOff`, and `changesMoveOf` finds a shove hook move.
  The prover closes this channel with the premise above, not with an engine line: a hand of only
  Salvation cards can never set a mark in play (no Freeze, IceWall, Firewall, Mirror, MirrorB or
  Growth in it), so the state is unreachable.
- **Same piece.** Salvation's changed moves are drops (empty squares) and Growth (own king square).
  A shove touches two occupied non-king squares. Closed for reachable states.

## 2. Constructed counter-example (unreachable state)

Script: `(scratch folder)/refute-unexplained/shove-salv.ts`.
Run from `W`: `node_modules/.bin/tsx <script>`. Patch: `gameConfig('play').rules('cards', [null,
null], [[], ['Salvation']])`, no lab key. Black's mark (FEN token `md4b`) freezes the White ogre on d4.

| Case | FEN | Move | Result |
|---|---|---|---|
| A | `k7/8/8/8/3O4/3N4/8/K7 w - - 0 1 md4b` | `Ka1-b1` `{"captures":[],"from":0,"to":1}` | met; shove `[intercepted]`, Salvation `[intercept]`; "the intercept test of card:Salvation changes a move of hook:shove"; layers L2, L3, L4; 50 checks, 0 failures |
| B | `k7/8/8/8/3O4/3N4/6P1/K5O1 w - - 0 1 md4b` | `Og1>g2-g3` `{"captures":[],"from":6,"shove":{"from":14,"to":22},"to":14}` | met; shove `[direct, intercepted]`, Salvation `[intercept]`; same reason; 50 checks, 0 failures |
| C | B with Black hand `[Freeze, Salvation]`, `md4b/u0.1` | `Og1>g2-g3` | not met (Salvation not active) |
| D | A with Black hand `[Freeze, Salvation]`, `md4b/u0.1` | `Ka1-b1` | not met (shove not active) |

Cases C and D give Black the Freeze that set the mark. The hand stays non-empty after the removal,
and the channel closes, as the argument says.

## 3. Reachable attempts by construction

Script: `(scratch folder)/refute-unexplained/reachable.ts`
(output `reachable.out` beside it). Each position runs `pairMeets` on every legal move as the
executed move. Product cards patch, plus `piles`, `markTurns: 2` or ogre lab keys where named.

- Salvation only in the pile (`[Salvation]`, `[Salvation, Haste]`, `[Haste, Salvation]`) at
  `drawn` 0, 1, 2, beside Growth, GrowthB, Haste, Rage, RageB, Rally and Mirror; an ogre beside its own king.
- Hands `[Mirror, Salvation]`, `[Rescue, Freeze, Salvation]` (with and without `markTurns: 2`),
  `[Freeze, Salvation, Salvation]` with a live White mark on a Black ogre, Black to move, Black also
  holding Salvation; a second Black ogre shoves.
- Carrier shoves: `[Haste|Rage|RageB|Rally|Control|Mimic, Salvation]` and
  `[MirrorB, Haste, Salvation]`, Black hand `[]`, `[Salvation]` (it empties), `[Salvation, Haste]`.
- A full 8-card hand with Salvation and Growth or GrowthB and a pile; once with `ogreMode: 'push'`,
  `ogreShoveFriends: 'friends'`, `ogreHop`.

Result: 4,583 plies, 124 with both items active, 0 meets.

Composer check. `pairwise.ts` seeds no mark. `fixtures-cards.ts:269` seeds a mark only from a card
shape's `markOwn` (the shape's own mark card). `status-witness.ts:206-225` seeds marks for any side
with a hand (`putStatus`, `markRules`), but it builds status x item witnesses, not hook x card pair
witnesses. So no path of the pair composer stores case A or B today. `materialDraw` and `liveCard`
are read only by `status` (`engine.ts:2403`), never by `legalMoves`.

## 4. Verdict and conditions

- Verdict: `empty-no-single-ply-meet` stands, under the reachability premise of `exclusions.md`
  section 2. I found no reachable counter-example (section 3) and no hole in the other routes.
  Deviation: the counter-example search covers the unreachable seed (A, B), its controls (C, D) and
  the constructions of section 3. It is not exhaustive.
- Condition 1: the amended rule must cite the premise ("a mark needs a mark card in the marker's
  hand") as part of its argument, with `engine.ts:391-396` and `2040-2043`.
- Condition 2 (tool gap, not for this verdict): nothing enforces the premise. `state.marks`
  (`invariants.ts:305-319`) uses `markKindOracle`, which accepts any non-empty hand, and
  `putStatus('frozen', by)` (`fixtures-status.ts`) seeds a mark for any side with a hand. Cases A and
  B pass all invariants. If a composer ever seeds such a mark, the tool would store a witness for an
  excluded pair. A check "a card-mode mark needs a mark card in the marker's held cards" closes it.
