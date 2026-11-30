# 01 — Phone and tablet audit; the result card keeps its actions inside its frame

Type: task
Status: ready-for-human

Lane H brief (2026-11-29): audit every phone and tablet screen in Chromium and WebKit and fix each true layout, tap-target, safe-area, scroll or clip fault. Do not change the desktop layout.

## Audit

- Sizes: 375 × 667, 390 × 844, 430 × 932, 844 × 390, 768 × 1024, and 1280 × 800 and 1440 × 900 for the desktop. Each phone size has the safe areas of the iOS app (through the `--safe-*` tokens).
- Screens: Home (new and saved), the setup sheet (Powers and Cards on, More options), the live board with powers and a hand of cards, an armed card, piece information, the game menu, and the result sheet.
- Checks: tap targets of 44 px or more, no sideways scroll, no page scroll, no control outside the screen or a clip box (a control below the fold of a scroll box must show in full after a scroll), no overlap of the board and the bars, no cut text, no console or page error.
- The audit script and the screenshots are outside the repository (lane H run folder).

## Fault and fix

- The result card of the paper skin has a fixed height. On short screens its action row went past the card's bottom padding and across the gilt frame: 8 to 10 px at 375 × 667 and 390 × 844, 4 px at 768 × 1024, in both engines. `fitResult` compared the row with the reader edge only, so it did not remove the numbers.
- `main.ts` `fitResult`: the edge is now the lower of the reader edge and the inner edge of the card (its bottom less its bottom padding). A card that grows with its row (the classic skin) keeps the old result.
- `paper-skin-hud.css`: on a phone (719 px or less) the small seal and the small diorama stay until the fit takes the seal. Before, the seal and the diorama grew when the numbers went, and pushed the row out again.
- `paper-skin-hud.css`, compact form with five actions: the card gap is 2 px, and the action row has 3 px inline padding and no bottom padding. Thus the numbers stay at 375 × 667 (no safe area) and at 844 × 390.
- Test: `result-fit.test.ts`.

## Results

- Audit before: 24 faults (the four small result actions at 375 × 667, 390 × 844 and 768 × 1024, in both engines), 0 console errors.
- Audit after: 0 faults, 0 console errors in 14 runs (7 sizes, 2 engines).
- Desktop: the result and the saved Home at 1280 × 800 and 1440 × 900 are the same to the pixel before and after. The other desktop differences come only from the random pieces and cards of a new game.
- `tools/verify-layout.mjs result`: each fit check passes at its 5 sizes. Its count check ("all four result actions show") fails before and after this change: the result has five actions since Share result came.

## Open for the owner

- The fit takes parts in the order numbers, players line, seal. On iPad portrait the seal step also hides the paper diorama, so a band of empty paper stays above Rematch. If the owner prefers to lose the diorama first, add one step to the order (paper skin only).
- The game menu at 844 × 390 needs a scroll to show Motion speed and Resign. This is not a clip; a two-column menu on short landscape screens is a layout choice for the owner.
