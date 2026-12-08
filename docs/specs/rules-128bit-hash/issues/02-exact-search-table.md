# Exact paged search table

Status: needs-triage

## Question

Should the transposition table key on the exact identity too? The tried design stored the four board words, the resource tag, the flags, the delay, the gate and the clock. It bound each entry to its parent node and checked the board change from the parent.

## Findings

A prototype on this branch was not kept:

- At depth 4 on the `search-quickwins` power fixture, nodes rose by 23 % and the pinned score moved from -4 to 0. The move stayed the same.
- Cold nodes rose by 8 % to 80 % on six bench positions.
- Exact-key matches were about 2.5 % of probes. Most of the loss is key mismatch, not the parent binding.
- The design also needs a way to carry tables to the next move. That part was not built.

The earlier branch reported node parity on its own base. The cause of the gap here is not known.

## Next step

Find why exact-key matches are rare. A first suspect is the 256-slot pool that tags resource rows.
