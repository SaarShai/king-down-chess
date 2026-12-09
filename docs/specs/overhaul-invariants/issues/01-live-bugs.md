# Live rule, search and board regressions

Type: task

Status: resolved

Repair the twelve counterexamples on `61eb21dec`. Preserve shared replay codes, archived games and the legacy wire FEN.

## Evidence

The seeded properties cover all ten historical bug families. Seed 1262764872 exercises 216 games, 864 actions, all twelve king powers and all twenty-one dealt cards. The suite also uses GrowthB and checks 36 complete transcript round trips.

The sparse-board prover checks 225 support-piece pairs, 4,042 boards and 44,296 legal continuations. The opening prover checks 1,902 transitions across 54 phases. The resource prover checks 960 card and Guard positions. Its three-ply controls reach 34 mates.

The fault run detects all sixteen planted faults. Each one-move witness passes on the clean engine and fails on its mutated engine.

Type checking and the requested test selections pass. The 45 property tests take 4.337716 seconds. The bounded prover takes 1.626966 seconds with type checking run separately.

The flipped-board sample is ready for owner review. [Full-resolution board render](../proofs/flipped-paladin.png)
