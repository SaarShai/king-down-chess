# Co-evolution balance solver

Status: done (integrated for Milestone 2 tooling on branch `feat/m2-coev-solver`; not pushed; proposals only, no rule default changes)

## Goal

The rule optimizer plays a fixed number of games for each candidate design against one static bot. One final design then needs 6,600 held-out games. This branch adds a solver that:

1. moves each candidate through three stages (fast screen, anytime-valid sequence, fixed held-out confirmation) and stops work on a candidate as soon as the data decides it;
2. tests each candidate against several bot personas and against the best hold prior of the subject, so a design that is balanced only against one bot does not pass;
3. gives the synergy matrix a writer for the canon evidence format `king-down.synergy/1`.

Every output is a candidate proposal. The owner approves a rule change before it ships. No file of this branch changes a live rule default.

## Words

- **Pair**: two games on one army and one opening seed, with the colours swapped. The **pair score** is the mean of the subject's two game scores: 0, 0.25, 0.5, 0.75 or 1.
- **Arm**: one cell that the solver measures: one design, one persona, one subject hold.
- **Band**: the fair range of the mean pair score. The default is 0.46 to 0.54 (the owner band of backlog item T1-06). A caller may give another band. The solver never widens the band of a sequence stage or of a held-out stage.
- **Fidelity**: a label for the cost level of a game (for example the search depth). The solver passes it to the sampler and does not read it.

## Modules (all in `src/balance/lab2/`, pure: no rules, search or game code)

| Module | What it does |
|---|---|
| `multi-fidelity.ts` | The staged race over arms, the held-out interval, and the fixed-sample comparator for the benchmark. |
| `coevolution.ts` | The co-evolution loop over a design population and an adversary population (personas and subject holds), the robust verdict, and the hold duel. |
| `synergy-canon.ts` | Converts a synergy matrix report to a `king-down.synergy/1` object. |

The modules import only `adaptive-matchmaker.ts`, `pentanomial-sprt.ts`, `synergy-matrix.ts`, lab types and `../../sim/rng`.

## The sampler contract

```ts
export interface PairRequest { arm: string; stage: string; fidelity: string; pair: number }
export type PairSampler = (batch: readonly PairRequest[]) => number[] | Promise<number[]>;
```

- `pair` is the pair index in the stream of that arm and that stage. A stage with `pairOffset` o asks for pairs o, o + 1, ... in order, with no gap, for each arm.
- The sampler returns one pair score for each request, in request order.
- The pair scores of one arm in one stage must be independent and identically distributed. The engine caller draws the reference power of a pair from a seeded generator (not a fixed cycle), so this holds.
- Two race stages share a pair index of one arm only at different fidelities.
- A held-out stage shares no pair index of an arm with any other stage, at any fidelity. The engine caller uses one pair index space for an arm across fidelities. So pair i at a cheap fidelity and pair i at the target fidelity can share an opening and an army. `checkStreams` refuses such an overlap and has no opt-out: a caller can always pick a higher offset at no cost.
- `confirmFinalists` checks its offset against the race cap only; `checkStreams` does not run on that path. The caller keeps the held-out offset above every earlier stage of the same arm, at any fidelity.

## Stage 1 and 2: the race (`raceStage`)

```ts
export interface StageConfig {
  name: string;
  kind: 'screen' | 'sequence' | 'holdout';
  fidelity: string;
  band: Band;            // screen: the caller gives the band already widened by its margin
  alpha: number;         // family level of the confidence sequences (Bonferroni over the arms of the stage)
  floor: number;         // pairs each arm gets first
  batch: number;         // picks for each open arm in one round
  capPairs: number;      // most pairs for one arm
  budgetPairs?: number;  // most pairs for the stage
  keep?: number;         // most arms that go to the next stage
  pairOffset: number;
  costPerPair?: number;  // relative cost of one pair at this fidelity (default 1)
  judge?: Judge;         // group rule; the default judges each arm alone
  seed: number;
  level?: number;        // holdout: confidence level before the Bonferroni split (default 0.95)
  split?: number;        // holdout: the Bonferroni divisor of the level (default: the number of arms)
  sdFloor?: number;      // holdout: floor of the pair sd (default and minimum 0.5 / sqrt 2)
}
```

- A race stage result records `alpha` (the stage level) and `alphaPerArm` (alpha / K, the level of each confidence sequence).

- Each arm has its own `ConfidenceSequence` at level `alpha / K`, K = the arms at the start of the stage.
- An `AdaptiveMatchmaker` (policy `adaptive`, the stage band, the stage floor) picks the arms of each round. The round size is `batch` times the open arms. The stage sends one sampler batch for each round.
- States: `flagged-high` (the lower bound is above the band), `flagged-low` (the upper bound is below the band), `cleared` (the sequence is inside the band), `undecided`. A decided arm stays decided and gets no more pairs.
- An arm at `capPairs` is retired. The stage ends when no arm is open, or at `budgetPairs`.
- After each round the stage calls the judge with every arm view. The judge may drop arms (state `dropped`, with a reason). The default judge drops nothing.
- Survivors: every arm that is not flagged and not dropped. Order: `cleared` first, then by `|mean - 0.5|`, then by id. `keep` cuts the list.
- A `screen` stage is a filter only. It may lose a good arm (a miss). It can never make a false claim, because each claim rests on the held-out stage alone.
- The false-flag control of one stage: the chance that some arm whose true mean is inside the stage band is flagged is at most `alpha`, for any allocation and any stopping rule.

## Stage 3: held-out confirmation (`holdoutStage`)

- Each surviving arm plays exactly `capPairs` pairs from `pairOffset`. The number is fixed before the stage starts. No arm stops early.
- The interval is the pair-blocked t-interval with the sd floor, at level `1 - (1 - level) / m` for m held-out arms (Bonferroni). A caller may set `split` to a smaller divisor only for an intersection-union claim (see the confirmation below). `IN_BAND`: the whole interval is inside the band. `OUT_OF_BAND`: it is wholly outside. Else `UNRESOLVED`.
- `holdoutInterval(pairScores, level, sdFloor)` is exported. The fixed-sample comparator uses the same function.
- The sd floor is at least `0.5 / sqrt 2`, the pair sd with no draws at a mean of 0.5. `holdoutInterval`, `holdoutStage` and `confirmFinalists` refuse a lower floor. A lower floor lets a short stream of equal pair scores (for example all draws) give a zero-width interval and a false `IN_BAND`. A real sample sd above the floor is still used, so the floor costs power only when draws are common.

## The pipeline and the comparator

- `multiFidelity(arms, stages, sampler)` runs the stages in order and returns each stage result, the held-out rows, the pair and game totals and the cost total (pairs times `costPerPair`).
- `fixedSampleOptimizer(arms, { fidelity, pairsPerArm, top, holdoutPairs, band, level, sdFloor, pairOffset, holdoutOffset }, sampler)` is the old method: every arm plays `pairsPerArm` pairs, the `top` arms nearest 0.5 play the held-out stage. It uses the same held-out code.

## Matched benchmark

**The 4x bar is not met.** The final measurement gives 4.42 against the top-1 comparator, but the lower bound of its 95% interval is 3.954, below 4.

The benchmark compares the two methods on the same planted landscape with the same band, the same held-out size and interval, and the same success rule. The full report and its scripts are in the folder `runs/tools/coev-balance-solver/bench` of the project (`benchmark-final.md`).

Setup:

- Landscape: K arms with planted true means. Pair scores come from a five-cell distribution with 20% draws. The default case has 24 arms: 2 inside the band near 0.5, 4 near the band edges (inside and outside), 18 clearly outside (0.36 to 0.44 and 0.56 to 0.66).
- Solver: one race stage and one held-out stage. The race has alpha 0.05, floor 3000, batch 10, cap 3000, keep 1, and the judge `BENCHMARK_RACING_JUDGE` (`racingJudge` with z 1, early 0.75, minPairs 20, stopAt 2, stopPairs 1000). The held-out stage plays one arm for 1000 pairs at level 0.95 with the sd floor 0.5 / sqrt 2.
- Comparator: the fixed-sample optimizer on the same keyed streams. Every arm plays `pairsPerArm` pairs, and the top 1, 2 or 3 arms play the same held-out stage. The final run used a fast path that the audit checked against `fixedSampleOptimizer`.
- Success of one run: at least one arm gets `IN_BAND` in the held-out stage, and every `IN_BAND` arm is truly inside the band.
- Ratio: the mean total games of the comparator over the mean total games of the solver. All stages count on both sides.
- Rule A: the comparator gets the smallest `pairsPerArm` from 200 to 2000 (step 50) whose success rate reaches the solver's. Rule B: an isotonic fit of the comparator curve, then linear interpolation.
- Interval: a seed bootstrap with 2000 resamples, percentiles 2.5% and 97.5%. A resample with no match counts as an infinite ratio.
- Bar, fixed before the final run: both lower bounds (rule A and rule B) at 4 or more.

Protocol:

- Development seeds: default 4,100,001 to 4,104,000 and c12 4,110,001 to 4,111,000. Eleven solver settings ran on them. The judge above won and was frozen.
- Final seeds, run once with the frozen setting: default 5,000,001 to 5,020,000 (20,000 seeds); a64 5,100,001 to 5,102,000; b24 5,200,001 to 5,202,000; c12 5,300,001 to 5,302,000 (2,000 each).
- The harness reproduces the audit of the old setting exactly: 3.974 (3.365 to 4.833) on seeds 700,001 to 702,000.

Default case, 20,000 final seeds:

| item | value |
|---|---|
| solver success | 0.8877 (0.883 to 0.892) |
| solver games | mean 15,113, median 14,140, maximum 32,240 |
| top 1, rule A | 1350 pairs per arm, ratio **4.42 (3.954 to 5.059)**; 2.6% of resamples below 4 |
| top 1, rule B | 1329 pairs per arm, ratio **4.35 (4.04 to 5.01)** |
| top 2, rule A / rule B | 1.69 (1.53 to 1.70) / 1.58 (1.50 to 1.67) |
| top 3, rule A / rule B | 1.35 (1.35 to 1.35) / 1.28 (1.23 to 1.33) |
| false `IN_BAND`, solver | 0 of 20,000 (95% upper bound 0.00015) |
| false `IN_BAND`, comparator top 1 at its match | 0 of 20,000 |

Other landscapes, 2,000 final seeds each:

| case | solver success | solver games | top 1, rule A | top 1, rule B | top 2, rule B | top 3, rule B | false `IN_BAND`, solver |
|---|---|---|---|---|---|---|---|
| a64 (64 arms, 3 in band) | 0.863 | 21,361 | 9.68 (8.16 to 11.45) | 9.48 (8.05 to 12.37) | 1.83 | 1.47 | 0 |
| b24 (24 arms, 6 in band) | 0.8795 | 21,019 | 4.32 (3.65 to inf) | 4.89 (3.71 to 6.25) | 1.34 | 1.06 | 0 |
| c12 (12 arms, 1 in band) | 0.925 | 7,535 | 1.54 (1.37 to 1.55) | 1.39 (1.28 to 1.51) | no match | no match | 0 |

- Hard case: on c12 the race loses the only in-band arm in 0.9% of seeds. The old setting lost it in 8.8% of the audit's seeds.
- On c12, top 2 and top 3 never reach the solver's success, so they have no match.
- On b24, 32% of the rule A resamples need more than 2000 pairs per arm, so the rule A upper bound is infinite.

What the number means:

- The gain rests on the top-1 handicap. Against top 2 or top 3, the gain is 1.3 to 1.7 on the default case.
- The top-1 comparator curve is flat near the solver's success: 0.889 at 1350 pairs per arm and 0.898 at 4000. The one-arm held-out ceiling is near 0.894. So the ratio mostly measures the last 1% of pick accuracy.
- The ratio of a small seed block is noisy for the same reason. On 40 seeds the audit found a 10% to 90% range of 2.2 to 8.1.

The test (`multi-fidelity.test.ts`):

- It runs the frozen setting on 2000 fixed seeds (6,000,001 to 6,002,000), apart from all seeds above. Block and floor were fixed before its first run.
- It matches the top-1 comparator by rule A. With no match up to 2000 pairs per arm, the ratio counts only as a lower bound.
- It asserts a ratio of at least 3, which the final lower bound of 3.954 supports. The floor of 3 is a regression guard, not a new bar. It also asserts a false `IN_BAND` rate of at most 0.05 for both methods. It does not assert 4.
- It prints the real ratio of its block. That ratio is not the measured gain; the measured gain is the final 4.42 above.
- A check test compares the fast comparator path of the test with `fixedSampleOptimizer` (picks, claims and games).
- A second case counts cost units with a cheap screen fidelity on 40 seeds. It prints games and cost apart and asserts only the false `IN_BAND` rate and the cost split.

## Co-evolution (`coevolution.ts`)

The claim that the solver protects has two parts. A design is **robust** when, for every persona, the subject's mean pair score at the climbed hold is inside the band. In addition, for each neighbour persona, the score at each grid neighbour of the climbed hold is at most `band.hi`. Only the held-out confirmation makes this claim. The race and the duel only choose what the confirmation plays.

Two kinds of adversary exist, and they have different rules:

- **Persona** (a playing style). Both sides of a game use the same persona, so the persona cannot add strength to one side. Each persona is its own arm. The solver never pools personas into one mean. A design fails when one persona arm is flagged.
- **Subject hold** (the price that the subject's search puts on an unspent use). Only the subject side uses it. The solver tunes it for strength: the best hold is the hold that wins a mirror duel, never the hold that brings the score nearer 0.5. The balance verdict of a design is read at the best hold.

```ts
export interface Adversary { id: string; persona: string; hold: string }
export interface CoevOptions<D> {
  designs: readonly D[];                 // the first design is the live design
  designKey(d: D): string;
  personas: readonly string[];           // the first persona is the static baseline bot
  holds: readonly string[];              // ordered hold grid; holds[liveHold] is the live value
  liveHold: number;
  mutateDesign?(parents: readonly D[], rng: () => number, seen: ReadonlySet<string>): D[];
  mutatePersona?(parent: string, rng: () => number): string | null;   // a new persona id near a parent
  generations: number;
  population: number;                    // designs raced in one generation
  band: Band; alpha: number;
  race: Omit<StageConfig, 'name' | 'kind' | 'judge' | 'pairOffset' | 'seed'>;
  duel: { elo0: number; elo1: number; alpha: number; beta: number; batch: number; capPairs: number };
  seed: number;
}
```

One generation:

1. **Hold duel.** For each design that has no best hold yet, the solver climbs the hold grid from the live value. A duel is a mirror match: the subject power on both sides, hold A on one side and hold B on the other, on the baseline persona. A `SprtTracker` with the duel bounds decides it. `H1_PASS` means B is stronger: the climb moves to B. `H0_FAIL` or the pair cap means stay. The climb tries the next higher and the next lower grid value, and stops when no neighbour wins. The sampler gets duel arms with the id `duel|<design>|<holdA>|<holdB>`.
2. **Race.** Arms are design x persona, at the best hold of the design. The arm id is `<design>|<persona>|<hold>`. The race is one `sequence` stage with the robust judge: when one arm of a design is flagged, the judge drops the other arms of that design (reason `design-flagged`).
3. **Design selection.** The worst case of a design is the largest `|mean - 0.5|` over its persona arms (flagged arms count with their mean). Designs with no flagged arm survive, best worst case first. `mutateDesign` fills the population from the survivors.
4. **Adversary selection.** The exploit value of a persona is the mean of `|mean - 0.5|` over the surviving designs. The solver keeps every listed persona (the hall of fame never shrinks). `mutatePersona` may add one new persona near the persona with the highest exploit value; the new persona races in the next generation.
5. The loop ends after `generations`, or when a generation adds no design and no persona.

Output: for each design, its best hold, the duel log and each persona arm (state, pairs, mean, sequence). Each design also gets its worst case and the verdict `robust-candidate` (no arm flagged, every persona arm has at least the floor), `flagged` or `open`. The finalists are the `robust-candidate` designs in worst-case order. The result also records the hold grid (`holds`), the race cap and each race stage's `alpha` and `alphaPerArm`.

The duel uses the pentanomial SPRT because a mirror duel is a centred comparison. The race uses confidence sequences because a band on the score is not centred on a reference.

### Confirmation (`confirmFinalists`)

```ts
export interface ConfirmOptions {
  capPairs: number;                        // fixed held-out pairs of each arm
  pairOffset: number;                      // at least the race cap of the run
  band?: Band;                             // default: the run band; may narrow, never widen
  level?: number;                          // family level of the call (default 0.95)
  neighbourPersonas?: readonly string[];   // default: the first persona only
  sdFloor?: number; batch?: number; costPerPair?: number; name?: string;
}
```

One held-out stage plays, for each finalist:

- every persona at the best hold (role `persona`);
- each neighbour persona at each grid neighbour of the best hold, one below and one above when they exist (role `neighbour`).

The arm id is `<design>|<persona>|<hold>` for both roles. Every arm plays the same fixed pairs `pairOffset .. pairOffset + capPairs - 1`.

How one arm reads (`outcome`):

- persona: `pass` when the interval is inside the band (two-sided), `fail` when it is wholly outside, else `open`;
- neighbour: `pass` when the upper bound is at most `band.hi`, `fail` when the lower bound is above `band.hi`, else `open`. A stronger hold can only push the subject up, so a neighbour below the band is not a failure.

The verdict of a design: `confirmed-robust` when every arm passes, `refuted` when some arm fails, else `unresolved`. Each design lists every arm row with its role, interval and pairs. The result also gives `level`, `armLevel`, `designsSharingLevel` (the number of finalists), the neighbour personas, the band and the held-out stream.

Level. `confirmed-robust` needs every arm of a design to pass, so it is an intersection-union test. When a design is not robust, at least one of its arm hypotheses is false. The design is then confirmed only if that arm passes, and that chance is at most the error of one arm interval. So the arms of one design need no split. Only the D finalists of one call share the error, and each arm interval is at level `1 - (1 - level) / D`. The chance that the call confirms any non-robust design is then at most `1 - level`. The finalists depend only on search data, and the held-out pairs are fresh, so the bound holds for the selected D. `refuted` is a union over arms and has no family control; it is a reading, not a claim.

One run makes one confirmation call on one held-out stream. A second call on fresh pairs would get the full level again, so a caller could shop for a passing call. The result records `designsSharingLevel`, `pairOffset` and `capPairs` so a reader can check this.

### Proof bar of the co-evolution tests (synthetic landscapes)

- Counter-play: a design that is far outside the band against one persona (0.38 or 0.62) is never a finalist; the planted robust design is the first finalist in at least 90% of the seeds.
- Near edge: a design at 0.555 against one persona can be a finalist (the race cannot flag it), but it is never confirmed. The test prints the finalist rate.
- Static overfit: on the counter-play landscape the fixed-sample optimizer with the baseline persona alone picks a non-robust design in most seeds. The test prints both rates.
- Hold honesty: when the planted best hold makes the subject stronger and pushes the score out of the band, the solver reads the verdict at that hold and flags the design. A hold that is nearer 0.5 but weaker never becomes the best hold.
- Claim at the climbed hold: a design is in band at the climbed hold and at 0.555 at the next hold, and the duel misses that hold. It is confirmed in at most 5% of 300 seeds. The test also prints how often the persona arms alone would have confirmed it. A design in band at all three holds is confirmed in most of 300 seeds at 3000 held-out pairs.
- Confirmation level: three finalists each have one arm just above the band (0.5405) and every other arm at 0.5. At 3000 held-out pairs, the chance of any confirmation is at most `1 - level`. The test prints the rate and how often a good arm failed to pass.
- Alpha split: each race stage records `alpha / generations` and `alpha / (generations x K)`; the test asserts both. A null grid (every arm on a band edge) gives a false flag in at most `alpha` plus two standard errors of the seeds.

## Synergy writer (`synergy-canon.ts`)

- `synergyCanon(report, source)` returns `{ canon, skipped }`. `canon` is the object written to the file: `{ schema: 'king-down.synergy/1', source, pairs }`. `skipped` lists each left-out pair with its reason (`not-identified`, `no-estimate`, `name`, `same-key` or `duplicate`); it is not part of the file.
- Flag map: `broken-superadditive` gives `synergy`; `dead-anti-synergy` gives `anti-synergy`; `ok`, `suspect-superadditive` and `suspect-anti-synergy` give `neutral` (a suspect status has no false-positive control). A `not-identified` pair is left out.
- A report id such as `King:Power` becomes the bare canon name `Power`. A pair whose canon pair appears more than once is left out in every copy.
- `estimate` and `interval` are the interaction as a score difference: `1 / (1 + exp(-logit)) - 0.5`, from the logit and its interval. So each value is inside -0.5 to 0.5, and the canon limit of -1 to 1 holds. `n` is the game count of the pair.
- `source.label` names the run. `source.commit` is the commit that played the games, when the run records one.
- Command: `balance-lab-2 synergy ... --canon-json FILE` writes the object beside the other outputs.

## Limits

- A screen at a lower fidelity helps only when the lower fidelity predicts the target fidelity. The caller measures that first. The widened screen band is the caller's protection.
- The robust claim covers only the personas of the run, the climbed hold and its grid neighbours. A stronger hold two grid steps away is not checked. The neighbour check uses only the neighbour personas (default: the baseline bot), so a hold effect that differs by persona is checked only for those personas.
- The duel finds a hold that no grid neighbour beats by `elo1` or more. It is not a global optimum. At 20% draws, `elo1` 40 nElo is about 0.05 in score. So the duel's indifference zone is wider than the band half-width (0.04), and the climb often stays below a stronger hold. The audit measured the miss rate of a stronger neighbour hold by its score shift: 0.01 -> 0.87, 0.02 -> 0.69, 0.03 -> 0.40, 0.04 -> 0.21, 0.05 -> 0.10, 0.06 -> 0.04. On a flat grid the climb makes a false move in about 9% of climbs. The neighbour arms of the confirmation cover a missed stronger hold one step away; `elo1` then sets only the power of the climb.
- Estimates on arms that stopped early are biased toward the side that stopped them. The held-out stage gives the estimate to quote.
