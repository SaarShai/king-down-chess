# Game rules, search and experiment records

Type: task

Status: claimed

## Scope

Use the approved Class B/C patch register of 1 December 2026. Start at `0467d5b57`.

1. Hash each source name and its bytes. Hash evaluator files by content. Resolve both sides' holds. Keep legacy records readable.
2. Give a rules end priority over a run cutoff. Record the rules status, end profile, first cutoff and matched continuation.
3. Verify the registered host, source and schedule before a run opens its output. Draw two different new piece types. Retain all six control and treatment arms.
4. Match each row to its arm, block, color and start. Accept an identical retry. Refuse a conflict or an orphan color. Publish a complete shard by rename.
5. Compare both evaluators on the same state and history. Record White's score, legal move, weight digest and fallback leaves.
6. Price Salvation and Sacrifice separately for each side. Restore search state after an error. Report the last complete depth when a node limit stops a search.
7. Check the destination of the displaced piece on each Maester swap.
8. Check Guard landings and Paladin removal on a Strike. Prefer an ordinary legal move with the same board effect.
9. Replay classic chess with the castling rights and en passant square from the position.
10. Use the same 11 default cards across forms. Retain all 21 cards for custom games. Exclude a redundant March when four other cards remain. State the landing and capture rules in both Guides.
11. Grade the shipped Bot's choice on a separate search. Record exposure and actions for matched army substitutions. Measure direct Gauntlet starts and a separate survival cohort with product drafts.
12. Keep each distinct Beast successor in search. Keep all legal paths for play and replay. Check the complete depth-three decision against game 225, block 37, before its thirteenth move.

## First failures

The base records 16 counterexamples and 17 research violations in 10,000 transitions.
It gives 20 drifts in 97 reviewed canon checks.
The source and end-profile tests, classic chess replays, default deals, research controls, evaluator trace and engine cases fail before their changes.
Six capped Bot games give three scores of 0.5 with zero resolved outcomes.
A valid study must report this result as inconclusive.

The base accepts zero pairs, a time and depth limit together, and an unverified host label above the local limit.
It schedules two card arms and one evaluator arm. It accepts a Black row from a different source, keeps a conflicting retry and skips a torn line.
It also reports two adjacent-ply grades for a sample with no readings of the same position.
The registered run tests cover each refusal. They distinguish an orphan color from a missing block.

All three failed browser jobs in the earlier card change stop when the card check tries to clear Hop at the four-card minimum.
The check now selects its four named cards before it clears the other cards.
It checks the initial selection and the four-card minimum.

## Independent contract

The two staged schedules contain 119,172 evaluator games and 40,772 card games.
The independent scheduler agrees on every arm, block, color, start, source and experiment key.
The independent position reader accepts eight completed readings on four states at depth three.
Both schedules have staged status.

## Forms

- Web game screen (`src/interface/play`) — changed. Use the shared deal, rules help and search.
- Plugin board screen (`src/plugin`) — changed. The setup screen and its account-page hosts use the shared deal.
- Tool text (`src/plugin/server.ts`, `src/muse/tools.ts`) — no change. Both servers use the archived rules engine.
- iOS app — changed. A new build carries the rules and Guide. The listing screenshots do not change.
- ChatGPT listing (`docs/submission/package`) — no change.

## Beast witness

Game 225 has 7,485 legal paths before ply 13. The Beast generates 7,441 of them.
Play and replay keep every legal path. Search reaches each of the 1,781 distinct positions once at the root.
For the same piece, ability and landing, the captured squares determine the board, losses, marks and castling rights.
These fields give the same position key for each order. A Paladin checks the types of all captured pieces for self-removal.
An independent comparison covers 17,280 ordered capture graphs. A second comparison checks all 116,484 root move grades in nine positions.
It covers both colors, repetition, promotions, cards, King powers and a negative Paladin value.

Use the recorded rules, residual weights, repetition history and a cold depth-three search.
On this Mac the pilot engine takes 2,624.439839 seconds and visits 1,769,352 nodes.
The same benchmark takes 0.860425, 0.883271 and 0.871472 seconds with the new engine.
The median time is 0.871472 seconds. The pilot search takes 3,011.50 times as long. Each new run visits 368,145 nodes.
The study worker takes a median of 0.944755 seconds. The web worker takes 0.781675 seconds.
Both engines select `Sa6xb6xb7xa7xb8xc7xd7xd8xe8xf8xe7xf6xf7` at +274 centipawns.
The complete 151-ply game on the M1 takes 4,721.011771 seconds.
The replay ends in the same 50-move draw.

## Verification

Commits `b8a15d340` and `4a904f42a` contain the code and regression tests.
Two earlier timing checks exceed one second. Their medians are 1.078481 and 1.147380 seconds.
Search now generates other captures only when they can come first. The time check uses the median of all five fresh workers.

| Check | Result |
|---|---|
| `npm run typecheck` | Both TypeScript projects pass. |
| `npm run test:docs` | 21 files pass. 220 tests pass. One test skips. |
| `npm test`, disposable PostgreSQL 17 | 515 test files pass and one skips. 9,897 tests pass and 18 skip. The second runner passes 121 of 121. Zero failures. |
| `npm run test:changed`, default environment | The plan selects all 547 files. 9,527 tests and 121 second-runner tests pass. 388 tests skip. Zero failures. |
| Witness with `KINGDOWN_ENGINE_BENCH=1` | Both runs pass 12 of 12. The five-worker medians are 778.248 and 787.230 milliseconds. |
| Muse archive, plugin setup, match setup and runtime build tests | All 97 tests in four files pass. |
| `npm run build` | Vite builds 583 modules in 8.93 seconds. |
| `npm run check:browser` | All 12 checks pass across nine check names. The three earlier failing configurations pass. |
| Rules fuzzer, seed 20261201 | 10,000 unique transitions, 164 of 164 fixtures and 287,280 of 287,280 configuration checks. Stock and research both give zero violations. |
| Canon drift and export | 101 of 101 checks pass. The export is current. |
| Independent campaign contract | Four experiment keys, 159,944 game keys, six arms and eight readings on four states agree. All readings complete without fallback. |
| Teaching campaign and Muse | All 20 puzzles pass at depth six. All six tool calls pass through a complete game. |

The browser runs cover `daylight-tabs`, `next-rule-text`, `plugin-ui`, `plugin-ui-http`, `muse-docs`, `setup-king-cards`, `plugin-oauth`, `plugin-privacy` and `plugin-skylift`.
The three earlier failing jobs use the Chromium HTTP group and the opening group on Chromium and WebKit.
Set `KINGDOWN_PLUGIN_UI_PART=opening` and set `PLAYABLE_BROWSER` to each browser for the opening check.
Use `KINGDOWN_ENGINE_BENCH=1 KINGDOWN_TEST_FILE=src/ai/search-beast.test.ts npm test` to run the recorded search and the worker time check.
The local file `.local-online/kernel-checks/verification.zip` holds the command output, measurements and quick smoke records.

## Open check

The department quick gate returns exit 2 at seed 2026. It reports `results differ from frozen reference: lab2,feel`.
Its stamp check requires the old 12-character keys. Its Bot reader calls the tool without a hold-out seed, accepts only exit 0, and expects the old flat `summary.json` and row shapes.
Its result check requires the old lab and Bot hashes.
The new source and weight keys include the full SHA-256 digest. A Bot pairing with zero resolved games or a missing hold-out seed now returns exit 3.
All eight quick lab games pass record validation and replay in four modes. They have one draw, zero ply caps and a mean of 92 plies.
The six Bot games end in one repetition, one checkmate and four ply caps.
The puzzle outcome hash matches the frozen reference.
The department must update the two readers, pass a hold-out seed or accept exit 3, and register the new keys and outcomes before this gate can pass.
The staged schedules provide no campaign certificate.

## Independent review

- **Kind:** Independent review by a reviewer that did not build the change (`docs/CHANGES.md`, Class B/C).
- **Initial reviewed head:** `23fa336a420a24ea4d62c94462d48c9df999ba99` against `0467d5b57`.
- **Initial verdict:** 1 Blocker (`B1`: old local saves and sim records with a duplicate quiet Strike stopped replaying after the rule change), 1 High (`H1`: `playGame` called bare `setEvalParams()`, resetting a caller's active evaluator back to `linear`), plus non-blocking Medium/Low follow-ups (`M1`–`M5`, `L1`–`L14`). Zero soundness issues in Beast deduplication, quiescence capture bound, legality shortcut, stop handling, or per-side card pricing.
- **Repair commit:** `7bb0dcadf9919bffc7f01b876f809a5f28484a62` — adds `legacyStrikeMove` / `legacyStrikeForLan` replay fallback in `Game.playLan` and `recordMove` (live `legalMoves` unchanged), preserves the caller's active evaluator and net in `playGame` with `try/finally` restoration for per-side `evalParams`, and publishes the matching archived runtime pair `engines/1dce4e85da7352ea5d6c0c3756b8dbec5333a5a3b69f8bdb0495246ecd713dc7.{mjs,save.json}`.
- **Re-check head & verdict:** `7bb0dcadf9919bffc7f01b876f809a5f28484a62` — **APPROVED (0 Blockers, 0 High)**. All 31 `B1` probes and 12 `H1` probes passed; full `npm test` passed (`9,530` + `121` = `9,651` passed, `0` failed), `npm run typecheck`, `npm run test:docs`, and `npm run build` passed.
- **Open non-blocking follow-ups:**
  - `M1`: Web Bot starts each move with cleared transposition/history tables under `tableContext`; measure or keep as-is.
  - `M2`: Returning plugin accounts whose `last_setup` saved all 21 cards retain their saved pool until changed.
  - `M3`: Custom-pool March filter checks dealt March king on Web vs. any king powers on Match/Plugin.
  - `M4`: Card holds are priced by card owner (`side-owned-search-holds`).
  - `M5`: Standardize lab2 CLI refusal exit codes (`2` vs. `1`).
  - Staged un-handed-over legacy duplicate Strikes (`src/interface/play/saved.ts:99`, `src/interface/play/main.ts:580`) and old-app online check (`docs/FORMS.md`) before production publish.
