# Position identity and eight rules fixes

Status: ready-for-human

## Change

Repetition checks use four incremental 32-bit board words to find candidates. Each candidate must also match the rule state and the board contents. The old numeric keys stay for the table, archives and puzzles.

The search keeps one identity frame per ply. It reads earlier game positions from `historyIds`. Without them (an archived worker), it falls back to the numeric history.

## Witnesses

Each case has a test in `src/ai/repetition-identity.test.ts`:

1. A saved Haste position keeps its action count and the held knight.
2. A Templar move replays from its recorded LAN.
3. An Ogre cannot push a Guard onto a restricted capital square.
4. Black's double opening has three states: before, during and after the two moves.
5. The third board visit stays live when Freeze first unlocks.
6. The 70-move and 55-move boards that share an old key stay apart.
7. Three and four returnable knights with four Salvation cards stay apart.
8. The search plays past an earlier board visit when the Freeze access differs.

A further test zeroes every board word, so all frames are candidates. The decision must stay the same.

## Old clients

The action count is FEN token `p<N>`. iOS 1.0 (8) and older clients reject unknown tokens, so server FENs omit it (`wireFen`). A replay check accepts a FEN with or without the token. The v1 replay checksum omits the token and `s`. The reader also accepts the two checksum forms that include them.

## Verification

- An iOS 1.0 (8) client played a Haste turn, a preview, a follow-up and a reload against this server with no errors.
- Search node counts at fixed depth equal the base on six positions (classic, default, powers, endgame).
