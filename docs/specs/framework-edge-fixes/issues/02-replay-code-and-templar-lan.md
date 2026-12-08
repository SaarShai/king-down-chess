# Keep main's replay codes and replay Templar LAN

Type: task

Status: claimed

Branch `feat/m2-framework-and-replay` merges `feat/framework-edge-fixes` (`46a64082c`) into main (`6c1e6d65c`) with no conflicts. It keeps that branch's double opening turn: a Haste as Black's first move and its follow-up are the two opening moves (`Ng1-f3`, `Ng8-f6!H`, `Nf6-d5`: White moves next; owner, 2026-12-08). The run folder is `runs/tools/wave2a-framework/`.

## Scope

1. **Replay code check (P2).** The `s` token of ticket 01 changed the v1 code check of a game that stops inside Black's double opening turn, so a code from main failed with "the code check fails". `toLegacyReplayFen` (`src/rules/setup.ts`) is the FEN without `s`. `encodeReplayCode` hashes it, so a code is the same as on main. `decodeReplayCode` reads a check of either FEN. Test: `src/rules/transcript.test.ts`, "v1 replay codes inside the double opening turn" (three codes from main: knight moves, a Haste and a pawn double step; red before the repair).
2. **Templar LAN (W2).** `parseLan` (`src/sim/replay.ts`) did not drop the `T` letter, so `Tb3-c3` read as `d0xc-1`. It now drops any piece letter of `LETTERS`. Test: `src/sim/replay.test.ts` (red before the repair).

## Stored files

`setup.ts` is part of the engine source digest, so `tools/rules-matrix/fault-cases.json` and `status-witnesses.json` get the new digest only; their cases and counts stay the same. The worker hash stays `013c6d28…` (ticket 01's pair), so no engine archive pair is added.

## Out of scope

The `p<N>` FEN token, the 128-bit repetition identity and the search table changes wait for the old-app check (Wave 2b).

## Comments
