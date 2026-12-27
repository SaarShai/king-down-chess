# King Down — ability matrix (started 2026-09-14)

**Design space, not the live rulebook.** These grids include lab options, proposals and historical labels. For the rules of this version see [RULES](RULES.md). For executable interaction checks see [the rules matrix tools](../tools/rules-matrix/).

Two grids: **pieces × abilities** and **board zones × rules**. Saar extends them; this is the first pass.
Five proposed pieces that fill the empty cells: `PIECES-PROPOSED.md`. Pieces outside the random pool, paused
or set aside, with their status: A.3. The 2014 cards not built: C.3 (2026-10-06).

Legend: **●** shipped (default rules) · **◐** lab toggle, off by default (`name` in `src/rules/rules.ts`) ·
**○** designed but not built (kings' powers §4 / cards §5 of `RULES.md`) · **—** nothing · **?** to decide.

**Status 2026-09-16:** the six **tier-1** kings' powers — Holy Light, Mercy, Death Touch, Darkness,
March, Leap — are now **built as lab rules** (`kings` in `src/rules/rules.ts`, off by default; tests
in `src/rules/rules.test.ts`, measurements in `docs/research/sim-kings-2026-09-16.md`). On that date the other
six powers and each card were **○ designed, not built**. Today all twelve powers and the 21 released cards of Q20 are built and playable, and the lab cards are built (section C). Q1–Q7 are all answered (`docs/QUEUE.md`);
`pb-ab-base24` is a recorded old-paladin control, not a current baseline.

Q1…Q6 point at `docs/QUEUE.md`. Piece letters: P N B R Q K standard · A archer · L paladin · G guard · M maester · S beast ·
**O ogre** is in the random pool with push as its default (RULES.md §6.18, 2026-09-24).
**C catapult · V reaver · T templar** remain lab pieces outside `POOL`. The recovered Squire/reserve
prototype is archived, not adopted; no arriving ability is active in this engine.
**Historical status 2026-09-17 (Ogre superseded by §6.18):** the **Ogre** is the only one still under exploration (work plan gated in `TASKS.md`); the
**Catapult** (both readings below 1.66 pawns, never fires in 38% of games), **Reaver** (safe reading neutral at
depth 4) and **Templar** (rejected) are **paused in the lab** (`docs/research/sim-catapult-explore-2026-09-17.md`).

## A. Pieces

### A.0 Basic patterns (context for the grid below)

|  | P | N | B | R | Q | K | A | L | G | M | S | O | C |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Move | forward 1 | leap 2+1 | diagonal slide | straight slide | slide | step 1 | step 1 ◐ straight only / forward-back | slide, jumps friends | step 1 ◐ step 2 | step 1 ◐ step 2 | step 1 ◐ forward only / diagonals | step 1 | straight slide, empty squares only |
| Capture | diagonal forward 1 | = move | = move | = move | = move | = move | **shot without moving** ● **far2, default 2026-10-09** (owner: "merge far2"): 2 straight or 2 forward-diagonal, blockers ignored, no neighbour; worth **3.39 ± 0.27 pawns** (played to the end, `ARCHER_V` 339; one-pass readings 2.83 at depth 3, 3.22 at depth 4) ◐ before: diagonal-adjacent or 2 straight ◐ forward diagonal 2 (adopted 2026-09-17, lab since 2026-10-09) (`plusDiagFwd2`, mirrored for Black): decisive +8.8 ± 3.8 at depth 4, draws −8.2 ± 3.7; the archer re-prices 3.73 ± 0.42 → **5.05 ± 0.44 pawns** (`ARCHER_V` 505). ◐ +diagonal 2 / ring 2 / forward 3 remain lab readings (`docs/research/sim-piece-balance-2026-09-17.md`) | = move; dies after taking a non-pawn | none | = move (adjacent) | **every neighbour, up to 3 captures per turn** (2026-12-12; [study](research/sim-beast-cap-2026-12-12.md)). Before the cap: 4.34 ± 0.42 pawns when the blind spot went (2026-09-17, `BEAST_V` 434) ◐ the 7-neighbour blind spot, forward diagonals only, four diagonals; unlimited chains | = move, a guard excepted | **lob** over one enemy screen along a rank or file, first piece beyond it ◐ `catapultCapture` stay / land |

### A.1 Abilities × pieces

| Ability | P | N | B | R | Q | K | A | L | G | M | S | O | C | Designed (not built) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **1a Arriving — home rank only** | — | — | — | — | — | — | — | — | — | — | — | — | — | ○ Salvation, ○ Sacrifice (Sky) return a captured piece [1] |
| **1b Arriving — friendly half only** | — | — | — | — | — | — | — | — | — | — | — | — | — | ○ Flight (Sky) relocates within own half [1] |
| **2 Shield — cannot be taken by X** | — | — | — | — | — | ● never taken (mated) | — | — | ● by all but a king ◐ off | — | — | — | — | ○ Ice Wall (1 turn, any own piece), ○ Shield card, ○ Holy Light (king vs pawns) |
| **3 Handicap — cannot take X** | — | — | — | — | — | — | ◐ a king | ● a king ◐ off | ● anything ◐ pawns / any | — | ● a king as a chain step | — | — | ○ Holy Light (king vs pawns), ○ Mercy (king takes nothing) |
| **4a Movement — special first move** | ● 2 forward from home rank | — | — | — | — | — | — | — | ◐ 2 from home rank, slide or leap (Q1) | — | — | — | — | ○ March king (a pawn may step two squares from any rank), ○ Darkness (no double step) |
| **4b Taking = moving?** | differs | same | same | same | same | same | differs (shoots) | same | n/a | same | differs [2] | same | differs: it never takes by moving ◐ `land` makes the lob a displacement capture | ○ Death Touch (king shoots adjacent), ○ Darkness (pawns swap move/take) |
| **4c Hop — over any piece** | — | ● | — | — | — | — | — | — | ◐ leap, home rank only (Q1) | — | — | — | — | ○ Leap card (range not obstructed) |
| **4d Hop — over friends only** | — | — | — | — | — | — | — | ● ◐ off = blocked | — | — | — | — | — | ○ Mercy (king), ○ Earth Leap (over own pawns) |
| **4e Hop — over enemies only** | — | — | — | — | — | — | — | ◐ over enemies too (degenerate, `sim-lm-buffs`) | — | — | — | — | ◐ the lob hops exactly one enemy — the screen, which may not be a friend | — |
| **5a Control — move any adjacent piece** | — | — | — | — | — | — | — | — | — | — | — | ● pushes one non-king neighbour 1 square straight away onto an empty square and follows; ◐ repel stays put | — | ○ Earth Quake (shove), ○ Sky Lift (swap two units) |
| **5b Control — friends only** | — | — | — | — | — | — | — | — | — | ● swap with an adjacent friend; long swap with the king, both on home rank ◐ any friend anywhere (Q3) / king anywhere | — | ● a friend is pushable | — | ○ Control card, ○ Strike + Haste (Flame) |
| **5c Control — enemies only** | — | — | — | — | — | — | — | — | — | ◐ swap with an adjacent enemy (not the king) | — | ● so is an enemy, a Guard included | — | ○ Curse (take over), ○ Freeze (deny a move) |
| **5d Push — relocate a neighbour, then follow** | — | — | — | — | — | — | — | — | — | — | — | ● **default, 2026-09-24** (`ogreMode: 'push'`): the neighbour moves one square straight away and the Ogre follows. Value 318 adopted from the earlier 3.18 ± 0.44 pawn estimate. Historical depth-3/depth-4 results are in `sim-ogre-movement-2026-09-17.md` and `direct-campaign-phase-3-2026-09-22.md`; no run is active. | — | ○ Earth Quake, ○ Sky Lift |
| **5e Repel — relocate a neighbour, stay put** | — | — | — | — | — | — | — | — | — | — | — | ◐ **lab alternative** (`ogreMode: 'repel'`): the neighbour moves and the Ogre stays. Historical measured value **2.25 ± 0.43 pawns**; current evaluation value 318 is for the adopted push default. | — | ○ Freeze (deny a move), ○ Curse |
| **6a Trigger on capture** | — | — | — | — | — | — | — | ● dies after non-pawn captures; survives pawns ◐ always / never dies | ◐ spent after one capture (rejected) | — | ● up to 3 captures per turn ◐ unlimited / off | — | — | ○ Rage (extra capture) |
| **6b Rule vs one specific piece** | — | — | — | — | — | — | ◐ cannot take a king | ● cannot take a king | ● only a king takes it | ● long swap only with the king | ● no king as a chain step | ● never pushes a king of either colour | ◐ a lob may take a king, so it checks through the screen | ○ Holy Light (king ↔ pawns) |

[1] No piece enters the adopted game from a reserve. The archived Squire experiment explored this; see the recovery assessment before treating those results as evidence.
[2] The Beast steps to an empty neighbour or captures next to it, up to 3 times in one turn. It can stop after any capture that leaves its king safe. This limit includes Control and Mirror copies (`beastChainMax=3`, 2026-12-12; 0 for unlimited, `beastChains=false` for one capture per move). The former straight-ahead blind spot was removed on September 17.

### A.2 Where each ability lives in the engine (`src/rules/engine.ts`)

| Ability group | Seam today |
|---|---|
| Move / capture patterns, hops | `genPiece`: one `case` per piece; `mode` `'all'` (moves) vs `'attacks'` (what gives check). A capture with `to === from` is "shoot in place" (archer; paladin's return) and every make/unmake path already handles it. The catapult's `stay` lob is the third user of that shape. |
| Shield, handicap, piece-vs-piece | `canCapture(attacker, victim)` — one function, both directions. A new pair is one line there. |
| Special first move | A test on `rank(from)` against the home rank (pawn, guard double step): positional, like the pawn, so no per-piece history and no FEN change. |
| Trigger on capture | `landed()` (what the mover becomes), `Move.selfRemove` (paladin), chain generation (beast). |
| Control | `Move.swap` (maester) and, since 2026-09-14, `Move.shove: { from, to }` (ogre) — the shoved piece is written before the mover, so `ogreMode: 'push'` needs no second path. |
| Arriving | Not present — see [1]. |
| Zones | No zone helper yet; ranks are compared inline. See B. |

### A.3 Pieces outside the random pool (status 2026-10-06)

The random pool is `QOLRRBBNNAAGMMS` (15 letters: one Beast since 2026-10-04, Paladin restored 2026-10-09). Paused: built once, kept out of the pool. Set
aside: never built, for the reason given (`PIECES-PROPOSED.md`, "Set aside").

| Piece | Letter | Status | Why | Record |
|---|---|---|---|---|
| Paladin | L | **in the pool again 2026-10-09** (owner: "add the approved version to the random pool"; beside the Ogre, `paladinKamikaze: 'nonPawn'`); its rules may change later to cut White's edge | evidence: with it in the army White scores about 6 points more, from its reach on an open board (Q5, the pool test 2026-09-17) | `RULES.md` decisions 18 and 23; `sim-paladin-pool-2026-09-17.md` |
| Catapult | C | paused, lab piece outside `POOL` | both readings below 1.66 pawns; it never fires in 38% of games | `sim-catapult-explore-2026-09-17.md` |
| Reaver | V | paused, lab piece outside `POOL` | the full step is overpowered (rejected); the orthogonal step (4.04 ± 0.56 pawns) does not hold its gain at depth 4 | `sim-reaver-2026-09-17.md` |
| Templar | T | paused, lab piece outside `POOL`; rejected on measurement | 4–8% of its moves come from a capital: a weak king-stepper, draws +5 | `sim-templar-2026-09-17.md` |
| Squire | E | paused: built in the recovered Cursor checkout, archived, not in `src/` | a reserve that adds material; defects in the recovery assessment | `dd34fa5:docs/cursor-recovery/2026-09-24-0213b442/ASSESSMENT.md` |
| Shieldbearer | — | set aside | immune to shots and shields its neighbours: immunity drags games (the guard study) | `PIECES-PROPOSED.md` |
| Necromancer | — | set aside | returns a captured piece: material that comes back lengthens games | `PIECES-PROPOSED.md` |
| Wraith | — | set aside | moves through pieces: the paladin-through-enemies test was degenerate | `PIECES-PROPOSED.md` |
| Immobiliser | — | set aside | freezes adjacent enemies: fortresses and draws (Ultima) | `PIECES-PROPOSED.md` |

## B. Board

### B.1 Zones × rules

| Zone | Squares | Shipped | Lab | Designed (not built) | Ideas |
|---|---|---|---|---|---|
| Home rank | 1 / 8 | maester–king long swap (both on it) | guard double step from it (Q1) | — | arriving 1a |
| Pawn rank | 2 / 7 | pawn double step | guard may not end a move on it (rejected: made the guard inert) | — | — |
| Own half | ranks 1–4 / 5–8 | — | — | ○ Flight (Sky): move any own piece to any empty square in own half | arriving 1b |
| Last rank | 8 / 1 | promotion to Q R B N (the chess set, 2026-09-17) | promotion sets (`anyNonKingNoGuard`, `anyNonKing`, `anyNonKingNoFairy`) | — | — |
| **Capital** | d4 d5 e4 e5 | — | — | ○ Burn card: capture inside the capital zone | see B.2 |

### B.2 Capital — the four centre tiles

Each row is one kind of rule; each cell says whether it applies to that piece. All `?` until Saar fills them.

| Capital rule | P | N | B | R | Q | K | A | L | G | M | S | O | C | Expected effect on play |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| C1 cannot enter | ? | ? | ? | ? | ? | ? | ? | ? | **◐ G** | ? | ? | ? | ? | Keeps the named piece out of the centre. For the guard: fewer central blockades → more decisive games (the anvil pattern moves to the flanks). **Built + measured 2026-09-17 (`guardNoCapital`, off): null** — decisive +0.3 ± 0.3; guards rarely enter the capital, so the ban changes nothing (`docs/research/sim-guard-2026-09-17.md`) |
| C2 cannot be taken while there | ? | ? | ? | ? | ? | ? | ? | ? | ◐ all | ? | ? | ? | ? | A sanctuary. Draw risk: an uncapturable centre piece is a second guard; expect longer games. **Built + CONFIRMED 2026-09-17** (`capitalSanctuary`, off by default): draws **−2.7 ± 2.6** at 1,600/arm depth 4, branching +1.6, capped 1.7% → 3.1%; white score cost vanished at depth 4 (`docs/research/sim-capital-c2-d4-2026-09-17.md`). **Without adjudication the gain shrinks to −1.3 ± 2.0 (not resolved) while the capped cost doubles** (2.75% → 4.75%) — leave off (`docs/research/sim-capital-c2-noadj-2026-09-17.md`) |
| C3 moves differently while there | ? | ? | ? | ? | ? | ? | ? | ? | ◐ G | ? | ? | ? | ? | A reward for holding the centre (e.g. 1-steppers step 2, pawns move sideways). Fight for the centre → sharper. **Guard instance built + null 2026-09-17** (`guardCapitalStep`); the package is outcome-null at depth 4. |
| C4 captures differently while there / into there | ◐ P | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? | ? | ○ Burn (capture inside the capital). Sharpens if it adds captures; blunts if it forbids them. **Pawn instance built 2026-09-17** (`pawnCapitalCapture`, 0.50 straight captures/game) and **fails depth 4**: the depth-3 directions reverse (`docs/research/sim-capital-c4-d4-2026-09-17.md`). |
| C5 cannot be captured *by* a piece standing there | ? | ? | ? | ? | ? | ? | ? | ? | ◐ all | ? | ? | ? | ? | The mirror of C2 — a piece in the capital is a threat but not a hunter. **Built + measured 2026-09-17** (`capitalNoCapture`, off): **null** on outcomes (decisive −0.2 ± 3.0); structural: killer move +4.4, drama +2.0, maester survival 35% → 44% (`docs/research/sim-capital-c5-2026-09-17.md`) |

Engine seam: `const CAPITAL = new Set([27, 28, 35, 36])` (d4 e4 d5 e5) and (C1) a filter on `to` in `legalMoves`, (C2/C5) a square-aware `canCaptureAt(att, vic, from, to)`, (C3/C4) a branch on `CAPITAL.has(from)` in the piece's `case`. Every rule here is measurable in the lab as a toggle, like the piece rules.

## C. King powers and cards

Kings' powers and card mode are shipped game modes (●, with the official readings of `POWERS_BALANCED`; 21 released cards in `RELEASED_CARDS`, plus ◐ lab cards in `Rules.hands`). Sources: `src/rules/rules.ts`, `src/rules/engine.ts`, `src/content/cards.ts`, `cardText` in `src/powers-ui.ts`, `RULES.md` §4–§5.

### C.1 Schema: the properties of every power or card

| Property | Allowed values |
|---|---|
| Source | king power · card · both (a spendable king power is also dealt as a card) |
| Type | always-on (changes the rules while the king has it) · mark (binds the opponent's next turn) · extra move (a second move follows in the same turn) · special move (a move no piece has) · arrival (a piece comes onto the board) · copy (plays another card) · draw (takes a card from the pile) · promotion (a piece changes its type, D.3: ◐ Morph, MorphB, MorphP) · spawn (a new piece, not a captured one, comes onto the board, D.5: ◐ Spawn, SpawnK, Spawn2, SpawnK2) |
| Rarity | common (default) · legendary: dealt rarely, with legendary graphic effects (owner, 2026-10-06; card mode, not built yet). Rage is legendary; every other row below is common. |
| Uses | n per game (king power) · 1 (every card) · — (always-on) |
| Turn cost | is the turn's move · then make the move (a free action, `markFree`) · extra move (the second move may be skipped) |
| Captures | may · must · never |
| Targets | own · enemy · either; which kings and pawns are excluded |
| Duration | instant · opponent's next turn (◐ `markTurns: 2`: two turns) · always |
| Has a condition | none · a zone (a rank, half, the capital) · tag team (next to a given piece) · turn N (`fromMove`) · a capture · a card played — see D.1. Example: "not before move 10" |
| Is a condition | no · yes: playing this card (or any card) triggers something else, for either side — see D.1. Example: Mirror answers the opponent's last card |
| Shackled | no · yes: weaker or off until a condition (`fromMove` is "off until move N") — see D.2 |
| Promotion | no · yes: a piece changes its type on a condition — see D.3 |
| fromMove | none (default) · N: not before the side's own move N (◐ `fromMove=Haste:10+Rage:8`; `Position.move`, the full-move number). Spendable powers and cards only; refused for an always-on power. A Mirror may not copy a card before its move. Every row below is none. |

### C.2 Each power and card

| Item | Source | Type | Uses (king) | Turn cost | Captures | Targets | Duration |
|---|---|---|---|---|---|---|---|
| Freeze | both ● / ◐ | mark | 1 (printed 2) | then make the move (printed: the turn's move) | never | an enemy piece or pawn, not the king | opponent's next turn |
| Ice Wall | both ● / ◐ | mark | 1 | then make the move (printed: the turn's move) | never | an own piece or pawn, not the king | opponent's next turn |
| Strike | both ● / ◐ | special move: as a queen | 1 | is the turn's move | never (printed: may) | an own piece, not the king or a pawn (printed: pawns too) | instant |
| Haste | both ● / ◐ | extra move: the same piece | 1 | extra move | never (printed: may) | an own piece, the king included | instant |
| Flight | both ● / ◐ | special move: to an empty square of the own half | 1 | is the turn's move | never | an own piece or pawn, not the king | instant |
| Sacrifice | both ● / ◐ | arrival: a pawn becomes a lost piece | 1 | is the turn's move | never | an own pawn; the piece not a pawn, guard or king | instant |
| March | both ● / ◐ | The king lets a pawn step two squares from any rank. The card gives this move only to a pawn off its start rank. | — (printed 3) | is the turn's move | never | own pawns | always (king) · instant (card) |
| Leap | both ● / ◐ | special move: a slider passes its own pawns | 3 | is the turn's move | may, not a king | an own rook, bishop or queen | instant |
| Holy Light | king power ● | always-on | — | — | may: the king can capture pawns | own king: no enemy pawn takes it; own pieces beside, in front of or behind it cannot be taken | always |
| Mercy | king power ● | always-on: the king steps 1–2 and jumps own pieces | — | — | may: the king can capture only a pawn or a Guard | own pieces next to the king cannot be taken, except by pawns | always |
| Death Touch | king power ● | always-on | — | — | must: the king takes only without moving | an enemy next to the king, or 2 straight forward or back over an empty square (T2, 2026-10-09) | always |
| Darkness | king power ● | always-on: pawns step straight or diagonally; the king may step 2 straight | — | — | may: pawns capture only straight ahead; the king's extra step never captures | own pawns and king | always |
| Mimic | card ● | special move: as another own type moves | — | is the turn's move | never | an own piece, not the king or a pawn; not as a king or pawn | instant |
| Vault | card ● (released as **Hop**) | special move: a slider passes one piece | — | is the turn's move | may, not a king | an own rook, bishop or queen; it passes a piece of either side, a king included | instant |
| Curse | card ● | special move: an enemy steps 1 square | — | is the turn's move | never | an enemy piece or pawn, not the king | instant |
| Sky Lift | card ● | special move: two own pieces trade squares | — | is the turn's move | never | own pieces, not the king or pawns, not of one type | instant |
| Salvation | card ● | arrival: a lost piece to the own first rank | — | is the turn's move | never | an own lost piece, not a pawn, guard or king | instant |
| Rage | card ◐ **legendary** (dealt rarely; owner 2026-10-06, as built: +4.06 pawns, trims `quiet` +4.01 and `stopOnTake` +4.47 do not soften it; out of Q20) | extra move: the same piece | — | extra move | may, on either move | an own piece, the king included | instant |
| RageB | card ◐ | extra move: the same piece | — | extra move | may on the first; the second must | an own piece, the king included | instant |
| Mirror | card ◐ | copy: the opponent's last card | — | the copied card's | the copied card's | the copied card's | the copied card's |
| MirrorB | card ● (released as **Mirror**) | copy: another card of the hand, which stays | — | the copied card's | the copied card's | the copied card's | the copied card's |
| Firewall | card ● | mark: every own piece | — | then make the move | never | all own pieces | opponent's next turn |
| FirewallB | card ◐ | special move: trade squares with an enemy next to it | — | is the turn's move | never | an own piece and an enemy piece, neither a king | instant |
| Earth Quake | card ● | special move: push the pieces next to a square | — | is the turn's move | never | pieces and pawns of either side, not kings | instant |
| Earth Quake B | card ◐ | special move: the same, a square next to an own piece | — | is the turn's move | never | pieces and pawns of either side, not kings | instant |
| Burn | card ● | special move: take in the capital as a queen | — | is the turn's move | must | an own piece, not a pawn or the king; an enemy on d4 e4 d5 e5, not the king | instant |
| Fire Starter | card ● | special move: the same on the enemy back rank | — | is the turn's move | must | as Burn, on the enemy back rank | instant |
| Control | card ● | special move: as a friendly neighbour moves and takes | — | is the turn's move | may | an own piece, not a pawn or the king; the neighbour not a pawn or king, nor of its type | instant |
| Rescue | card ◐ | mark: renews the own last mark | — | then make the move | never | the own Freeze, Ice Wall or Firewall | one more opponent turn |
| Growth | card ◐ | draw | — | is the turn's move | never | the own pile | instant |
| GrowthB | card ◐ | draw | — | then make the move | never | the own pile | instant |
| Rally | card ● (+2.60 ± 0.46 pawns in `rally-r1`, +2.90 in `cards-d1`, draws 9.8%; released in Q20) | extra move: a different own piece | — | extra move | never, on either move | own pieces, the king included | instant |
| Morph | card ◐ (`morph-a1`, Kaggle, 3,000 games, 150 pairs, seed 6161, depth 3, a fresh army per pair: against no card 98% (past the calibration: "more than a queen's worth" is the safe reading), against the Haste card 90%, against MorphB 71%; 86.2% ± 2.3 against the field (Elo +256); draws 7.3% (no rise); played in 97.9% of games, median first use ply 5 (move 3); it always picks the queen: Guard→Q 725, Knight→Q 470, Bishop→Q 144, Maester→Q 53, Ogre→Q 43, so it is a free queen on move 3, and leaving the Guard out does not fix it (Knight→queen is next); lab only, MorphP chosen instead) | promotion: an own piece becomes another type, on its square | — | is the turn's move | never | an own piece, not the king or a pawn (a frozen one does not morph); the new type one the draw pool fields (`POOL`: queen, ogre, paladin, rook, bishop, knight, archer, guard, maester, beast), not its own, never a second Beast or a second Guard for the side (a spent guard counts; a second queen may come), a guard only where a guard may land | instant |
| MorphB | card ◐ (`morph-a1`: against no card 77% (+210 Elo ≈ +3.3 pawns at 64 Elo a pawn; above the Workshop's fair-card ceiling of 3 pawns, fair band 0.7–3), against the Haste card 64%; 56.7% ± 3.2 against the field; draws 9.3% (no rise); played in 99.5% of games, median first use ply 5; no queen, so it almost always picks the Archer: Guard→A 729, Knight→A 236, Bishop→A 70, Maester→A 25; Guard→Rook 11; lab only, MorphP chosen instead) | promotion: the same | — | is the turn's move | never | as Morph, and the new type not a queen | instant |
| Spawn | card ◐ **set aside** (owner 2026-10-06: too weak to feel; `spawn-r1` +0.36 ± 0.38 pawns, draws 17.3%, +2.0 ± 5.1 against no card; played in 94% of games, median first use ply 21; below the Workshop's fair-card floor of 0.7 pawns; stays in the lab) | spawn: a new own pawn on an empty square of the own pawn start rank (rank 2 / 7) | — | is the turn's move | never | an empty square; the own king not in check after (it may block a check) | instant |
| SpawnK | card ◐ (`spawn-r1` +0.80 ± 0.36 pawns, draws 15.7%, +0.3 ± 5.1; played in 73%, median ply 53; stays as built in the lab, owner) | spawn: a new own pawn on an empty square next to the own king | — | is the turn's move | never | an empty square of the king's 8 neighbours, not on rank 1 or 8; the king not in check after | instant |
| Spawn2 | card ◐ **the start-rank Spawn card** (owner 2026-10-06; `spawn-r1` +0.50 ± 0.40 pawns, draws 16.2%, +0.8 ± 5.1; played in 99%, median ply 12; below the Workshop's fair-card floor of 0.7 pawns; stays in the lab) | spawn: two new own pawns, as Spawn | — | is the turn's move | never | two different empty squares of the start rank (at most 28 pairs); the king not in check after | instant |
| SpawnK2 | card ◐ (`spawn-r1` +1.55 ± 0.40 pawns, draws 13.8%, −1.5 ± 5.0; played in 78%, median ply 48; stays in the lab, owner 2026-10-06) | spawn: two new own pawns, as SpawnK | — | is the turn's move | never | two different empty squares next to the king, not on rank 1 or 8; the king not in check after | instant |
| MorphP | card ● (released as **Morph**; chosen by the owner, 2026-10-06: "2. morphP."; `morph-b1`, Kaggle, 3,000 games, 150 armies, depth 3, standard rules: against no card 70% (+147 Elo ≈ **+2.3 pawns** at 64 Elo a pawn; `cards-d1` +2.65 pawns; inside the fair band 0.7–3), against the Haste card 50% (equal), against MorphS 62%; 60.6% ± 2.9 against the field; draws 13.7% against 14.9% for no card (no rise); played in 99.7% of games, median first use ply 5) | promotion: an own pawn becomes a knight or a bishop, on its square | — | is the turn's move | never | an own pawn (a frozen one does not morph); a knight or a bishop, whether or not the army fields one; never answers a check (the square stays filled) | instant |
| MorphS | card ◐ (a softer Morph, owner 2026-10-06: "two of your pieces swap types", built as a swap of places, the same on the board; `morph-b1`, Kaggle, 3,000 games, 150 armies, depth 3, standard rules: against no card 59% (≈ **+1.0 pawn**; inside the fair band 0.7–3), against the Haste card 43%, against MorphP 38%; 46.8% ± 3.1 against the field; draws 15.3% (no rise); played in 72.1% of games, median first use ply 34. Sky Lift's moves under its own name: Sky Lift measured +1.2 ± 0.4 pawns in `cards-a2`, +1.46 in `cards-d1`; lab only, Sky Lift is in Q20) | special move: two own pieces swap places | — | is the turn's move | never | two own pieces of different types, not the king or pawns (a frozen one does not swap; a guard only where a guard may land); each keeps its flags; the same squares stay filled, so it never answers a check and never exposes the king | instant |

Every card is one use; "Uses (king)" is the official count of a king power (`POWERS_BALANCED` over the rule defaults).
"Then make the move" for the marks is `markFree`, official for the kings and used in every card measurement. Flight is
a special move here: it moves a piece already on the board (A.1 lists it under 1b, arriving, by its zone).

The default deal uses the eleven cards in `DEFAULT_DEAL` in `src/content/cards.ts`. Each side gets the same four cards. The custom pool permits all 21 released cards.
A deal skips March when a king can use March and four other cards remain. The March card requires a pawn off its start rank and two empty squares ahead. A side whose king has the always-on March gets no move from a March card: its pawns already make these steps. The same holds for a Leap card beside an always-on Leap king (lab).

A push or swap cannot put a pawn on rank 1 or 8. A Guard obeys its landing rule when it swaps, is pushed or uses Strike.
A Paladin that captures a non-pawn leaves the board. This includes card captures and captures with a king power. A pawn capture keeps the Paladin on the board under the stock rules.
A Strike that has the same board effect as an ordinary move uses the ordinary move.

**Power trials**

These choices stay off in ordinary games. They apply to the named king power. Test each alternative separately.

- Freeze. Use `freezeQuiet` for a move without a capture, or set `freezeHalf` to `home` or `away` for a target on that half of the board.
- Sacrifice. Use `sacrificeHome` for a pawn on the king's own half or `sacrificeNoQueen` to exclude a lost Queen. The earlier `sacrificeBehind` counts pieces other than kings and pawns.
- March. Set `marchStep` to `three` for up to three clear squares, `jump` to jump one piece or `diagonal` to step to an empty forward diagonal. These moves preserve pawn attacks and lineup promotion.
- Mercy. With `mercyCaptures` the king can capture an adjacent enemy. Test `mercyAuraPawns` with or without `mercyAuraOrtho` to block only pawn captures on four sides or all eight squares. Disable `mercyAura` to test no shelter.

### C.3 Ideas: the 2014 cards not built (2026-10-06)

The 2014 spell list has 21 spells and a blank (`Cards/AI/base/SPELLs`); the expansion packs add two cards
(`docs/research/drive-final-art.md`, row 15; `RULES.md` §5). Seven have no card in the engine. Pawn, Siege,
Skirmish, Spirit Guide and Shadow Cover are known by name only: the Drive art names them, and no record here
gives their text.

| Card | 2014 text, as recorded | Nearest built | Status |
|---|---|---|---|
| Frost Bite | freeze in range: enemies in range cannot move (`RULES.md` §5, `cards-2026-10-03.md`) | Freeze (one enemy, the opponent's next turn) | ○ idea |
| Shield | harder to capture: taking your pieces costs +1 action (`drive-cards.md`) | Ice Wall (one own piece cannot be taken); Firewall (every own piece) | ○ idea |
| Pawn | name only (base spell list) | — | ○ idea |
| Siege | name only (base spell list) | — | ○ idea |
| Skirmish | name only (base spell list) | — | ○ idea |
| Spirit Guide | name only (expansion pack) | — | ○ idea |
| Shadow Cover | name only (expansion pack) | — | ○ idea |

## D. Conditions, shackles and promotion (owner, 2026-10-06)

Three properties that any piece, king power or card can carry. A **condition** (trigger) is an event in the
game. It belongs to a piece ("when *this* pawn reaches the last rank") or to the game ("from turn N").

### D.1 Conditions (triggers)

| Condition | Scope | Today | Ideas |
|---|---|---|---|
| Reaches a zone (a rank, the own half, the capital) | piece | ● pawn on the last rank promotes · ● pawn double step from its start rank · ● Maester–king long swap, both on the home rank · ◐ guard double step from the home rank · ◐ capital rules C2–C5 (B.2) | stronger on the enemy half |
| Tag team: next to a given piece | piece | ● Mercy and Holy Light: pieces next to (beside, in front of, behind) the king cannot be taken · ● Maester swaps with a friend next to it · ◐ Control (moves as a friendly neighbour) · ◐ FirewallB (trades with an enemy next to it) | Archer next to a Beast also shoots 3 squares away |
| Turn N | game | ◐ `fromMove`: a spendable power or card not before the side's move N · ◐ Black's double first turn (`secondPlayerDoubleFirstTurn`) | a piece that wakes at turn N |
| A capture | piece | ● Paladin dies after taking a non-pawn · ● Beast may chain up to 3 captures per turn · ◐ RageB's second move must take · ◐ a guard spent after one capture (rejected) | a piece that grows after its first capture |
| A piece lost | own side | ● Sacrifice and ◐ Salvation use the side's captured pieces | — |
| A card is played: any card or a given one, by either side | game | ◐ Mirror plays the card the opponent played last · ◐ Rescue answers the side's own last mark card | when the opponent plays any card, your guard may step; when you play Freeze, your next card is free |
| Material behind (own side) | own side | ◐ Sacrifice with `sacrificeBehind` | — |
| The own last mark | own side | ◐ Rescue renews the side's Freeze, Ice Wall or Firewall | — |

A card or power can be on **both sides** of a condition: it **has** a condition (it may be played only
when the condition holds: "not before move 10" is `fromMove`, "only in the capital" is Burn) and it **is** a
condition (playing it triggers something else: the opponent's Mirror copies it; an idea, "when any card is
played, …"). C.1 lists both as properties of every power and card.

### D.2 Shackled: nerfed until a condition

The piece, power or card keeps its type but is weaker, or off, until the condition happens.

| Item | Shackle | Released by | Status |
|---|---|---|---|
| Any spendable power or card | off | turn N | ◐ `fromMove` (the button shows "from move N") |
| Any piece | off until move N (Workshop `cannotMove`, build 1b); it still attacks, like a frozen piece | turn N | idea |
| Archer | shoots exactly 2 squares away | reaching the enemy back rank: also 3 squares away | idea |

### D.3 Promotion: a new type on a condition

| Piece / item | Becomes | Condition | Status |
|---|---|---|---|
| Pawn | queen, rook, bishop or knight | reaches the last rank | ● (◐ wider sets: `promotionSet` `anyNonKing`, `anyNonKingNoGuard`, `anyNonKingNoFairy`) |
| Sacrifice | an own pawn becomes one of the side's captured pieces | the power is used | ● (an arrival, C.2) |
| **Morph**, **MorphB** (cards, owner 2026-10-06) | one of your pieces (not the king or a pawn) becomes another type of the draw pool, on its square; never a second Beast or a second Guard; MorphB never a queen | the card is played | ◐ lab (`hands=Morph`; `!I:d1=Q`, `!I+:d1=R`); taken, it joins the reserve as its new type; readings in C.2; `morph-a1` measured: Morph against no card 98% (a free queen on move 3), MorphB 77% (+3.3 pawns, the Archer); the search morphs the guard at once; lab only (the owner chose MorphP for the deal) |
| **MorphP** (card, owner 2026-10-06, a softer Morph) | one of your pawns becomes a knight or a bishop, on its square | the card is played | ● released as **Morph** (chosen by the owner, 2026-10-06: "2. morphP.", Q20 2026-10-11; `hands=MorphP`; `!IP:e2=N`); an ordinary piece from then on; taken, it joins the reserve as that piece; it resets the 50-move clock, as a promotion or a Sacrifice does; readings in C.2; `morph-b1` measured: MorphP against no card 70% (+2.3 pawns, `cards-d1` +2.65 pawns; used in 99.7% of games, median ply 5; draws 13.7% against 14.9%, no rise); inside the fair band |
| **MorphS** (card, owner 2026-10-06; Sky Lift's moves under its own name) | two of your pieces (not the king or pawns, of different types) swap places | the card is played | ◐ lab (`hands=MorphS`); each keeps its flags; the same squares stay filled; readings in C.2; `morph-b1` measured: against no card 59% (+1.0 pawn, `cards-d1` +1.46 pawns, the same as Sky Lift; used in 72.1% of games, median ply 34; draws 15.3%, no rise); inside the fair band; lab only (Sky Lift is in the released deal) |
| Promoted piece taken | returns (Salvation) as what it was when taken | — | ◐ |

### D.4 Powers and cards with a condition

Zone: Flight (own half), Burn (capital), Fire Starter (enemy back rank). Tag team: Mercy, Holy Light, Death Touch
(next to the king), Control, FirewallB, Earth Quake B (next to an own piece). Turn N: any item with `fromMove`.
Capture: RageB. Opponent's card: Mirror. Own last mark: Rescue. Lost pieces: Sacrifice, Salvation. Zone and tag team
for a spawn: Spawn and Spawn2 (the own pawn start rank), SpawnK and SpawnK2 (next to the own king).
None is shackled today except through `fromMove`; none promotes except Sacrifice's pawn and the Morph cards' piece (MorphP's pawn).

### D.5 Spawn: a new piece comes onto the board (owner, 2026-10-06)

A piece, power or card **spawns** a new piece, typically a pawn. Unlike arrival (1a, 1b: Salvation and Sacrifice
bring back a captured piece), the spawned piece is new: the side can end with more pieces than it started with.
Spawn has a source (a piece, a power or a card), the new type (typically a pawn), where it appears (a zone, or
next to the source: a tag team) and when (a condition, D.1).

| Item | Spawns | Where | When | Status |
|---|---|---|---|---|
| **Spawn** (card, set aside: owner 2026-10-06) | a pawn | an empty square of the own pawn start rank | the card is played (the turn's move) | ◐ lab (`hands=Spawn`; `P@c2!S`); an ordinary pawn from then on (double step from its start rank); taken, it joins the reserve as a pawn, which nothing returns; `spawn-r1`: +0.36 ± 0.38 pawns, draws +2.0 ± 5.1 (17.3%), played in 94% of games, median first use ply 21; too weak to feel, so set aside |
| **SpawnK** (card) | a pawn | an empty square next to the own king (not on a first rank, where no pawn may stand) | the card is played (the turn's move) | ◐ lab (`P@d2!SK`); may block a check, so it can get the king out of a mate; `spawn-r1`: +0.80 ± 0.36 pawns, draws +0.3 ± 5.1 (15.7%), played in 73%, median ply 53; stays as built (owner) |
| **Spawn2** (card, owner's pick: the start-rank Spawn card, 2026-10-06) | two pawns | as Spawn, two different squares | the card is played (the turn's move) | ◐ lab (`P@c2,f2!S2`; `Move.drop2`); `spawn-r1`: +0.50 ± 0.40 pawns, draws +0.8 ± 5.1 (16.2%), played in 99%, median ply 12 |
| **SpawnK2** (card, stays in the lab) | two pawns | as SpawnK, two different squares | the card is played (the turn's move) | ◐ lab (`P@d2,e2!SK2`; `Move.drop2`); `spawn-r1`: +1.55 ± 0.40 pawns, draws −1.5 ± 5.0 (13.8%), played in 78%, median ply 48; owner (2026-10-06): stays in the lab |
| a piece that spawns | a pawn | an empty square next to it | its move, or a condition (a capture, a zone) | idea |

Owner (2026-10-06): a spawn does not reset the 50-move clock (ed23ea1, `claude/spawn-card`). SpawnK keeps rank 7 ("it is rare and also i LOVE combining rules for cool effects"). Test `spawn-r1` (M1, ed23ea1, 3,000 games, 300 pairs, seed 5858, depth 3, a fresh army per pair; each card against no card, pawns at 64 Elo a pawn): Spawn +0.36 ± 0.38, Spawn2 +0.50 ± 0.40, SpawnK +0.80 ± 0.36, SpawnK2 +1.55 ± 0.40 pawns. No version changes draws (the mirror games with no card drew 15.3% ± 4.1). A pawn next to the king is worth about twice a pawn on the start rank. Spawn and Spawn2 are below the Workshop's fair-card floor of 0.7 pawns; for scale, Rally is +2.60 ± 0.46 and the Haste card +2.45. **Owner (2026-10-06, "do what you recommend"):** the start-rank Spawn card is **Spawn2** (two pawns); the one-pawn **Spawn** is set aside (too weak to feel); SpawnK stays as built; SpawnK2 stays in the lab. All four stay common (no rarity value). The report and the games stay on the M1: `~/projects/king-down-spawn/sim/out/spawn-r1.report.md` and `spawn-r1.jsonl`.


## Workshop (build 1a, 2026-10-06)

The Workshop rule blocks live in `src/workshop/vocab.ts`. Each block names a row in this file, and a unit test checks that row (revision 3 §3.3, §8.4: [visual-design/workshop/WORKSHOP-revision-3-2026-10-07.md](visual-design/workshop/WORKSHOP-revision-3-2026-10-07.md)). The conditions and limits are in D.1 and D.2.
