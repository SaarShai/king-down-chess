# Review mode shows no empty panel

Status: claimed

## Scope

"See the game" hides the result sheet. On a phone the reader keeps its flat fill, so a light block of about 315 CSS px
stays under the board, with one small "Show result" button at its bottom. On desktop the button sits at the bottom of an
empty rail.

## Change

- `reading-b.css`: in review mode the reader has no fill, and the "Show result" plate moves to the top of the hidden
  sheet, full width, 48 px high.
- The hidden sheet keeps its size. `fitResult` (`main.ts`) measures the sheet, so its fit stays true after a resize in
  review mode.

## Checks

- 390x844 and 1280x800: no block under the board; the plate sits about 55 CSS px under the board on phone.
- 390x664, review, resize to 390x600, show the result: the sheet height and the action row stay the same as before review.

Evidence: `runs/bonus-lanes/lane-y-visual-s1/screenshots/before|after/05-review-*.png`. READY FOR OWNER REVIEW.
