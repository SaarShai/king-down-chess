# Solo Gauntlet: balance check (smoke run)

Status: smoke run done on this Mac, 2026-11-29. The 200-game sweep on the M1 waits for a push of the branch (see "Deep sweep").

## What the tool does

`tools/gauntlet-balance.ts` plays a `club` player (White) against each tier's boss at the boss's skill (section 2 of [spec.md](spec.md)). Both sides use the adopted residual net (`setEvaluator('residual')`), `searchOwned` and `skillPlan`. The rules are `POWERS_BALANCED` with a king and a hand for each side. A game that reaches 200 plies is a draw (`plyCap`).

Assumption: the engine draft is not merged yet, so the player's army for each tier is a fixed table in the tool:

| Tier | Player back rank | Player cards |
|---|---|---|
| 1 | `RNBGKBNR` | 1 |
| 2 | `RNBGKBNR` | 2 |
| 3 | `RNBGKANR` (a bishop became an archer) | 3 |
| 4 | `RNBGKANR` | 4 |
| 5 | `RLBGKANR` (a knight became a paladin) | 4 |

The seed deals the cards from the 11-card fair band (no card twice, no Hop without a rook, bishop or queen) and picks the player's king from the five always-on kings. In a real run each spoil is a card or a piece, not both; this table gives the player a little more than one spoil for each win.

## Run

```
npx tsx tools/gauntlet-balance.ts --workers 2 --json <out>/balance-20.json
```

4 games for each tier, 20 games, 120 ms a move, seed 1, 2 workers, 152 s. Before this run, a smoke check played 2 more short games (20 ms a move, 80 plies) to test the tool; they are not in the table.

| Tier | Boss skill | Games | W | D | L | Win rate | Wilson 95% | Mean plies | Mean material (pawns) | Ply caps (lean +/-) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 Outpost | beginner | 4 | 4 | 0 | 0 | 100% | 51% to 100% | 72 | +21.4 | 0 (0/0) |
| 2 Vanguard | casual | 4 | 4 | 0 | 0 | 100% | 51% to 100% | 95 | +11.2 | 0 (0/0) |
| 3 Champion | casual | 4 | 3 | 0 | 1 | 75% | 30% to 95% | 91 | +12.7 | 0 (0/0) |
| 4 Warden | club | 4 | 1 | 1 | 2 | 25% | 5% to 70% | 140 | -9.3 | 1 (0/1) |
| 5 Sovereign | strong | 4 | 2 | 1 | 1 | 50% | 15% to 85% | 111 | -0.6 | 1 (0/0) |

Material is the player's material minus the boss's at the end of the game, kings not counted. "Lean" counts the ply-cap draws where one side leads by 3 pawns or more; they stay draws.

## What the numbers say

Four games give a Wilson interval about 50 points wide. No interval excludes another; no number here is a measurement of a tier. Read the table as signals for the deep sweep only.

1. **Tier 1 is not brutal.** 4 of 4 wins, +21 pawns at the end. This agrees with the target (a near-sure win).
2. **Tier 2 may be too soft.** 4 of 4 wins, the same as Tier 1. The player has 2 cards against the boss's 1, and the boss plays `casual`. If the sweep shows Tier 2 above 85%, a fix for G5: give the Tier 2 boss a second fair-band card, or deal the player's second card after Battle 2, not before it.
3. **Tier 4 is harder than Tier 5 in this run** (25% against 50%). Two causes are possible:
   - At 120 ms a move, `club` and `strong` get the same time (`skillPlan` caps `club` at 800 ms and gives `strong` the full time). At 800 ms or less, `skillPlan` gives `strong` and `club` the same plan: the same time, the same opening band and no blunders. Thus in this run the Tier 4 and Tier 5 bosses play at the same strength; only the armies, the cards and the player's progression are different. The inversion compares armies and cards at equal skill, which is what G5 can tune. The smoke run cannot show the skill gap between Tiers 4 and 5. The sweep must use `--think-ms 2500`, the product's time.
   - The Tier 4 armies are strong: Spirit Bastion has a maester and a paladin under Holy Light's shelter; Mud Juggernaut has an ogre, a maester and a paladin with March always on, and two cards. Both Tier 4 losses ended with the player about 20 pawns behind (-24.4 and -19.6).
   If the sweep still shows Tier 4 below Tier 5, a fix for G5: take one card from each Tier 4 boss (Spirit Bastion keeps Firewall, Mud Juggernaut keeps Burn), or play Tier 4 at `casual`.
4. **Tier 5 is not trivially crushed.** 2 wins, 1 draw, 1 loss, mean material near 0. It is a real fight, as the target asks. The real 2,500 ms boss can only be harder.
5. **Two games to audit.** A Tier 3 loss by checkmate at ply 29 with the player 9.8 pawns ahead (Frost Warden), and a Tier 5 win by checkmate at ply 9 (Shadow Sovereign, Darkness). Both can be correct (a fast mate against a weak opening move), but they are short. This run did not keep the moves; the tool now writes them (`lans` in the JSON), so the sweep keeps them for a replay.

## Deep sweep (M1, 200 games)

Run after the branch is pushed. It follows the M1 steps of `docs/LOCAL-AI-MACBOOK.md` ("Tournament shards"); `tools` joins the sparse checkout because the tool lives there.

```
ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && git fetch -q --depth 1 --filter=blob:none origin feat/gauntlet-balance && git sparse-checkout add tools && git checkout -q FETCH_HEAD && npm ci --no-audit --no-fund --loglevel=error && mkdir -p sim/out && nohup npx tsx tools/gauntlet-balance.ts --games-per-tier 40 --think-ms 2500 --workers 8 --seed 1 --json sim/out/gauntlet-balance-200.json > sim/out/gauntlet-balance-200.log 2>&1 &'
```

- 40 games for each tier, 200 games, the product's thinking time (Strong 2,500 ms, Club and Casual 800 ms, Beginner 700 ms). The estimate is about one hour on 8 workers; this is a guess from the smoke run's plies, not a measurement.
- With 40 games a tier, the Wilson interval is about 30 points wide at a 50% win rate and about 15 points wide at 95%.
- After the engine merge, add `--from-engine`: the tool then reads the encounter table from `src/gauntlet/index.ts` and says whether it matches the frozen table.
- Record the run in `docs/QUEUE.md` on main (a tracker file; this branch does not change it).

## Limits

- The player's progression is a fixed table, not the engine draft.
- The player is always White.
- `--seed` fixes the cards, the kings and the blunders, not the games: `searchOwned` refuses a random source, so the temperature band uses `Math.random`, and the search stops on the clock.
- A ply-cap draw at 200 plies is a draw; the "lean" column shows which side was ahead.
