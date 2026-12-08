# Integrate six branches into the week 2 release candidate

Status: ready-for-review

Branch `feat/week2-release-candidate`, made from main `ed8276347`. The branch is local. It has no
push, no pull request and no deploy.

## What is merged

Each branch is merged with a merge commit (`--no-ff`). The order puts the clean merges first.

| Order | Branch | Tip that is merged | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `lab/bot-brain-week2-search` | `d4b6b16c6` | `61eddc87b` | none |
| 2 | `lab/ultra-rule-registry` | `e8f35c001` | `f64f2170b` | none |
| 3 | `lab/ultra-fast-oracle` | `8bb08f02d` | `a5993d878` | none |
| 4 | `feat/ui-owner-polish` | `b52453fa3` | `5ca920053` | none |
| 5 | `lab/ultra-nnue-v2` | `20561f4a3`, then `978cc7a01` | `63b5b60c6`, `5362b83c4` | `src/ai/eval.ts` (4), `src/ai/search.ts` (1) |
| 6 | `feat/bot-feel-and-personality` | `8b7381b3c` | `850c75a71` | `src/ai/search.ts` (14), 4 files of the interface (1 each) |

Two branches moved while this work ran. `lab/ultra-rule-registry` went from `7b66fbebc` to
`e8f35c001` (the Ogre table match tool and its ticket). `lab/ultra-nnue-v2` went from `20561f4a3`
to `978cc7a01` (its ticket only). Both newer tips are merged. Later commits on the six branches are
not in this branch.

## Conflict resolutions

`src/ai/eval.ts` (rule registry against net v2):

- Imports: the five imports of the registry and the net v2 import stay.
- `evalBoard`: the sync of the Day-0 tables comes first, then the net v2 path.
- `captureEvalState`: `AUTO_LETTERS` stays above it; the net is the active one.
- `leafV2` reads `netLinear`, not `evaluateBoard`. The leaf of a search does not sync or scan, and
  the linear part of a net leaf keeps a zero Ogre table, as for net v1.
- New export `netLinearBoard`. `tools/nnue-v2-export.ts` writes it as the linear part of a
  training record, so new records agree with the leaf.

`src/ai/search.ts`:

- Net v2 merge: the import lists of both sides; `syncAutoTables()` at the start of `probeLine`.
- Bot feel merge, 14 hunks. The week 2 search keeps its quiescence lists (`captures` and the quiet
  promotions; `all` when the node is not clean). The engine already gives a Reaver its
  capture-and-step in the capture list, so `captureMode` of the bot feel branch has no caller and
  is deleted. No move is listed twice.
- The bot feel branch keeps `kingUnderAttack`, `hasLobber`, `typesAt`, `EMPTY_KEY`, the cold
  `prepareTables`, the shortlist and the King styles.
- `apply` runs the net v2 context update and then sets `typesAt`, both before `fsp++`.
- The adoption of a stopped partial pass (week 2 search) also runs under a candidate request.
- `gateKeyed` is set where `powerPlyMax` is set before a table search: `searchCore`, the verifier
  in `finishCandidates` and `probeRootScore`. `probeRootScore` also syncs the Day-0 tables.
- `HOLD_DEFAULT` kept the calibrated values of the week 2 search at the merge. Commit `34c903c20`
  of another lane later set Freeze, Ice Wall and Leap back to the values of main (40, 30, 20).
  Sky Lift, Control and Firewall keep the values of the week 2 search (100, 100, 90). Main has 60
  for each of the three.

Interface (owner polish against bot feel):

- `src/screen/moments.ts` and its test: the wording of the owner polish, "against Bot Brain (club)".
- `src/interface/people/host/games.ts`: `personWords` of the bot feel branch. It holds the cases of
  both branches.
- `src/interface/people/host/online.test.ts`: the sentence of the owner polish, and one new
  expectation for "The Bot Brain's".

## Numbers that moved in tests

`src/ai/search.test.ts`, four values at the merge and one value at the tip. In each case the
chosen move and the reason are the same.

- Reaver capture horizon: score 478 to 479. The Day-0 table of the Reaver adds 1. With a zero
  table the score is 478 again.
- Card fail-low test, at the merge only: 8071 nodes to 8049; the Freeze row -40 to -60; the
  Freeze row moved from second to third. The calibrated Freeze hold (40 to 60) was the cause. The
  first merge commit message names pruning as a cause; that is wrong.
- Commit `34c903c20` set the Freeze hold back to 40, and the three values of main returned. So at
  the tip only the Reaver score differs from main.
- The same commit changed two fixtures of `src/ai/search-quickwins.test.ts`, a file of the week 2
  search. In the cards fixture the chosen move changes from `d4-d5` (score 50) to `!F:c5` (35).
  In the combined fixture the score changes from 109 to 89 and the move stays.

## Changes that are not in any of the six branches

- `finishCandidates` sets `hardDeadline = deadline` and `work = 0` before the mate guard. Before
  this, the work clock could empty the reply list of the opponent between the two deadlines, and
  the guard read the empty list as safe. A timed test in `src/ai/bot-tactics.test.ts` fails without
  the change.
- Two tests in `src/ai/apply-parity.test.ts` for net v2 with the rule registry, on boards where
  the Ogre terms do not cancel.
- The net switch of the browser: `src/ai/browser-net.ts` and `src/ai/nnue/weights-v2.ts` (see
  "Net v2 in the browser").
- A repair of the check message that commit `6837bbc6f` of another lane added to `src/read.ts`
  (see "Commits of other lanes").
- The What If line of the result card: `src/interface/play/what-if.ts`, the calls in
  `src/interface/play/main.ts`, two options of `Engine` in `src/game.ts` (`inline: false` and
  `dispose()`), three repairs in `src/ai/what-if-coach.ts`, and the browser check `what-if` (see
  "The What If coach in the live game").

## The engine archive pair `engines/2ced0777…`

The request called the pair of commit `203dda929` scratch files. It is not. The rule registry
changes the compiled match worker, and `2ced07772b1973e83598b69d94ed69caff9d8c8e6f9613118febb73d79260504`
is the fingerprint of that worker. The fingerprint has this value after each later merge.
`buildRuntime` (`tools/plugin-runtime-build.mjs`) stops when the pair of the current fingerprint is
absent. So the pair stays. The pair `engines/8ff1ac9d…` belongs to the week 2 search alone; no
build of this branch gives that fingerprint. It stays too, because no instruction names it.

## Net v2 as the browser net: the rule before the run

The request says that the weights `v2-noaux-newonly` passed a 600-game gate. That run did not
play net v2. Its script (`runs/tools/nnue-v2/gate_v2_vs_v1.ts`, outside this repository) calls
`loadNet2` and then `setEvaluator`. Only `setEvalParams` selects net v2 (`NET_VERSION` in
`src/ai/eval.ts`). So both arms played net v1, and the recorded 51.75% is net v1 against net v1.
At that time the ticket of net v2 said the same from its side: no v2 net had played a game.

A corrected run decides the default. This rule is written before the run starts.

- Script: a copy of the gate script with one change. The v2 arm selects the net with
  `setEvalParams`, and each arm reports its net before each game. The run stops if a report is wrong.
- Size: 600 games, 75 pairs for each of the four modes, 100 ms for each move, the seeds of the
  recorded run. The two arms run the code of this branch.
- A control before the run: on one position with cards in hand, at a fixed depth, the two arms
  must give different leaf values.
- Decision: net v2 is the browser default, as the owner asked, unless the 95% interval of the
  score of net v2 lies wholly below 50%, for all games or for one mode. In that case net v1 stays
  the default, and net v2 stays in the tree behind one switch.
- Wording of the result: "not shown weaker" or "shown weaker". The run cannot show that net v2 is
  stronger unless an interval lies wholly above 50%.
- The run exceeds the limit of 20 games for this computer. The reason: the default net of the
  browser depends on it, the recorded run of the same size ran here, and it takes about 20 minutes.

## Result of the first run (withdrawn)

The first run played at `c104d953e`: 600 games, 100 ms for each move, 4 lanes in one referee
process. It gave net v2 53.00% (95% interval 49.64% to 56.36%). **These numbers are withdrawn.**

- Cause: `setRules` writes the one rules object of a process (`src/rules/rules.ts`). The four lanes
  took turns in one process, so the referee could play a game with the rules of the game of
  another lane. The strength run against main found the fault.
- Withdrawn with the score: each row of the table of that run, the Elo value and the statement
  that the depths are equal. The raw file `../evidence/net-v2-gate-600g.json` stays, with a note.
- Not withdrawn: the control before the run. It ran one search at a time in one process. At depth
  4 from the start position, with four cards in hand, net v1 plays `g2-g3` (452,320 nodes) and net
  v2 plays `b2-b3` (393,244 nodes). Without cards, net v1 plays `Ng1-f3` and net v2 plays
  `Nb1-c3`. The two arms are different evaluators (`../evidence/net-v2-control.json`).

## Corrected runs

Three runs of 600 games each, on a clean archive copy of `fe14bdb64`.

- One referee process for each of 4 shards, and one lane for each referee. So one process holds
  one game and one rule set at a time.
- The rule of the first run stays: 75 pairs for each mode, each pair with the colours swapped,
  100 ms for each move, a best-move search.
- Each arm is a child process. Before each game it reports its net version and the first 12 hex
  digits of the sha256 of its blob. All 600 reports of each run were correct.
- The 95% interval comes from the variance of the pair scores.
- The computer was not idle (load 11 to 23). The two arms take turns, so the load reaches both.
- The runs exceed the limit of 20 games for this computer, for the reason of the first run.

`v2-noaux-newonly` against net v1 (the weights that the request names):

| Games | n | Score of net v2 | 95% interval | Pairs won / lost | Average depth, v2 / v1 |
|---|---|---|---|---|---|
| All | 600 | 58.08% | 55.02% to 61.15% | 107 / 54 | 5.19 / 5.17 |
| Cards | 150 | 60.33% | 54.82% to 65.84% | 26 / 9 | 5.19 / 5.20 |
| Combined | 150 | 60.67% | 54.08% to 67.26% | 30 / 12 | 4.88 / 4.87 |
| Powers | 150 | 57.00% | 51.53% to 62.47% | 23 / 13 | 5.27 / 5.25 |
| Pieces | 150 | 54.33% | 47.47% to 61.19% | 28 / 20 | 5.33 / 5.29 |
| All without cards | 450 | 57.33% | 53.68% to 60.99% | 81 / 45 | 5.18 / 5.16 |

`v21-700k-full` against net v1 (the weights of the tip, see "Net v2 in the browser"):

| Games | n | Score of net v2 | 95% interval | Pairs won / lost | Average depth, v2 / v1 |
|---|---|---|---|---|---|
| All | 600 | 55.33% | 52.20% to 58.46% | 91 / 58 | 5.26 / 5.24 |
| Cards | 150 | 51.33% | 44.90% to 57.77% | 19 / 17 | 5.22 / 5.21 |
| Combined | 150 | 55.67% | 49.53% to 61.81% | 22 / 12 | 4.67 / 4.69 |
| Powers | 150 | 60.67% | 54.77% to 66.56% | 28 / 9 | 5.46 / 5.41 |
| Pieces | 150 | 53.67% | 47.18% to 60.16% | 22 / 20 | 5.53 / 5.52 |
| All without cards | 450 | 56.67% | 53.09% to 60.24% | 72 / 41 | 5.27 / 5.25 |

`v21-700k-full` against `v2-noaux-newonly` (blob tags `a06080553a23` and `4f6e85ff5cc4`):

| Games | n | Score of `v21-700k-full` | 95% interval | Pairs won / lost | Average depth |
|---|---|---|---|---|---|
| All | 600 | 50.00% | 46.74% to 53.26% | 79 / 80 | 5.28 / 5.30 |
| Cards | 150 | 56.00% | 48.86% to 63.14% | 30 / 17 | 5.19 / 5.21 |
| Combined | 150 | 48.67% | 42.30% to 55.04% | 18 / 22 | 4.79 / 4.79 |
| Powers | 150 | 46.33% | 40.05% to 52.62% | 12 / 21 | 5.39 / 5.43 |
| Pieces | 150 | 49.00% | 42.87% to 55.13% | 19 / 20 | 5.62 / 5.62 |
| All without cards | 450 | 48.00% | 44.40% to 51.60% | 49 / 63 | 5.31 / 5.32 |

What the runs show:

- Decision by the rule: no interval of a run against net v1 lies wholly below 50%. So net v2 is
  the browser default, for each of the two blobs.
- Each blob is stronger than net v1 over all games at 100 ms: about +57 Elo (interval +35 to +79)
  for `v2-noaux-newonly` and about +37 Elo (+15 to +59) for `v21-700k-full`.
- The two blobs: no difference is found. The interval of the run between them is about -23 to
  +23 Elo, so a difference of that size is not excluded. The runs cannot put the blobs in order.
- The depths are equal within 0.05 ply, so net v2 costs no depth at 100 ms.

What the runs do not show. A review of the script and the numbers found no fault of state,
transport or arithmetic (8,800 positions checked, no difference). It found these limits:

- **The cards rows do not use the rules of the product.** The cards mode deals a hand on
  `DEFAULT_RULES`. The product deals a hand on `{ ...POWERS_BALANCED, kings: [null, null] }`
  (`src/rules/game-config.ts:147`). `POWERS_BALANCED` gives 17 flags another value than
  `DEFAULT_RULES`. The review named five that change how cards play: `markFree`, `freezeUses`,
  `strikePawns`, `strikeCaptures` and `hasteCaptures`. The other 12 are `marchUses` and 11
  readings of King powers; their effect on a hand without a King power is not checked. The deal
  comes from the script of the net lane. So the rows "All without cards" are the scores on
  product rules.
- The runs measure the evaluator at a best-move search of 100 ms (depth about 5). The browser
  sends a candidate request, Fierce and Sovereign search longer, and Friendly and Focused search
  to depth 2 with a sampled choice. The runs do not measure those levels.
- By mode, with a correction for four tests: `v2-noaux-newonly` is ahead in cards, combined and
  powers, and `v21-700k-full` in powers only. For pieces no loss is found for either blob, but a
  loss of about 20 Elo is not excluded.
- The script ends a game when the score passes 650 for one side on 3 plies, or at 200 plies. A
  replay of a sample to the real end agreed in 27 of 28 adjudicated games (one real draw counted
  as a win of net v2) and found 1 wrong result in 36 games that reached 200 plies.
- The raw files hold the pair scores, not the seeds or the reason of each game end.

Files and faults:

- Raw results: `../evidence/net-gate-corrected/`, one file for each run, with the pair scores of
  each shard. The field names of the first script stay; each file says what its fields mean.
- The scripts are not in this repository. The script of the net lane
  (`runs/tools/nnue-v2/gate_v2_vs_v1.ts`) has three faults: it does not select net v2
  (`setEvalParams`), its lanes share the rules object, and its cards mode omits `POWERS_BALANCED`.
  A new run there repeats them until the lane repairs the script.

## Net v2 in the browser

- `src/ai/nnue/weights-v2.ts` at the tip holds the weights `v21-700k-full`: 141,518 bytes (the
  limit `NET2_SOURCE_MAX` is 142,000), file sha256 `aceb8c11…32c2`. The sha256 of its base64 text
  is `a0608055…a943`, and `src/ai/browser-net.test.ts` holds that value.
- Commit `6d7e61440` of another lane put these weights in. Up to `fe14bdb64` the file was a byte
  copy of `v2-noaux-newonly.weights.ts`, the weights that the request names (141,472 bytes, base64
  sha256 `4f6e85ff…b5b6`). The message of that commit gives 52.3% against net v1. That number
  comes from the script of the net lane, which has the faults above. The corrected runs are the
  measure of the two blobs.
- Which blob ships is an owner decision. The runs do not put the two in order. To return to the
  named weights, restore the two files of that commit from `fe14bdb64`.
- `src/ai/browser-net.ts` holds one switch, `BROWSER_NET = 2`. The value 1 returns the browser to
  net v1. Only this module imports the v2 weights.
  Note 2026-12-08: the switch is now `BROWSER_NET = 3`. The browser plays net v3
  (`src/ai/nnue/weights-v3.ts`, `docs/specs/nnue-v3/spec.md`), and net v1 stays the fallback. No source
  imports `weights-v2.ts`; `tools/nnue-v2-export.ts` reads it as text.
- `useBrowserNet()` selects net v2 with `setEvalParams`. A blob that is not a v2 blob, or a throw
  while it loads, gives net v1 and one console warning. It does not throw to the page.
- Three callers: the Bot worker (`src/ai/worker.ts`), the page-thread fallback of `Engine`
  (`src/game.ts`) and the page-thread search of the coach (`src/ai/what-if-coach.ts`).
- Since 2026-12-07 a fourth caller: the browser surface of the Bot study (`src/sim/study-decision.ts`).
- Not changed: the match server, the plugin runtime and the other Node tools play net v1. `SHIPPED`,
  `shippedEvalParams()` and a bare `setEvalParams()` give net v1.
- `tools/nnue-v2-export.test.ts`, `src/ai/nnue/net-v2.test.ts` and `src/ai/browser-net.test.ts`
  pass. The last one checks the v1 fallback from the shipped state and from an active net v2.
- The build holds the v2 blob two times: in the worker chunk and in the `browser-net` chunk. The
  service worker puts the two chunks in its cache list. No chunk of the page entry or of the home
  preload holds a net or the search.

## The What If coach in the live game

Where it runs: a solo game against Bot Brain on the new page (`next.html`) of the website. It does
not run online, in the Gauntlet, in a Daily Puzzle, in Learn, in a try scene, for a finished game
after a reload, in the iOS app or in the plugin.

How it runs (`src/interface/play/what-if.ts`, called from `src/interface/play/main.ts`):

- The coach module loads with a dynamic import after the board can draw. It has its own `Engine`
  and worker, with `inline: false`: a coach search never runs on the page thread in the background.
- The coach is held while Bot Brain thinks. Each place that cancels Bot Brain releases or stops it.
- Each committed turn of the player goes to the coach. A tap or a staged step makes it yield.
- The result card asks for the report one time, when it is first drawn. The reveal may grade for
  60 ms (`maxRevealMs`) on the page thread. The line stays the same when the card is drawn again.
- The line is `p.play-result-whatif`, after the cause. `fitResult` drops it first when the card is
  short, so the card without the line is the card of the owner polish.

The lines:

| Verdict | Line |
|---|---|
| The move allowed a forced checkmate (proven) | "What if? Round N: (the step). Bot Brain then had a forced checkmate. Better: (step)." |
| The player missed a forced checkmate (proven) | "What if? Round N: you had a forced checkmate. Better: (step)." |
| The move gave a stalemate in a winning game | "What if? Round N: (the step). That gave a stalemate in a winning game. Better: (step)." |
| One turning point, lost game | "What if? Round N turned the game: (the step). Better: (step)." ("probably turned" when not confirmed) |
| A stretch of rounds, lost game | "What if? Rounds N to M slowly turned the game." ("probably turned" when not confirmed) |
| No turning point, all turns graded | "What if? No single move turned the game." |
| A turning point that looked safe; Bot Brain's best reply was a card | "What if? Round N turned the game: (the step). It looked safe, but Bot Brain had a card for it. Better: (step)." |
| A turning point that looked safe; Bot Brain's best reply was its king power | "What if? Round N turned the game: (the step). It looked safe, but Bot Brain had its king power. Better: (step)." |
| A turning point that looked safe; Bot Brain's best reply was one of the new pieces | "What if? Round N turned the game: (the step). It looked safe, but one of the new pieces could answer. Better: (step)." |
| A turning point that looked safe; Bot Brain's best reply was a capture | "What if? Round N turned the game: (the step). It looked safe, but it allowed a capture. Better: (step)." |
| A turning point that looked safe; Bot Brain's best reply was a quiet move, deep | "What if? Round N turned the game: (the step). It looked safe, but the danger was a few moves deep. Better: (step)." |

- The steps use `sentence()` and the round numbers of the turns log. The line has no percentage,
  no move code and the name "Bot Brain".
- A won or drawn game shows no turning point and no stretch.
- When part of the turns is not graded, only a proven checkmate line or the stalemate line shows.
- "Better: …" is left out when the two steps together pass 84 characters.
- The trap clause shows only on a lost game, when the coach graded the move again at the deeper depth, the move looked
  safe at the shallow depth, and the hidden part of the drop is at least 0.15. A checkmate reply gives no clause.
  With a clause, "Better: …" is left out when the whole line passes 180 characters (about four lines of the result card).
  When the short look of the coach named the same reply, the reply was in plain view: the clause is then always
  "the danger was a few moves deep". Proven mate lines and the stalemate line have no clause.
- A mate line ("forced checkmate") shows only for a mate that the coach can prove: the mate changed the win chance,
  it lies inside the depth of the search, and in a game with kings or cards it is at most 3 plies long (the search
  offers a king power or a card only near its root). A longer mate gives the plain turning-point line.

Repairs in `src/ai/what-if-coach.ts`, each with a test that failed first:

- `Engine.cancel()` did not settle a pending think, so the lock of the coach stayed. The seam now
  has `hold(on)`, which is idempotent.
- A confirm search that ran out of time changed a turning point to a clean verdict. It now keeps
  the first grade, and a turn is not queued for a confirm a second time.
- `Engine.dispose()` removes the three page listeners of a coach `Engine` when its game ends.

Measured by the browser check `what-if` (real clock, `9be5a494c`):

| Case | Reveal, full speed | Reveal, a quarter of the speed | Turns graded |
|---|---|---|---|
| Allowed checkmate, 1440x900 | 0.3 ms | 1.0 ms | 1 of 1 |
| Clean win, 1440x900 | 0.4 ms | | 1 of 1 |
| Resign at once on a game of 22 turns (worst case) | 55.6 ms | 64.2 ms | 9 and 14 of 22 |

- The line comes in the same frame as the card. The page has at most two workers, and no worker
  error occurred.
- Load at the start of a game, from long tasks of the page in the first 3 s (median of 3 runs):
  the longest task is 72 ms with the coach and 71 ms without it at full speed, and 233 ms against
  204 ms at a quarter of the speed. One run without the coach also gave 233 ms, so the difference
  is inside the spread.
- Size: the new chunk `what-if-coach` is 17,359 bytes and loads only by dynamic import. The main
  chunk of the new page grows by 3,021 bytes and its style sheet by 275 bytes.

READY FOR OWNER REVIEW. On a phone (390x844) the result card has no free height, so `fitResult`
drops the line in each case: phones do not show it. The screenshots are in `dist-review/what-if/`
(not in git).

Owner decision, 2026-12-05: the What If line stays on desktop only for this release candidate.
The card for phones does not change. Up to `3c78912ba` a phone still loaded the coach and graded
the turns. Commit `34c903c20` of another lane stopped that: a page in the portrait layout starts
no coach (`coachable()` in `src/interface/play/main.ts`). The section "Later commits of other
lanes" gives the limits of that rule.

## Browser checks

- `what-if` (new, local only) and `layout-result` pass at `9be5a494c`.
- `next-save` and `next-menus` fail on this branch. Runs on copies of main `ed8276347`, of the
  owner polish tip `b52453fa3` and of this branch `49caf93a5` show where each failure starts. No
  case passes at the polish tip and fails here, so the merges and the coach add no failure.

| Cases | First commit that fails | Cause |
|---|---|---|
| `next-save`; `next-menus`: `panel`, the seven `panel_*` races, `first_tab`, `guide`, `guide_reload` | owner polish `b52453fa3` | The checks wait for `.home-summary`, `.home-guide-btn` and `.guide-page`. The owner polish removed them (new home, new Field Guide) and did not change the checks. |
| `next-menus`: `you` | main (`54ff36db6`) | Sound is on by default now; the check expects that one click turns it on. |
| `next-menus`: `result_reload` | main | The check counts a silent audio unlock on load as a sound moment. |
| `next-menus`: `join_loading` | main | The check does not allow the new guest status read (`/api/status?guest=1`). |
| `next-menus`: `home_art`, `friend_side`, `seat_tint`, `home_piece_close` | main | They wait for controls of the New Game panel that main moved. Not proved line by line. |
| `next-menus`: `rematch_art` | main, not stable | It passed 17 of 17 sizes in one run on main and failed 15 of 17 in the next. Cause not found. |

`tools/lib/release-browser.mjs` (`waitHome`) waits for the removed home classes too. The release
driver uses it, so a release from this branch needs these checks repaired first.

## Browser checks repair (`fix/rc-stale-browser-checks`)

Merged from `fix/rc-stale-browser-checks` (`720e17978`, `aedf4b023`, `ff6df5aac`, `d1240f6c9`). Its first two commits change check code only: `tools/verify-next-menus.mjs`, `tools/lib/release-browser.mjs`, `tools/release-browser.test.ts` and two labels of `tools/verify-release-site.mjs`. Its third commit changes one line of product code, `fitHome` in `src/interface/play/home.ts` (below). Each removed assertion has a `Removed-check:` line in the commit message.

Runs of the repaired checks:

- `next-save`: passes (10.8 s).
- `next-menus`, all cases at the 17 sizes: 736 s of the 900 s limit. 353 case runs pass, 119 skip
  by design and 4 fail. Two of the four were `rematch_art`, repaired after that run. The other two
  were `home_wide` and `seat_tint` (below).
- `rematch_art` after its repair: 34 of 34 runs pass (the 17 sizes, two times).
- `seat_tint` after its short-window exemption (below): passes at the 17 sizes.
- Final run at `ff6df5aac`, after the three repairs: `next-save` passes (10.0 s). `next-menus` passes in
  609 s of the 900 s limit: 357 case runs pass, 119 skip by design and none fails. `npm test`: exit
  0, 532 test files and 11,623 tests pass. The commit after it changes this file only.
- `release-site` with the repaired driver: passes in Chromium and WebKit.
- `release-history`: each driver step passes in both engines. The WebKit run fails "no page
  errors" with 14 errors of the form `Fetch API cannot load …/audio/foley/*.mp3 due to access
  control checks`. The foley fetches are in flight when the page leaves. This is one run. It is
  not repaired, and the first commit that fails is not proved.

`rematch_art` was a check fault with two causes. The product is correct.

- The launch service worker answers the king stills, and a route of the test browser does not see
  a request that a service worker answers. So the case saw no request in some runs. The case
  blocks the service worker now.
- A rematch keeps both kings and changes sides (`main.ts`), so it needs the other still of each
  king. When the random Bot king is the player's king (1 run in 6), the first game has both
  stills. The case now gives the Bot a king that is not the player's king.

`home_wide` at 1920x1080 failed "saved, signed in: the actions stay below the kings". It was a
product fault. Signed in, with a saved game and four invites, the action card started at 204 px.
The kings line is at 367 px, and Home did not split, so the card covered the Shadow King from the
chest down. `fitHome` tested the top of the utility bar only. Since `181ffb181` (on main) the bar
is below the card, so that test was never true.

Repair (decision of 2026-12-05, merged via `ff6df5aac`): `fitHome` tests the upper top and the lower
bottom of the card and the bar. A probe of 40 signed-in states (1920x1080, 2560x1440, 1440x900 and
1280x720; with and without a saved game; 0 to 4 invites) gives these numbers:

- Before: the card covered the kings in 9 states of the wide layout.
- After: those 9 states have the split layout, and the other 31 states are equal to before.

The split layout in these 9 states is a visual change of Home: READY FOR OWNER REVIEW.

`seat_tint` at 667x375 failed "both kings share one ground line". With Powers on, the label "Bot
Brain's king" takes two lines there, so the Bot king stands 15 px higher than the own king. The
short landscape layout has no shared rows on purpose (`menus.css`, `max-height: 500px`). Decision
of 2026-12-05: the case does not test the ground line in a window of 500 px height or less, as
`friend_side` does at 150% text. The product does not change.

Findings in the Field Guide. The repaired `guide` cases do not assert them, because the old Guide
rules have no rule in the Field Guide.

- `All cards` moves the focus to the title and starts the list at the top. The old Guide restored
  the row and its focus.
- A reload keeps the entry and not the scroll position.
- Entry text has lines of 76 to 84 characters. The old Guide had a limit of 75.
- The first open leaves the focus on the page body.
- The piece rail buttons are 43x46 px at 320x568.
- `closeHomeGuide()` in `main.ts` gives the focus to `.home-guide-btn`, which Home does not have.

Other checks with the same stale selectors are being repaired on `fix/rc-stale-daylight-checks`:

- `tools/lib/daylight-home-check.mjs` (`.home-summary`; the radio group `Bot level`; the "Start a
  new game?" guard needs a signed-in state). `web-game`, `web-online`, `daylight-tabs` and
  `signin-speed` use it.
- `tools/verify-daylight-tabs.mjs`, `tools/verify-king-labels.mjs`,
  `tools/verify-setup-king-cards.mjs` and `tools/verify-next-rule-text.mjs`.
- `src/interface/play/scenes.ts` (the Home and old Guide scenes of `play-scenes`).

## Playtest smoke-01 fixes

A blind browser playtest found that a click on the move dot in front of a selected tall piece
(King `e1`, Guard `g1`) hit the piece's card and cleared the selection. In check, the player could
not move and resigned.

- `PaperPicker.ts`: with a selection, the target pin and the ground mark come before the body of
  the selected piece (superseded by merged picker fix `0626fd3de` so only the drawn move dot takes
  the tap under the selected card).
- `read.ts`: in check, a click on a piece with no legal move names the check. A King with no safe
  square gets its own line.
- Not changed: a tall head over the square behind still selects the tall piece (picker tests
  "a tall head over the rear square" and "picks every standee"). To give that click to the pawn,
  the picker needs the movable pieces, which it does not have.

## Commits of other lanes

Two commits on this branch are not made by this work. A read-only review of both ran after they
landed: four reviewers, and a second reader checked each finding.

| Commit | Change | Files |
|---|---|---|
| `6d7e61440` | The net v2 blob changes to `v21-700k-full` | `src/ai/nnue/weights-v2.ts`, `src/ai/browser-net.test.ts` |
| `6837bbc6f` | The picker and check message of "Playtest smoke-01 fixes" | `src/render/papercraft/PaperPicker.ts`, `src/read.ts`, their tests, this ticket |

- Neither commit changes a file under `src/rules` or `src/balance`, or the code of the search
  or of the evaluation. The first commit changes the weights that the evaluation reads.
- The section "Checks" names the commit of each run. A pass of those checks does not approve the
  picker change: it changes what a click does on the board, so the owner decides on it.
- Review finding, repaired here: in check, the new message said "This knight cannot stop the
  check" for a piece that a Strike or Flight move can still move. Such a move can block the check,
  but a click does not offer it before the power is armed. Now the check line shows only when the
  piece has no legal move at all. The other case keeps the line of main, "This knight has no legal
  move." A test in `src/read.test.ts` failed first. A line that names the power is a copy decision
  for later.
- Review finding, resolved by merged `0626fd3de`: `PaperPicker.ts` now gives only the drawn move
  dot priority under the selected card (`02-move-dot-under-selected-card.md`).

## Later commits of other lanes

Six more commits of other lanes landed after `3c78912ba`.

| Commit | Change |
|---|---|
| `9dbeca1c4` | Merge of `0626fd3de`: under a selected tall piece, only the drawn move dot takes the tap |
| `e57b0d83a` | Merge of `aedf4b023`: repairs of stale browser checks |
| `b9026048d` | Merge of `cccefe8f8`: the state table of the Balance Lab 2.0 matchmaker |
| `34c903c20` | Freeze, Ice Wall and Leap holds back to main; no coach in the portrait layout; a new in-check line in the help of the new page |
| `1e7c13a72` | Merge of `d1240f6c9`: the wide Home split for `home_wide` at 1920x1080 |
| `0c22820f9` | The `hold-cal` pin of `src/balance/lab2/sequential.test.ts` after the hold change |

A read-only review of the first five ran after they landed. A second reader checked each finding: nine
findings stood and two did not. No merge dropped a hunk of this work, and `src/rules` has no
change in the range.

Two checks failed after `34c903c20`. Each repair changes check code only.

- `src/balance/lab2/sequential.test.ts` pinned the `hold-cal` schedule that the old holds gave.
  `34c903c20` changed the holds and not the pin, so `npm test` failed at `1e7c13a72` (1 test of
  11,641). Commit `0c22820f9` of that lane then updated the pin to the digest of the new
  schedule. The other four mode digests did not move, so the schedule code is the same.
- `tools/verify-what-if.mjs` waited for the coach chunk in its two 390x844 cases. No coach starts
  there now. At `0c22820f9` the check passed its two 1440x900 `allowed-mate` cases (reveal 0.4 ms
  and 2.3 ms, the line on the card) and then stopped at the first 390x844 case: the wait of 30 s
  for the coach chunk ran out. The other cases did not run. This work repaired the check: the
  390x844 cases now check that no coach chunk loads, that the card has no line and no reveal
  time, and that the page has one worker at most.

Open, for the owner and the lanes of those commits (found by reading, not run in a browser):

- The coach rule is the shape of the window, not the kind of device. `gameLayout` gives the
  portrait layout when the width is less than 1.25 times the height, at each size. So a tablet in
  portrait (1024x1366) and a tall desktop window (1200x1000) get no coach and no What If line. A
  phone in landscape (844x390) starts the coach. A game that starts in portrait gets no coach when
  the window later becomes wide.
- Picker: under the card of the selected piece, only a move dot takes the tap. The target of an
  armed power has a diamond mark, not a dot. So with Haste armed and the King on `e1` selected, a
  tap on the diamond of `e2` under the King's card clears the selection. At `6837bbc6f` that tap
  made the move (`PaperPicker.ts`, `PaperMarks.ts`).
- The new test of the coach rule in `what-if.test.ts` reads the source text only; it does not run
  the rule. `help.test.ts` does not hold the `legalMoves` guard of the new in-check line.

## Strength against main

A separate run measured the Bot of this branch against the Bot of main. Its files are outside this
repository, in `runs/week2-rc-vs-main/` (`REPORT.md`, the rule written before the run, the raw
games).

- At 100 ms for each move, `fe14bdb64` scores 75.33% against main `ed8276347` in 600 games (95%
  interval 72.41% to 78.25%, about +194 Elo). Without the cards row the score is 75.56% in 450
  games (72.24% to 78.88%). The cards mode of that run has the deal fault of the net runs.
- At the Fierce settings of the browser (800 ms, a candidate request), 200 games: 76.75% (72.17%
  to 81.33%). The branch searches about 1.6 plies deeper than main there.
- 100 games played to the real end agree with the adjudication in 90 of 92 games. No result is
  reversed.
- Those runs played the blob `v2-noaux-newonly`. A later run played `6837bbc6f`, with the blob
  `v21-700k-full`, against main: 74.92% in 600 games at 100 ms (72.02% to 77.81%, about +190 Elo),
  and 76.56% without the cards row (73.32% to 79.79%). Pair by pair against the first run, the
  new blob is not shown better or worse against main. The commits from there to `3c78912ba`
  change no module of the Bot.
- No run played the hold values of the tip. Each run above played Freeze 60, Ice Wall 45 and Leap
  30. Commit `34c903c20` set them to 40, 30 and 20, the values of main. So the strength of the tip
  against main is not measured. The file `tip/expected.json` of the run folder pins Freeze 60; a
  new run needs a new pin.
- The run does not say how much the search, the net, the holds and the tables each give. No rule
  default changes.

## The feel choice and the King styles at Fierce

- At Fierce the Bot plays the first choice of its search at each move. In the strength run the
  candidate path gave the reason `principalOnly` for 9,638 of 9,669 searches and `forcedMate` for
  the other 31. No search gave `softmax`, `slip` or `styleTie`.
- This is the behaviour of the bot feel branch, not a fault of the merges. On 60 equal positions
  the tip of the bot feel branch (`8b7381b3c`) and this branch each gave 59 `principalOnly` and 1
  `forcedMate` at Fierce.
- The probable cause: the bot feel branch removed the depth limit of Fierce (3 on main).
  `finishCandidates` returns the principal move when the clock stops the search, and it screens
  the other candidates when the depth is above 3. Which of the two exits acts is not measured.
- At Focused and Friendly the feel choice acts, and equally on the two trees. It changed the move
  in 21 and 22 of 60 positions at Focused, and in 30 and 30 of 60 at Friendly.
- So a King style changes the play of Friendly and Focused, and not of Fierce. Sovereign is not
  measured. The owner decides if this is the wanted behaviour.
- Note 2026-12-08 (`feat/m2-king-prior`): Fierce now has the King signature prior
  (`KING_PRIOR_CP` in `src/ai/bot-policy.ts`; Spirit 7, Shadow 8, Flame 4, Frost 12, Mud 7,
  Stratus 13). It acts only for an ordinary Bot with a King at Fierce with no depth cap. The
  search proves in its own root loop that a signature move loses less than the budget, and plays
  it (receipt reason `kingPrior`). The match worker and the study tool's match surface turn it off
  with the card takes (`matchSearchOptions`): a match plays `linear`, which the fit did not
  measure. With the prior off, 558 boss choices, 1,652 fixed-node self-play moves and 331
  match-path searches give the same bytes as `d334bedde`. Not measured yet: Mud 7 on the
  hands-only card-takes tree, and Fierce with a King and a hand at 800 ms.

## Daylight, Guide and scene checks repair (`fix/rc-stale-daylight-checks`)

Branch `fix/rc-stale-daylight-checks`, made from `fix/rc-stale-browser-checks` at `d1240f6c9`. It is local and not
pushed. It changes check code and the scene definitions of `src/interface/play/scenes.ts`. No product behaviour
changes. Each removed assertion has a `Removed-check:` line in the commit message.

Repaired: `tools/lib/daylight-home-check.mjs`, `tools/verify-daylight-tabs.mjs`, `tools/verify-king-labels.mjs`,
`tools/verify-setup-king-cards.mjs`, `tools/verify-next-rule-text.mjs` and the scenes `new-game`, `setup-powers`,
`setup-cards`, `setup-more`, `setup-piece-pool`, `setup-friend`, `home-games`, `home-results`, `guide-pieces`,
`guide-cards`, `guide-kings` and `guide-card-detail`.

Runs at `d1240f6c9` with the repairs:

- `daylight-tabs`: passes, 24 cases in WebKit and Chromium.
- `web-game`, `signin-speed`, `next-rule-text`, `setup-king-cards`, `king-labels`: pass.
- `npm test`: exit 0. 532 test files pass and 24 are skipped. 11,623 tests pass and 483 are skipped.
- `web-online`: fails after 15 s, before it opens a browser. `recoveryOutput` asserts "Recovery precaches every
  public asset before the first offline visit". The allowlist of `sw.js` has 433 files and the precache list has
  431: the Field Guide chunk and its styles (`assets/page-*.js`, `assets/page-*.css`) are not in it.
  `vite.config.ts` leaves them out on purpose since the owner polish `b52453fa3` ("Cache the Field Guide on the
  first visit"). This is a decision: precache the book, or let the check exempt it. No browser step of
  `web-online` ran in the runner on this branch. The repaired save guard case (`checkDaylightSave`) passes in
  Chromium and WebKit against a preview of the build, in a probe outside the runner.
- `play-scenes`: a run of all sizes does not end in the 420 s limit. Run it as CI does, with
  `KINGDOWN_CHECK_PART=1` and then `2`. No scene waits for its state now (part 1: 264 s, part 2: 250 s). 69 cases
  fail in part 1 and 47 in part 2, each on a layout state of the product (below). No known mark is added.

Layout states that `play-scenes` shows:

| Scenes | Sizes | What the run shows |
|---|---|---|
| `home-results`, `home-claim` | 320 to 390 px wide | Signed in, with game cards and a row below them (a finished game or an invite): the cards grow tall, and the text column of a card is one letter wide. `home-games` (cards, no row) keeps its text column. |
| `home-games`, `home-results`, `home-claim` | all | `div.home-strip` scrolls sideways by design, and the check counts it as horizontal overflow. Long names break inside a word in the cards. |
| `guide-cards`, `guide-card-detail` | all | The 11 card buttons of Live cards are shorter than their content: each card covers the cost badge and the preview line of the card before it. |
| `guide-pieces`, `guide-cards`, `guide-card-detail` | 1280x800 at 150% | `nav.fg-rail` has 2 to 6 px of horizontal overflow. At 320x568 with 150% text, "Archer" breaks in the entry title. |
| `solo-*`, `online-captured`, `menu` | 568x320, 900x600, 1280x800, phones | "Bot Brain" is cut in the opponent bar. At 568x320 the reader hides its title, its `i` control and "Your turn." below the fold. |
| `new-game`, `setup-friend` | 568x320 at 150% | "FRIEND" overlaps "Friendly" and "More"; "More" overlaps "Shadow King". The known mark `word "Shadow" breaks over two lines in strong` matches no fault now; the cause is not proved (the scene also lost its saved game). |
| `home-signed-out`, `home-saved` | 320x568 at 150% | "Gauntlet" overlaps "Sign in" in the top bar. |

Findings in the Field Guide that the repaired cases do not assert, because the Field Guide has no such line:

- The Freeze card page does not name the finish buttons ("End turn or Send").
- The Freeze power page has no line for a mark that moves with its piece.
- No Rules section ("How a turn works") is in the Field Guide. The old Guide page has no path in the interface.

Not repaired here: `tools/verify-next-panel.mjs` asks for a slider with the name `Bot level`.

## Open points

- Net v2 blob: `v21-700k-full` stays on this branch; stronger than net v1 (`55.33% ± 3.13%` in 600g,
  `56.67% ± 3.58%` in 450g without Cards; range clears zero: yes) and not separable from
  `v2-noaux-newonly` (`50.00% ± 3.26%` in 600g; range clears zero: no).
- No run measures the Friendly, Focused or Sovereign level.
- The feel choice and the King styles do not act at Fierce (active refit in `lab/six-kings-v3`).
- Phones do not show the What If line; portrait layout skips coach startup (`coachable()`).
  That rule also stops the coach on a tablet in portrait and in a tall desktop window ("Later
  commits of other lanes").
- No strength run played the hold values of the tip ("Strength against main").
- With an armed power, a tap on a power target under the selected piece's card clears the
  selection ("Later commits of other lanes").
- `home_wide` at 1920x1080 is repaired and merged (`ff6df5aac`, visual change READY FOR OWNER REVIEW);
  `fix/rc-stale-daylight-checks` is still in flight in its own worktree.
- The line "This knight has no legal move." is not exact when only an armed power can move the
  piece. Main shows the same line. A line that names the power is a copy decision.
- Closed 2026-12-07: the `browser` surface of `src/sim/study-decision.ts` played net v1 while the
  browser played net v2. It now loads the browser net with `useBrowserNet()`.
- The grader is `turn-minimax-v2` since the What If coach v2 port: it grades with the browser net, not
  net v1. The `match` surface stays linear.
- `setEvalParams` leaves the Day-0 override replaced when `setEvaluator` throws (rule registry
  branch; not changed).
- `tools/plugin-lobby.test.ts` fails when a `dist/` folder is in the worktree. Run `npm test`
  before `npm run build`, or remove `dist/` first.
- `tools/plugin-join-review.test.ts` timed out one time in a run of 32 files and passed alone.
- The engine fingerprint depends on the folder from which the build runs. The compiled worker
  holds region comments with the path of each source file from the current folder. A run from the
  checkout gives `2ced0777…`; a run from the folder two levels above gives `7f53013d…`. This is
  the cause of the one `7f53013d…` that an earlier version of this ticket named. Run the build
  from the checkout.

## Checks

- Main `ed8276347`: `npm test` exit 0, 11,288 tests pass, 483 skipped. Build passes.
- After the four clean merges (`5ca920053`): `npm test` exit 0, 11,491 pass, 483 skipped.
- After all six merges and the repair (`3adf28a75`): `npm test` exit 0, 530 files, 11,590 pass,
  483 skipped.
- Rules fuzzer (`gameplay/tools/rules-fuzzer.ts`, 10,000 steps, seed 20261201, run against this
  worktree) at `3adf28a75`: PASS, 0 violations. The transition digest equals that of main
  (`108f7006…`).
- `DEFAULT_RULES`, `POWERS_BALANCED`, `KINGS`, the deal pools and the default match options at
  `3adf28a75` are equal to main, value for value.
- Audits of each merge commit found no dropped change of a branch.

Checks at `5533f5ffa`, before the commits of other lanes.

- `npm test`: exit 0. 532 test files pass and 24 are skipped. 11,623 tests pass and 483 are
  skipped. No test fails and the two type checks pass. Main has 11,288 tests that pass, so the
  branch adds 335.
- `npm run build`: passes. The code of `dist` (js, css, mjs, html) is 4,580,209 bytes in 118
  files. On main it is 3,847,919 bytes in 104 files. The growth is 732,290 bytes (19.0%), and it
  is all of the growth of `dist`.
  - Field Guide page of the owner polish, a new chunk: +303,742 bytes, and +9,719 bytes of styles.
  - Bot worker: +182,881 bytes (230,694 to 413,575). It holds the net v2 blob, the rule registry
    and the larger search.
  - `browser-net`, a new chunk: +141,834 bytes. It is the second copy of the net v2 blob.
  - Main chunks of the two pages together: -26,375 bytes.
- The build prints one new notice. The owner polish imports `tools/field-guide/compile` in
  `vite.config.ts`, and Vite says that its future config loader needs file extensions there.
- Rules fuzzer, 10,000 steps, seed 20261201: PASS, 10,000 transitions, 0 violations. The
  transition digest equals that of main (`108f7006…`).
- `DEFAULT_RULES`, `POWERS_BALANCED`, `KINGS`, the deal pools and the default match options are
  equal to main, value for value.
- The engine fingerprint is `2ced0777…0504`, two runs.
- `git status --short` prints nothing.

Checks at `72db085f5`. The commit after it changes this file only.

- `npm test`: exit 0. 532 test files pass and 24 are skipped. 11,629 tests pass and 483 are
  skipped. No test fails and the two type checks pass. Main has 11,288 tests that pass, so the
  branch adds 341.
- That is the second full run at this commit. The first one failed in 2 tests of 11,629 (exit 1).
  In `src/ai/search-quickwins.test.ts` a search of 2,500 ms reached depth 1, and the test asks for
  depth 2. In `tools/plugin-menus.test.ts` the page in the frame had no `navigate` at the first
  step. The first run took 833 s at a load of 16 to 22; the second took 509 s at a load of about
  11. The two files also pass alone (29 tests). So the load of the computer is the probable
  cause; it is not proved.
- A full run at `b21591c21`, before the repair of the check message, passed too (11,628 tests).
- `npm run build`: passes. The code of `dist` (js, css, mjs, html) is 4,580,438 bytes in 118
  files. On main it is 3,847,919 bytes in 104 files. The growth is 732,519 bytes (19.0%). Against
  the checks at `5533f5ffa` the code grows by 229 bytes: the `read` chunk gains 231 bytes and the
  `PapercraftView` chunk loses 2.
- Rules fuzzer, 10,000 steps, seed 20261201: PASS, 10,000 transitions, 0 violations. The
  transition digest equals that of main (`108f7006…`).
- `DEFAULT_RULES`, `POWERS_BALANCED`, `KINGS`, the deal pools and the default match options are
  equal to main, value for value.
- The engine fingerprint is `2ced0777…0504`, two runs from the checkout.
- `git status --short` prints nothing after each check.

Checks at `1e7c13a72`, the tip after the commits of other lanes and before the repairs:

- `npm test`: exit 1. One test of 11,641 failed: the `hold-cal` pin of
  `src/balance/lab2/sequential.test.ts`. Commit `0c22820f9` of another lane repaired it.
- Browser check `what-if`, run at `0c22820f9`: failed at the first 390x844 case. Commit
  `c55792dd0` of this work repaired the check.
- The build, the fuzzer, the rule defaults, the fingerprint and `layout-result` gave the results
  of the final checks below.

Final checks at `c55792dd0`. The commit after it changes this file only.

- `npm test`: exit 0. 532 test files pass and 24 are skipped. 11,641 tests pass and 483 are
  skipped. The 121 node tests pass. No test fails and the two type checks pass. Main has 11,288
  tests that pass, so the branch adds 353.
- `npm run build`: passes. The code of `dist` (js, css, mjs, html) is 4,581,057 bytes in 118
  files. On main it is 3,847,919 bytes in 104 files. The growth is 733,138 bytes (19.1%). Against
  the checks at `72db085f5` the code grows by 619 bytes: the `main` chunk gains 339 bytes,
  `PapercraftView` 167 and `browser` 113. The commits of other lanes are the cause.
- Rules fuzzer, 10,000 steps, seed 20261201: PASS, 10,000 transitions, 0 violations. The
  transition digest equals that of main (`108f7006…`).
- `DEFAULT_RULES`, `POWERS_BALANCED`, `KINGS`, the deal pools and the default match options are
  equal to main, value for value.
- The engine fingerprint is `2ced0777…0504`, two runs from the checkout.
- Net v2 tests (`tools/nnue-v2-export.test.ts`, `src/ai/nnue/net-v2.test.ts`,
  `src/ai/browser-net.test.ts`, `src/ai/nnue/pool-net.test.ts`): 4 files, 38 tests pass.
- Browser check `what-if`: passes, 7 cases. The reveal at 1440x900 took 0.3 ms and 1.4 ms
  (allowed checkmate, full speed and a quarter of the speed), 0.3 ms (clean win), and 60.7 ms and
  65.2 ms (resign at once; 11 and 18 of 22 turns graded). The limit is 100 ms. The two 390x844
  cases load no coach chunk, show no line and have one worker.
- Browser check `layout-result`: passes.
- After each check the HEAD was `c55792dd0` and `git status --short` printed nothing.
- Not run at this commit: `next-save` and `next-menus`. The lane of the browser checks repair ran
  them at `ff6df5aac`.

## Comments

## Reconcile after `acc1b7ac8` (PRs #503-#507)

After `c55792dd0`, the candidate added PR #503 (`feat/ui-bug-sweep`), PR #506 (`fix/rc-ci-green` @ `4d1d2bd21`), PR #505 (`fix/ui-sweep-stale-press-point` @ `7637fd0d1`), PR #504 (`fix/home-film-names-phone` @ `95e8c6b4b`), and the offline Field Guide Back repair (`guide-host.ts` and `.home-settings-btn` focus return in `main.ts`).

- PRs #504, #505, and #506 each passed 19/19 Linux CI checks before merging into `feat/week2-release-candidate`.
- Independent review of `feat/week2-release-candidate` (`ed8276347..d9cd0b6d4`) identified the missing Back control in `guide-host.ts` when `./field-guide/page` is still loading or fails offline, plus stale `.home-guide-btn` focus in `closeHomeGuide()`; both are fixed and covered by `src/interface/play/guide-host.test.ts`.
- Staging check `release-history` caught `23` WebKit page errors when `preloadFoley()` (`src/render/sfx.ts`) started queued background fetches after WebKit began aborting active fetches on Back navigation; stopped preload waves on `beforeunload`/`pagehide` and fetch error (resuming on `pageshow`), verified with `src/render/sfx.test.ts` and a WebKit `release-history` slow-foley repro (`0` errors).
- Verified before PR #507 CI and `tools/release/release.sh` (staging deploy, staging checks, merge on green, production deploy, and live check).
