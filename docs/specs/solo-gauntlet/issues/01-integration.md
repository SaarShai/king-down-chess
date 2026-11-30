# 01 — Integration: the controller, the game-page seams and the browser proof

Type: task
Status: ready-for-human
Branch: `feat/solo-gauntlet`

## What is built

- `src/interface/gauntlet/controller.ts` connects the run code (`src/gauntlet/`), the five screens and the share card. The game page (`src/interface/play/main.ts`) loads it by a dynamic import only for a `?daily=`, `?gauntlet=` or `?gauntletTest=1` link.
- The seams in `main.ts`: the boss skill for the bot, Resign and the game end go to the run, no write of the saved game or its settings during a battle, the boss name and tier in the opponent strip, no Versus card, a new board for each battle, and Home or `#game` closes the Gauntlet screens.
- `tools/verify-gauntlet.mjs` checks the built page at 375 × 667, 390 × 844 and 1280 × 800 and saves ten pictures.
- `tools/gauntlet-balance.ts --from-engine` reads the 0-based `tier`, the `bossKings` list and `TIERS` of `src/gauntlet/`. The live table matches the frozen table.

## Checks

- `npm run typecheck`: pass.
- Focused tests (the Gauntlet folders, `parked`, `offline-build`, `menus`, `saved`, `new-game`): 15 files, 259 tests pass.
- `node tools/verify-gauntlet.mjs`: all steps pass. The Gauntlet chunk is not in the `next.html` preloads and is in `sw.js`.

## Open

- The owner reviews the ten pictures (review folder 33).
- The layout seam needs no height change: `gauntlet.css` moves the game box down by the strip in the portrait layout, so `gameLayout()` already gets the smaller height. The check measures 0 px overlap.
