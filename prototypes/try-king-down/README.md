# Try King Down studies

Three offline studies that Saar's play-test used on 12 December 2026:

- `games/start.html`: Start. Three challenges (Three Seals), a short card game, then an opening against the Bot.
- `games/week-one.html` and `games/week-two.html`: seven days of puzzles each.

Open `index.html` in a browser. Each page is one self-contained file with no network access.

These files came from the "Try King Down" ZIP (experiment 48 of WAN-263). The ZIP held only built, minified pages; no other source exists. The script blocks here were reformatted for reading and editing, with no change in behaviour. SHA-256 of the original pages:

| File | SHA-256 |
| --- | --- |
| index.html | f0a1afdeea3f8d61ede88959e90c00f09ef7646557e7842495948cd2401e95b1 |
| games/start.html | badc5df1cc13be7fe07dd9b42816d2c8947d34ac43756168ce4ad280f9feef9d |
| games/week-one.html | 7caf756afbd7a49fe8f71a31c501a205ebb50be1ed0b2db570c9f0b6f3d2c87f |
| games/week-two.html | 7b468a3e371fe4e13f97fd847938baba7d008fccd24f0b8c29b719da408dae7a |

The studies are prototypes. They are not part of the game build, and changing them does not change the game's rules.

## Hints are parked

Saar parked hints on 13 December 2026. The decision, KD-2026-12-13-HINTS, is recorded in `docs/gameplay/DECISIONS.md` by [king-down-chess#545](https://github.com/SaarShai/king-down-chess/pull/545), which merges before this change. Each page reads `KD_HINTS`, which is off unless the link carries `?hints=on`, so the Hint, Show me and Get a clue controls and the clue lines stay hidden. Open a page with `?hints=on` to see them unchanged. The wrong-move nudges stay on.
