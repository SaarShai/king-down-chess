# Position records for the v2 net (`kdn2/1`)

The TypeScript exporter (`tools/nnue-v2-export.ts`) writes this format. The trainer and the parity
check (`train_nnue_v2.py`, outside this repository, in `runs/tools/nnue-v2/`) read it. The two sides
share no code, so this file is the contract. The design is in [spec.md](spec.md).

A data set is two files: `<name>.bin` (records) and `<name>.json` (meta).

## Record: 144 bytes, little-endian

| Bytes | Type | Contents |
|---|---|---|
| 0–63 | u8 x 64 | the board, a1 = 0. Low 4 bits = piece type 1–15 (0 = empty). Bit 4 = colour (0 White, 1 Black). Ignore the higher bits: a square is empty when its low 4 bits are 0, whatever the rest of the byte holds. |
| 64 | u8 | side to move (0 White, 1 Black; another value is an error) |
| 65 | u8 | flags. Bits 0–1: result for the side to move, 0 loss, 1 draw, 2 win (3 is an error). Bit 2: validation record; the exporter marks whole games, one round of the preset list in each ten rounds. Bit 3: full-search record (playout cap). Bit 4: the result is known (0 in a parity fixture). |
| 66–67 | i16 | search score in centipawns, side to move's view |
| 68 | u8 | White's live king-power row + 1 (0 = none; 1–12, an index into `powers` of the meta file plus 1; a larger value is an error) |
| 69 | u8 | Black's live king-power row + 1 |
| 70–71 | i16 | hold term in centipawns, side to move's view: the unspent powers and cards and the waiting guards, so that `linear + hold` is the search leaf without the net |
| 72 | u8 | rule view: an index into `views` of the meta file |
| 73 | u8 | White's charges (0–8; a larger value is an error) |
| 74 | u8 | Black's charges |
| 75–95 | u8 x 21 | White's unplayed cards, a count for each card of `cards` in the meta file (a hand holds at most 8 cards, so a count above 8 is an error) |
| 96–116 | u8 x 21 | Black's unplayed cards |
| 117–124 | u64 | squares that White attacks (bit s = square s), the control target |
| 125–132 | u64 | squares that Black attacks |
| 133 | u8 | search depth reached |
| 134–135 | i16 | linear evaluation in centipawns, side to move's view |
| 136–139 | i32 | the TypeScript net output for this record (parity fixtures only, else 0) |
| 140–143 | u32 | game number: the exporter's `--game-base` plus the index of the game in the run, so that two runs can merge |

## Meta file

```json
{
  "format": "kdn2/1",
  "recordBytes": 144,
  "count": 10000,
  "hidden": 32, "qa": 16384, "qb": 4096, "scale": 400, "residualMax": 150,
  "cards": ["Freeze", "..."],
  "powers": ["Freeze", "..."],
  "roles": ["leaper", "slider", "shooter", "shover", "chain", "blocker"],
  "homeSignatures": [0, 0, "... 16 type signatures: the ones that `typed` was read against"],
  "views": [
    { "roles": [0, 0, 1, 2, "... 16 role masks, index = piece type"],
      "typed": [false, true, "... 16 booleans: the type row is on"],
      "signatures": [0, 0, "... 16 live type signatures"],
      "flags": 3,
      "rules": { "the rule diff against the default rules": true } }
  ],
  "blob": "base64 of the v2 net (parity fixtures only)",
  "outputsSha256": "sha256 of the i32 outputs, little-endian, in record order (parity fixtures only)"
}
```

`homeSignatures` are the type signatures of the blob that the views were read with: the default-rule
signatures in a data set, the stored signatures of `blob` in a parity fixture. A trainer writes them
into the blob that it exports, so that the net turns the same type rows off as the training did. For
each view and each type `t`: `typed[t]` is true exactly when `1 <= t <= 12` and
(`homeSignatures[t] == 0` or `signatures[t] == homeSignatures[t]`). Flag bit 7 is on when a type row
of 1–12 is off, or when a Workshop design plays. Two data sets merge only when their
`homeSignatures` are equal.

In a data set a view is keyed by its content (roles, typed, signatures, flags). Its `rules` field is
a note for the reader: the rule diff of the first game that made the view, without the kings, hands
and piles (the records carry those).

## How a record becomes net inputs

All sums are integers. `H = 32`. A view is one of two sums: White's and Black's.

For each view `v` (0 White, 1 Black) and each piece (type `t`, colour `c`) on square `s`:

- `relation = (c == v) ? 0 : 1`, `relSq = (v == 0) ? s : s ^ 56`
- type row, when `views[i].typed[t]`: types 1–11 use row `((relation * 11 + t - 1) << 6) | relSq`;
  type 12 uses row `1408 + (relation * 64 | relSq)`; types 13–15 have none
- for each role `r` in `views[i].roles[t]` (bit `r`): rows `1608 + (relation * 6 + r) * 3 + b` for
  `b` = 0, 1, 2 with the factors `1`, `advance`, `centre`
  - `advance = rank(relSq)` when `relation == 0`, else `7 - rank(relSq)`; `rank = relSq >> 3`
  - `centre = 3 - (max(|2 * file - 7|, |2 * rank - 7|) >> 1)`; `file = relSq & 7`

For each view `v` and each side `c` (`relation = (c == v) ? 0 : 1`):

- a live power row `p`: row `1536 + relation * 12 + p`
- card `k` with count `n`: `n` times row `1560 + relation * 21 + k`
- charges `q`: rows `1602 + relation * 3 + b` for `b < min(q, 3)`

For each flag bit `f` of `views[i].flags`: row `1644 + f`, in the two views.

Each view starts from the bias. The output for the side to move `m`:

```
mine = view[m], theirs = view[1 - m]
sum = OUT_B * QA + Σ clamp(mine[i], 0, QA) * OUT_W[i] + Σ clamp(theirs[i], 0, QA) * OUT_W[32 + i]
out = floor((sum * 25 + 2^21) / 2^22)
```

## Blob layout (16-bit integers, little-endian)

| Integers | Contents |
|---:|---|
| 8 | `0x4B32`, 2, 32, 21, 3, 6, 3, 8 |
| 16 | type signatures, index = piece type |
| 1560 x 32 | rows 0–1559, row-major (`row * 32 + i`) |
| 32 | bias |
| 64 | output weights, mine then theirs |
| 1 | output bias |
| 92 x 32 | rows 1560–1651, row-major |

Total 52,985 integers = 105,970 bytes = 141,296 base64 characters. Each integer is in -32767..32767;
-32768 is an error. The signature slots of the types 0–6 are always 0.

## Training target

`base = linear + hold`. `gap = clamp(score - base, -150, 150)`.
`target = lambda * result / 2 + (1 - lambda) * sigmoid(K * (base + gap))`, `K = 0.667 * ln(10) / 400`.
The prediction is `sigmoid(K * (base + out))`, with the net output `out` before the ±150 clamp of the
engine. The loss is the squared difference. This is the target of the v1 powers net (`src/sim/gen.ts`,
`src/sim/powers-net.ts`), with two additions:

- A record whose result is not known (flag bit 4 clear) uses the score part alone: `lambda` is 0 for it.
- A trainer may give the score part of a fast-search record (flag bit 3 clear) a weight below 1. The
  result part keeps the weight 1. The validation loss uses the weight 1 for each record, with the
  result part under the record's own `lambda`.
