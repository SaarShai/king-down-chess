# 01 · Piece proportions, cast shadows and phone sharpness

Status: built on `feat/paper-visual-polish`; waits for the owner's yes on the samples
Size: M

## Scope

The owner's review of the play board on an iPhone (390 × 844 at 3x), 2026-12-02, found three faults:

1. The pieces look squashed. The camera looks down at 56° and a card leans back 22°, so each figure shows at cos 34° = 83 % of its painted height.
2. The pieces cast no clear shadow. A dark oval under each foot takes the eye.
3. The pieces are soft on the phone. The phone draws at 2x, skips the Option E sharpness pass, caps anisotropy at 4 and turns off alpha to coverage.

## Plan

1. [x] **Lean and height.** `CardPose.ts` holds the lean (default 28°) and the height stretch about the foot (default 1.12). cos 28° × 1.12 = 0.99: a figure shows at about its painted height, and the card still reads as a tilted standee. `?lean=<deg>` (0 to 56; 56 is square on to the camera) and `?yscale=<num>` (0.8 to 1.35) override them for QA and live tests. The scene gives both to each piece. The stretch is a scale of the card group about the foot, so the fold, the upper half and the pick mesh follow it. `height` includes the stretch, so the marks, the crown and the foot shade follow it too. `fitCamera()` keeps the far rank's tops in the frame for any lean and stretch (at 22° and 1x it is the old fit).
2. [x] **Falls at any lean.** The capture deaths, the Paladin's exit and the mated King's fall take the lean of the card (`flatBack`, `flatForward`), so a card lies flat on the board at any lean and never goes through it.
3. [x] **Cast silhouettes.** Root cause: no piece cast a shadow. three draws the far side of a FrontSide material into the shadow map, and the back face (the only face that faced the light in the shadow pass) did not cast. Now the back face casts, double-sided. The sun is lower and from the left (`[-1.15, 0.78, 0.3]`), with less fill and sky and a stronger key: the lit cream tiles keep their brightness (each colour channel within 3 steps of main, on a 0 to 255 scale), and each figure throws a crisp cut-out shadow across the tile beside it. PCF radius 1.3 on phones, a tighter PCSS penumbra on desktop. The foot oval is now a faint crease (0.35 h × 0.08 h, opacity 0.18); the contact tier, which has no shadow map, keeps the old oval.
4. [x] **Phone sharpness.** Phones draw at 3x again, run the full Option E front shader, use the GPU's full anisotropy and keep alpha to coverage on. The mobile shadow map is 2048. The board draws nothing at rest, so the cost is only during motion. The mobile tier still skips the kraft core slabs and defers the upload of background preloads.

## Checks

- `CardPose.test.ts`: the defaults, the clamps and bad values of `?lean=` and `?yscale=`, and a flat fall from each lean.
- `AnimatedPaperPiece.test.ts`: the hinge stands at the lean, the stretch is about the foot, a fall at 0° to 56° stays on the board, the back face casts double-sided, the phone gets the full shader, alpha to coverage and full anisotropy.
- `PaperDefeat.test.ts`, `PaperCombat.test.ts`: the impale fall, the Paladin's exit and the King's fall at 0° to 56°.
- `PaperBoardScene.test.ts`: the scene hands the lean and stretch to the pieces, clamps them and fits the far rank.
- `DeviceTier.test.ts`, `Sharpness.test.ts`: 3x and 2048 on phones; the Option E pass on frameless cards.
- Samples: `dev/labs/render-bakeoff/review/49-paper-visual-polish/` (WebKit 390 × 844 at 3x, Chromium 1280 × 800 at 2x, position after 1. e4).

## Comments

- The phone downgrades of PR #496 were for speed. This ticket puts them back because the board draws nothing at rest. A test on a real iPhone during long animations is still open.
- At 56° the cards do not touch the cards behind them (parallel planes 1 tile apart), but on the right edge some shadows fall past the frame onto the page.
