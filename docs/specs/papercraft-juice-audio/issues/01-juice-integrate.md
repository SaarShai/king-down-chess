# 01 — Papercraft juice and foley: the integration

Type: task
Status: ready-for-human

Branch `feat/papercraft-juice-audio`. It joins three parts: the 34 foley cues (`public/audio/foley/`, gate `tools/audio/audit-foley.mjs`), the scene juice (hit-stop, camera thump, tile dip, lean springs, Beast tiers, six paper timelines) and the audio engine (one shared context, a master bus, the signature cues). This ticket wires them into the papercraft board, the play screen and Home.

## Plan

- [x] `PapercraftView.ts`: `pause()` and `resume()` stop and start the scene's ticks (the checkmate's 90 ms hold).
- [x] The contact lead comes from the timeline clock (`contactLeadMs`): the three Beast tiers get 550 ms, as `beast-maul`.
- [x] Each contact holds its frame and thumps the camera in the tick of its contact beat; the next wall-clock wait adds the held ms. A skip, reduced motion, a new position and dispose end a hold.
- [x] The play screen hears each capture first (`onCaptureContact` with the real `animated` flag, also with no frames); `contact(handled, …)` then plays no second capture sound.
- [x] Beast chains climb tiers 1, 2, 3 over a bot chain (one move) and over a human chain (one move for each bite; `nextBeastChain`).
- [x] Ogre shove: `ogre-shove` at contact, a skid lean on the victim, dust and a tile dip where it lands, the Ogre cue.
- [x] Archer: the draw at the attack, the release at the shot's release beat, the hit with a 45 ms hold and a 0.25 thump at impact. The move's launch cue stays silent when the scene plays these beats (`sceneLaunch`).
- [x] Paladin sacrifice: its timeline, its cue, a 30 ms hold and a 0.3 thump.
- [x] Landings of heavy and leaping pieces (and Vault, Hop, Sky Lift, Flight, Leap): dust, a tile dip, a settle and the land thump (no thump for the knight, which has its armour landing).
- [x] Swap whoosh at the swap; the king's element cue with a King power's timeline (not with a card's).
- [x] Checkmate: the king falls on its design's lean spring; at the land beat `onKingImpact`, a 0.75 thump and a 0.036 tile dip. The play screen plays the topple cue, then the victory or defeat stinger (one owner: `main.ts`).
- [x] `main.ts`: the 2D slash only on the painted board; the seat shake, haptics and impact cue on both.
- [x] Home: the slice plays the draw, the whoosh and the cleave once each (`home-logo.ts` through `./fx`); before the board code loads, `main.ts` loads the sound code and starts the foley load. No new modulepreload on Home.
- [x] The foley manifest is in the repository (`tools/audio/foley-manifest.json`), so the gate runs on any machine.
- [ ] The owner listens to the cues in the game and looks at a rendered sample of the juice.

## Comments
