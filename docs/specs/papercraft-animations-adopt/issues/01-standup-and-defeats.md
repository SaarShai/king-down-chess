# 01 — Papercraft: a fast stand-up for both armies, and the painted defeats on the paper board

Type: task
Status: ready-for-human

Branch `feat/papercraft-animations-adopt`. The owner asks for two changes:

1. "Start the animation sooner, and raise both White and Black at the same time." The pop-up of a new game starts at 0.00 s, and both armies rise on one clock.
2. The paper board uses the defeat animations of the painted board: the five capture deaths (`fx-melee.mjs`), the Paladin's own fall (`fx-fallen.mjs selfRemovalAt`) and the King's fall on a mate, with his painted lying figure (`fallen.webp`).

## Plan

- [x] `PaperIntro.ts` Royal Unfurl: the Kings rise at 0.00 s, the court from 0.02 s to 0.08 s, the pawns from 0.12 s to 0.20 s. Light and Dark share one clock. Every card stands at 0.43 s (was 1.23 s); every spring rests at 1.22 s (was 2.02 s). Three soft flaps, the royal one first, all in the first 0.45 s.
- [x] `PaperDefeat.ts` (pure): the captor picks the death. Rook, Paladin and Guard crush. Pawn, Knight and Archer run through. The Ogre throws. The Beast bites. Queen, Bishop, King and Maester cut in two. Each frame comes from the painted curve itself (`crushPose`, `impalePose`, `thrownPose`, `bitePose`, the split of `drawCut`), sampled on a unit pose and read back as card lean, rock, offset, squash, split and fade.
- [x] `AnimatedPaperPiece.ts`: `triggerDefeat`, `triggerSelfRemoval` and `driveFall` (a fall on a curve, not on the spring). Reduced motion: a plain fade, or the end pose at once. A card that is gone asks for no frames.
- [x] `PapercraftView.ts`: the held frame, the camera thump, the hit sound (`captureContact`) and the death start in one scene tick, the contact beat of the strike timeline. The wall clock is only a back-up for a beat that does not come.
- [x] The Paladin that leaves with its target falls back on the King's curve and fades (in place of the fold-and-slide).
- [x] The mated King rocks back, falls faster and faster, slams at 440 ms (506 ms for the Mud King), rebounds and rests flat. The slam fires the land beat: the play screen's impact, a 0.75 thump, a tile dip, a thick dust veil and his own flourish (Spirit glow, Shadow motes, Frost shards, Flame embers, Mud clods and leaves, Stratus cloud). At 530 ms, behind the veil, his card becomes his painted lying figure (his army's cell of `fallen.webp`).
- [x] He stays down until the position changes (the fix of `682c31294`, carried to this branch): each hard sync lays him flat again, as his lying figure. An undo or a new game stands him up as himself.
- [x] Reduced motion: no stand-up (every card upright at once). On a mate the play screen now asks the board for the fall after its 300 ms pause; the board lays the King flat at once, as his lying figure, then the card comes (`main.ts`, `mate-hold.test.ts`). Before, the King stayed upright under reduced motion.
- [ ] The owner looks at the review clips (`review/39-papercraft-standup-and-defeat-anims/`).

## Notes

- The `bow-*.webp` files in `public/moments/painted/` are sheets of many small frames of a kneeling bow (1536 × 1920 or 2304 px). A King that bows stands up, and the owner wants him to stay down. The paper board uses the lying figure (`fallen.webp`, 360 × 240 for each army).
- The cut splits the card at its fold line (the two halves the capture fold already has), not on a diagonal line. A diagonal cut needs new card geometry.

## Comments

- 2026-11-30, capture on the branch build (60 fps, paused clock): both armies upright by 0.43 s, 3 flap cues; the five deaths, the Paladin's fall and two mates. Each mated King ends as his lying figure (`fallen-spirit-1`, `fallen-mud-1`), lean 1.167. 0 idle draws after each segment, except the Beast: after a bite it loops its painted `idle-chain-pull` while it waits for the next bite (as before this change). Reduced motion: the King lies down in 6 draws, then 0 idle draws.
