# Daily Puzzles polish (?daily=1)

Status: ready-for-agent (the integrator commits)

The run rules do not change: the sets, the hearts, the seals, the next-day rule and the key `kingdown.dailyPuzzles.v1`. No file in `src/puzzles/` changes. No audio file is added.

## How we looked

`npm run build`, `vite preview` on 127.0.0.1:4182, and a Playwright audit of the whole run (Start folio, puzzles 1 to 3, a wrong move, each solve, the Chronicle, the share, the same-day reopen) at 375x667, 390x844 and 1280x800, in Chromium and WebKit, with the phone text at 150% (`-webkit-text-size-adjust` with a mobile Chromium context, and the root font size), and with safe-area insets of 47 px and 34 px. We read each screenshot.

## Faults and fixes

An earlier run of this work stopped part-way. For the rows Strip (cut word, Leave, seal contrast, stamp), Sheets, Chronicle stats and Share card, the "Before" column comes from the code before that run; we did not take a screenshot of the old state. We checked each "After" in the audit.

| Screen | Before | After |
| --- | --- | --- |
| Strip | The seal title cut a word ("Seal I Warm-…") at 375 px and large text. | The title is one 32 px row that wraps: a word that does not fit goes to a hidden second row. The strip shows a whole word or no word. |
| Strip, text 150% | The title sat 6 px low: the phone enlarges a px line height. | Each title word is a 32 px box that centres its text. |
| Strip | Leave had a 44 px hit area that went above the screen on a phone (the strip touches the top edge). | On a phone the hit area grows down: 44 px in the screen. |
| Strip | A seal not yet reached had a 3.9:1 numeral. | Ink 2 on kraft: 5.2:1. |
| Strip | A solved seal changed with no sign. | The seal stamps once (no motion in reduced motion). In the pause the strip keeps the solved seal title. |
| Sheets | A tall sheet (large text, short phone) was cut above the screen. A run sheet went under the strip. | The sheet scrolls from its top edge and starts below the strip. |
| Sheets, phone | A button label broke inside a word; the main label took two lines at 150% text, and Back to Home went off a 375x667 screen. | Labels break between words only; on a phone the actions stack at full width, and the main label has less tracking. Both actions fit at 150% text. |
| Start folio | No Escape; Tab left the sheet. It was not a dialog. | A modal dialog. Escape goes to Home; Tab stays on the two actions. Focus starts on Begin Puzzles. |
| Chronicle | The last cheer was a toast under the Chronicle. With reduced motion the cheer of puzzle 2 stayed under the sheet too (no timer). | The Chronicle shows the last cheer under its title. The controller removes a board message when the Chronicle opens. A Chronicle that opens again later has no cheer. |
| Chronicle, WebKit | After a share the focus went to the page body (WebKit does not focus a clicked button), so Escape did nothing. | The keys listen on the document while a sheet is open. The focus comes back to the share button. |
| Chronicle | The share status line was empty, then filled: the sheet moved. "The result is on your clipboard." did not say the picture was saved. | The line keeps its height. It names each leg that worked: "Shared.", "Picture saved. Result copied.", "Picture saved." or "Result copied." |
| Chronicle | The stat values ("1/3 puzzles", "2 of 3 clean") wrapped at 375 px. | Short values ("3/3", "2/3", "1/2") with a full label for a screen reader. |
| Share card | Seal titles at 16 px and results at 13 px were hard to read in a chat preview. The streak group was not centred. The link was upper case ("?DAILY=1"), which does not open the puzzles. | Titles 20 px, results 16 px, the streak seal and its words centred as one group, the link in its true case (`kingdown.dev/?daily=1`). No board, no move, no square. The share text does not change. WebKit draws the same card. |
| Wrong move | Only the message. | The game's refusal cue: sound `no` and the `refuse` buzz, as for a refused tap. The message is announced (live region). |
| Solve | No cue; a 1200 ms pause; the cheer went away with the next board. | The board's win moment, as in Learn (`puzzleWin` in `main.ts`): at a checkmate the King falls, then sound `victory` and the `success` buzz; else only the cue. The controller plays no cue. The narrator of the solved board shows the cheer (the seal line, and the explanation under it) for 2.4 s; on a phone the narrator box grows to the cheer. Then the next puzzle opens with no message on it. After the last puzzle a 900 ms pause, then the Chronicle with the cheer. |
| Wrong move, message | The message played the `ting` cue after the refusal cue, and with reduced motion it stayed until the player closed it. | A puzzle message plays no cue of its own and closes after 4 s also with reduced motion. |

Cues start only after the player's own End turn, so nothing plays before the first gesture. The buzz has its own gesture check. The sound follows the Sound setting of the game.

## Faults outside these files (for main.ts and the game styles)

1. Fixed: text at 150% on a phone cut the puzzle goal in the narrator box. On a phone (the compact and tall forms) the goal is now the only line of the narrator, with no "Your turn." line above it. `tools/verify-daily-puzzles.mjs` step 8 checks it with text-size-adjust 150% at 375x667.
2. Fixed: the cheer of a solve no longer goes over the next board as a message (it covered squares and the King's power). A puzzle message (`showGameMessage(line, { puzzle: true })`) has no cue of its own and closes after 4 s also with reduced motion. Owner decision, 2026-12-01: with reduced motion each game message (also a normal game message) closes after 4 s; with motion the time stays 1.8 s. `tools/verify-learn.mjs` step 9 proves it for a normal game message.
3. Done in the integration: the Daily `solved` seam in `main.ts` calls `puzzleWin()`, as Learn does, and the controller plays no win cue, so the cue plays one time.
4. A cleaner seam for the Chronicle row above: a host call such as `clearNotice()` in place of the controller's removal of `.play-toast`.
5. The browser Back button on a puzzle board goes to Home and removes the puzzle screens (checked). Forward after that opens `?daily=1#play` on Home with no puzzle screen: the link keeps `?daily=1` in that history entry. The shell owns the history.
6. Fixed: Leave while the board code loads (the first puzzle of a visit) opened the puzzle as a normal Fierce game, and its next move wrote `kingdown.save`. `start()` in `main.ts` now stops a Gauntlet battle or puzzle that the player left in that wait. Step 7 of both checks holds the board code and presses Leave.

## Checks

- `npm run typecheck`
- `KINGDOWN_TEST_FILE='src/{interface/daily-puzzles/{screens,controller},interface/gauntlet/share,parked}.test.ts' npm test` (the space-separated form finds no file: the setting takes one glob)
- `npm run build && node tools/verify-daily-puzzles.mjs` (`DAILY_PUZZLES_PORT=4182` sets the port). New steps: 390x844 with the browser Back button, text at 150% (390x844 and a 375x667 Chronicle), and WebKit at 390x844, with overlap, hit-area, fit and focus checks. "Leave reachable with a thumb" is checked as a 44 px hit area in the screen; Leave stays at the top right of the strip.
- CI runs `daily-puzzles` on each pull request in a `browser-default` shard (owner decision, 2026-12-01). `PLAYABLE_SOFTWARE_GL=1` makes the check's Chromium draw WebGL in software, as on the CI runner.
- The frameless 1.25x pieces are the default board, so every screenshot shows them. No top-row piece touches the strip at 375, 390 or 1280.
