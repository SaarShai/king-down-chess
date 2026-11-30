# 02 — Papercraft: the painted collapse and bow sprite sheets on the paper board

Type: task
Status: ready-for-human

Branch `feat/papercraft-animations-adopt`. The owner asks the paper board to play the hand-painted moments of the painted board (`public/moments/painted.json`): each captured piece plays its own `collapse/<piece>/<army>` sheet (22 sheets), and the mated King plays his `bow/<design>/<army>` sheet (12 sheets) and stays on his knee. The fast stand-up of ticket 01 stays.

## Plan

- [x] `MomentSheets.ts` (pure but for the index fetch): the 34 keys, the pack index (`painted.json`, loaded once, retried after a failure), and a pack as a card bank. Each frame keeps the sheet url and names its cell. The bank's body (the pack's `body`) stands as tall as the bank the card shows (`boardScale = shown height / body`), and its pivot is the card's foot, so the card does not jump in size or place.
- [x] `AnimatedPaperPiece.ts`: a `uCell` uniform (the frame's sub-rect of its texture) in the face, back, core and shadow-depth shaders. One GPU texture for each sheet; the card's own uv keeps the fibre and the foot shade. A frame change inside one sheet changes the cell only. `triggerCollapse` (hit flash, the painted frames on the upright card, a hold, a fade) and `playBow` (the painted frames, then the last frame held). Reduced motion: the last frame at once.
- [x] `PapercraftView.ts`: every capture plays the victim's collapse at the contact beat (melee, Archer shot, Beast chain, Ogre, Paladin, card capture). The Paladin that gives itself up plays its own collapse. A sheet that is not in the cache at the contact keeps the old death (crush, impale, thrown, bite, cut).
- [x] The collapse plays in 800 ms (Fast: 440 ms), holds 120 ms on the last pose and fades in 220 ms. A dust puff comes when the figure meets the floor (60 % of the play). The move waits until the figure is down, not for the fade.
- [x] The mated King plays his bow over 1400 ms (Fast: 770 ms). The knee meets the floor at 42 %: the play screen's impact, a soft thump, a tile dip, and his element's flourish and dust at his feet (the checkmate timeline without its veil). He stays on the last frame through a skip, a sync of the same position and a symbols change, until an undo or a new game. Reduced motion: the last frame at once.
- [x] Sheets load only when they may play (each sheet is 12 to 22 MB on the GPU): the captures of a selected card, a played move's victims (pinned until the move ends) and the King that a move mates. A card that shows a sheet pins it.
- [ ] The owner looks at the review clips (`review/41-real-2d-collapse-and-bow-anims/`).

## Notes

- `npm run build` copies `moments/painted.json` and the 34 sheets to `dist/moments/`. The service worker keeps them when the game first loads them (`isPainted`). They are not in the install precache, so a sheet the game never loaded is not offline.
- The memory budget of the sprite cache stays 48 MiB. A Beast chain of three different victims goes over it for the move, because the move pins its sheets.
