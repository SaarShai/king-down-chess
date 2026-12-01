# Teaching campaign (Learn)

Status: ready-for-agent

## Goal

A new player learns each new piece, each King's power and each fair-band card by doing. The Learn campaign gives 20 short mate puzzles in 3 acts. Each puzzle has one goal line, one hint and one cheer line. The game keeps the progress of the player.

## Scope

- The 20 teaching puzzles (`src/puzzles/teaching-pack.ts`, ids `tc-a1` to `tc-c8`) in play order.
- Act 1, "The new pieces": puzzles 1 to 6. Act 2, "The six Kings": puzzles 7 to 12. Act 3, "The cards": puzzles 13 to 20.
- The engine proves each puzzle. The Bot plays Black and the player plays White.
- Not in scope: new puzzles, a change to the rules, a change to the Daily Puzzles.

## Parts

### 1. Puzzle engine and data (`src/puzzles/`)

- `teaching-pack.test.ts` proves each of the 20 puzzles with an exhaustive search and no Bot score:
  - White moves, each side has one king, no pawn is on rank 1 or 8, and the board has 12 pieces at most.
  - The written line is legal and ends in checkmate.
  - Each solver action of the line is the only action that still forces mate in the turns left.
  - In a puzzle of two turns, each legal Bot reply (the written one and each other one) has exactly one answer line. The test lists these lines.
  - The trap (the natural wrong try) is legal, is not the solution and does not force mate.
  - The featured piece, King's power or card is necessary: without it, no mate in the same turns.
- A second block checks that the Bot agrees, at depth 6 with the game's evaluator. This is not a proof. Depth 8 needs about 2 minutes for the 20 puzzles, too slow for the unit tests.
- `campaign.ts` holds the acts, the order, the goal line, the cheer line and the trap of each puzzle. `hintFor(puzzle, game, draft)` gives the squares of the next solver action, and the card or the King's power that it uses. The code reads the hint from the engine move of the written line; no hint is written by hand. On the board, the first action of a held turn (a Haste first move, a free mark) stays in the `DraftTurn` until the turn ends; give the draft as the third argument, or the hint shows that first action again.
- `campaign-store.ts` keeps the progress in `kingdown.learn.v1`: the solved ids, the puzzle in play, the misses and hints of each puzzle, and the time of completion. The transitions are pure. A corrupt, foreign or future value loads as a new state. The store never reads or writes another key.
- `src/ai/search.ts` exports `MATE_BOUND`. Before, an import of it gave `undefined` with no error.

### Check against the design file

The pack is equal to the F1 design file (`teaching-campaign-20.json`) in each field: FEN, rules, solution, turns, prompt, and cheer (the pack's `explanation`). The ids differ only by the `tc-` prefix. The design file has a goal of `mate` for each puzzle; the pack has `mate-in-1`, `card-mate` or `mate-in-2`. The test proves the replies and the necessity tests of the design file on this branch.

The F1 proof ran before the rules fixes of PR 494 (C1, C2, C3, C5). The tests on this branch prove all 20 puzzles on the fixed engine:

- C1, an Ogre never pushes a pawn to rank 1 or 8: puzzle 3 pushes a Guard.
- C2, a Maester swap never puts a pawn on rank 1 or 8: puzzle 6 swaps with a Bishop.
- C3, a Paladin leaves the board after a card capture: no puzzle gives a card capture to a Paladin (puzzles 4, 13 and 16).
- C5, a free action does not count for the 50-move rule: puzzles 10, 19 and 20 use a free mark and stay far from that limit.

### 2. Other parts

The Learn screens and the menu entry use the exports of `campaign.ts` and `campaign-store.ts`. Their workers add their parts here.

- The menu entry (owner decision, 2026-12-01, PR 497): the game menu of a normal local game (not online, not a Learn, Daily Puzzles or Gauntlet board) has the row "Learn the pieces". It opens the map at `?learn=1`. Other game menus and Home have no Learn entry. `ui.md` holds the details.

## Checks

- `npm run typecheck` passes.
- `KINGDOWN_TEST_FILE='{src/puzzles/{teaching-pack,campaign,campaign-store,daily,tactics-pack}.test.ts,src/ai/feel.test.ts,src/parked.test.ts,tools/engines.test.ts}' npm test` passes 8 files: 567 tests pass and 12 skip, in about 12 s.
- `KINGDOWN_TEST_FILE` takes one glob. A list with spaces finds no file; use braces.

## PR 497 rebase and audit

Base: `8434798b4` (PR 500). Rebased feature start: `25749ea46`. The audit read draft head `910ea7c23` before the rebase. This pass checks the feature on the landed engine.

- The search still exports `MATE_BOUND`. The mate proof tries quiet and checking first actions in c6 to c8. Each puzzle still has one winning first action. The reply, trap, and necessity checks pass with the full proof. The puzzle data stays the same.
- Browser Back closes the puzzle screens. Forward opens the Learn map, the linked Learn board, or the Daily Puzzles folio at its saved step. Both Daily link values work. Both journeys check the local save and Leave during board load.
- The shared papercraft input check queues a click during a slow pointer-up. Two taps each change the Archer selection one time.
- Daily sets 22 and 23 show “Now mate in 1.” after the Bot reply. The unit tests play both written lines to mate. The browser journey plays the Strike line in set 23.

### Forms

See the [forms list](../../FORMS.md).

- Web game screen (`src/interface/play`): changed. Learn and Daily Puzzles run on the local game screen.
- Plugin board screen (`src/plugin`): no change. The website account pages use this screen.
- Tool text (`src/plugin/server.ts`, `src/muse/tools.ts`): no change.
- iOS app: the next iOS build carries the Learn and Daily Puzzles polish because the app bundles the web build.
- ChatGPT listing (`docs/submission/package`): no change.

### Review

This is a Class C change (storage and browser history).

1. **Initial independent review** of `efa1405559564c6f04015d197ccace443531c01d` (read-only reviewer that did not build the branch): found three blockers in save and browser history (`B1` local save guard on Learn menu entry, `B2` direct `?learn=2..20` history replacement, `B3` Leave entry replacement), plus `M5` (Learn menu Pieces and Vibration preference writes), `M6` (quiet mate-in-two proof fixture), `L7` (Daily Forward note), and PR metadata sync.
2. **Repair batch** `b13392b4259165a2f2bc1ff955ecb427af32cd8b`: fixed `B1`, `B2`, `B3`, unusable `#game` entry replacement, `M6`, and `L7`.
3. **Independent repair re-check** of `efa140555956..b13392b42591` (read-only): verified `B1`, `B2`, `M6`, `L7`, and unusable `#game` replacement pass. Found one new blocker (`B4`): the single route-replacement line added in `endGauntletAtHome` for `B3` can leave the puzzle board active at Home if Leave is pressed while a menu Back transition is still pending. The reviewer's two-revision timing probe confirmed that the prior `endGauntletAtHome` draws Home and closes the board cleanly in both Learn and Daily.
4. **Rule 2 exit (`docs/CHANGES.md`)**: backed out only the faulty single line in `endGauntletAtHome` (eliminating `B4`), keeping `B1`, `B2`, unusable `#game` replacement, `M6`, and `L7`.
5. **Known open follow-ups** (non-blocking for this PR, tracked for a dedicated Class C follow-up):
   - **`B3` / `Menu → Home` history entry**: pressing Leave (or `Menu → Home`) still leaves the prior `#game` entry in history; pressing Back afterward opens a saved local match when one exists (with no local match, the kept unusable-entry repair replaces `#game` with `#play`). Fixing Leave and `Menu → Home` cleanly requires settling pending menu transitions (`shell.settled`) before dropping link params and replacing the entry.
   - **`M5`**: Learn's game menu still lets Pieces and Vibration write device preferences.
   - **Pre-release gates**: PR CI, two-account staging pass (Class C), physical phone touch/audio/share check, and owner visual sign-off remain open.

### Rebase verification

The browser checks and eight review PNGs use game code commit `5e1ac761853ba5172e8da0ef17451e33acaec522`. Visual status is **READY FOR OWNER REVIEW**. The Archer capture shows the existing startup cursor on e2.

| Check | Result |
| --- | --- |
| `npm run typecheck` and `npm run build` | Pass |
| Focused `npm test` | 10 files, 441 tests pass. `src/puzzles/daily.test.ts` checks the Daily Sets table and replays the 69 entries in the table plus the spare. |
| `npm run test:changed` | Selects the full suite. Vitest reports 502 files and 9,691 tests pass, with 19 files and 388 tests skipped. The Node runner reports 121 tests pass. |
| `npm run test:docs` | 21 files, 220 tests pass and 1 skips. |
| Chromium | Learn 73 checks, Daily Puzzles 39 checks, menu notice 4 viewports. |
| WebKit | Learn 71 checks, Daily Puzzles 35 checks. The Chronicle downloads a 1200 × 630 share PNG. |

Both engines solve all 20 Learn puzzles through board input. The browser checks use muted sound. Physical phone input and native sharing still need device checks.

## Comments
