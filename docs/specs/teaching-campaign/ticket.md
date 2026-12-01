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

## Comments
