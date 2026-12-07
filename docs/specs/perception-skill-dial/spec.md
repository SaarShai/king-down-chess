# Perception skill dial: human blind spots and think pace for Friendly and Focused

Status: needs-triage (branch `feat/maia-skill-and-certify`; the owner decides on the merge)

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
| Focused | 0.75 | 0.80 | 0.65 | 0.70 |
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
  `POWERS_BALANCED` reading, the browser evaluator) and the mistake shape. The run report is in
  `runs/tools/maia-skill-and-certify/` of the project folder.

## Results (2026-12-07)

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

## Open points for the owner

- The attention weights and the pace values are taste choices. Focused needs lower weights if its hard-move misses
  should exceed its plain misses.
- The grader flags many card plays that are the search's own best move as burns, and 3.6% of the Friendly and
  Focused card plays that are not the best move (control: 4.5%; difference -1.0 points [-3.5, +1.3]).
  That gap exists with or without perception. It is a search matter, not a skill-dial matter.
