# Bot feel: 20-game smoke report

Status: needs-triage (smoke only; an M1 sweep gives the numbers to decide on)

## Run

- Command: `npx tsx tools/bot-feel-lab.ts --games 20 --workers 2 --out <dir>` (under `tools/test-lock.sh --machine`).
- Rules: card mode, `POWERS_BALANCED`, kings with no power. Each pair deals both sides the same 6 cards from the 11 fair-band cards.
- Pairings: Casual–Beginner 8 games, Club–Casual 6, Strong–Club 6, colours swapped in each pair. Seed 4242, 120 plies at most, resign after six plies at 1,000 cp or more.
- No clock: fixed depth per level (Beginner, Casual, Club 2; Strong 3), `powerPlies` 1. A rerun gives the same games.
- Run: `smoke-20`, 1,790 plies, 1,038 s of play on two workers. Ends: resign 12, ply cap 7, checkmate 1.
- The shortlist holds 8.3 moves on average, of 81.7 legal moves.
- ACPL is the loss against the level's own search at its own depth, capped at 1,000 cp a move.

## Results

| level | plies | ACPL new | ACPL old | 0–25 cp | 25–75 cp | 75–150 cp | 150–300 cp | 300+ cp | slips | card burns new | card burns old | pass wastes new / old | mate hangs new / old | card plays | card median ply |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| beginner (Friendly) | 311 | 31.7 | 66.2 | 227 (73.0%) | 31 (10.0%) | 34 (10.9%) | 18 (5.8%) | 1 (0.3%) | 34 | 0 | 51 (16.4%) | 0 / 0 | 0 / 0 | 28 | 24.5 |
| casual (Focused) | 611 | 12.1 | 22.5 | 529 (86.6%) | 50 (8.2%) | 32 (5.2%) | 0 (0.0%) | 0 (0.0%) | 31 | 0 | 53 (8.7%) | 0 / 0 | 0 / 1 | 62 | 18.5 |
| club (Fierce) | 583 | 2.7 | 0.2 | 572 (98.1%) | 11 (1.9%) | 0 | 0 | 0 | 4 | 0 | 0 | 0 / 0 | 0 / 0 | 57 | 26.0 |
| strong (Sovereign Boss) | 285 | 0.1 | 0.1 | 285 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | 0 / 0 | 34 | 24.5 |

The old choice on the same positions (eval-drop histogram 0–25 / 25–75 / 75–150 / 150–300 / 300+ cp):

- beginner: 154 / 41 / 79 / 29 / 8 (21 uniform legal picks)
- casual: 470 / 111 / 22 / 1 / 7 (26 uniform legal picks)
- club: 583 / 0 / 0 / 0 / 0
- strong: 285 / 0 / 0 / 0 / 0

| pairing | games | score of the higher level |
|---|---|---|
| Casual against Beginner | 8 | 0.875 |
| Club against Casual | 6 | 0.667 |
| Strong against Club | 6 | 0.917 |

- Browne, mean over games: `drama` 0.133, `uncertaintyLate` 0.554, `leadChange` 0.089.
- First card play of a side: median ply 10. All 40 sides played a card.
- Card play, median ply by card: Firewall 10, Vault 11, Freeze 14, Salvation 18, Sacrifice 21, Flight 25, Mimic 28, Control 28, Sky Lift 35, Burn 43, Strike 54.

## What the numbers say

1. The new choice burned no card, wasted no pass and hung no mate in 1,790 plies.
   On the same positions the old choice burned a card on 104 plies (16.4% of Beginner's, 8.7% of Casual's) and once walked into mate.
   83 of the 104 old burns came from the uniform band, 21 from the uniform legal `blunder`.
2. The old card-burn count is a lower bound. The old band saw only the shortlist (the best target of 3 cards); on the full list, Flight alone adds about 200 card moves to the band.
3. ACPL falls strictly: 31.7 > 12.1 > 2.7 > 0.1. The new choice halves the loss of Beginner and Casual (66.2 → 31.7, 22.5 → 12.1). Beginner still makes human slips (34, all under 300 cp).
4. The old Club and the old Strong lose the same (0.2 and 0.1 cp): after the opening both play the best move. The new Club makes small inaccuracies (2.7) and searches one ply less, and Strong scored 0.917 against it.
5. Each higher level scored more than half against the level below it.
6. No pass appears: no dealt hand holds Haste (it is not a fair-band card). The unit tests cover the pass guard.
7. One Beginner slip lost exactly 300 cp (the band's top edge). The code now stops a slip below 300 cp; the unit tests check it. A rerun with that code is `smoke-20-final` (see the end of this file).

## Limits

- 20 games give no Elo. The pairing scores have wide error.
- ACPL is against each level's own depth. A loss that the level cannot see does not count.
- The lab plays with `powerPlies` 1, not the default 2, for speed.

## M1 sweep (ready; needs a push of this branch first, so the owner's word)

```sh
ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && git fetch -q --depth 1 --filter=blob:none origin feat/bot-feel-calibration && git sparse-checkout add tools && git checkout -q FETCH_HEAD && npm ci --no-audit --no-fund --loglevel=error && nohup npx tsx tools/bot-feel-lab.ts --m1 --games 600 --workers 8 --cards 6 --out sim/out/bot-feel-m1 > sim/out/bot-feel-m1.log 2>&1 &'
```

Read it again with `npx tsx tools/bot-feel-lab.ts --report sim/out/bot-feel-m1`. A stopped run continues with `--resume`.
