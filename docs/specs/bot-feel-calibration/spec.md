# Bot feel: a seeded move choice with guards, and a calibration lab

Status: needs-triage (branch `feat/bot-feel-calibration`; not wired into a caller; the owner approves the wiring)

## Problem

Each level below Strong picks its move in two steps (`src/ai/skill.ts`, `src/ai/search.ts` root sampling):

1. A uniform pick among the root moves within `temperature` cp of the best (Beginner 200, Casual 80).
2. On a `blunder` roll (Beginner 10%, Casual 4%), any legal move, uniformly.

Four callers repeat step 2 (`src/interface/play/main.ts`, `src/match/search-worker.ts`, `src/screen/play.ts`, `src/sim/powers-net.ts`).
In card mode most legal moves are card moves (Flight alone gives about 200), so both steps often spend a card for nothing.
Step 2 can also play a Haste `pass` or a move into mate.
Club and Strong both play the best move after the opening, so at 800 ms they are the same player.
`searchOwned` refuses a random source, so no test can replay a level's choice.

## Solution

`src/ai/feel.ts`: one pure function, `feelSelect(candidates, profile, rng, ply)`.

- A candidate is `{ move, score, bound: 'exact' | 'upperBound', spends?, pass?, group? }`.
- The draw is Boltzmann (softmax): weight `exp(-loss / T)` over the exact candidates within `maxLoss` of the best.
- An `upperBound` candidate (a fail-low root score with `multiPv` off) is never drawn. Its true score can be much lower.
- One `group` (for example, all moves of one card) shares one weight, so a card with 200 targets does not get 200 draws.
- A slip: with chance `slip`, one quiet candidate whose loss is more than `slipMin` and less than `slipMax`. A slip is never a card and never a 300 cp blunder.
- Guards that no roll can pass:
  - a found mate (best score at `MATE - 1000` or more) is always played;
  - a candidate that allows mate is never chosen, unless all candidates do;
  - a card or a spendable power is chosen only when it is the best or within `cardMargin` (10 cp);
  - a `pass` is chosen only when it is the best.
- The function reads `rng` exactly twice a call and reads no clock. The same inputs give the same choice.

`classifyMoveDrop(bestCp, chosenCp, flags?)` names a choice: `exact` (< 25 cp), `inaccuracy` (< 75), `mistake` (< 300), `blunder`, `cardWaste`, `mateHang`.

### Profiles (`FEEL_PROFILES`)

Since 2026-12-23 ordinary web matches give Friendly `GENTLE_PROFILE` instead: [KD-2026-12-23-MATCH-END](../../gameplay/DECISIONS.md#kd-2026-12-23-match-end).

| level | name | lab depth | live depth cap | time cap | T (opening T) | max loss | slip | slip loss (cp) |
|---|---|---|---|---|---|---|---|---|
| beginner | Friendly | 2 | 2 | 700 ms | 60 (60) | 180 | 15% | 75 < loss < 300 |
| casual | Focused | 2 | 2 | 800 ms | 30 (30) | 100 | 8% | 40 < loss < 150 |
| club | Fierce | 2 | 3 | 800 ms | 10 (15) | 40 | 3% | 25 < loss < 75 |
| strong | Sovereign Boss | 3 | none | 2,500 ms | 0 (12) | 15 | 0 | — |

Club and Strong differ in depth (a cap of 3 against the time only) and in inaccuracy, so they stay apart at 800 ms.
`STRONG_MS = 2500` in `skill.ts` does not change.

### Lab (`tools/bot-feel-lab.ts`)

- Card mode: both sides hold the same 6 cards, dealt per pair from the 11 fair-band cards (Freeze, Strike, Flight, Sacrifice, Salvation, Firewall, Burn, Control, Mimic, Vault, SkyLift), under `POWERS_BALANCED`, kings with no power.
- Pairings of adjacent levels: Beginner–Casual, Casual–Club, Club–Strong, colours swapped in each pair.
- No clock: each search has the profile's fixed depth (`powerPlies` 1), so a run replays exactly, and `--resume` keeps finished games.
- Root scores come from a shortlist: the search's best move, the 6 best quiet moves and the best target of 3 cards by a one-ply screen, and any pass. Each shortlist move gets its own full-window search, so each score is exact. A full scan of every root move costs 9–26 s a ply in card mode (about 300 moves); the shortlist costs well under 1 s.
- On each ply the lab also applies the old choice (uniform band plus uniform legal `blunder`, the `skillPlan` numbers) to the same position. The old band sees only the shortlist, so its card-burn count is a lower bound.
- Measures: ACPL (loss capped at 1,000 cp), the eval-drop histogram (0–25, 25–75, 75–150, 150–300, 300+ cp), card burns, pass wastes and mate hangs (new and old), the median ply of card plays, Browne `drama`, `uncertaintyLate` and `leadChange` (`src/sim/metrics.ts`), and the score of the higher level in each pairing.
- This Mac: at most 20 games and 2 workers; `--m1` lifts the limit.

## Checks

- `src/ai/feel.test.ts`: 0 card burns, 0 pass wastes, 0 mate hangs and 0 upper bounds drawn in 1,000 seeded draws a level; a found mate is always played; softmax order and ratio; group weight; slip band; same seed, same 1,000 choices; mean loss falls strictly from Beginner to Strong.
- The 20-game smoke result is in [feel-report.md](feel-report.md).

## Not in this branch

- Wiring `feelSelect` into the four callers. That needs the search to return every root score (`search.ts`, another lane) and a change in `main.ts` (another lane).
- An M1 sweep. The command is in the report.
