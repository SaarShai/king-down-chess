# 01 — The Daily Puzzles: three puzzles in each set, and a set waits until the player completes it

Type: task
Status: ready-for-human
Branch: `feat/daily-puzzle-gauntlet`

## The owner's rule

The Daily is three puzzles, not five games. A set that is not complete is never replaced: it waits on any later day. When the player completes a set, the next set opens on the next UTC day.

## What is built

- `src/puzzles/`: the 50 tactics puzzles and 20 teaching puzzles (70, each proved by the engine in Vitest), `daily-sets.ts` (23 sets, each puzzle in one set only, one spare), `daily.ts` (the state in `kingdown.dailyPuzzles.v1`: Rule A, Rule B, Rule C, the streak, the share text) and `play.ts` (the start game and the judge of each turn).
- Seal I is a new-piece warm-up, Seal II a card or king-power tactic, Seal III the Crown: a checkmate in one with a new piece. Sets 22 and 23 have a two-turn teaching puzzle as Seal II; the Bot plays its written reply.
- `src/interface/daily-puzzles/`: the controller, the 32 px strip (`DAILY #N`, three seals, hearts, the seal title, `LEAVE`), the Start folio, the Chronicle and the 1200 × 630 share card.
- `main.ts`: `?daily=1` and `?puzzles=1` load the puzzle code by a dynamic import. `?daily=<date>` and `?gauntlet=` stay the five-battle Gauntlet. A judged turn returns before the Bot and the result card. The narrator shows the puzzle prompt.
- A wrong move shows "Not the winning move — try again" and the start position comes back; the seal becomes Retry (crimson), and one heart goes (never below 0). A clean solve gives a gold seal.

## Checks

- `npm run typecheck` and `npm run build`: pass.
- `node tools/verify-daily-puzzles.mjs` on the built page (registered as `npm run check:browser daily-puzzles`): 20 steps pass at 375 × 667 and 1280 × 800.
- `node tools/verify-gauntlet.mjs` on a test-pages build: the five-battle Gauntlet still passes (`?daily=<date>`).
- Not in the browser proof: LEAVE in the strip during a puzzle (it uses the same cleanup as Back to Home), and a two-turn puzzle (the Vitest judge test plays all 70 lines).

## Open

- The owner reviews the pictures (review folder 40).
- Owner choice: keep the two two-turn puzzles in sets 22 and 23 (23 sets), or use one-turn puzzles only (22 sets).
