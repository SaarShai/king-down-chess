# 02 — Pre-merge fixes: the review findings on the integration

Type: bug
Status: ready-for-human
Branch: `feat/solo-gauntlet`

## What is fixed

- **Tests.** The four game-page tests that run parts of `main.ts` (`mate-hold`, `opp-playback`, `cast-play`, `commit-seal`) know `saveBlocked` and the Gauntlet names. `tools/verify-gauntlet.mjs` has the registry entry `gauntlet` (by name, test pages; local only).
- **A won battle at checkmate.** `restoreBattleGame` gives `outcome` when the saved moves end the battle (`battleOutcome`). A reload or Home during the result animation no longer leaves a board with Resign as the only way out: Resume gives the result to the run and opens the draft, the next try or the Chronicle.
- **One Daily for each day.** `openDaily` (`src/gauntlet/store.ts`): a Daily with a saved run or a result of the day has no Begin, so the hearts never come back. An earlier date with no saved run opens Practice, so an old day never counts for the Daily stats. The controller writes the run's date into the link; a reload after 00:00 UTC resumes the same run, and a bare `?daily=1` gives the open run of the day before.
- **Practice seed.** Begin starts the seed that the Start folio shows.
- **QA hook.** `window.__kdGauntletTest` is in the dev server and a `KINGDOWN_TEST_PAGES=1` build only (`__KINGDOWN_TEST_HOOKS__`). A production build has no hook code.
- **Words and the share card.** No parked word in the Start folio ("The Daily warband", "… in this Daily"). `src/parked.test.ts` now scans `src/interface/gauntlet` (the class `kd-gauntlet-badge` is now `kd-gauntlet-tag`). The share card has about 10 px between the Star piece line and the address.

## Checks

- `npm run typecheck`: pass.
- Focused tests (the Gauntlet folders, `parked`, the four game-page tests, `registry-ci`, `check`, `ci-shards`, `build-flags`, `model-names`): 21 files, 198 tests pass.
- `npm run check:browser gauntlet`: all steps pass at 375 × 667, 390 × 844 and 1280 × 800, with the date of the current UTC day.
- A plain `vite build` has no `finishBattle` in the Gauntlet chunk; a `KINGDOWN_TEST_PAGES=1` build has it.

## Open

- The owner reviews the share card spacing and the Start folio words.
