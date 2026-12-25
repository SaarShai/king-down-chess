# Perception skill dial: human blind spots and think pace for Friendly and Focused

Status: integrated for Milestone 2 (Class C; owner-approved for Play, Gauntlet, and online/plugin/Muse solo)

Since 2026-12-23 an ordinary web match uses a gentler Friendly (`GENTLE_PROFILE`, `SIGHT`), and Friendly and Focused
hunt the king when they are five points ahead. [KD-2026-12-23-MATCH-END](../../gameplay/DECISIONS.md#kd-2026-12-23-match-end)
holds the numbers. The results below still describe the Gauntlet and the match server, which keep `FEEL_PROFILES`.

## Problem

Friendly and Focused make mistakes from generic noise: a softmax over near-best moves and a uniform slip
in a loss band (`src/ai/feel.ts`). A person makes different mistakes. A person does not see some moves, and
the moves that a person misses in King Down are of a few kinds. The Bot Brain also answers in a near-fixed
time, so its rhythm does not feel human.

## Solution

### Perception (`src/ai/perception.ts`)

Four hard kinds of move:

| Kind | Rule |
|---|---|
| `archerShot` | an Archer captures from its square (`from === to`) |
| `beastBite` | one action captures two or more pieces |
| `longSwap` | a Maester swap over 3 or more squares (Chebyshev) |
| `cardFork` | a card play that attacks two enemy pieces, or gives check and attacks one |

`ATTENTION` gives each level the chance to notice each kind:

| Level | archerShot | beastBite | longSwap | cardFork |
|---|---|---|---|---|
| Friendly | 0.45 | 0.50 | 0.35 | 0.40 |
| Focused | 0.50 | 0.55 | 0.40 | 0.45 |
| Fierce, Sovereign Boss | sees all | sees all | sees all | sees all |

The weights are design priors. No King Down human game records exist yet, so no fit to human play is possible.

At the choice step (`finishCandidates` in `src/ai/search.ts`) each challenger row gets two rolls from its own
seeded stream (salt `0x2545f491`), so the choice stream of `feelSelect` keeps its two reads:

- **hidden**: the row is an own move of a hard kind, and the level does not notice it. A hidden best move gives
  way to the best move that the level sees.
- **trap**: the row allows an enemy Archer shot or Beast bite that captures a piece (not a pawn) that no plain
  reply captures, and the level does not notice it. A trap looks as good as the best move, inside the slip band only.
  A slip falls on a trap when the band holds one. `nominate` adds one trap row to the shortlist.

Guards that perception cannot pass: a found mate is played; a move into mate is never chosen; a card or power is
allowed only within `cardMargin` (10 cp) of the **true** best, also when the best is hidden; a pass only when best;
a slip loses less than `slipMax`; `immediateMateProof` checks each move that is not the search's own.
The chooser label is `feel/v3-perception`. The bot seed salt stays `feel/v2`, so Fierce and Sovereign Boss pick
the same moves as before.

### Think pace (`src/ai/pace.ts`, Play page `reply()`)

The think pause is **off by default** (owner decision, 2026-12-07) until an owner playtest approves its feel.
The switch "Bot Brain think pause" in Account & settings and in the game Menu turns it on. The page saves the choice
as `on` or `off` under the key `kingdown.think-pause` (`PACE_KEY`), apart from Motion speed. `?pace=1` turns the pause
on and `?pace=0` turns it off for the visit; the link wins over the switch, and the switch shows the saved choice
(`thinkPauseOn` in `src/ai/pace.ts`).

With the pause on, Friendly and Focused take a seeded log-normal think pause before the first action of a reply:
median 1,100 ms (Friendly) and 1,300 ms (Focused), sigma 0.35, bounds 500–2,600 ms and 550–2,800 ms, 450 ms for a
forced move, a little longer in a busy position. The search time counts toward the pause. Fierce, Sovereign Boss,
the simulator, the Match and the Gauntlet battles do not pause.

The pause runs on the Motion clock of the page. Motion speed Off, or reduced motion in the system, removes the pause.
Motion speed Fast halves it.

## Checks

- `src/ai/perception.test.ts`: the four kinds, the trap test, the rolls, the card rule against the true best,
  the slip on a trap, the same choice with no flags, and the forced mate.
- `src/ai/pace.test.ts`: levels, bounds, median, right skew, forced move, search time, and the on/off rule
  (off by default, the saved choice, the link over the choice).
- `src/interface/play/think-pause.test.ts`: the Play page's real `reply()` and `pacedReplies()` with the pause off
  and on: no timer when off; when on, one timer of the pause less the search time, and no action before it ends;
  `?pace=1` and `?pace=0`; no pause for Fierce, Sovereign Boss and a Gauntlet battle; one pause for each reply.
- `src/interface/play/menus.test.ts` and the browser check `daylight-tabs`: the settings list has the `pause` row.
- Replay: Fierce and Sovereign Boss choose the same move in 960 of 960 positions (4 modes, 480 positions) on this
  branch and on `acc1b7ac8`.
- `tools/skill-ladder.ts`: the ladder in the four Play modes, with identity checks (Play page rules, every
  `POWERS_BALANCED` reading, the browser evaluator) and the mistake shape. The run reports are in
  `runs/tools/maia-skill-and-certify/` (Milestone 1) and `runs/tools/perception-dial-m2/` (Milestone 2) of the project folder.

## Results, Milestone 1 (2026-12-07, Focused weights 0.75 / 0.80 / 0.65 / 0.70)

Ladder run: 512 games (4 Play modes x 32 blocks x 4 games), `--think-ms 2500`, against a control arm without
perception (192 games, 12 blocks per mode). Full report: `runs/tools/maia-skill-and-certify/maia-skill-and-certify.md`
in the project folder. Values are score of the higher level, with the 95% interval of score - 0.5.

| Mode | Focused over Friendly | Fierce over Focused |
|---|---|---|
| Pieces | 0.813 [+0.20, +0.41] | 0.852 [+0.25, +0.43] |
| Powers | 0.852 [+0.26, +0.43] | 0.969 [+0.43, +0.50] |
| Cards | 0.813 [+0.23, +0.39] | 0.961 [+0.41, +0.50] |
| Both | 0.750 [+0.14, +0.34] | 0.977 [+0.45, +0.50] |

- Every interval clears zero. The evaluator is `residual` on all 47,495 moves; every game uses the Play page rules.
- Card plays by the chooser that lose more than 10 cp: 0 of 1,116 (Friendly and Focused).
- Mistake shape (miss rate on hard-kind best moves minus miss rate on other best moves): Friendly +0.084
  [+0.036, +0.128]; Focused -0.040 [-0.081, -0.001]. Against the control: +0.193 [+0.114, +0.275] and
  +0.071 [+0.006, +0.136]. So Friendly misses hard moves more often than plain ones; Focused does not yet.
- Friendly's rate of choices that lose 200 cp or more rises from 1.6% to 2.2% (+0.6 points [+0.1, +1.0]).

## Results, Milestone 2 (2026-12-07, Focused weights 0.50 / 0.55 / 0.40 / 0.45)

Milestone 1 showed that Focused did not yet miss hard moves more often than plain ones. Milestone 2 lowers the Focused
weights. The gates and the rule for the choice of the weights were written before the first cloud run.
Full report: `runs/tools/perception-dial-m2/perception-dial-m2.md` in the project folder.

Proof run: 512 games (4 Play modes x 32 blocks x 4 games), seed 9400, `--think-ms 2500`, on one cloud VM with 24 vCPU.
Values are score of the higher level, with the tool's 95% interval of score - 0.5.

| Mode | Focused over Friendly | Fierce over Focused |
|---|---|---|
| Pieces | 0.875 [+0.305, +0.445] | 0.813 [+0.219, +0.398] |
| Powers | 0.766 [+0.172, +0.359] | 0.969 [+0.422, +0.500] |
| Cards | 0.828 [+0.234, +0.414] | 0.992 [+0.469, +0.500] |
| Both | 0.688 [+0.102, +0.273] | 1.000 [+0.500, +0.500] |

- Every interval clears zero. The evaluator is `residual` on all 47,544 moves; every game uses the Play page rules.
- Mistake shape of Focused: it misses 47.9% of the hard-kind best moves (516 of 1,078) and 38.8% of the other best
  moves (8,828 of 22,735). The gap is +0.090 [+0.052, +0.128], so it clears zero. Friendly: +0.127 [+0.087, +0.165].
- The Focused gap by mode: Pieces +0.088, Powers +0.113, Cards +0.076, Both +0.044. The proof is the pooled gap.
  For one mode alone, the interval clears zero in Pieces and in Powers. It is at zero in Cards and includes zero in Both.
- Archer shots are 74% of the Focused hard-kind rows. Without them the Focused gap is +0.075, and its interval includes zero.
- Card plays that lose more than 10 cp by the chooser's own scores: 0 of 1,559 (Friendly, Focused and Fierce).
- Hung mates of Friendly or Focused on a move that is not the search's best: 0 (rules replay of the 512 games).
- Fierce and Sovereign Boss choose the same move as before in 960 of 960 replay positions.
- Selection runs: 352 games each, seed 9100. The weights 0.55 / 0.60 / 0.45 / 0.50 gave a pooled Focused gap of
  +0.042 [-0.018, +0.099], which does not clear zero. The weights 0.50 / 0.55 / 0.40 / 0.45 gave +0.125 [+0.067, +0.182].

## Owner decisions

- 2026-12-07: the owner accepts the Focused weights 0.50 / 0.55 / 0.40 / 0.45 for Vanguard and Champion in the
  Gauntlet too. Both battles use the Focused level (`src/gauntlet/encounters.ts`), so they play with these weights.
  No second weight table and no change in `src/ai/search.ts` follow. Outpost uses the Friendly level, whose weights did
  not change in Milestone 2. Warden (Fierce) and Sovereign (Sovereign Boss) have no attention.
- 2026-12-08: the owner accepts the Friendly and Focused perception dial on the client (the Play page and the
  Gauntlet's Outpost, Vanguard and Champion) and on the server solo Bot Brain (online solo, plugin solo and the muse
  tool). The run is class C, and the pre-publish two-account staging pass for Milestone 2 covers it.
- 2026-12-08: Motion speed Off overrides the think pause at once. `later()` runs on the effect clock, which finishes
  each wait under `reducedMotion()` (`src/interface/play/fx/clock.ts`). A unit test in `think-pause.test.ts` pins this.
- 2026-12-08: the owner accepts the Focused time-out behaviour. Under wall-clock load, 14% to 24% of the Focused
  hard-kind rows fall back to the search's exact best move, which is safe. The motif checks in `nominate` and
  `finishCandidates` (`src/ai/search.ts`) now stop at `expired()`, so a slow clock does no extra `legalMoves` work.
- 2026-12-08: the owner approves the compact-phone Game Menu tightening in `paper-skin-screens.css`.
  `tools/verify-daylight-tabs.mjs` checks the fit and the 44 px tap height at 320x568 and at 375x667.

## Closed notes

- The attention weights and the pace values are taste choices. Each Focused weight is now 0.05 above the Friendly
  weight, so little room is left below it.
- The grader flags many card plays that are the search's own best move as burns. In Milestone 1 it also flagged 3.6%
  of the Friendly and Focused card plays that are not the best move. The control had 4.5% (difference -1.0 points [-3.5, +1.3]).
  In Milestone 2 the grader flags 596 of the 1,559 card plays: 563 are the search's own best move and 33 are not.
  That gap exists with or without perception. It is a search matter, not a skill-dial matter.
