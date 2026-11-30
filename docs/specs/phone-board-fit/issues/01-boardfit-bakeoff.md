# Phone board size bakeoff (?boardfit=1..4; option 2 shipped)

Status: ready-for-human

The owner wants a bigger papercraft board and bigger figures on a phone. The coordinates move from the cream frame onto
the corner squares. A wider page (> 500 px) keeps the classic cream frame.

## Options (phone viewport only, `src/render/papercraft/BoardFit.ts`)

- 1: the current board (default).
- 2: a 3 px cardstock lip, corner coordinates, a 4 px page gutter, a 1.5% side fade, camera margin 0.985, tile face 0.975.
- 3: no frame, a hairline mat, corner coordinates, no gutter, no side fade, camera margin 0.992.
- 4: option 2 with a 2 px gutter, a 52 deg camera, cards 10% taller, and the canvas 12/896 of the board higher.

Ranks go in the bottom left corner of the left file and files in the bottom right corner of the near rank. A standee
leans back over the far half of its own square, so a top corner label hides behind every piece.

## Plan and checks

- [x] `gameLayout(W, H, setup, fit)`: the phone gutter for each option; mode 1 and every page wider than 500 px do not change.
- [x] `PaperBoardScene` fixes its build before the first resize: a phone viewport takes the option, a wider one mode 1.
- [x] Typecheck, the papercraft tests and the layout tests pass.
- [x] Live captures at 390 x 844, 375 x 667 and 1280 x 800, with the measured table
      (labs `render-bakeoff/review/28-phone-max-board-options/`). The desktop canvas is the same for options 1 and 2.
- [x] The owner picked option 2 (2026-11-29), with corner labels at half size. Option 2 is the phone default; `?boardfit=1` keeps the classic frame for QA; options 3 and 4 are gone.
- [x] Corner label quads 0.16 (ranks) and 0.15 (files) of a square, 0.03 in from the tile edges (half of the bakeoff's 0.32 / 0.30).
- [ ] The owner approves the final render (`labs/render-bakeoff/review/30-final-combined-sharpness-and-phone-board/`).

## Known limits

- A resize across 500 px keeps the build of the first size.
- A wide figure (the a1 Ogre, the King's robe) can cover the label of its own square.

## Comments

2026-11-29, landing option 2: on a 390 px phone a square is 46 CSS px wide and a label quad 6.7 x 5.2 CSS px; the ink of a digit is 52 % of its atlas cell (128 px), so about 8 % of the square. Chromium and WebKit: labels `abcdefgh87654321` for White and `hgfedcba12345678` for Black, PaperPicker passes on a1, h1, a8 and h8 (centre, outer corner, card body), 0 draws at rest. The desktop board canvas matches the pre-change board to the noise floor (max 2/255).
