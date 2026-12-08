# Co-evolution balance solver

Status: ready-for-agent (branch `lab/coev-balance-solver`; not pushed; proposals only)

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
- Two stages never share a pair index of one arm at one fidelity: the held-out stage uses an offset that no search stage reaches.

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
  level?: number;        // holdout: confidence level of each interval (default 0.95)
  sdFloor?: number;      // holdout: floor of the pair sd (default 0.5 / sqrt 2)
}
```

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
- The interval is the pair-blocked t-interval with the sd floor, at level `1 - (1 - level) / m` for m held-out arms (Bonferroni). `IN_BAND`: the whole interval is inside the band. `OUT_OF_BAND`: it is wholly outside. Else `UNRESOLVED`.
- `holdoutInterval(pairScores, level, sdFloor)` is exported. The fixed-sample comparator uses the same function.

## The pipeline and the comparator

- `multiFidelity(arms, stages, sampler)` runs the stages in order and returns each stage result, the held-out rows, the pair and game totals and the cost total (pairs times `costPerPair`).
- `fixedSampleOptimizer(arms, { fidelity, pairsPerArm, top, holdoutPairs, band, level, sdFloor, pairOffset, holdoutOffset }, sampler)` is the old method: every arm plays `pairsPerArm` pairs, the `top` arms nearest 0.5 play the held-out stage. It uses the same held-out code.

## Matched benchmark (the 4x proof)

The benchmark compares the two methods on the same planted landscape with the same band, the same held-out size and interval, and the same success rule.

- Landscape: K arms with planted true means. Pair scores come from a five-cell distribution with a realistic draw share. The default case has 24 arms: 2 inside the band near 0.5, 4 near the band edges (inside and outside), 18 clearly outside (0.36 to 0.44 and 0.56 to 0.66).
- Success of one run: at least one arm gets `IN_BAND` in the held-out stage, and every `IN_BAND` arm is truly inside the band.
- The comparator gets the smallest `pairsPerArm` (from a fixed grid) whose success rate over the seeds is at least the success rate of the solver. Then the ratio is (mean total games of the comparator) / (mean total games of the solver). All stages count on both sides.
- Bar: ratio at least 4 on the default case, false `IN_BAND` rate of both methods at most 0.05, at least 40 seeds. The test prints the real ratio. If the real ratio is below 4, the test fails; the bar does not move.
- A second case counts cost units with a cheap screen fidelity, and reports games and cost apart.

## Co-evolution (`coevolution.ts`)

The claim that the solver protects: a design is **robust** when, for every persona, the subject's mean pair score at the subject's best hold is inside the band.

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

Output: for each design its best hold, the duel log, each persona arm (state, pairs, mean, sequence), the worst case, and the verdict `robust-candidate` (no arm flagged, every persona arm has at least the floor), `flagged` or `open`. The finalists are the `robust-candidate` designs in worst-case order. A caller confirms the finalists with one held-out stage over every persona arm of each finalist. A finalist is **confirmed robust** only when every persona arm is `IN_BAND`.

The duel uses the pentanomial SPRT because a mirror duel is a centred comparison. The race uses confidence sequences because a band on the score is not centred on a reference.

### Proof bar of the co-evolution tests (synthetic landscapes)

- Counter-play: a design that is inside the band against the baseline persona and outside it against one other persona is never a finalist; the planted robust design is the first finalist in at least 90% of the seeds.
- Static overfit: on the same landscape the fixed-sample optimizer with the baseline persona alone picks the non-robust design in most seeds. The test prints both rates.
- Hold honesty: when the planted best hold makes the subject stronger and pushes the score out of the band, the solver reads the verdict at that hold and flags the design. A hold that is nearer 0.5 but weaker never becomes the best hold.
- A null grid (every arm on a band edge) gives a false flag in at most `alpha` plus two standard errors of the seeds.

## Synergy writer (`synergy-canon.ts`)

- `synergyCanon(report, source)` returns `{ schema: 'king-down.synergy/1', source, pairs }`.
- Flag map: `broken-superadditive` gives `synergy`; `dead-anti-synergy` gives `anti-synergy`; `ok`, `suspect-superadditive` and `suspect-anti-synergy` give `neutral` (a suspect status has no false-positive control). A `not-identified` pair is left out.
- `estimate` and `interval` are the interaction as a score difference: `1 / (1 + exp(-logit)) - 0.5`, from the logit and its interval. So each value is inside -0.5 to 0.5, and the canon limit of -1 to 1 holds. `n` is the game count of the pair.
- `source.label` names the run. `source.commit` is the commit that played the games, when the run records one.
- Command: `balance-lab-2 synergy ... --canon-json FILE` writes the object beside the other outputs.

## Limits

- A screen at a lower fidelity helps only when the lower fidelity predicts the target fidelity. The caller measures that first. The widened screen band is the caller's protection.
- The robust claim covers only the personas and the hold grid of the run.
- The duel finds a hold that no grid neighbour beats by `elo1` or more. It is not a global optimum.
- Estimates on arms that stopped early are biased toward the side that stopped them. The held-out stage gives the estimate to quote.
