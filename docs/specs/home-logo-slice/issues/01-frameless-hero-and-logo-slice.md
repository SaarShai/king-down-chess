# 01 — Frameless Home hero and the sword-slice logo

Type: task
Status: ready-for-human

Owner request (2026-11-29): no card, plate or border round the Home painting or the title, in both skins and on all screens. The helmet-and-sword logo replaces the crown coin and the text title. When the hero film ends, the sword slices through the helmet; then the animation stops.

## Plan

- [x] `public/interface/king-down-logo.webp`: the logo of `d4c8566a:docs/research/drive-assets/cards/logo.png`, 319 × 800, near-lossless WebP (103 KB, PSNR 52 dB). It is in the offline cache (`vite.config.ts` launch art, `tools/vercel-check.mjs`).
- [x] `src/interface/play/home-logo.ts`: the `<h1>` (hidden text "King Down", the logo image), the split of the logo into the helmet and the clean sword (rows and columns measured on this art), the entrance (1.95 s) on a canvas, and the stop: no frame after the end.
- [x] `home-reveal.ts` calls the entrance once, when the film gives way to the still (`home-art-settled`). A still Home (a later view, offline, reduced motion, a failed film) shows the static logo. `?logo=play` skips the film and plays the entrance (QA).
- [x] `menus.css` and `paper-skin-screens.css`: the hero has no frame; the painting keeps the soft feathered edges of `menus.css`. The logo height is set for each layout (`--logo-h`).
- [x] Tests: `home-logo.test.ts`, `home-reveal.test.ts`, `offline-build.test.ts`.
- [x] Owner notes on folder 31 (2026-11-29): a much larger logo on a wide desktop, a slightly larger logo on a phone, and no white glow. `menus.css`: no `.home-logo::before` light and no light drop shadow; only a small dark shadow (`drop-shadow(0 3px 5px rgb(22 14 8 / .32))`). The golden flash at the impact (0.92 s) stays. Logo heights: phone new 204 px and saved 159 px at 390 × 844 (174 px and 136 px at 375 × 667), tablet 225 px at 768 × 1024 and 960 × 1024, desktop 352 px at 1280 × 800 and 395 px at 1440 × 900.
- [ ] The owner approves the renders in `labs/render-bakeoff/review/31-frameless-hero-and-logo-slice/`.

## Results

- The split, put back together at the home position, is the original art in the hilt rows and the helmet rows (0 pixels differ). Below the helmet only the blood differs (the falling sword is clean; the impact shows the painted logo).
- Chromium and WebKit, 8 sizes each (390 × 844, 375 × 667, fresh and saved, 1280 × 800, 1440 × 900, 768 × 1024, 960 × 1024): 0 console or page errors, 0 animation frames at rest, the logo stays below the top bar and above the actions.
- The classic skin (`?board=classic`), Chromium and WebKit, 390 × 844 new and saved and 1280 × 800: no plate, the same logo sizes, 0 errors, 0 frames at rest.
- Checks: `next-save`, `release-site`, `next-skylift`, `daylight-tabs` pass. `npm run test:changed`: 8632 tests pass.
- After the owner notes: Chromium and WebKit, the same 8 sizes: 0 errors, 0 animation frames at rest, the logo below the top bar (4 px gap on a phone) and above the actions; on a wide desktop the pommel is 14 px below the top edge and the sword tip stays above the battle.
