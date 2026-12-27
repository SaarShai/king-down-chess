# Learn the pieces: the runner

Status: ready-for-agent (the runner and the menu row are built; the owner said yes to the row on 2026-12-01)

The 20 teaching puzzles of `ticket.md` on the game page. The code is in `src/interface/learn/` and its seams in `src/interface/play/main.ts`. The browser check is `tools/verify-learn.mjs` (`npm run check:browser learn`).

## Links

- `?learn=1` opens the map. `?learn=2` to `?learn=20` open that puzzle directly (for proof pictures). Puzzle 1 has no direct link, because `?learn=1` is the map.
- `main.ts` loads `src/interface/learn/controller.ts` with a dynamic import, only for a `?learn=` link. Home has no Learn code, node or storage key.
- A Learn link never opens the saved game. Learn never writes `kingdown.save` or the game settings keys. It writes only `kingdown.learn.v1` (`src/puzzles/campaign-store.ts`).
- The Bot never thinks in Learn. A two-turn puzzle plays the written Bot reply.
- Leave (and Home from the game menu) removes the `learn` value from the address and goes Home. The progress stays.

## Screens

The screens use the folio styles and the wax seals of the Gauntlet and the Daily Puzzles (`gauntlet.css`). `learn.css` adds layout only. There is no new look.

1. **Map.** The 3 acts and 20 seals. Gold: solved. Ring: the next puzzle. Dim: locked. A solved puzzle plays again. The main button is Start, Continue or Play again. It fits 375x667 with no scroll.
2. **Strip.** One 32 px row: LEARN, n/20, the act name, Hint and Leave. It stays above the opponent strip and leaves the room of a piece above rank 8.
3. **Goal.** The narrator shows the goal (12 words at most): the puzzle prompt, or a shorter form of it for five puzzles (`SHORT_GOALS` in `campaign.ts`), so each goal takes one line on a 375 px phone. The narrator keeps it in view also when the player is in check (puzzle 5 starts in check). On a phone (the compact and tall forms) the goal is the only line of the narrator, with no "Your turn." or check line above it: so the goal fits also with the phone's text at 150%. After the Bot's reply, a two-turn goal says "Now mate in 1.". This applies to the Daily Puzzles too. A puzzle menu has no Resign (Leave is in the strip).
4. **Hint.** The first press rings the piece to move. The second press also rings the target. A card or a King's power to press first gets a soft outline pulse (no pulse in reduced motion). Each new level adds one to `hintsUsed`. The hint reads the board draft, so it is right in the middle of a turn (Haste, Ice Wall, Freeze, Firewall). After a wrong action on the board, Hint says "Undo your move. Then ask for a hint."
5. **Wrong move.** The reason, as a fact of the board (the Daily Puzzles words, `missed-mate.ts`), the refusal sound, and the start position at once. One miss is recorded. Nothing blocks the next try.
6. **Solve.** The board's own checkmate moment first (the King falls, the impact, the victory cue, the sparks; in reduced motion only the cue). After 0.9 s (0.25 s in reduced motion) a small card docks below the board with the cheer line and "Next puzzle". The focus is on Next puzzle, so Enter or Space goes on. The card covers no square of rank 1 or rank 8.
7. **End screen.** "All 20 solved!", the three act seals, the hint count, Play again, Daily Puzzles (`?daily=1`) and Back to Home.

Accessibility: each control is a real button with a name. The map and the end screen are dialogs that keep the Tab focus. The goal, the hint, the wrong-move line, the Bot reply and the cheer go to the live region.

## The menu row

The game menu of a normal local game (not online, not a Learn, Daily Puzzles or Gauntlet board) has the row "Learn the pieces" (with the play icon, after the Guide and History rows). The row opens the map at `?learn=1`. Other game menus have no row. Home does not change. This is the owner's decision of 2026-12-01 (PR 497). It replaces the old switch (`?learnEntry=1` and the `kingdown.learnEntry` key), which is removed.

## Proof

- `tools/verify-learn.mjs`: the default page (no Learn control on Home; the row in the game menu), the phone run (map, hint, solve, wrong move, reload, Leave), the strip at 390x844 and at 150 % text, all 20 puzzles by real clicks at 1280x800 with hints for a King's power, three cards, a mid-turn hint and a second-turn hint, one solve with full motion (and no Resign in the menu), the menu row on the default page (it opens the map, and `kingdown.save` stays the same), Leave while the board code loads (no normal game, no `kingdown.save`), each goal on one line at 375x667, and each goal whole in the narrator with text-size-adjust 150% at 375x667 and 390x844 (Chromium). 44 px hit areas for the map seals, Hint and Leave.
- The check runs in Chromium (the default) and in WebKit (`PLAYABLE_BROWSER=webkit`). WebKit sometimes reports "ResizeObserver loop completed with undelivered notifications" on the game page with the strip. The Gauntlet page (`?gauntlet=1`) shows the same note. The check counts it in WebKit and does not fail on it.
- CI runs the `learn` and `daily-puzzles` checks on each pull request (owner decision, 2026-12-01): `ci: 'journey'` in `tools/lib/registry.mjs` puts them in a `browser-default` shard. The CI runner has no GPU, so Chromium draws WebGL in software. `PLAYABLE_SOFTWARE_GL=1 PLAYABLE_BROWSER=chromium npm run check:browser daily-puzzles learn` does the same on a Mac.
- `src/interface/learn/controller.test.ts` and `screens.test.ts`: the run with fake screens, the view models and the `main.ts` seams.
