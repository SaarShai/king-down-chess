# Net v3: the contract

Net v3 is net v2 plus output weights that depend on the hand and the King power of each side.
This file is the contract between the TypeScript engine (`src/ai/nnue/net-v3.ts`) and the Python
trainer (`train_nnue_v3.py`, outside this repository, in `runs/tools/card-aware-bot-brain/v3/`).
The two sides share no code. Net v2 is [../nnue-v2/format.md](../nnue-v2/format.md) and
`src/ai/nnue/net-v2.ts`. This file names only what v3 adds. The design is in [spec.md](spec.md).

## 1. Why

Net v2 reads the hand, the charges and the King power as rows. Each row adds one fixed vector to a view.
A held card thus moves the number by an amount that the board changes only through the clamp.
Net v3 lets each context feature change the output weights. The value of a board feature then
depends on the cards and the King power that each side holds.

## 2. Rules that do not change

- The training record: `kdn2/1`, 144 bytes, as in net v2. Net v3 reads no new record field.
- The accumulator: the v2 rows, the v2 effective rows, 2 views of 32 integers, the v2 updates.
- The scales: `QA = 16384` (rows, bias), `QB = 4096` (output weights, output bias), `SCALE = 400`.
- The output step: `floor((sum * 25 + 2^21) / 2^22)`.
- The leaf: `linear + clamp(net, ±150) + hold(mine) - hold(theirs)`. The hold prices stay outside the net.

## 3. The context features

Each side has `NF = 36` context features (`net3Features`). They are the v2 context of that side (`net2CtxOf`):

| f | Feature | Value |
|---|---|---|
| 0..11 | live King power, index in `NET_POWERS` | 1 when that power is live, else 0 |
| 12..32 | card, index in `NET2_CARDS` | the count of unplayed copies |
| 33..35 | charge bucket k = f - 33 | 1 when `min(charges, 3) > k`, else 0 |

`x[side][f]` is the value of feature `f` for `side`.

## 4. The output of net v3

Let `m` be the side to move and `o` the other side. Let `a[i]` and `b[i]` be the clamped views of
`m` and of `o` (each in `0..QA`), as in net v2.

```
w[j]  = OUT_W[j] + Σ_f x[m][f] * OC[(0 * NF + f) * 64 + j] + Σ_f x[o][f] * OC[(1 * NF + f) * 64 + j]     (j = 0..63)
bias  = OUT_B    + Σ_f x[m][f] * OCB[0 * NF + f]           + Σ_f x[o][f] * OCB[1 * NF + f]
sum   = bias * QA + Σ_i a[i] * w[i] + Σ_i b[i] * w[32 + i]                                                  (i = 0..31)
out   = floor((sum * 25 + 2^21) / 2^22)
```

- Relation 0 = the side to move holds the feature. Relation 1 = the other side holds it.
- `j < 32` weighs the view of the side to move. `j >= 32` weighs the other view.
- `OC` and `OCB` are 16-bit integers at the scale `QB`.
- With no hand and no King, each `x` is 0. Then `w = OUT_W`, `bias = OUT_B`, and the output is the v2 output, bit for bit.

**Ranges.** `w[j]` and `bias` are sums of 16-bit integers; they live in 32-bit integers. `sum * 25`
must stay below `2^53` in size, so that a JavaScript number holds it exactly. The trainer checks the
largest `|sum * 25|` on its data and refuses a net that passes `2^52`. The accumulators stay 32-bit as in v2.

**The bound in the engine.** A side holds at most `HAND_MAX = 8` cards, one live power and 3 charge
buckets, so `Σ_f x[side][f] <= 12`. Then `|w[j]|` and `|bias|` are at most `32767 * (1 + 2 * 12) = 819,175`.
`|sum| <= 16384 * 65 * 819,175 = 872,388,608,000`, and `|sum * 25| <= 21,809,715,200,000 < 2^45`.
Each partial sum is an integer below that bound, so each step is exact.

## 5. The blob

16-bit integers, little-endian, base64.

| Integers | Content |
|---|---|
| 0..7 | header: `0x4B33`, `3`, `32` (hidden), `36` (NF), `H2`, `0`, `0`, `0` |
| 8..52,992 | a whole v2 blob: its 52,985 integers, with its own v2 header |
| next 4,608 | `OC`: `2 * NF * 64`, index `(rel * NF + f) * 64 + j` |
| next 72 | `OCB`: `2 * NF`, index `rel * NF + f` |
| next, only when `H2 > 0` | the second accumulator, section 7 |

With `H2 = 0` a blob has 57,673 integers = 115,346 bytes = 153,796 base64 characters.

- A v2 blob embeds into v3 with `OC = 0` and `OCB = 0` (`embedV2`). That net gives the v2 number on each state.
- The loader (`loadNet3`) refuses a wrong length, magic, version or dimension. It also refuses `H2` above 0, the integer -32768, and an embedded blob that the v2 loader refuses.
- `setEvalParams` sends each blob with the v3 magic and no v1 length to `loadNet3`. Such a blob
  loads as v3 or throws. It is never read as v1 or v2.
- The TypeScript file that holds a v3 blob is at most 154,600 bytes (`NET3_SOURCE_MAX`,
  `net3Source`): `/** Net v3 weights (docs/specs/nnue-v3/format.md). NOTE */`, `NET3_KIND`, a blank
  line, `NET3_B64`. The note may hold at most 675 bytes.

## 6. Training

- Start: `v21-700k-full` (a v2 blob), embedded.
- Groups. The v2 group `v1rows` splits into `board` (rows 0..1535) and `powers` (rows 1536..1559). New group `oc` (`OC` and `OCB`).
- Trained: `powers`, `cards`, `charges`, `oc`. Frozen and bit-equal in the export: `board`, `bias`, `out`, `roles`, `rule`.
- The browser net `cards-mix-lr1e-4` trains less (`--train cards,oc --oc-features cards`): only the 42 card rows (21 cards for each side), and
  the `OC` and `OCB` rows of the card features (f = 12..32). `powers` and `charges` stay bit-equal to the start net, and
  the `OC` and `OCB` rows of the King power features and of the charge features stay 0. So each state with no unplayed
  card on either side gives the start net's number, also when a King power or a charge is live. A net that trains
  `powers`, `charges` or their `oc` rows must pass a Powers gate cell (spec.md).
- Each trained group is live only when a hand or a King exists. Thus a net trained this way gives
  the start net's number on each record with no hand and no King, bit for bit. The trainer proves
  this on its data after the export and refuses the net when one such record differs.
- Target, loss, playout cap and validation: as in net v2.

## 7. Second accumulator (trainer option, screen only)

A small second accumulator can give the net board features of its own for card play. It is a
trainer option (`--h2 N`, default 0). The engine does not implement it: `loadNet3` refuses `H2 > 0`.
It comes to the engine only when the screen of the plan says so.

- `H2` hidden integers for each view. Rows: one row of `H2` for each v1 board row and Ogre row (1,536 rows), indexed as the v2 type rows. It has no role rows and a bias of `H2`.
- A view of the second accumulator = its bias + the rows of the typed pieces. Clamp to `0..QA`.
- It has no base output weights. Its output weights are `OC2[(rel * NF + f) * 2 * H2 + j]` only,
  summed over the live context features as in section 4. So its share of the output is 0 when no hand and no King exists.
- Blob block after `OCB`: rows (`1536 * H2`), bias (`H2`), `OC2` (`2 * NF * 2 * H2`).

## 8. Parity

`tools/nnue-v3-parity.ts` writes a fixture of `kdn2/1` records with the v3 output in bytes 136..139. The meta holds a v3 blob with a random `OC` and `OCB`. It takes the records and views of the v2
fixture (`tools/nnue-v2-export.ts`). The trainer computes each output from the blob and the record
bytes alone, in integers, and must give the same number on each record. The tool also writes two
copies with a planted fault: one `OC` weight negated (`-fault-oc`), one more card in one record
(`-fault-card`). Each must give mismatches.
