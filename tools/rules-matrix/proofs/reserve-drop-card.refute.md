# Refutation of class reserve-drop-card (26 claimed empty pairs)

Result: 4 of the 26 claims break. Each break has a built line where `pairMeets` is true on the last
ply and `runInvariants` reports 0 failures on every ply:

- `card:Salvation|power:Freeze`: product patch, no lab keys.
- `card:Salvation|power:IceWall`: lab key `piles`.
- `hook:kingSwap|card:Salvation`: lab key `piles`.
- `hook:kingSwap|card:Sacrifice`: lab key `piles`.

The other 22 claims stand. The 6 `meets` pairs of the prover pass through unchanged.

Worktree `W`, commit `b987c519d`. The engine files are unchanged. Scratch:
`(scratch folder)/rdc-refute/`. The harness is the prover's
`probe.ts` (`pairMeets` on the last ply, invariants on every ply, level `full` on the last).

## 1. Two holes in the prover's lemmas

### H1. A Freeze mark changes an Earth Quake, and a quake's `from` is an empty square

The prover says the power's changed moves touch only the marked piece and its victims, so they
are all occupied. The frozen branch of `filterMarks` (engine.ts:2041-2042) does more. When the
side to move owns the marked piece, it trims that piece's push out of its own Earth Quake
(`unpush`, 2015-2019). If no push is left, the branch drops the quake. A quake move is
`{from: x, to: x, pushes}`, and `x` can be any square, including an empty one (1859-1874).
`touched` (active.ts:140) reads `m.from`. So the Freeze intercept can name an empty first-rank
square, and Salvation drops onto that same square.

### H2. Removing the card changes a Growth move on the own king square

L1 says the card's changed moves are its own moves. The Growth and GrowthB generator (engine.ts:1834)
offers a move only while `drawn < piles.length` and `heldCount < HAND_MAX`. `removeCard`
(detect-cards.ts:128-159) removes the card from the piles too. So the Growth move goes when the
pile holds only that card. It also appears when a full hand of 8 drops to 7. That move is
`{from: k, to: k, power: 'growth'}` with `k` the own king square (1835-1836), so the card's
changed moves name the own king. Two other effects name the king square: a `kingSwap` move
(`swap.to`), and a king capture that a ward removes. The prover's battery had no piles and no
drawn cards (its own limit note in L1).

## 2. The four meets

Each scenario replays from its JSON text in a fresh bundle (`replay.out`, `replay2.out`). The witness
ply is the last move.

### card:Salvation x power:Freeze: meets (product patch)

Built in `q3.mts`, output in `q3.out`. Black king Freeze (no hand). White hand `[Salvation, EarthQuake]`. The
reserve and the mark come from play: `Rh8xh3`, `Ke1-f1`, `!F:b2`, pass, `N@a1`. On the last ply,
kinds `direct, intercept`: "the same piece: a1". With the mark, every White quake is gone (the b2
rook is White's only pushable piece). With it cleared, the quake centred on a1 pushes b2 to c3.
Control run with hand `[Salvation]`: "both items are active, and their effects do not meet".

Caveat for the lead: the shared square is the quake's centre, an empty square, and the changed
move belongs to a third card. Whether `touched` should count a quake centre is the lead's call.
Under the tool as it stands, the pair meets.

### card:Salvation x power:IceWall: meets (lab key `piles`)

`q5.mts`, run 6. Black king IceWall. White hand `[Salvation, Growth]`, pile `[Salvation]`. Line:
`!W:e2` (a Black bishop), pass, `Ke1-d2`. The ward removes `Ke1xe2` (from e1). Removing Salvation
empties the pile, so `!G` at e1 goes. Kinds `intercept, intercept`: "the same piece: e1". Run 7
gets the same result through a full hand of 8 (`Salvation, Growth`, and 6 more cards) over the pile `[Spawn]`. The control
run (no Growth) does not meet. Under the product patch, piles are empty, so `!G` never exists. The
ward's other blocked moves are captures, a Curse from the mark, and a FirewallB onto it (2045). All of
them touch occupied squares, so the product patch gives no meet (`q4.out`, second run: 0 meets on
128 last plies with quake, Curse, FirewallB and Control hands).

### hook:kingSwap x card:Salvation and x card:Sacrifice: meet (lab key `piles`)

`q5.mts`, runs 1 to 4. FEN `k7/8/8/8/8/8/8/3MK3 w - - 0 1`. White hand `[X, Growth]`, pile `[X]`,
with X = Salvation or Sacrifice. Executed `Md1<>e1`. The hook is direct and touches e1 (`swap.to`),
and the card's intercept removes `!G` at e1. Kinds `direct, intercept`: "the same piece: e1". Runs 3 and 4
use the full-hand route instead. Control run 5 (hand `[Salvation]`, no pile): "card:Salvation is not
active". This state needs no orphan mark, so the prover's probe-t8 premise does not save it.

## 3. The claims that stand

- **Strike, Haste and Flight (6 pairs).** `grep -n "powerOf(" src/rules/engine.ts` shows that only
  329, 379, 1535, 2270, 2339-2346 and 2375 can read these powers. 329 and 379 serve `canSpend` of
  the mover, 2270 is the replay helper and 2346 and 2375 are statuses. `clearState` clears `haste`
  only on the Haste side's own turn (detect-powers.ts:70). `setRules` (rules.ts:852) puts each of
  these powers on the side with no hand. So on the holder's ply the power is not active, and H1 and H2
  give nothing. On the power side's ply, the card's off switch reads only the holder's own Growth.
  It also drops `lost` on both sides of the commutation. The cross-ply labels stand. Flight takes
  nothing and moves only its own pieces into its own half (1685-1699).
- **The 16 other hook pairs.** The changed moves of the card are now three kinds: drops on empty
  first-rank squares, sacrifices on own pawn squares, and Growth or GrowthB on the own king square. A
  class hook move touches its own hook piece (never a king or a pawn; Control and Mimic movers are never
  pawns, 1782, 1914) and enemy victims. Only kingSwap touches the own king. The hook has no off switch,
  and no card change is a hook move. So same-move and changed-move give nothing, and same-piece gives
  nothing except kingSwap.

## 4. Side findings for the lead

- H1 reaches beyond this class. Any card paired with a power whose changed moves include a frozen
  quake can meet on the empty quake centre. Check the other Freeze exclusions against it.
- H2 reaches beyond this class too. Any card in a pile beside Growth, or in a full hand, changes
  `!G` on the king square. So the card meets each item that touches the own king: kingSwap, a
  king's capture, and a king step that a power changes.

## 5. Commands run (from W)

- `node_modules/.bin/tsx .../rdc-refute/q2.mts`: the seeded-reserve version of the Freeze line
  meets, at `N@a1` and at `Ke1-d1`.
- `.../q3.mts`: the Freeze line from play: MEETS, 0 invariant failures; the control does not meet.
- `.../q4.mts`: IceWall with quake, Curse, FirewallB and Control hands: 0 meets. Its first version
  ran with the ward on the wrong square ("missing"); only the second run counts.
- `.../q5.mts`: the Growth route: 6 MEETS, 2 controls do not meet, 0 invariant failures.
- `.../replay.mts` and `.../replay2.mts`: the scenarios from their JSON text: the same results.

Limits: no random battery of my own. The kept verdicts rest on the reader lists above. Timings ran on
a shared machine.
