# Four open UI faults: press as Dark, People sheet, card choice, phone polish

Status: ready-for-review
Type: task

Base: `feat/ui-sheets-press-and-coordinates` at `7894b6715`. Branch: `feat/ui-edge-batch2`. The owner has not yet seen
the pictures: no fault here is approved.

## Faults, causes and repairs

1. **"press as Dark" fails in `ui-sweep` (desktop, 2 of 4 runs).** The picker has no fault, so it has no change.
   Cause 1: a selected piece lifts and plays its idle. The lifted stone Rook then covers the point where the check
   pressed the pawn behind it. The picker gives that point to the Rook, as the picture shows, and the press clears the
   selection. Cause 2: on a random deal the Bot's first move captured the pawn, and the check pressed the Bot's piece.
   Repair: the check finds a point that stays clear for one idle loop of the front card, and it presses only own pawns.
   A forced deal (`src/render/papercraft/pick-fixtures.mjs`: Dark at the bottom, a stone Rook in front of the pawns on
   d7 and a7) runs on each `ui-sweep`. `PaperPicker.test.ts` holds the picker rule with the real `rook-b.webp` alpha.
2. **People sheet opens with a slide.** A press in the first 100 ms missed the controls. Repair: the sheet opens with
   the 120 ms fade at its place (`people.css`, `paper-skin-screens.css`), as the menu and choice sheets do.
3. **Card choice buttons jump on the first open.** Cause: `.kd-button { justify-content: center }` let the grid column
   of a card tile shrink to the text while its picture had no size. Repair: `.panel-card.kd-button` stretches its
   column, so the 16:9 picture box has its height before the decode (`menus.css`).
4. **Paused clock caption below 4.5:1.** Cause: the paused clock used `opacity: .62` on the caption and the digits.
   Repair: no opacity; the paused digits use `--text-muted`, and the Paper caption uses `--kd-ink-3`. In forced
   colours the paused digits use `GrayText`.
5. **Phone History list covers End turn after Collapse and a second open.** Cause: the screen kept its scroll offset
   after Collapse, and the second open put the list at a place for offset 0. The fault shows where the first-open list
   does not fit (320x568, 390x664). Repair: Collapse sets the scroll to the top, and `historyPanelBox` (`layout.ts`)
   adds the scroll offset to the list place.

## Checks

- Unit: `sheet.test.ts` (new), `menus.test.ts`, `solo-clock-wiring.test.ts`, `layout.test.ts`, `history.test.ts`,
  `PaperPicker.test.ts`, `save.test.ts` (the forced save replays).
- `npm run check:browser ui-sweep`: new parts `firstopen`, `clock` and `history`, a People case in `sheets`, the forced
  Dark deal in `pick`, and a third size (320x568) for `history`. Each new part fails on the base build, except the
  forced Dark deal: the picker has no change, so that case holds on both builds. A selection that runs no part fails.

## Open, not changed here

- People sheet: when the answer with the sign-in ways arrives, the panel height changes and Close moves. Repaired in
  ticket 02 of this folder.
- A paused clock with low time has no quiet cue: repaired in ticket 03 of this folder. Under a sheet scrim the clock
  contrast is below 4.5:1.
- At 320x568, 375x667 and 390x664 the first-open History list is not whole on the screen (base and repair).
- The play screen body is 3 px taller than the window at 1280x800 (base and repair).

## Review record

One review by agents that did not build the change, in three parts (product files, the browser check, the tests), on
the working tree before the commit. Each finding had a second reader. The findings that hold are in the commit: the
empty-selection guard and the frame-record catch in the check, the replay test of the forced save, the live lift value
in the picker test, the guard for the `placeFloating` call, the forced-colours cue and the registry comment. Not taken:
shared helpers in the check (clean-up only). One timed full run of the check took 298 s of the 600 s limit.

## Comments

- 2026-12-08, owner decision: keep the picker as it is. A press follows the picture, so a press on the lifted Rook
  goes to the Rook. The rule change (the press goes to the pawn that showed at rest) is not taken.
- 2026-12-08, owner decision: keep the 120 ms fade-in at place rule for opening sheets (replaces the earlier open slide).
