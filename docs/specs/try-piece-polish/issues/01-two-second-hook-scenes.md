# 01 — `/?try=<piece>`: the 2-second hook scenes

Type: task
Status: ready-for-human

Request (2026-11-29, lane J): a `?try=<piece>` link opens a scene where one tap shows the piece's signature move, then a cheer with one tap to a full game or to the next piece. The owner approves the scenes and the cheer layout before a merge.

## Before (audit, build `f93b9a797`)

- Each link opened a full start position with the piece on d1. Archer, Beast and Guard could not move before a pawn move and the bot's reply. The hint had 16 to 18 words. No cheer and no next step.
- `?try=garbage` opens Home with no error (unchanged).

## Plan

- [x] `src/interface/play/try-piece.ts`: seven scenes (FEN, Light to move, move number 12, so the start pop-up does not play): archer, beast, ogre, paladin, knight (new), maester, guard. Each has a signature move (LAN), a prompt of 10 words at most and a cheer of 48 characters at most (one phone line). Stored level, side, setup and manual arrangement do not apply. The six older links stay valid.
- [x] `main.ts` (the spotlight lines only): the scene loads with `Game.load`; the piece is selected at once, so its moves show; no Versus card; after the signature move the reader shows the cheer, **Play a full game** (a new Friendly game, pieces only) and **Try another piece** (the next scene). End turn plays on against the bot.
- [x] `menus.css`: one rule for the cheer line. The cheer uses the online-status block, so the reader grows to fit the 44 px buttons.
- [x] `try-piece.test.ts`: each scene is legal and not over, the piece is on its square, the signature move plays and keeps the game going, and each move shows its mechanic (archer shot over its own pawn; three Beast bites through `DraftTurn`; Ogre shove with check; Paladin jump, capture and self-removal; knight fork with check; Maester swap out of check; Guard block that the Rook cannot take).

## Checks

- Chromium and WebKit, 390 × 844 and 1280 × 800: board ready in 0.4 to 0.9 s (one WebKit cold start 2.6 s), 0 console errors, cheer and both buttons in all 28 runs. `?try=garbage` opens Home.
- Idle draws: a selected piece pulses on the board in any game (plain game, Chromium about 5 draws/s, WebKit 60 draws/s). The pre-selected try piece shows the same pulse. With no selection, a plain game draws 0 frames at rest. The board code is outside this ticket.

## Open decisions

- Pre-select the piece (one tap, the pulse draws frames) or not (two taps, 0 draws). Pick: pre-select.
- Flame and Frost power links: not added. A power needs three taps (power, piece, target) and a powers game; it does not meet the one-tap bar.
