# Bot Brain net v3: output weights that read the hand and the King power

Status: ready-for-human

Branches `feat/card-aware-bot-brain` and `feat/nnue-v3-powers-fix`. The contract is [format.md](format.md). The browser Bot of this
branch plays a v3 net (section "The browser net of this branch"). The match server, the plugin
runtime and the Node tools stay on net v1, as before.

## Why

Net v2 reads the cards, the charges and the King power as rows. Each adds one fixed vector to a
view, so a held card changes the number by the same amount on most boards. Net v3 lets each
context feature move the 64 output weights and the output bias. A card can then change what a
board feature is worth.

## Decisions

1. **v2 is the base.** A v3 blob holds a whole v2 blob. Its accumulator rows are the rows of that v2
   net, and `loadNet3` loads them through `loadNet2`. `embedV2` gives a v3 blob with `OC = OCB = 0`.
   That net gives the v2 number, bit for bit, on each state.
2. **The header selects the net.** A blob with the v3 magic (and no v1 length) loads as v3 or
   throws. `netVersion()` is then 3, and `activeNetB64()` is the v3 text. v1 and v2 do not change.
3. **No context, no change.** With no hand and no King each context feature is 0. Then the output is the v2 output of the embedded net.
4. **The search keeps the output vectors.** The output vector of each side to move (64 weights and
   the bias) depends on the context only. The search keeps it in its frames (`nnOut`, `fOut`,
   `outFrames`). A move that changes no context feature stores one reference. A context change copies the parent's vectors once and adds the changed features (`ctxDelta`). A context change is a card played or drawn, a charge spent, or a power state change. The leaf has the same 64 multiplies as v2.
5. **Exact integers.** In the engine a side has at most 12 live features (8 cards, 1 power, 3
   charge buckets). The largest `|sum * 25|` is then 21,809,715,200,000, below 2^45 (format.md section 4).
6. **H2 stays out.** The second accumulator of format.md section 7 is a trainer option. `loadNet3`
   refuses `H2 > 0`.
7. **Size.** The weights file of a v3 blob is at most 154,600 bytes (`NET3_SOURCE_MAX`).

## Where

| File | What |
|---|---|
| `src/ai/nnue/net-v3.ts` | loader, `embedV2`, `packNet3`, `net3Source`, `net3Features`, the output vectors, `nnue3Eval` (full recompute) |
| `src/ai/eval.ts` | `NET_VERSION` 3, the static leaf (`evalBoard`) and the search leaf (`evalBoardAcc`, with `out`) |
| `src/ai/search.ts` | `nn3`, `nnOut`, `fOut`, `outFrames`; `ctxDelta`, `apply`, `undo`, `initPosition`; the scratch lists |
| `tools/nnue-v3-parity.ts` | the parity fixture and its two fault copies |

The transposition tables stay apart: `tableContext` holds `activeNetB64()`, which is the v3 text
while v3 is active.

## Tests

- `src/ai/nnue/net-v3.test.ts`: layout and cap, round trip and embed, 15 refused blobs. It also checks the v2 number on 2,400 static states, a random OC with no context, and the hand record of the trainer selftest.
- `src/ai/apply-parity.test.ts` (`net v3`): kept vectors, sums and leaf against a full recompute
  at every ply of random play, down and up; the scratch lists.
- `src/ai/search-v3.test.ts`: the embedded blob searches as v2 on 48 searches; a random OC
  searches a pieces game as v2.

## Gate result of the first trained v3 net (2026-12-07): not shipped

The net `mix-lr1e-4` (blob text sha256 `fe70873d…5453`) played the v2 net of the release candidate in one build. Each cell: 100 ms, 300 pairs, `residual` evaluator, product rules.

| Cell | Result ± 95% interval | Range clears zero |
|---|---|---|
| Cards | 55.58% ± 3.34% | yes |
| Combined | 56.17% ± 3.21% | yes |
| Classic | 48.17% ± 3.51% (equal play by proof: 300 pairs at a fixed node budget gave the same game) | no |
| Powers (a King power for each side, no hand) | 46.00% ± 3.26% | yes, below 50% |

The plan takes a net out when one cell is wholly below 50%. Two commits (`6c1aa2459`, `7f007c9fd`)
made that net the browser net, and `586511b24` took both out again. The run report is
`runs/tools/card-aware-bot-brain/card-aware-bot-brain.md` of the workspace.

## The browser net of this branch

Branch `feat/nnue-v3-powers-fix`. The net `cards-mix-lr1e-4` trains only two groups: the 42 card
rows of the accumulator (21 cards for each side), and the `OC` and `OCB` rows of the 21 card features. Each other integer of
the blob is the v2 net of the release candidate, and the `OC` and `OCB` rows of the King power
features and of the charge features are 0. So a state with no unplayed card gives the v2 number, and
a game with no hand (Classic, Powers) is the v2 search.

One commit makes it the browser net: `src/ai/nnue/weights-v3.ts` (154,186 bytes, blob text sha256
`5726a178…608b`), `src/ai/browser-net.ts` (`BROWSER_NET` 3, net v1 as the fallback) and their tests.
`git revert` of that one commit returns the browser to net v2.

The gate: this net against the shipped v2 net in one build (`bc821c2ba`), 300 pairs for each cell,
`residual` evaluator, product rules. The 800 ms cells turn the card takes on in both arms, as the
Bot does at its 800 ms cap.

| Cell | 100 ms ± 95% interval | 800 ms ± 95% interval |
|---|---|---|
| Cards | 54.17% ± 3.19%, above 50% | 55.00% ± 3.25%, above 50% |
| Combined | 53.75% ± 3.39%, above 50% | 57.00% ± 3.24%, above 50% |
| Cards and Combined together | 53.96% ± 2.32%, above 50% | 56.00% ± 2.29%, above 50% |
| Classic | 51.67% ± 3.38%, holds 50% | 48.42% ± 3.38%, holds 50% |
| Powers (a King power for each side, no hand) | 48.83% ± 3.13%, holds 50% | 52.83% ± 3.01%, holds 50% |

- Classic and Powers: the proof is equal play, not the clocked cells. At 5,000 nodes for each move,
  300 Classic pairs and 300 Powers pairs gave the same game for both nets in each pair. A second
  run with other openings gave the same result. The clocked cells differ by timing only.
- Hung mates at 800 ms (replay of each game of the gate): 0 strict hung mates for each net in each of the four
  modes (2,400 games).
- `src/ai/browser-net.test.ts` compares the two blobs: the frozen groups are equal, the King and
  charge rows of `OC` and `OCB` are 0, and a state with a King power and no card gives the v2 number.
- The browser no longer imports `weights-v2.ts`: a v3 blob holds its v2 net. That file stays for the
  tools that read it as text. The browser bundle grows by the size difference of the two weights
  files (about 12.7 KB of text).
- The v3 file has its own cap (`NET3_SOURCE_MAX`, 154,600 bytes), which is above the v2 cap of
  142,000 bytes. The v2 rule asks for the owner's approval of a larger cap. The owner approved the
  cap of 154,600 bytes on 2026-12-08.
- The run report is `runs/tools/nnue-v3-powers-fix/nnue-v3-powers-fix.md` of the workspace.

## To ship a later v3 net

The list below is what a ship step of a new v3 net touches:

- the weights file `src/ai/nnue/weights-v3.ts` from `net3Source` (at most 154,600 bytes);
- `src/ai/browser-net.test.ts`: the sha256 of the blob, and the frozen-weights test when the new
  net trains a group that is frozen today;
- the engine archive when the worker bundle changes. The repository has no test of the byte size of
  the browser bundle;
- the equal-clock gate of the training program against the shipped net in four cells (Classic,
  Powers, Cards, Combined). A net that trains a King power group needs a Powers cell that is not
  below 50%; a net that keeps those groups frozen needs the equal-play proof at a fixed node budget.
