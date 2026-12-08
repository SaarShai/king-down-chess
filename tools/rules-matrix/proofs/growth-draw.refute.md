# Refutation of class growth-draw (Strike, Haste, Flight pairs)

Outcome: all six claims stand. The verdict `empty-no-single-ply-meet` holds for each of the six
pairs. I found no counter-example in a reachable state. The engine reads close every route. The verdict
has one condition: the reachability premise of `exclusions.md:55` and `pairwise.ts:18` ("a FEN does not
seed a mark for a side that holds no mark card"). Without that premise, the unreachable orphan-mark FEN
meets on all six pairs (section 4). The two Freeze pairs stay `meets`; I did not judge them.

Engine bundle: `loadEngine(W)`, commit `b987c519d`, dirty (only `tools/rules-matrix/`), source digest
`1ee1afddc728`. Scratch: `(scratch folder)/growth-refute/`.

## 1. Engine reads checked (route by route)

Each line was read in `W/src/rules/engine.ts` and `rules.ts`.

1. **Sides.** `rules.ts:849-852`: `setRules` refuses a hand beside a power with a `USES_RULE` key, except
   March or Leap at 0 uses. Strike, Haste and Flight each have a key (`rules.ts:186-189`). So the card
   sits on side A with a hand, and the power sits on side B with no hand. An always-on power (Darkness,
   Mercy, HolyLight, DeathTouch, March or Leap at 0) may sit beside A's hand. My sweep includes these.
2. **The power on A's ply.** `powerOf` (`engine.ts:317`) is the only read of `RULES.kings`. Its callers
   for the side not to move name Mercy, HolyLight, Darkness or DeathTouch (`:454-462`, `:489`, `:513`,
   `:753`, `:829-830`, `:857`, `:1373`, `:1410-1411`, `:2197`), or Freeze or IceWall (`markKind`, `:394`).
   Strike, Flight and the reads of `used[B]` sit in `materialDraw` and `liveCard` (`:2339-2376`, status
   only). `genPowerMoves` has one caller in the engine (`:2243`), for `c = pos.turn`. The generator body
   (`:1628-1960`) has no read of `powerOf`, `used` or `handOf`. A Control, Mimic or Mirror copy runs
   `genPowerMovesRaw` for the mover (`genCopy`, `:1612-1617`). `makeMove` spends only `used[c]`
   (`:1239-1246`) and copies `used[B]`. The Haste off switch clears `haste` only when B is to move
   (`detect-powers.ts:70`). So the power's intercept never changes A's legal set or result.
3. **The card on B's ply.** `handOf` reads `RULES.hands` (`:335`). Its reads that touch side A while B
   moves are `markKind(B, A)` (`:393`, through `filterMarks` at `:2248`). `filterHeld` (`:2057`) reads the
   mover's own hand, which is empty for B. The deck readers `inDeck` and `anyDeck` (`:343-345`) feed
   `drawsOnLost`, `tracksLast`, `lapsing` and `keepsLost` (`:402-420`). None of them names Growth or
   GrowthB. So a Growth removal does not change them. `cardCtx(pos, B)` (`:1528`) reads B's own `drawn` and
   mark, and A's `last`. B has no hand, so no Mirror of B reads `last` in the legal set; `normalForm`
   drops `last` from the result test. Outside `engine.ts`, `rule-context.ts`, `registry.ts`,
   `game-config.ts`, `setup.ts` and `design.ts` have no read of `RULES.kings`, `hands`, `piles`, `powerOf`
   or `handOf`. `position-key.ts:168` reads `handOf` only for the hash.
4. **When the hand can empty under a mark.** Only a mark-tag move writes `marks[c]`, for the mover
   (`:1265-1273`, `isMarkTag` at `:409`). Side A plays only cards. If A's hand holds a card other than the
   pair's card, the removal leaves that card. Then `markKind` still reads the mark as frozen or warded. If
   A's hand holds only copies of the pair's card, the mark card was drawn. Only a `growth` or `growthb` move
   raises `drawn` (`:1280`), and `drawn` never falls. With a hand of only Growth (or only GrowthB), that
   move spent a copy of the pair's card. Then `playedCopy` holds and `drawn[A] > 0`, so the off switch takes
   the standing branch (`detect-cards.ts:98-125`, `:183-185`). That branch clears `drawn[A]` and the drawn
   bits, and it keeps `RULES.hands`. `markKind` reads the same hand length, so the mark binds as before.
5. **GrowthB.** The free flag (`:1276`) always holds the turn (`holdsTurn`, `:416`). So `free` appears only
   on A's own ply, where the power is not active.
6. **Meet clause (SPEC 3.4).** All three clauses (same move, same piece, an intercept changes a move of
   the other) need both items active on one ply. Points 2 and 3 show that the card is active only on A's
   plies and the power only on B's plies. Intercept in both directions is therefore empty. A drawn
   Strike, Haste or Flight card of A carries the power's tag, and `changesMoveOf` (`active.ts:201-202`)
   counts it by the tag alone. That path still needs both items active on one ply, so it adds no meet.
   The power's `direct` fails on A's ply, because A has a hand (`detect-powers.ts:112`). The card's
   `direct` fails on B's ply, because `directOf` needs `handOf(c).length` (`detect-cards.ts:165-168`).

The argument of the claim is sound. My reading adds one case: an always-on king power beside A's hand.
It changes nothing, because the removal does not touch `kings`.

## 2. Constructed counter-example attempts (reachable)

Script: `probe.ts` (a copy of the prover's probe). Each line plays legal moves to a White Freeze mark on the
Black knight g8. It then judges every legal Black move with `pairMeets` and runs `runInvariants` (level
`full`) on every ply. Output: `reach-freeze.out`, `shapes.out`, `shapes-rook.out`, `shapes-more.out`,
`shapes-more2.out`.

| Shape (White hand, White pile) | Start FEN | Result on the judged Black ply |
|---|---|---|
| `[X]`, `[Freeze]` | `4k1n1/8/8/8/8/8/8/R3K3 w` | card active on 0 of 5 to 10 moves, all six pairs |
| `[X]`, `[Freeze]` | `1r2k1n1/8/8/8/8/8/8/R3K3 w` | Growth and GrowthB: card 0, power on all moves (21 Strike, 28 Haste, 43 Flight) |
| `[X, X]`, `[MirrorB, Freeze]` | both FENs | card 0, all six pairs; with the free rook, power on 19, 24 and 41 moves |
| `[X]`, `[Freeze]`, lab `markFree: false` | `1r2k1n1/...` | card 0, all six pairs; power on 21, 28 and 43 moves |
| Growth pair, `[GrowthB]`, `[Freeze, Growth]` | `4k1n1/...` | card 0, three powers |
| GrowthB pair, `[Growth]`, `[GrowthB, Freeze]` | `4k1n1/...` | card 0, three powers |
| GrowthB pair, `[Growth]`, `[Freeze, GrowthB]` | `4k1n1/...` | card 0, three powers |

Every run reaches the mark `mg8w` before the judged Black ply: 15 of 15 runs in `shapes.out`, 9 of 9 in
`shapes-rook.out`, 6 of 6 in `shapes-more.out` (`markFree: false`), 3 of 3 in `shapes-more2.out`.
Every run has 0 invariant failures. The FEN round trip differs only in `ply`, which the FEN does not hold.

## 3. Widened random sweep

Script: `sweep2.ts 2 24 <card> <power>`. Output: `sweep2.out`. Each side takes the power side once. Side A
gets no king power or one of the six always-on powers. Hands: `[X]`, `[X, X]`, and `[X]` plus Freeze,
Rescue, Control or Mimic. Five piles hold each mark card, each carrier (Haste, Rage, RageB, Rally, Control,
Mimic, Mirror, MirrorB), Sacrifice, Salvation, the pair's own card and the power's same-named card. Side B
gets an empty pile or `[X, Freeze]`. Lab keys: none (the product patch already has `markFree: true`, so that variant is a no-op), `markTurns: 2`,
`classicChess`, `secondPlayerDoubleFirstTurn`, March and Leap at 0, and `strikeMode: 'capture'` for Strike.
Each game starts from a sparse board, with four random pieces per side and a random side to move.

```
Growth x Strike:  admitted 1376 refused 194, judged 145302, card active 41668, power active 18447, card on B's ply 0, power on A's ply 0, both 0, meets 0
Growth x Haste:   admitted 1186 refused 159, judged 126853, card active 36218, power active 21846, card on B's ply 0, power on A's ply 0, both 0, meets 0
Growth x Flight:  admitted 1186 refused 159, judged 124635, card active 35638, power active 15418, card on B's ply 0, power on A's ply 0, both 0, meets 0
GrowthB x Strike: admitted 1376 refused 194, judged 144617, card active 46930, power active 18344, card on B's ply 0, power on A's ply 0, both 0, meets 0
GrowthB x Haste:  admitted 1186 refused 159, judged 126394, card active 40652, power active 21726, card on B's ply 0, power on A's ply 0, both 0, meets 0
GrowthB x Flight: admitted 1186 refused 159, judged 124569, card active 40616, power active 15433, card on B's ply 0, power on A's ply 0, both 0, meets 0
```

The sweep counts the two sub-claims apart from each other. Both are 0 on about 792,000 judged moves.

## 4. The unreachable control

`probe.ts` with `r3k1n1/8/8/8/8/8/8/R3K3 b - - 0 1 ma8w` (output `orphan.out`) meets on 24 of 24 (Strike),
16 of 16 (Haste) and 37 of 37 (Flight) moves, for Growth and GrowthB alike. Every invariant passes. The
mark belongs to White, whose hand holds no mark card and no drawn card. By point 4 no game reaches that
state. Under the reachability premise it is not a witness. No invariant rejects such a mark; that gap
belongs to the lead (the prover reports it too).

## 5. Deviations

- The sweep judges a rotating subset of the patch product (1 in 5, plus every single-card hand with an
  empty B pile). It judges up to 7 moves per ply.
- The sweep runs `pairMeets` only, without invariants. The probes in section 2 run the invariants.
- The refused patches were not listed one by one. Their share fits a Leap king beside a hand at default
  uses (the product patch sets `marchUses: 0`). This is a fit, not a checked fact.
- My sweep does not vary the power's uses (0, 3), `hasteCaptures`, or `strikeCaptures` with
  `strikePawns`, and it never sets `markFree: false`. The prover's sweep covers those keys; my probes
  cover `markFree: false` (section 2). The structural argument does not depend on any of them.
- The probes reuse the prover's `probe.ts` without change.
- Note for the lead: the cross-ply link in the claim's demo is weak. The power move is not a
  precondition of the drawn Freeze card's move, so the label `no single-ply meet` versus `no interaction`
  is a reading. The emptiness holds either way.
