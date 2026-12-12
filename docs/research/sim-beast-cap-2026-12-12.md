# Beast chains: up to three captures vs unlimited

12 December 2026. Fixed-depth bot games only.

In the unlimited field, Beasts captured four or more pieces at once in about
**one game in ten**. No such move survived the cap, even through Control. The
field results do not establish a shift in decisiveness, White score or any
individual king power. The price comparison is less settled: depth 3 suggests
little change; depth 4 points to a potentially weaker Beast but narrowly includes
no change. Keep the current **434 cp** bot weight. Before any repricing, run a
larger depth-4 odds and pawn calibration experiment.

## Two paired experiments

Both use the simulator’s `playGame`, `ruleBase: 'product'`, four seeded random opening
plies, fixed-depth linear search on both sides and unchanged weights. Both keep
`beastChains=true`. The only treatment is `beastChainMax=0` (the live game at
`be3db0818`) vs `3` (including the first capture). The default shared hand is four
of Play’s eleven fair-band cards. A random king draw samples the king first, then
one of its powers legal with cards: March has probability 1/3, Holy Light, Mercy,
Darkness and Death Touch 1/6 each. This is not a forecast of player choices.

- **Field:** deal both kings, then one shared hand and the same legal Play back rank
  for both sides. Include armies with no Beast. Reverse the powers between colours.
  Each leg reuses the same arrangement, kings, hand and opening seed across treatments.
  Reverse legs use the same seed too, except identical-power mirrors get a second
  opening to avoid counting the same game twice. Seed 126, 320 starts at depth 3
  and the first 64 again at depth 4. Do **not** pool the depths. Play to a rules
  ending, with a 600-ply safety stop; no engine adjudication.
- **Price:** `valueSpecs` replaces one knight on the b-file with a Beast on an
  otherwise ordinary chess back rank, then reverses which colour gets the Beast.
  The kings stay attached to their seats: as in Play’s default deal, White has
  Spirit/Mercy, Black a random king and power. Use the same hand and opening stream
  on both legs and both arms. The values experiment uses the normal throughput
  settings: resign at 600 cp for three consecutive plies of the same sign, draw
  within 20 cp for eight plies after ply 68, safety stop at 300. Those are not
  the field’s natural results.

## Field results

Differences are cap minus unlimited. Pointwise 95% intervals use the standard error
of the paired differences **by starting deal**, grouping both colours, with the
simulator’s small-sample t correction. Rates are per game. White scores 1/½/0
for a win/draw/loss; a safety stop is neither a draw nor a win. A dash means
there was no sample variation to estimate an interval, not proof of zero risk.

| Depth | Metric | Unlimited | Up to 3 | Paired change ±95% |
|---|---|---:|---:|---:|
| 3 | Decisive | 546/640 (85.31%) | 541/640 (84.53%) | −0.78 ± 2.02 pp |
| 3 | Draws | 94/640 (14.69%) | 99/640 (15.47%) | +0.78 ± 2.02 pp |
| 3 | White score | 52.97% | 53.20% | +0.23 ± 2.55 pp |
| 3 | Mean plies | 138.84 | 141.15 | +2.31 ± 3.39 |
| 3 | 600-ply stops | 0 | 0 | — |
| 4 | Decisive | 105/128 (82.03%) | 103/128 (80.47%) | −1.56 ± 4.96 pp |
| 4 | Draws | 23/128 (17.97%) | 25/128 (19.53%) | +1.56 ± 4.96 pp |
| 4 | White score | 53.52% | 55.86% | +2.34 ± 6.36 pp |
| 4 | Mean plies | 146.48 | 153.37 | +6.89 ± 9.50 |
| 4 | 600-ply stops | 0 | 0 | — |

At depth 3 all 320 armies were distinct; 164 contained a Beast. The move list
changed in 200 of 640 games and the score changed in 99. A change can appear
before the fourth capture: the bot searches different future continuations.
At depth 4, 32 of 64 armies contained a Beast. Lines changed in 47 games and
scores in 22. Both depths point toward slightly longer games, but the intervals
include no change. The smaller depth-4 sample cannot resolve a few percentage
points of difference in White score or decisiveness.

### How often the rule mattered

One Beast capture move can remove several pieces. Count a chain when a Beast
actually captures two or more in one move. The histogram includes singles; a
Control loan to another piece is counted separately.

| Depth and arm | Beast capture moves | Moves/game | Chains | Games with chains | Captures per move : count |
|---|---:|---:|---:|---:|---|
| 3 unlimited | 696 | 1.087 | 214 | 164 | 1:482, 2:108, 3:37, 4:22, 5:14, 6:14, 7:5, 8:5, 9:8, 10:1 |
| 3 up to 3 | 733 | 1.145 | 230 | 165 | 1:503, 2:120, 3:110 |
| 4 unlimited | 161 | 1.258 | 48 | 39 | 1:113, 2:30, 3:6, 4:4, 5:2, 6:3, 9:2, 10:1 |
| 4 up to 3 | 163 | 1.273 | 46 | 34 | 1:117, 2:22, 3:24 |

At depth 3, Beasts captured four or more pieces 69 times in 64 games. Multi-capture
Control loans: 2:3, 5:1, 11:1 before; 2:1, 3:5 after. The paired change in
physical Beast capture moves per game was +0.058 ± 0.087.
At depth 4, the unlimited arm had 12 chains longer than three in 12 games.
Neither arm had a multi-capture Control loan. Beast capture moves per game
changed by +0.016 ± 0.249.

### King powers

Score for the named power against the others, both colours, excluding mirror
matchups. These are exploratory, unadjusted comparisons, not a power ranking.

| Power | Depth 3 starts | Unlimited → up to 3 | Change ±95% | Depth 4 starts | Unlimited → up to 3 | Change ±95% |
|---|---:|---:|---:|---:|---:|---:|
| March | 134 | 0.494 → 0.509 | +0.015 ± 0.039 | 29 | 0.517 → 0.552 | +0.034 ± 0.094 |
| Holy Light | 93 | 0.500 → 0.513 | +0.013 ± 0.040 | 22 | 0.534 → 0.489 | −0.045 ± 0.081 |
| Mercy | 84 | 0.417 → 0.405 | −0.012 ± 0.052 | 23 | 0.435 → 0.402 | −0.033 ± 0.099 |
| Death Touch | 86 | 0.573 → 0.576 | +0.003 ± 0.050 | 16 | 0.547 → 0.563 | +0.016 ± 0.133 |
| Darkness | 107 | 0.514 → 0.491 | −0.023 ± 0.044 | 20 | 0.475 → 0.500 | +0.025 ± 0.113 |

## Value against a knight

Use the [September conversion](sim-beast-all8-2026-09-17.md) for a common scale:
`3.16 + Elo(Beast score) / 64`, with `Elo(p) = 400 log10(p / (1 − p))`.
September’s **4.34 ± 0.42** is historical, not the control in this experiment.
Interval widths use the per-pair score distribution and the slope of the Elo
conversion. For the change, use both arms on each matched start, not independent
error bars. The 64 Elo/pawn scale is held fixed.

| Depth and arm | Colour pairs | Beast score | Beast Elo ±95% | Implied pawns ±95% | Safety stops |
|---|---:|---:|---:|---:|---:|
| 3 unlimited | 208 | 61.18% | +79.0 ± 34.3 | 4.39 ± 0.54 | 1/416 |
| 3 up to 3 | 208 | 61.78% | +83.4 ± 32.9 | 4.46 ± 0.51 | 0/416 |
| 4 unlimited | 56 | 71.43% | +159.2 ± 67.6 | 5.65 ± 1.06 | 0/112 |
| 4 up to 3 | 56 | 64.73% | +105.5 ± 68.4 | 4.81 ± 1.07 | 0/112 |

Depth 3: the change was **+0.07 pawn** (95% interval −0.25 to +0.39).
Of 208 pairs, 28 scored higher for the Beast and 23 lower, a difference of
+0.60 ± 2.80 percentage points. Unlike the field’s natural endings, the price
run counts a safety stop as half a point, as in the simulator’s value experiment.

Depth 4: **−0.84 pawn** (−1.71 to +0.03). Five pairs improved and 12 fell,
for a score change of −6.70 ± 7.01 points. With only 56 pairs, this is a
warning worth following up, not confirmation of a price cut. Both depth-4
point estimates extrapolate beyond a 1.5-pawn advantage over a knight. The
unlimited odds arm actually played a Beast capture longer than three in 24/416
games at depth 3 and 1/112 at depth 4, versus none with the cap.

### Calibration sensitivity

Separately measured one pawn at each depth. Give pawn odds on every file equally,
reverse colours and score the side with the full army. The two arms share this
calibration: there is no Beast on either side, standard promotion cannot create
one and the hand cannot introduce one. Pair means are stratified by missing file.
The fresh-scale intervals are Fieller ratios, including the uncertainty of the
denominator. A nonpositive or weak denominator (≤20 Elo, or an interval spanning
zero) is not used to quote a price. Treat premiums outside the [1.5-pawn linear
range](../SIM-PLAN.md) as extrapolations.

| Depth | Pawn odds games | Elo per pawn ±95% | Unlimited (95%) | Up to 3 (95%) | Paired change (95%) |
|---|---:|---:|---:|---:|---:|
| 3 | 832 | 41.1 ± 23.0 | 5.08 (4.10–7.82) | 5.19 (4.20–8.03) | +0.11 (−0.45 to +0.77) |
| 4 | 224 | 34.2 ± 38.2 | — | — | — |

The smaller measured denominator inflates both depth-3 premiums beyond the
linear range, and its uncertainty makes the absolute values imprecise.
At depth 4, the interval for a pawn crosses zero. There is no defensible
freshly calibrated depth-4 price; the fixed-scale figures above are a
sensitivity check, not calibrated absolute prices.

## Reproduction

Run from the game repository on a compute worker, not a laptop. Use an empty output
folder. The reports are JSON; raw per-game files stay outside Git.

```sh
out=$(mktemp -d)
tsx=node_modules/.bin/tsx
"$tsx" sim/beast-cap-field.ts --depth 3 --seed 126 --starts 320 --workers 4 > "$out/d3.jsonl"
"$tsx" sim/beast-cap-field.ts --depth 4 --seed 126 --starts 64 --workers 4 > "$out/d4.jsonl"
"$tsx" sim/beast-cap-field.ts --report "$out/d3.jsonl"
"$tsx" sim/beast-cap-field.ts --report "$out/d4.jsonl"
"$tsx" sim/beast-cap-odds.ts --depth 3 --seed 77 --pairs 208 --workers 4 --out "$out"
"$tsx" sim/beast-cap-odds.ts --depth 4 --seed 79 --pairs 56 --workers 4 --out "$out"
```

The field uses `mulberry32((126 * 1000003 + i * 7919) >>> 0)` for deal `i` and
draws the opening seeds from the same stream. Odds uses `buildJobs`, with a
separate deal stream `mulberry32(job.seed ^ 0x5f3759df)` and the next run seed
for calibration (78 and 80). The dealer parity test compares with Play.

The games used the change to generation and search on top of `be3db0818`, before
the later work on saved games, Workshop pieces and multi-action lab rules. None of
those variants is in the sampled deals. Replayed all 217,575 actions in the 1,536 field
games on the integrated engine, checking every outcome and capture histogram.
Reran 24 depth-3 and 8 depth-4 field games (including the searched node counts),
plus 64 pricing/calibration games at each depth. All 160 matched.
