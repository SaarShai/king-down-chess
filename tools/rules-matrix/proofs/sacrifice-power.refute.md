# Refutation of class sacrifice-power (13 cards, 8 hooks x power:Sacrifice)

Result: no counter-example. Each of the 21 claimed verdicts stands. The card verdicts rest on two tool
readings, as the prover states: the power's off switch owns the reserve (`detect-powers.ts:86-90`), and
no legal history gives a side a mark beside a hand that one card removal empties.

Worktree `W`, commit `b987c519d`, engine files unchanged. Scratch:
`(scratch folder)/sacrifice-refute/` (`cards.mts`/`cards.out`,
`hooks.mts`/`hooks.out`, `construct.mts`/`construct.out`, `seededA.mts`/`seededA.out`, `keys.mts`).
Section 1 comes from greps of every reader plus a read of `makeMove` 1170-1292, `pseudoMoves` and
`legalMoves` (2233-2260), `genPowerMoves` (1531-1550) and the Sacrifice and Salvation generators.
`pseudoMoves` passes only `pos.used[c]` of the mover (2243), so no generator reads the other side's
`used`. `filterMarks` was not opened; it reads the mark through `markKind` (393).

## 1. Engine checks (read, not trusted)

- `rules.ts:852` (`setRules`): `spendable = !!key && !(March or Leap at 0)`. Sacrifice has a uses key,
  so a hand beside it is refused at every uses value. The check reads `hands` only.
- Every reader of a king power in `src/rules/*.ts` (grep of `powerOf(`, `RULES.kings`, `powerUses(`,
  `canSpend(`, `drawsOnLost`, `keepsLost`): only 329, 379, 402, 420 and 1535 can see `'Sacrifice'`.
  329/379/1535 serve the spending side. 402/420 (`drawsOnLost`, `keepsLost`) are global: `keepsLost`
  is `drawsOnLost(WHITE) || drawsOnLost(BLACK)`, and the tool's `drawsOnLostOf` copies 402-403. So the
  power's off switch drops `lost` exactly when the engine stops writing it (1218). The commutation holds.
- Only Sacrifice (1715) and Salvation (1727) read `lost` in move generation. `materialDraw` (2363)
  reads it, but only `status`, not `legalMoves` (2253).
- Every reader of a hand (grep of `handOf(`, `RULES.hands`, `RULES.piles`, `inDeck(`, `heldCount(`):
  on the other side's ply, only `markKind` (393, through `filterMarks` in `pseudoMoves`) and the
  global deck tests 402-407 read the non-mover's hand. 1271, 1284, 2057 and 2268 read the mover's.
- Design rules (`design.ts` `when.on`) read no power, hand or reserve.
- Hook captures: 562, 712, 733, 913, 924, 948, 1010, 1082 all skip the own colour. The reaver lands on
  an empty square (1014). The kingSwap partner is the own king (953, 975; `maesterSwapEnemy` excludes K).
- Hook detectors need a hook piece on `from` (`actsAs`, `detect-hooks.ts:87-91`; carrier tags are only
  haste, rage, rageb, rally, control, mimic). A `!S` move has a pawn on `from`, so it is never a hook
  move. The `intercepted` route and `changesMoveOf` toward a hook stay empty.

## 2. Routes I tried to open

| Route | Result |
|---|---|
| Card and power on one side | refused by 852 for every uses value |
| A non-Sacrifice reader of the power on the card side's ply | none exists (list above) |
| Per-colour `keepsLost` (Black Salvation, White capture recorded only with the power) | `keepsLost` is global; the off switch keeps `lost` while a card draws |
| Card removal empties the hand and lifts a Black mark (393) | needs a Black mark card in the held cards; a dealt mark card stays after the removal; a drawn one needs Growth or GrowthB, whose off switch clears the draw first (`claims`, `detect-cards.ts:89-96`) and keeps the hand |
| Black king with Freeze, empty hand, X in the pile | the pile is inert without a hand (`unplayedCopy` needs a hand), so X has no off state |
| Black king with an always-on power beside the hand | removing the hand changes `canSpend` only on Black's ply |
| A Haste/Rage hold on White's turn | not reachable: White has no hand and no Haste power |
| Mirror, MirrorB, Rescue | barred by SPEC 9 note 5 |
| Hook resultDiffers through `used` or `lost` | `clearState` and the reserve drop apply to both sides of the commutation |
| Hook touching an own pawn | no hook generator takes or lands on an own piece |

## 3. Executed batteries (new setups, beyond the prover's)

`cards.mts`: Black hand `[X, Y]` with Y in {none, Freeze, IceWall, Firewall, FirewallB, Curse,
SkyLift, Morph, Spawn, Flight, EarthQuake, Salvation, Sacrifice, Growth, Strike, Haste}; Black pile
none or `[Freeze, IceWall, Firewall, Sacrifice, Salvation]`; Black king none, Mercy or March (0 uses);
lab mixes `{}`, `{markFree: false, markTurns: 2}`, `{strikeCaptures, hasteCaptures,
secondPlayerDoubleFirstTurn}`; two FENs with reserves for both sides; 10-ply walks biased toward
card moves. 211,680 plies, 157 s CPU, 0 setups refused. For each of the 13 cards: both active 0, met 0.

`hooks.mts`: cards mode with Black hands that draw on the reserve or carry hook moves (Salvation +
Control, Sacrifice + Haste, Control + Mimic + Rage), a White hand beside a Black Sacrifice king, a White
Salvation pile; lab mixes with `paladinKamikaze`, `paladinJumpsFriends`, `maesterKingSwapAnywhere`,
`catapultCapture: land`, `reaverStep: ortho`, `beastChains`, `paladinReturn`, `maesterSwapAny`,
`maesterLongSwap`. 24,061 plies, 13 s CPU. Both active: afterCaptureStep 25, chain 7, jumpsFriends 242,
kingSwap 41, lob 22, selfRemove 84, shot 23, zoneMode 488. Met: 0 for each.

`construct.mts` / `construct.out` (hand-built, 41 s CPU):

- B, colour swap: White hand `[X]`, Black Sacrifice king, for all 13 cards. About 2,000 plies each:
  both active 0, met 0.
- C, X in {Burn, Haste, Growth, Salvation, Sacrifice} beside Mirror, MirrorB, Rescue + Freeze, Rally,
  Mimic. Mirror, MirrorB and Rescue lie outside SPEC 9 note 5, so this is a probe only. 25 setups:
  both active 0, met 0.
- D, Growth and GrowthB with IceWall, Firewall and mixed mark piles, under `markTurns: 2` with
  `markFree` on and off. 12 setups, about 2,900 plies each: both active 0, met 0.

## 4. The reachability premise, checked

The only route to a card-side meet is the `markKind` flip at 393. I built a second seeded state that
the literal FEN sentence of exclusions.md section 2 does not bar (`seededA.mts` / `seededA.out`):
Black hand `[Burn]`, pile `[Freeze]`, FEN `4k3/8/8/8/8/8/P6P/4K3 w - - 0 1 u0.2/ma2b/lN/d0.1`
(Freeze drawn and played, Black mark on a2), product `both` patch with a White Sacrifice king.
At `!S:h2=N`, `pairMeets` is true and `runInvariants` (level `full`) reports 0 failures. So the tool
itself does not reject the state.

The state is still unreachable. `drawn` is written only by a `growth` or `growthb` move (makeMove,
engine.ts:1280), and Black's held cards `[Burn, Freeze]` hold no Growth. A side's mark slot is written
only by its own mark-tag move (1265-1272). A side with a hand never plays its king power (1535). So a
Black mark beside a hand that one removal empties needs a drawn mark card, so a played Growth or
GrowthB, so X is Growth or GrowthB, and then the off switch clears the draw and keeps the hand. The
first sentence of exclusions.md section 2 ("States are reachable from a start under an admitted
patch") bars both seeded states. The second sentence (no seeded mark for a side with no mark card)
is narrower than the first: it does not name a seeded `drawn`. Suggest the lead widen it to "a FEN
seeds no mark, `drawn`, `free`, `haste` or `last` that no history gives".

## 5. Verdicts

All 21 pairs keep the prover's verdict. The four `empty-no-interaction` labels (Growth, GrowthB,
Sacrifice, Salvation) rest on the prover's label criterion (a check does not count). Under a looser
reading they become `empty-no-single-ply-meet`; the exclusion is the same.

## 6. Limits

- The batteries are evidence, not the proof. The proof is the reader lists of section 1.
- The card verdicts depend on reachability. The prover's seeded control (a Black mark beside hand
  `[Burn]`) meets; I found no history that reaches such a state.
- Timings ran on a shared machine.
