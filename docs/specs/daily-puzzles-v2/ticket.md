# Daily Puzzles v2: Season 1 and the new judge

Status: ready-for-human

The [owner's decision of 2026-12-23](../daily-puzzles/issues/01-three-puzzle-daily.md) updated the calendar and save rules after Season 1.
The implementation notes below describe the 2 December pack change.
Since [25 December 2026](../../gameplay/DECISIONS.md#kd-2026-12-25-no-lives) a wrong move costs no heart.

## Goal

The Daily Puzzles play Season 1: 250 certified puzzles in 83 sets of three, and one reserve. Each set climbs from a hook (Seal I) and a twist (Seal II) to a Crown (Seal III) of two or three turns. The player solves in the seat of the side to move, White or Black. The board tells why a planted trap fails. The owner approved this runtime change and the Season 1 integration on 2026-12-02.

## Scope

- The source is the certified pack `gameplay/puzzles/season-1/season-1-250-puzzles.json` (project folder, outside this repository). All 250 puzzles pass the V2 and V3 checks at depth 6 and depth 8.
- Learn keeps its 20 teaching puzzles. No Season 1 puzzle has the id or the board of a Learn puzzle.
- Not in scope: new puzzles, a change to the rules, a new storage key, a pinned set for a run in progress.

## Parts

### 1. The judge (`src/puzzles/play.ts`, `src/puzzles/types.ts`)

- The judge compares `positionKey`: the board, the marks, the spent cards and the reserves. A turn that skips a free mark (Freeze, Ice Wall, Firewall) or marks another square is wrong.
- New goals: `mate-in-3` and `only-save`. `turns` can be 3. New optional fields: `trap` (`lan`, `reply`, `why`), `endKey` and `tree`.
- A tree node has one child for each action (engine notation). A turn of two actions is two edges. A node keeps its key only where the judge reads it: a node where the Bot is to move, and an end node. The key is a number (the type of `positionKey`), not a string.
- With a tree, the judge walks each action of the game from the root, then compares the key. The tree is the authority: an action out of the tree is wrong. The Season 1 test proves that the tree holds each mate of the solver in one or two actions, at each of the 1,048 solver nodes.
- At a node of the Bot, the Bot plays its longest defence. On a tie it plays the written line, then the first action in the tree order. The verdict gives `remainingTurns`.
- `only-save` solves on a stalemate, a draw of material or the 50-move draw, at the end key. `material-win` and `chain-win` solve at the end key.
- A wrong turn that starts with the trap action, on the first turn, gives `trapWhy`. Learn gives the trap of its campaign step (`TRAPS` in `src/puzzles/campaign.ts`).
- A puzzle with no tree (the tactics pack, the teaching pack) uses its written line, now by key.
- `countdownPrompt` counts a mate goal down after each Bot reply: "Now mate in 2.", "Now mate in 1.". The rest of a Learn prompt stays. The other goals keep their prompt.
- Speed: the slowest first verdict of the 250 puzzles takes 25 ms in Node.

### 2. Season 1 data (`src/puzzles/season-1.ts`, `src/puzzles/season-1.json`, `tools/season-1-pack.mjs`)

- `tools/season-1-pack.mjs <pack.json>` writes the runtime file. It removes the tree FEN strings, the end FEN and the editorial fields. The difficulty is the seal (1, 2, 3); the reserve keeps its seal.
- `src/puzzles/daily-sets.ts` gives the 83 Season 1 sets. `setPuzzles` reads Season 1. After set 83 the table starts again.
- Only the Daily Puzzles chunk holds the data (see Checks).

### 3. The game page (`src/interface/play/main.ts`)

- `playPuzzle` seats the player on the solver's side, also after a Bot reply. A Black puzzle turns the board, and the Bot does not think for Black. The Gauntlet keeps White.

### 4. The controllers and the screens

- Daily (`src/interface/daily-puzzles/controller.ts`): a trap shows `ownerWords(trap.why)` in the board message. Any other wrong move shows the general line. A `?daily=1&set=<n>` link (1 to 83) opens set n in memory: it reads and writes no stored run. Leave drops `daily`, `puzzles`, `set` and `learn`.
- Learn (`src/interface/learn/controller.ts`): the campaign trap shows its reason in the board message.
- The Start folio says "Three puzzles: Warm-up, Tactic, Crown. A wrong move costs a heart, then you try again."

### 5. Canon and words

- Each tactics puzzle loads the balanced powers (`base: 'balanced'`). The 50 pack proofs pass under those rules. The card-mate control removes the kings and the hands from the same rules.
- `src/read.ts`: "Strike cannot capture this turn." and "Haste cannot capture this turn.".

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass. |
| `KINGDOWN_TEST_FILE=src/puzzles/season-1.test.ts npm test` | 1,482 pass, 22 skip (the tree-completeness case runs for mate goals only). |
| `KINGDOWN_TEST_FILE='src/{puzzles/*,interface/daily-puzzles/*,interface/learn/*,read}.test.ts' npm test` | 12 files: 2,018 pass, 22 skip. |
| `npm run test:changed` (against `origin/main`) | 242 files pass, 1 skips: 6,668 tests pass, 58 skip. |
| `npm run test:docs` | Pass. |
| `npm run build` | Pass. Season 1 ids are in the Daily controller chunk only: 226.9 kB (61.6 kB gzip). The Learn controller (14.5 kB) and `main` do not hold them. `src/puzzles/season-1.json` is 229,733 bytes (56,864 gzip). |
| `PLAYABLE_BROWSER=chromium npm run check:browser daily-puzzles learn` | Pass: daily-puzzles 51 checks (107 s), learn 76 checks (82 s). |
| `PLAYABLE_BROWSER=webkit npm run check:browser daily-puzzles learn` | Pass: daily-puzzles 47 checks (77 s), learn 74 checks (95 s). The text-size-adjust cells run in Chromium only. |

The daily-puzzles check plays set 1 by real clicks: a Black mate on a turned board, the only save by the 50-move draw, and a two-turn Crown with the Bot reply and "Now mate in 1.". It reads the trap reason at 390 px and the general line for another wrong move. It plays the set 7 Crown in three turns with Black and Death Touch. It opens a `?daily=1&set=2` preview and proves no write of `kingdown.dailyPuzzles.v1`. It also checks zero sound, zero `kingdown.save` writes, Back and Forward, 150% text and the 1200x630 share PNG.

## Pictures

`king-down/dev/labs/render-bakeoff/review/47-daily-puzzles-v2-season1/` holds 8 pictures and a README. READY FOR OWNER REVIEW.

## Forms

See the [forms list](../../FORMS.md).

- Web game screen (`src/interface/play`): changed. A puzzle seats the player on the side to move.
- Plugin board screen (`src/plugin`): no change.
- Tool text (`src/plugin/server.ts`, `src/muse/tools.ts`): no change.
- iOS app: the next iOS build carries Season 1 and the new judge because the app bundles the web build.
- ChatGPT listing (`docs/submission/package`): no change.

## Review

Class C. The storage format of `kingdown.dailyPuzzles.v1` does not change, but a saved run now reads Season 1 sets. Leave also removes the preview link keys (`set`, `puzzle`, `id`) with `history.replaceState`.

- **Independent review (`7af34606084d0c8873495062463ccb8ed2a945c3`, read-only reviewer that did not build the branch):** **APPROVED (0 Blockers, 0 High)**. Verified all 250 trees, 1,070 solver nodes (0 transpositions refused), 288 branch games, 12 only-save unique draws, byte-identical `season-1.json`, lazy bundle isolation, 0 banned names, and Chromium `daily-puzzles` (51), `learn` (76), and `gauntlet` journeys. Open non-blocking notes: M1 (owner decisions 1–2 below), L1–L8 (low-severity follow-ups).
- **Post-review owner testing addition:** Added `?daily=1&id=<slug>`, `?daily=1&set=<n>&puzzle=<1..3>`, and clickable Seal I/II/III picks on the `?set=` preview folio so the owner can jump directly to any of the 250 Season 1 puzzles (including the reserve) in memory without touching `kingdown.dailyPuzzles.v1`.

## Open decisions

1. A player in the middle of a set keeps the set number and the puzzle index, and the puzzles change to Season 1. Pick: accept for this release; a set pin needs a storage change.
2. A player who completed set N starts Season 1 at set N+1 and does not see Season 1 sets 1 to N. Pick: accept; the owner can preview any set with `?daily=1&set=<n>`.
