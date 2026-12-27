# Pixel movement sounds

The first Pixel match fetches `public/audio/pixel-v1.bin`. The offline install excludes it.
Rebuild from the 27 December sound films with `node tools/pixel-sounds.mjs <ready-folder>`.
A four-byte big-endian length precedes the UTF-8 JSON index. Each sound has three MP3 files in index order.
File lengths are in bytes. Cue times and offsets to the audible mark in each take are in milliseconds.
Update the version in the builder and player together when replacing this file.

Kenney refers to the Impact Sounds, RPG Audio and Casino Audio packs by Kenney Vleugels (CC0 1.0).
See [the source list](LICENSES.md) for the game samples and their terms.

| Sound | Source | Licence |
|---|---|---|
| `step-queen` | Kenney impact-sounds footstep_concrete + rpg-audio cloth4 | CC0 1.0 |
| `step-pawn` | Kenney impact-sounds footstep_concrete + impactTin_medium | CC0 1.0 |
| `step-bishop` | Kenney impact-sounds footstep_carpet + rpg-audio cloth2 | CC0 1.0 |
| `step-knight` | Kenney impact-sounds footstep_concrete + impactPlate_light | CC0 1.0 |
| `step-archer` | Kenney impact-sounds footstep_carpet + rpg-audio cloth4 | CC0 1.0 |
| `step-paladin` | Kenney impact-sounds footstep_concrete + rpg-audio handleCoins2 | CC0 1.0 |
| `step-maester` | Kenney impact-sounds footstep_concrete + rpg-audio metalLatch | CC0 1.0 |
| `step-guard` | Kenney impact-sounds footstep_concrete + impactPlate_medium | CC0 1.0 |
| `land-light` | made (thump) + Kenney footstep_concrete | CC0 1.0, original work |
| `land-heavy` | made (thump) + Kenney impactMining | CC0 1.0, original work |
| `land-paw` | made (thump) + Kenney footstep_carpet | CC0 1.0, original work |
| `land-mail` | made (thump) + Kenney impactPlate_medium | CC0 1.0, original work |
| `fall-pawn-soft` | Kenney impactSoft_medium, impactTin_medium, cloth2 | CC0 1.0 |
| `fall-robe` | Kenney impactSoft_medium, cloth3 | CC0 1.0 |
| `fall-plate` | Kenney impactSoft_heavy, impactPlate_medium, cloth2 | CC0 1.0 |
| `fall-stone` | Kenney impactSoft_heavy, impactMining, cloth3 | CC0 1.0 |
| `fall-fur` | Kenney impactSoft_heavy, cloth1 | CC0 1.0 |
| `drop-shield` | Kenney impactPlate_light, impactWood_light | CC0 1.0 |
| `drop-stones` | Kenney impactMining, footstep_concrete | CC0 1.0 |
| `drop-metal` | Kenney impactPlate_heavy, impactPlate_light | CC0 1.0 |
| `cloth-small` | Kenney rpg-audio cloth4 | CC0 1.0 |
| `cloth-turn` | Kenney rpg-audio cloth2 | CC0 1.0 |
| `cloth-long` | Kenney rpg-audio clothBelt2 | CC0 1.0 |
| `leap-light` | made: moving air | original work |
| `leap-heavy` | made: moving air | original work |
| `skirt-whirl` | made: moving air | original work |
| `swing-hammer` | made: moving air | original work |
| `swing-up` | made: moving air | original work |
| `dissolve` | made: small pings and air | original work |
| `blow-queen` | game file strike-queen | Original work and OpenAI terms |
| `blow-bishop` | game file strike-bishop | Original work and Stability AI Community Licence and CC0 |
| `blow-whirl` | Kenney cloth1, impactPunch_medium, impactTin_medium | CC0 1.0 |
| `blow-pawn` | game file capture-heavy-a, -b | OpenAI terms |
| `blow-knight` | game file capture-heavy-a, -b + Kenney impactPlate_medium | CC0 1.0, OpenAI terms |
| `blow-hammer` | game file capture-heavy-a, -b + Kenney impactPlate_heavy | CC0 1.0, OpenAI terms |
| `blow-rook` | game file ogre-slam | OpenAI terms |
| `scoop-rook` | game file shove-stone | CC0 1.0 |
| `bite-beast` | Kenney impactWood_medium, footstep_concrete | CC0 1.0 |
| `blow-maester` | Kenney rpg-audio metalLatch, impactWood_medium + game file capture-heavy-a, -b | CC0 1.0, OpenAI terms |
| `draw-archer` | game file archer-draw | OpenAI terms |
| `loose-archer` | game file archer-release | CC0 1.0 |
| `blow-archer` | Kenney impact-sounds impactWood_medium, impactPunch_medium | CC0 1.0 |
| `leap-knight` | game file knight-leap-A | Stability AI Community Licence |
| `land-knight` | game file knight-land-A | Stability AI Community Licence |
| `crown-clink` | made: struck metal | original work |
| `crown-hop` | made: struck metal | original work |
| `light-oath` | game file paladin-sacrifice | CC0 1.0 |
| `spirit` | game file elem-spirit | OpenAI terms |
| `frost` | game file elem-frost | OpenAI terms |
| `flame` | game file elem-flame | OpenAI terms |
| `shadow` | game file elem-shadow | OpenAI terms |
| `fire-arch` | made: fire | original work |
| `coals` | made: fire | original work |
| `fire-puff` | made: fire | original work |
| `ice-ring` | Kenney impact-sounds footstep_snow | CC0 1.0 |
| `ice-close` | made (thump) + Kenney impactGlass_medium, footstep_snow | CC0 1.0, original work |
| `ice-shard` | Kenney impactGlass_light, footstep_snow | CC0 1.0 |
| `card-lift` | Kenney casino-audio card-slide | CC0 1.0 |
| `card-fly` | made: moving air | original work |
| `card-show` | made (thump) + Kenney casino-audio card-place | CC0 1.0, original work |
| `card-peel` | Kenney rpg-audio bookFlip2, cloth3 | CC0 1.0 |
| `sand-light` | made (warm tone) + Kenney footstep_snow | CC0 1.0, original work |
| `step-sand` | Kenney footstep_snow, footstep_concrete | CC0 1.0 |
| `light-touch` | made: warm tones, small pings | original work |
| `shadow-rise` | made: rising air | original work |
| `haste-run` | made: moving air | original work |
| `lift-wind` | made: moving air | original work |
| `quake` | made (rumble) + Kenney impactMining, footstep_concrete | CC0 1.0, original work |
| `ice-blade` | made: air, Kenney impactGlass_light | CC0 1.0, original work |
| `fan-open` | Kenney casino-audio card-fan | CC0 1.0 |
| `breath-beast` | made: moving air | original work |
