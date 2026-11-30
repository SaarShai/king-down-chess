# 01: New Game polish, "More" folding, king sizes, "Try Powers + Cards"

Status: needs-triage
Type: task

The owner's four items, one branch (`feat/setup-clean-progressive`).

1. New Game has no Light/Dark choice. A new game plays Light. Rematch still changes sides. The Home line names no side.
2. New Game folds Powers and Cards into "More" on the first visits (`src/interface/play/progress.ts`, key `kingdown.progress`).
   0 finished games: both inside. After 1 game, or Powers on one time: Powers comes out. After 2 games, or Cards on one
   time: Cards comes out, and "More" goes. One press on "More" shows both. QA: `?games=0|1|2` and `?tried=1` change
   only the view.
3. Kings: with Powers off the seat showed the board piece file (`/ui/pieces/king-spirit-w.webp`, 190×311); with Powers
   on it showed the portrait (`/ui/kings/spirit.webp`, 221×320, 3% clear rows under the feet). `object-fit: contain`
   drew the two at different heights. All seats and the king picker now use `/ui/kings/`, and
   `src/interface/play/king-portrait.ts` sets one painted height and one ground line from the measured rows of each
   file. The plinth disc is gone: a soft contact shadow stays.
4. The result card offers "Try Powers + Cards" beside Rematch in the first 5 finished games without both. One press
   ends the offer for good and opens New Game with both on.

Checks: `progress.test.ts`, `king-portrait.test.ts`, the play tests, `npm run build`. The browser check `next-menus`
has the new panel and friend-seat checks (not run on this branch).

Review sample: `dev/labs/render-bakeoff/review/38-setup-polish-and-king-sizes/`.

## Comments

### Owner tweaks after review 38
1. "More" has no dashed box: ink and chevron on the page; a hover tints the page only.
2. The kings have no shadow under them: no disc, no gradient, no drop shadow. The heights and the ground line stay.
3. The result card has Rematch, then New game | Home. "See the game" and "Share result" are gone.
   "Try Powers + Cards" shares the Rematch row only when the game had no Powers and no Cards, in the first 5 finished
   games, when no game had Powers or Cards before (`hasPlayedPowersOrCards` in `kingdown.progress`, set at the start and
   at the end of such a game), and until the player presses it. A toggle on New Game does not set the flag.
4. The buttons stay inside the gilt frame: more bottom padding, and the fit step of the card now measures against the
   frame, not the reader. On a phone the solo card takes a smaller seal and diorama and less space, so a 390×844 phone
   keeps the numbers row and the players line.

Checks: the play tests (837), `npm run test:changed` (3419), `npm run build`. Measured at 375×667, 390×844, 1280×800
and 1440×900, with and without the offer: 0 overflow, the buttons 11 px or more above the inner gilt rule.
Review sample: `dev/labs/render-bakeoff/review/42-setup-and-result-card-final/`.
