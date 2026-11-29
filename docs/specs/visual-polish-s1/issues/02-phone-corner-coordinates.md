# Phone board coordinates are larger

Status: claimed

## Scope

On the phone board (fit 2) the corner labels were about 4 CSS px high.

## Change

- `PaperBoardScene.ts`: `CORNER_RANK` 0.16 to 0.19, `CORNER_FILE` 0.15 to 0.18, `CORNER_PAD` 0.03 to 0.01 of a square.
  Pad plus rank is 0.20, the full strip in front of the foot line.
- `cornerAtlas`: one scale for each row, so the largest ink box with its edge stroke fills 90% of a cell. Files scale
  about 1.10, ranks about 1.17. No ink reaches the next atlas cell.
- The board tile colours do not change.

## Checks

- 390x844 at 3x: "d" 13 to 17.5 device px, "4" 12.5 to 16.7 device px (about 5.6 to 5.8 CSS px).
- No label under a standee's feet in the opening position.

Evidence: `runs/bonus-lanes/lane-y-visual-s1/screenshots/crops/coords-*.png`, `runs/bonus-lanes/lane-y-visual-s1/screenshots/crops/zoom-glyphs-before-after.png`. READY FOR OWNER REVIEW.
