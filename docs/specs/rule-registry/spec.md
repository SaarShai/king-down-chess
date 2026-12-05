# Rule registry, game configuration and Day-0 priors

Status: in build on the branch `lab/ultra-rule-registry`. Lab work: no merge, no deploy.

## Problem

- A new piece or card needs edits in 12 or more files.
- Three surfaces (the Play page, the Match setup, the Lab) each hold their own copy of the pool, the card list, the always-on powers, the default kings and the evaluator.
- The rules are one module-level object, `RULES`. Two rule variants in one thread can collide.
- A piece with no fitted table gets a table of zeros. A changed piece keeps the value of the old piece.

## Limits that this work keeps

- A piece type is 4 bits and all 15 slots are in use. Slot `T` is the one slot that a new piece can use: a Workshop design plays there (`RULES.design`). Thus one new piece plays in one game.
- `engine.ts` and `rules.ts` do not import the registry. The legacy tables stay. Tests hold the registry equal to each one.
- `registry.ts` and `game-config.ts` import nothing from `src/ai/`.
- The hot paths (`canCapture`, `isAttacked`, `genPiece`, `evaluateBoard`) keep their signatures and read `RULES` as before.
- A card or a king power still needs engine code for its effect. The registry holds its facts and proves the table rows; it does not make the effect.

## Modules

### `src/rules/registry.ts`

One descriptor for each piece, king, king power and card. Plain frozen data and pure functions.

```ts
type PieceStatus = 'chess' | 'pool' | 'lab' | 'custom';
interface MoveAtoms { squares: readonly Square[]; lines: readonly Dir[]; rules: readonly Rule[] } // Workshop words (src/rules/design.ts)
interface PieceDescriptor {
  id: string;                    // 'ogre'
  name: string;                  // the engine name, lower case
  letter: string;                // the FEN letter of the slot; a custom piece gives its display letter
  type: PieceType | null;        // the engine slot; null: a custom piece that plays in slot T
  status: PieceStatus;
  atoms: MoveAtoms;              // movement and capture atoms under the default rules
  atomsCover: 'exact' | 'partial'; // exact: the atoms give every pseudo-legal move; partial: a hook adds engine moves
  hooks: readonly PieceHook[];   // rule-hook tags in docs/MATRIX.md words
  ruleKeys: readonly (keyof Rules)[]; // the Rules fields that change this piece
  ui: { label: string; icon: string | null; art: string | null; body: Body | 'token' };
  canon: { hashSlot: number; netInput: number | null; poolCount: number; promotion: boolean; morph: boolean; returnable: boolean; spentLetter: string | null };
  eval: { value: number; table: 'fitted' | 'auto' | 'term' | 'king' }; // value: shipped centipawns
}
```

- `PIECES` (15, in type order), `pieceOfType`, `pieceOfLetter`, `pieceOfId`.
- `KINGS_LIST`, `POWERS_LIST`, `CARDS_LIST`: `KingDescriptor`, `PowerDescriptor`, `CardDescriptor`. A power holds its king, slot, move tag, uses rule, tier, its `POWERS_BALANCED` fields and its rule keys. A card holds its kind, move tags, hash slot (its `ALL_CARDS` index), release state (`fairBand`, `released`, `lab`), display name and variant parent.
- `FAIR_BAND` (11, a const tuple), `RELEASED_DEAL` (21, deal order), `ALWAYS_ON_POWERS` (5).
- `definePiece(input)`: checks and freezes a new descriptor. `registerPiece(input)`: `definePiece` and add to the run-time list; refuses a used id. `unregisterPiece(id)`, `customPieces()`.
- `designOf(piece)`: compiles the atoms to a `DesignSpec` with a share code (`designCode`), so the name, the transcript and `parseRule('design=…')` work. It throws on what `limit`, `empty` or `parseDesign` refuses.
- `rulesWithPiece(piece, base?)`: `{ ...base, design: designOf(piece) }`.
- The atoms of the 11 Workshop presets come from `PRESETS` (`src/workshop/model.ts`); do not copy them.

### `src/rules/rule-context.ts`

- `withRules(over, fn)`: save `RULES`, `setRules(over)`, run `fn(RULES)`, restore in `finally`. Synchronous only: a thenable result throws after the restore. A throw in `setRules` restores too. Calls nest.
- `withRules` and `RuleContext` refuse a key that is not a `Rules` field, so a scope leaves no stray key in `RULES`.
- `RuleContext`: an immutable owner of one rule variant. Fields: `id` (a stable text digest of the rule difference and the options), `rules` (frozen), `options`. `run(fn)` enters the rules and each registered scope, runs `fn`, and leaves in reverse order.
- `registerContextScope(name, enter)`: a module with its own module-level state (the evaluation) joins a context. `enter(context)` returns its restore function. `rules/` does not import `ai/`.
- `ruleSignature(rules, keys)`: a text key of the named fields, for a cache that depends on rules.
- `tools/game-boundary.test.ts`: product files must not import `withRules`, `RuleContext` or `registerContextScope`.

### `src/rules/game-config.ts`

One source for the deals, modes, kings and evaluator defaults.

- `CANON`: pool, classic army, chess pool, new piece letters, hand size 4, fair band, released deal, always-on powers, seat kings (Spirit with Mercy, Shadow with Darkness), modes, levels, base rules (`POWERS_BALANCED`), lab base rules.
- `SURFACES`: the named differences between `play`, `match` and `lab` (evaluator, first level, the two-new-types draw filter, the March filter, the rules of the army draw, the search budget). These differences are facts of today. This work keeps each one; a change is an owner decision.
- `gameConfig(surface)`: the factory. It gives `rules(mode, kings, hands)`, `baseRules(kings, hand, preset)`, `kingChoices(mode)`, `dealPool`, `dealHand`, `drawArmy`, `seatKing`, `profile`.
- The existing exports of the three surfaces delegate to it, with no change of behaviour: `rulesOf`, `kingChoices` and the hand deal of the Play page; `ALWAYS_ON`, `draw` and `defaultChoice` of the Match setup; the rule composition of the Match worker and of `online/launch.ts`; `FAIR_BAND`, `SHIPPED_POOL`, `ALWAYS_ON` and `BASE_RULES` of the Lab; `FAIR_IDS` of `content/cards.ts`; `PRODUCT_EVALUATORS` of `eval.ts`.

### `src/ai/auto-priors.ts`

A Day-0 material value and a 64-square table for a piece, from its reach graph.

- Reach graph: for each square, the engine's own generator (`genPiece`) gives the moves of a White piece on (a) the empty board and (b) seeded sample boards with a fixed occupancy profile by rank. The probe runs in a canonical rule set: the default rules plus the piece's own rule keys (and the design, for slot T). Thus the graph is a pure function of the piece and its rule keys, and a changed piece gets its own graph.
- Features, as means over squares and samples: quiet moves, captures by moving, captures in place, captures that remove the mover, swaps and shoves, the share of the board that the piece cannot reach.
- Value: pawn = 100 by definition. Other pieces: a linear model of the features with frozen weights. `fitPriorWeights()` fits them by ridge least squares to the fitted pieces (N B R Q A L G M S); a test holds the frozen weights to the fit and prints the leave-one-out error.
- Table: mobility by square, minus its mean, scaled by one constant, averaged with its left-right mirror, rounded to integers and clamped.
- `autoPriorOfType(type)`, `autoPriorOf(piece, rules?)`, `autoPriorTable(rules?)`, `autoPst(type)` (memo by rule signature).

### `src/ai/eval.ts` wiring

- A piece with `eval.table: 'auto'` (ogre, catapult, reaver, a design in slot T) reads its auto table in the evaluation. A table goes stale when one of the piece's rule keys changes; a compare of those keys finds this.
- The compare does not run at a search node: it costs about half of one evaluation. `syncAutoTables` points `PST[O]`, `PST[C]`, `PST[V]` and `PST[T]` at the tables in force, and the node reads `PST[t]` as before. The sync runs at each entry where the rules can have changed: each search, `setEvaluator`, `setEvalParams`, the entry of a `RuleContext`, and `evaluate`, `evaluateBoard` and `evalBoard` for a board that holds such a piece. `evalBoardAcc`, the leaf of a running search, reads without a sync.
- With zero tables installed, a depth-6 search gives the same node count as the base commit, at the same speed.
- The Templar keeps its zero table and its capital term. A fitted piece keeps its fitted table.
- The linear evaluation always reads the Day-0 Ogre table. The linear part of a net leaf (the residual evaluator) reads a zero Ogre table: the net is trained against it. A board that the net cannot see falls back to the linear evaluation and is scored exactly as the linear evaluator scores it.
- Material values do not change: the shipped values stay, and `worthOf` still sets the value of a design. A lab run asks for Day-0 values through `setPieceValues` or `EvalParams.values`.
- `EvalParams.auto?: { pst: Record<string, number[]> }`: an installed table for a letter outside `PST_LETTERS` wins over the auto table. `evalParams()` gives it only when one is installed; `setEvalParams` restores it.
- `evalVector` in `src/sim/tune.ts` reads the same table (the two are held equal bit for bit).

### `src/ai/auto-priors-calibrate.ts`

A small logistic regression that refines Day-0 values from a self-play sample.

- Model: P(White wins) = sigmoid(K x ln 10 / 400 x (material difference by the values + a fixed offset from the rest of the linear evaluation)).
- Loss: cross-entropy plus an L2 pull to the priors. The pawn stays 100. Full-batch damped Newton steps with a halving line search; deterministic.
- `sampleSelfPlay` plays at most 20 games on this machine with the linear evaluator and keeps quiet positions.

## Proof

- `src/rules/registry.test.ts`: each legacy table equals the registry (order too, where order is a hash slot); the atoms of each `exact` piece give the engine's moves on random boards; a `partial` piece's atoms give a subset; one new descriptor plays legal Bot games for both colours.
- `src/rules/rule-context.test.ts`, `src/rules/game-config.test.ts`: restore, nesting, two variants in turn, and equality with each legacy export.
- `src/ai/auto-priors.test.ts`: knight < bishop < rook < queen in each leave-one-out fit; values of the beast, archer, ogre and a new piece in a stated band; table symmetry and integers; a changed Ogre gets a changed table; the evaluation restores after a context.
- `src/ai/auto-priors-calibrate.test.ts`: planted values come back from synthetic data.
- The full `npm test` exits 0.
