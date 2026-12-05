# Ultra-fast oracle: sequential stopping for the balance lab

Status: ready-for-human (branch `lab/ultra-fast-oracle`; not pushed; no long run started)

## Goal

A fixed-N grid plays the same number of pairs for every arm. Most arms of a large grid are clearly balanced, so most of those games give no new information. This branch adds three pure modules and wires them into Balance Lab 2.0 as opt-in study options. Without the new options, every study and every registered campaign behaves as before, byte for byte.

## The three modules

All three modules are in `src/balance/lab2/`. They import only lab types, the seeded `mulberry32` generator and each other. They import no rules, search or game code.

| Module | What it does |
|---|---|
| `pentanomial-sprt.ts` | The Fishtest normalized pentanomial GSPRT. It is a port of `LLRcalc.py` and `stat_util.py`, with the dynamic overshoot correction. It counts colour-swapped pairs as LL, LD, DD/WL, WD, WW. It also gives an nElo estimate with a 95% interval, and a two-sided band test. |
| `adaptive-matchmaker.ts` | It allocates pairs over a large arm grid. Each arm has a floor of 10 pairs. Then a UCB screen finds the arms that can still breach the band of the mean pair score (46–54% by default, or the `--band` of the run), and Thompson sampling picks among them. |
| `synergy-matrix.ts` | It fits a pairwise Bradley–Terry model with interactions: u(F) = sum r_f + sum S_fg. It reports S_ij in logit, Elo and pawns. It flags a broken superadditive pair (S above +1.5 pawns) and a dead anti-synergy (S below −1.0 pawns). |

## Stopping rule (SPRT)

- Units: the bounds `elo0, elo1` are normalized Elo (nElo). nElo = t × 800 / ln 10. Here t = (mu − 1/2) / sigma for one game, and the per-pair t-value is t × sqrt(2). nElo is not logistic Elo and not pawns.
- H0 says the subject is at most `elo0` nElo stronger than the reference. H1 says it is at least `elo1` nElo stronger.
- `H1_PASS`: the LLR crossed the upper bound, so the test accepts H1. `H0_FAIL`: the LLR crossed the lower bound, so the test accepts H0. `INCONCLUSIVE`: there is no crossing yet, the arm used all its pairs, or the maximum-likelihood step failed on the latest counts (the state then has an `error`, and the next update tries again).
- Each bound must be inside ±231.62 nElo, that is (2/3) × 800 / ln 10. At or past that limit the maximum-likelihood step fails on every count vector (closed form, and a seeded scan of 2000 vectors for each bound), so `--sprt` refuses it. Below the limit the step fails rarely. An exhaustive scan of every count vector with 1 to 20 pairs (53,129 vectors) finds no failure up to 80 nElo, 2 at [0, 90], 14 at [0, 100] and 21 at [0, 110]. Keep practical bounds at or below about 80 nElo.
- The bounds are Wald's: ln(beta / (1 − alpha)) and ln((1 − beta) / alpha). The defaults are alpha = beta = 0.05.
- A sequential run updates each arm's tracker once a round, with batch size `--batch`. So the Fishtest overshoot bookkeeping is valid. The overshoot correction moves the bounds inward.
- A last round with fewer pairs than the batch is an illegal update. The tracker then drops its overshoot record and goes back to the plain Wald bounds, which is the conservative choice.
- BALANCED needs two one-sided tests. `bandSprt` runs one test for each side, and only H0_FAIL on both sides gives BALANCED. The command line runs one one-sided SPRT for each arm, so a run never says BALANCED. A run with `--sprt 0,E` shows only whether an arm is E nElo stronger than its reference.

## Matchmaker decision rule

- Each arm has its own time-uniform confidence sequence for its mean pair score. This is the predictable plug-in empirical-Bernstein sequence of Waudby-Smith and Ramdas (2024, Theorem 2). Each arm uses level alpha / K (Bonferroni over K arms, family alpha 0.05).
- An arm is `flagged-high` when its lower bound is above the top of the band, and `flagged-low` when its upper bound is below the bottom. It is `cleared` when the whole sequence is inside the band. A decided arm stays decided.
- The band is 0.46–0.54 by default. `--band lo,hi` sets another band for an adaptive run, with 0 ≤ lo < hi ≤ 1 (a band of 0,1 is refused). The numbers are a mean pair score, not pawns or Elo.
- The false-positive control does not depend on the allocation. The sequence is valid at every stopping time, so any rule that decides when to sample an arm keeps the guarantee. The allocation changes only how fast an arm is decided.
- The run plays `--batch` × (number of open arms) picks each round. An open arm is undecided and still has an unplayed pair. After each round the planner retires each arm that has played all its pairs, so it gets no more picks. The planner cancels each pick that gets no pair (for example a second pick of an arm with one pair left). If no pick of a round gets a pair, the planner retires the picked arms and draws the round again, at most once for each played arm; the retirement after each round makes this a guard only.
- The run stops only when every arm is decided or has played all its pairs. A planner test checks this on mixed arms (one strong, one weak, one at 0.56, seven at 0.5) for caps of 20, 40 and 80 pairs and 15 seeds each: no run stops while an undecided arm has an unplayed pair.

## Synergy identification and calibration

Pair arms alone cannot split r_i + r_j + S_ij, so the command needs `--identify`:

- `singletons`: S_ij is the excess of the pair over the sum of the single worths. Use it when the data also has single-card or power-only arms.
- `row-sum-zero`: sum_j S_ij = 0 for each feature. S_ij is the interaction relative to the row and column averages. Use it for a 55-pair grid alone. The fit refuses it when the data also measures singles (single-card or power-only arms), because there the constraint changes the model, not only the labels.
- The command reads only `cards4`, `pairs55` and `powers-x-cards` records with equal evaluators. In `hold-cal` and `eval-parity` the arms differ in a hold or an evaluator, which is not a feature.

An S is identified only when its design share and its data share are both at least 0.5. A pair that is not identified gets no flag.

The calibration is an input: `--elo-per-pawn` (default 64) and `--scale-error` (default 0.25). The defaults are the card-report calibration, and the report labels them so. Use the calibration of the same experiment when one exists.

## How a sequential run works

- `run --mode MODE --sprt elo0,elo1 [--sprt-alpha A] [--sprt-beta B] [--batch 4]` or `run --mode MODE --adaptive [--band lo,hi] [--batch 4]`.
- `--pairs` is the cap for each arm. The full schedule stays `schedule(o)`, and the header holds its digest.
- Round r plays a subset of those jobs into `<id>.shard<r>of<R>.jsonl`. For SPRT, R = ceil(pairs / batch). For the matchmaker, R = (number of played arms) × pairs, because each round plays at least one new pair. R is a bound, not the number of rounds the run plays.
- Round r's jobs are a function of the rows of rounds 0 to r − 1 only: whole pairs, in schedule order. So a resume replans the same subsets, and `runShard` checks or resumes each round file. `planSequentialRound` is the pure planner, and `SequentialPlanner` is its stepper.
- Mirror arms are not played. The run logs them, and the header lists the played arms.
- The header is one object for all rounds. It holds `sequential: { kind, config, batch, rounds, playedArms }`. The config of an adaptive run holds its band, so a resume with another band under the same id is refused. Without `--id`, a run with `--band` gets the id `<mode id>-adaptive-b<lo>-<hi>`, for example `lab2-pairs55-s2026-d3-adaptive-b0.63-0.9`.
- `report --id` reads that block. For an adaptive run, the report adds a table of the matchmaker states, and its caveat names the band. `adaptiveReportStates` makes the table. It replays the run's planner over the games on disk, round by round, as a resume does, and stops at the first round that is not complete. `replayStates` then gives each arm's state from the rows of the finished rounds, and the report checks each state and pair count against the planner. So the table shows the run's states, also for a run that has not finished; then it says which round is not complete. Each row gives the state, the pairs, the pair count at the decision, the mean pair score and the confidence sequence. An undecided arm at its pair cap shows `undecided (cap reached)`. Flagged arms come first, then undecided arms, then cleared arms. The caveat also says that the score intervals are fixed-N 95% intervals, while the confidence sequences hold at every pair count at alpha/K, so an undecided arm can show a score interval inside the band. The report refuses a run whose header schedule digest differs from the schedule of the current code. For an SPRT run, it prints an SPRT table. The table replays the same tracker, so the report shows the run's verdicts. An arm whose maximum-likelihood step failed on its final counts shows `n/a` as its LLR and the error in its verdict cell. Merged or duplicate rows (for example two runs of one mode in one report) give a lab error that names the arm.
- The planner refuses a game id that appears twice with different content. An exact repeat is allowed.
- The command refuses `--sprt` with `--adaptive`, either one with `--shard` or `--limit`, and a mode with no arm that is not a mirror. It refuses `--band` without `--adaptive`, because the SPRT and the fixed-N runs have no band. In `cards4`, `pairs55` and `powers-x-cards` (`OFF_CENTRE_MODES`) it refuses `--adaptive` without `--band`, because there the default band flags every healthy arm high. Registered campaigns (`--manifest`) refuse every new option. `REGISTERED_STOPPING` records that a registered campaign is a fixed holdout that never stops early.
- `checkCap` applies to the worst case: 2 × played arms × pairs games.

## Proof bar (measured in unit tests)

- SPRT vectors: the LLR of all 15 real Fishtest runs is within 0.005 of the shown value, and within 1e-6 of a Python port of the reference.
- SPRT speed-up: SPRT [0, 40] nElo, alpha = beta = 0.05, 400 replications per point. The fixed-N comparator needs 409 pairs. The mean pairs are 200.8 at elo0 and 213.2 at elo1. So the speed-up is 2.04× at elo0, 1.92× at elo1, and 5.2× at 40 nElo outside the bounds.
- SPRT error rates: type I is 0.035 at elo0, and type II is 0.060 at elo1. Both are inside the 3-SE bar of 0.083. Type II is above the nominal 0.05; the likely cause is that the overshoot correction moves both bounds inward.
- Matchmaker detection: on 55 arms with 4 planted outliers and 10 seeds, the adaptive policy flags every outlier in 9,815 pairs on average. Uniform round-robin needs 58,728, so the adaptive policy is 5.98× faster. The smallest per-seed ratio is 2.16.
- Matchmaker with an off-centre band: on a pairs55-like grid of 20 arms with `--band 0.63,0.90` (two dead pairs at 0.52 and 0.56, two broken pairs at 0.95 and 0.97, 16 healthy pairs from 0.70 to 0.83; 10 seeds), the adaptive policy flags all four off-band arms in their direction in 1,249 pairs on average. Uniform needs 8,337, so the adaptive policy is 6.67× faster; the smallest per-seed ratio is 4.40. Neither policy flags a healthy arm. The test bar is 2× on the mean and 1.5× for each seed. With the default band, all 16 healthy arms flag high within 2,000 pairs; this is why an adaptive run in `cards4`, `pairs55` or `powers-x-cards` needs `--band`.
- Matchmaker false positives: on a null grid with 10 arms exactly on the band edges (5 at 0.46, 5 at 0.54, alpha 0.5, budget 20,000 pairs, 200 runs) the rate is 0.025 for uniform and 0.055 for adaptive, against a bound of 0.5 + 2 SE = 0.571. Both policies use the same decision rule, and both rates are far below the level. This test catches a rule without the Bonferroni split (0.62 and 0.655 in an independent check). On the planted grid no policy flags an in-band arm or an arm in the wrong direction (10 seeds). A 55-arm null grid at alpha 0.05 gave 0/40 for both policies, but it could not catch that mutant, so the test was dropped.
- Matchmaker concentration (adaptive, 20 seeds, mean pairs for each arm, pooled). The bar is 3 pooled and 2 for each seed. Each group is measured where its allocation matters:
  - Outliers, at detection time: outlier 728, borderline 159, balanced 129 pairs for each arm. Outlier/balanced is 5.66 pooled, with the lowest seed at 3.20. An independent simulation on other seeds gives 5.70.
  - Borderline arms, at the uniform budget B = 58,728 pairs: outlier 728, borderline 3,127, balanced 823. Borderline/balanced is 3.80 pooled, with the lowest seed at 2.63. The independent simulation gives 3.75.
  - The brief names one group, "borderline or broken". Pooled, that group gets 3.01 times the pairs of a balanced arm at detection time and 2.63 times at B.
  - The first bars put both groups at B. At B, outlier/balanced is 0.88, because a flagged arm gets no more pairs: more games on a decided arm waste compute. So the outlier bar moved to detection time after that measurement. Before detection, borderline/balanced is only 1.23, because undecided outliers take the picks.
- Synergy recovery: the planted S is recovered to within 1.7e-8 logit (exact design), and to within 1.75 SE in a noisy scenario of 33,600 games. The planted +2.5-pawn pair is flagged broken. The planted −2.0-pawn pair is flagged dead. All 13 null pairs are ok.
- Synergy power at the lab default of 100 pairs for each arm (the same planted truth, 40 seeded runs, all fits converged): the +2.5-pawn pair reads broken in 2 runs, suspect in 36 and ok in 2. The −2.0-pawn pair reads dead in 5, suspect in 32 and ok in 3. Of 520 null pair readings, 11 (2.1%) read suspect and none read broken or dead. So at 100 pairs a real broken pair usually reads only `suspect`, and a `suspect` status has no false-positive control: it comes from the point estimate alone.

## How to run it

Size the cap first. The fixed-N size of an SPRT is N = (2 × 1.6449 / (t1 − t0))², with the per-pair t-value t = nElo × sqrt(2) × ln 10 / 800. For [0, 40] N is 409 pairs; for [0, 20] it is about 1,630. Set `--pairs` to at least 2 to 3 times N. With a smaller cap, most arms end INCONCLUSIVE. The proof bar used a cap of 5 × N, and no run reached it.

These commands need this branch on the M1 or in the Kaggle notebook. The branch is not pushed: the owner pushes it first. Each run is one process; a sequential run cannot be split over machines.

On the M1:

```sh
ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && nohup npx tsx src/balance/lab2/index.ts run --mode hold-cal --pairs 1000 --depth 3 --seed 2026 --workers 8 --machine m1 --sprt 0,40 --batch 4 --id lab2-hold-cal-sprt > sim/out/lab2-hold-cal-sprt.log 2>&1 &'
ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && nohup npx tsx src/balance/lab2/index.ts run --mode hold-cal --pairs 1000 --depth 3 --seed 2026 --workers 8 --machine m1 --adaptive --batch 4 --id lab2-hold-cal-adaptive > sim/out/lab2-hold-cal-adaptive.log 2>&1 &'
ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && nohup npx tsx src/balance/lab2/index.ts run --mode pairs55 --pairs 300 --depth 3 --seed 2026 --workers 8 --machine m1 --adaptive --band 0.63,0.90 --batch 4 --id lab2-pairs55-adaptive > sim/out/lab2-pairs55-adaptive.log 2>&1 &'
```

On Kaggle, in a notebook cell, from a checkout of this branch under `/kaggle/working/` (the Kaggle push tool runs `tournament.ts`, not this lab):

```sh
cd /kaggle/working/game && npm ci --no-audit --no-fund && npx tsx tools/balance-lab-2.ts run --mode eval-parity --pairs 1000 --depth 3 --seed 2026 --workers 4 --machine kaggle --sprt 0,40 --batch 4 --id lab2-eval-parity-sprt --out /kaggle/working/out
```

Then, on this Mac, report the sequential run. Fit the synergy matrix on a fixed-N run, because early stops bias the fit:

```sh
npx tsx tools/balance-lab-2.ts report --id lab2-hold-cal-sprt --md sim/out/lab2-hold-cal-sprt.md
npx tsx tools/balance-lab-2.ts synergy --id lab2-pairs55-s2026-d3 --identify row-sum-zero --json sim/out/synergy.json --md sim/out/synergy.md
```

Record each run in `docs/QUEUE.md` on main, as AGENTS.md says.

## Limits

- The SPRT bounds (inside ±231 nElo, practical at about 80) fit centred comparisons only, where the subject is near its reference: `hold-cal` (a hold value against the default), `eval-parity` (`residual-vs-linear`) and power-against-power grids. In `cards4`, `pairs55` and `powers-x-cards` the reference holds less, and a healthy two-card hand scores about 0.63 to 0.90 against an empty hand (`stats.test.ts`). There every arm passes the SPRT at once, which tells nothing. The SPRT has no band option; use `--adaptive --band` or a fixed-N run in those modes.
- `--band` moves only the decision band of the matchmaker. The owner chooses its numbers. The example band 0.63–0.90 is the two-card worth band (1.4–6 pawns) at 64 Elo a pawn. That rate is the card-report calibration, a lab assumption, not an approved criterion and not measured in the run. One band applies to every arm of the run, so use it for grids whose arms share a band, as all `pairs55` arms do. The flags and the cleared states are leads: they do not certify worth, and the arm summaries still say `no-data` for worth.

- With a cap below the pairs a borderline arm needs, borderline arms end undecided after they play all their pairs. The run then stops when every arm is decided or has played all its pairs.
- Each arm runs its own SPRT at alpha. Nothing controls the error across arms: K arms can give up to K × alpha false passes in all. Use a smaller alpha for a large grid, or treat a pass as a lead to confirm with a fixed-N run.
- Estimates on early-stopped arms are biased toward the side that stopped them. This applies to the score intervals, the Bradley–Terry ratings and the synergy fit. The report of a sequential run says so. Use the verdicts for decisions and a fixed-N run for estimates.
- The run log gives only the state totals of an adaptive run; the matchmaker table of `report --id` names each arm. A report taken while a run plays shows the states after the complete rounds only.
- A sequential run takes one SPRT config for all arms. It does not run the two-sided band test, so it never says BALANCED.
- If the SPRT maximum-likelihood step fails to converge, that round's state of the arm is INCONCLUSIVE with the error. The arm plays on, and the next round tries again; the tracker's skipped-update rule then resets its overshoot references. A resume replays the same states. The report path without `--batch` (plain Wald, not used by the command line) still gives a lab error on such a failure.
- With zero variance (every pair in one cell), nElo is infinite or not a number, and the report prints `n/a`.
- The synergy fit uses the pawn scale only near ±1.5 pawns. Past that, it is a bound.
- A sequential run cannot be sharded and refuses `--limit`.
