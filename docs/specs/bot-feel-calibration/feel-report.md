# Bot feel: 20-game smoke report

Status: needs-triage (smoke only; an M1 sweep gives the numbers to decide on)

## Run

- Command: `npx tsx tools/bot-feel-lab.ts --games 20 --workers 2 --out <dir>` (under `tools/test-lock.sh --machine`).
- Rules: card mode, `POWERS_BALANCED`, kings with no power. Each pair deals both sides the same 6 cards from the 11 fair-band cards.
- Pairings: Casual–Beginner 8 games, Club–Casual 6, Strong–Club 6, colours swapped in each pair. Seed 4242, 120 plies at most, resign after six plies at 1,000 cp or more.
- No clock: fixed depth per level (Beginner, Casual, Club 2; Strong 3), `powerPlies` 1. A rerun gives the same games.
- Run `smoke-20-final`: 1,734 plies, 132 s on two workers. Ends: resign 12, ply cap 7, checkmate 1.
- The shortlist holds 8.3 moves on average, of 83.2 legal moves.
- ACPL is the loss against the level's own search at its own depth, capped at 1,000 cp a move.

## Results

| level | plies | ACPL new | ACPL old | 0–25 cp | 25–75 cp | 75–150 cp | 150–300 cp | 300+ cp | slips | card burns new | card burns old | pass wastes new / old | mate hangs new / old | card plays | card median ply |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| beginner (Friendly) | 283 | 32.0 | 66.7 | 207 (73.1%) | 28 (9.9%) | 29 (10.2%) | 19 (6.7%) | 0 | 30 | 0 | 47 (16.6%) | 0 / 0 | 0 / 0 | 28 | 24.0 |
| casual (Focused) | 583 | 11.9 | 23.2 | 505 (86.6%) | 49 (8.4%) | 29 (5.0%) | 0 | 0 | 29 | 0 | 53 (9.1%) | 0 / 0 | 0 / 1 | 62 | 18.5 |
| club (Fierce) | 583 | 2.7 | 0.2 | 572 (98.1%) | 11 (1.9%) | 0 | 0 | 0 | 4 | 0 | 0 | 0 / 0 | 0 / 0 | 57 | 26.0 |
| strong (Sovereign Boss) | 285 | 0.1 | 0.1 | 285 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | 0 / 0 | 34 | 24.5 |

The old choice on the same positions (eval-drop histogram 0–25 / 25–75 / 75–150 / 150–300 / 300+ cp):

- beginner: 133 / 39 / 76 / 29 / 6 (18 uniform legal picks)
- casual: 447 / 105 / 23 / 1 / 7 (26 uniform legal picks)
- club: 583 / 0 / 0 / 0 / 0
- strong: 285 / 0 / 0 / 0 / 0

| pairing | games | score of the higher level |
|---|---|---|
| Casual against Beginner | 8 | 0.875 |
| Club against Casual | 6 | 0.667 |
| Strong against Club | 6 | 0.917 |

- Browne, mean over games: `drama` 0.132, `uncertaintyLate` 0.557, `leadChange` 0.097.
- First card play of a side: median ply 10. All 40 sides played a card.
- Card play, median ply by card: Firewall 10, Vault 11, Freeze 14, Salvation 18, Sacrifice 21, Flight 25, Mimic 28, Control 28, Sky Lift 35, Burn 43, Strike 54.

## What the numbers say

1. The new choice burned no card, wasted no pass and hung no mate in 1,734 plies. Its largest loss was 289 cp; no move lost 300 cp or more.
   On the same positions the old choice burned a card on 100 plies (16.6% of Beginner's, 9.1% of Casual's) and once walked into mate.
   79 of the 100 old burns came from the uniform band, 21 from the uniform legal `blunder`.
2. The old card-burn count is a lower bound. The old band saw only the shortlist (the best target of 3 cards); on the full list, Flight alone adds about 200 card moves to the band.
3. ACPL falls strictly: 32.0 > 11.9 > 2.7 > 0.1. The new choice halves the loss of Beginner and Casual (66.7 → 32.0, 23.2 → 11.9). Beginner still makes human slips (30, all under 300 cp).
4. The old Club and the old Strong lose the same (0.2 and 0.1 cp): after the opening both play the best move. The new Club makes small inaccuracies (2.7) and searches one ply less, and Strong scored 0.917 against it.
5. Each higher level scored more than half against the level below it.
6. No pass appears: no dealt hand holds Haste (it is not a fair-band card). The unit tests cover the pass guard.
7. A first run (`smoke-20`) found a band-edge fault: one Beginner slip lost exactly 300 cp, a blunder. Now a slip loses less than `slipMax`, and a unit test checks it. This report is the rerun with that fix.
8. The rerun is also a replay check. Of the 20 games, 19 are the same move for move as in the first run. Game 13 is the same up to ply 24, the ply of the 300 cp slip. The first run was stopped at 13 games and continued with `--resume`, so a resumed game is also the same game.

## Limits

- 20 games give no Elo. The pairing scores have wide error.
- ACPL is against each level's own depth. A loss that the level cannot see does not count.
- The lab plays with `powerPlies` 1, not the default 2, for speed.

## M1 sweep (ready; needs a push of this branch first, so the owner's word)

```sh
ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && git fetch -q --depth 1 --filter=blob:none origin feat/bot-feel-calibration && git sparse-checkout add tools && git checkout -q FETCH_HEAD && npm ci --no-audit --no-fund --loglevel=error && nohup npx tsx tools/bot-feel-lab.ts --m1 --games 600 --workers 8 --cards 6 --out sim/out/bot-feel-m1 > sim/out/bot-feel-m1.log 2>&1 &'
```

Read it again with `npx tsx tools/bot-feel-lab.ts --report sim/out/bot-feel-m1`. A stopped run continues with `--resume`.
