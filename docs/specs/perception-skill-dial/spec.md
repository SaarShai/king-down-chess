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

Friendly and Focused take a seeded log-normal think pause before the first action of a reply: median 1,100 ms
(Friendly) and 1,300 ms (Focused), sigma 0.35, bounds 500–2,600 ms and 550–2,800 ms, 450 ms for a forced move, a
little longer in a busy position. The search time counts toward the pause. `?pace=0` turns it off and `?pace=1`
turns it on; by default it is off under browser automation (`navigator.webdriver`), so the browser checks keep
their timing. The simulator, the Match and the Gauntlet bosses do not pause.

## Checks

- `src/ai/perception.test.ts`: the four kinds, the trap test, the rolls, the card rule against the true best,
  the slip on a trap, the same choice with no flags, and the forced mate.
- `src/ai/pace.test.ts`: levels, bounds, median, right skew, forced move, search time.
- Replay: Fierce and Sovereign Boss choose the same move in 960 of 960 positions (4 modes, 480 positions) on this
  branch and on `acc1b7ac8`.
- `tools/skill-ladder.ts`: the ladder in the four Play modes, with identity checks (Play page rules, every
  `POWERS_BALANCED` reading, the browser evaluator) and the mistake shape. The run report is in
  `runs/tools/maia-skill-and-certify/` of the project folder.

## Open points for the owner

- The attention weights and the pace values are taste choices.
- The grader flags some card plays that are the search's own best move. That gap exists with or without
  perception (the control arm of the ladder run shows it). It is a search matter, not a skill-dial matter.
