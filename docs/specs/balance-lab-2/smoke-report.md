# Balance Lab 2.0 smoke report

Status: smoke only. These 20 games test the pipeline. They measure no card: every interval is far too wide, and no arm has a verdict.

## Run

- Command: `npx tsx tools/balance-lab-2.ts smoke --games-per-mode 4 --workers 2 --think-ms 80`, under the machine lease (`tools/test-lock.sh --machine`).
- Date: 2026-11-29. Branch `feat/balance-lab-2`, from `f93b9a797`. Seed 2026.
- Games: 4 in each of the 5 modes, 20 in all, 2 workers, 80 ms a move, `multiPv` on. This is inside this Mac's cap (20 games, 2 workers).
- A timed search is not repeatable: the same command can play other games. The M1 and Kaggle commands use depth 3, which is repeatable.
- Records: `lab2-smoke-<mode>-s2026-t80.jsonl` in the results folder (`tools/lib/results-root.mjs`), one line per game, with the full score trace, the `src` engine hash and the arm's `specKey`.
- Arms (the first arms of each smoke plan): hold-cal Sacrifice share 1 and Control hold 0; cards4 against none and the cards4 mirror; pairs Salvation+Firewall and Salvation+Control; Holy Light beside Firewall and beside Control; residual against linear.

## What the smoke shows

- All five modes play real `playGame` games and record `cp` and `gap` on each searched ply. The Browne metrics, the card use and the ratings come from these records.
- Every hand beside an always-on king passes `setRules`; no game threw.
- Card plays are read from the hand bits of the position: Salvation, Firewall and Control were played in each pairs game; Strike was the deadest card (1 play in 10 hands).
- Evaluator agreement: in 4 games, the residual and linear scores of adjacent plies correlate at r 0.925, differ by 47 cp on average, and agree in sign 99.5% of the time outside the ±50 cp dead band.
- The certification artifact has no context: no arm passes (fewer than 30 pairs each).

## Results


### cards4

4 games. Draws 0.0%. Mean 71.3 plies (35.8 full moves). Browne: drama 0.293, late uncertainty 0.557, lead change 0.011, decision cost 16.79 bits a side.

| Arm | Games | W-D-L | Score | Score 95% (wider of Wilson, bootstrap) | Pawns | Draws | Plies | Drama | Late unc. | Lead ch. | Subject play rate | Verdict |
|---|---:|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| cards4-vs-none | 2 | 1-0-1 | 0.500 | 0.000 to 1.000 | 0.00 (-18.75 to 18.75) clamped | 0% | 64 | 0.295 | 0.537 | 0.005 | 0.50 | no-data: 1 pairs; a verdict needs at least 30 |
| cards4-mirror | 2 | 0-0-2 | 0.000 | 0.000 to 1.000 | -18.75 (-18.75 to 18.75) clamped | 0% | 79 | 0.291 | 0.578 | 0.017 | 0.50 | report-only: a mirror arm: first-move edge and draws only |

Bradley-Terry (weak prior, each schedule component centred on 0; first-move term -553 ± 386 Elo):

| Entrant | Elo | SE | Games |
|---|---:|---:|---:|
| cards4 | 0 | 613 | 4 |
| none | 0 | 613 | 2 |

| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |
|---|---:|---:|---:|---:|---:|
| Burn | 6 | 5 | 0.83 | 0.17 | 32.2 |
| Mimic | 6 | 2 | 0.33 | 0.67 | 54.5 |
| Salvation | 6 | 5 | 0.83 | 0.17 | 22.0 |
| Strike | 6 | 1 | 0.17 | 0.83 | 78.0 |

### eval-parity

4 games. Draws 25.0%. Mean 77.0 plies (38.3 full moves). Browne: drama 0.182, late uncertainty 0.646, lead change 0.175, decision cost 16.87 bits a side.

| Arm | Games | W-D-L | Score | Score 95% (wider of Wilson, bootstrap) | Pawns | Draws | Plies | Drama | Late unc. | Lead ch. | Subject play rate | Verdict |
|---|---:|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| residual-vs-linear | 4 | 2-1-1 | 0.625 | 0.219 to 0.908 | 1.39 (-3.44 to 6.22) | 25% | 77 | 0.182 | 0.646 | 0.175 | 0.69 | report-only: no band applies to this comparison |

Bradley-Terry (weak prior, each schedule component centred on 0; first-move term -90 ± 181 Elo):

| Entrant | Elo | SE | Games |
|---|---:|---:|---:|
| linear | -46 | 557 | 4 |
| residual | 46 | 557 | 4 |

| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |
|---|---:|---:|---:|---:|---:|
| Burn | 8 | 4 | 0.50 | 0.50 | 15.8 |
| Freeze | 4 | 4 | 1.00 | 0.00 | 29.5 |
| Mimic | 8 | 3 | 0.38 | 0.63 | 30.7 |
| Salvation | 4 | 4 | 1.00 | 0.00 | 25.0 |
| SkyLift | 4 | 1 | 0.25 | 0.75 | 10.0 |
| Strike | 4 | 0 | 0.00 | 1.00 | n/a |

Evaluator agreement (adjacent plies, residual vs linear): 284 score pairs, Pearson r 0.925, mean |difference| 47 cp, sign agreement 0.995 outside the ±50 cp dead band.

### hold-cal

4 games. Draws 0.0%. Mean 38.0 plies (19.3 full moves). Browne: drama 0.235, late uncertainty 0.644, lead change 0.187, decision cost 8.32 bits a side.

| Arm | Games | W-D-L | Score | Score 95% (wider of Wilson, bootstrap) | Pawns | Draws | Plies | Drama | Late unc. | Lead ch. | Subject play rate | Verdict |
|---|---:|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| Sacrifice~s1 | 2 | 1-0-1 | 0.500 | 0.000 to 1.000 | 0.00 (-18.75 to 18.75) clamped | 0% | 40 | 0.242 | 0.633 | 0.027 | 0.00 | report-only: no band applies to this comparison |
| Control~h0 | 2 | 1-0-1 | 0.500 | 0.000 to 1.000 | 0.00 (-18.75 to 18.75) clamped | 0% | 36 | 0.227 | 0.655 | 0.347 | 1.00 | report-only: no band applies to this comparison |

Bradley-Terry (weak prior, each schedule component centred on 0; first-move term -553 ± 386 Elo):

| Entrant | Elo | SE | Games |
|---|---:|---:|---:|
| Control~h0 | 0 | 613 | 2 |
| Control~h60 | 0 | 613 | 2 |
| Sacrifice~s0.5 | 0 | 613 | 2 |
| Sacrifice~s1 | 0 | 613 | 2 |

| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |
|---|---:|---:|---:|---:|---:|
| Control | 4 | 2 | 0.50 | 0.50 | 4.5 |
| Sacrifice | 4 | 2 | 0.50 | 0.50 | 27.5 |

### pairs55

4 games. Draws 0.0%. Mean 104.0 plies (52.0 full moves). Browne: drama 0.208, late uncertainty 0.543, lead change 0.015, decision cost 24.53 bits a side.

| Arm | Games | W-D-L | Score | Score 95% (wider of Wilson, bootstrap) | Pawns | Draws | Plies | Drama | Late unc. | Lead ch. | Subject play rate | Verdict |
|---|---:|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| card:Salvation+Firewall | 2 | 1-0-1 | 0.500 | 0.000 to 1.000 | 0.00 (-18.75 to 18.75) clamped | 0% | 103 | 0.287 | 0.514 | 0.013 | 1.00 | no-data: 1 pairs; a verdict needs at least 30 |
| card:Salvation+Control | 2 | 1-0-1 | 0.500 | 0.000 to 1.000 | 0.00 (-18.75 to 18.75) clamped | 0% | 105 | 0.129 | 0.572 | 0.017 | 1.00 | no-data: 1 pairs; a verdict needs at least 30 |

Bradley-Terry (weak prior, each schedule component centred on 0; first-move term 0 ± 170 Elo):

| Entrant | Elo | SE | Games |
|---|---:|---:|---:|
| card:Salvation+Control | 0 | 482 | 2 |
| card:Salvation+Firewall | 0 | 482 | 2 |
| none | 0 | 463 | 4 |

| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |
|---|---:|---:|---:|---:|---:|
| Control | 2 | 2 | 1.00 | 0.00 | 24.5 |
| Firewall | 2 | 2 | 1.00 | 0.00 | 12.5 |
| Salvation | 4 | 4 | 1.00 | 0.00 | 22.5 |

### powers-x-cards

4 games. Draws 0.0%. Mean 56.8 plies (28.0 full moves). Browne: drama 0.263, late uncertainty 0.671, lead change 0.045, decision cost 12.01 bits a side.

| Arm | Games | W-D-L | Score | Score 95% (wider of Wilson, bootstrap) | Pawns | Draws | Plies | Drama | Late unc. | Lead ch. | Subject play rate | Verdict |
|---|---:|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| Spirit:HolyLight\|Firewall | 2 | 1-0-1 | 0.500 | 0.000 to 1.000 | 0.00 (-18.75 to 18.75) clamped | 0% | 52 | 0.177 | 0.666 | 0.045 | 1.00 | report-only: no band applies to this comparison |
| Spirit:HolyLight\|Control | 2 | 0-0-2 | 0.000 | 0.000 to 1.000 | -18.75 (-18.75 to 18.75) clamped | 0% | 62 | 0.349 | 0.676 | 0.045 | 1.00 | report-only: no band applies to this comparison |

Bradley-Terry (weak prior, each schedule component centred on 0; first-move term -372 ± 338 Elo):

| Entrant | Elo | SE | Games |
|---|---:|---:|---:|
| Spirit:HolyLight\|Control | -372 | 617 | 2 |
| Spirit:HolyLight\|Firewall | 0 | 581 | 2 |
| none\|Control | 372 | 617 | 2 |
| none\|Firewall | 0 | 581 | 2 |

| Card | Hands held | Played | Play rate | Dead rate | Mean ply of play |
|---|---:|---:|---:|---:|---:|
| Control | 4 | 3 | 0.75 | 0.25 | 26.3 |
| Firewall | 4 | 4 | 1.00 | 0.00 | 20.5 |

