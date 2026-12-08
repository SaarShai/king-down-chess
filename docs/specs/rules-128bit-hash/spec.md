# Exact repetition identity

Status: ready-for-human

## Problem

The 52-bit numeric position key decided repetitions. Two different positions could share a key, and the key left out some rule state. Eight cases gave a wrong draw, a missed draw or a wrong replay.

## Decision

- Repetition decisions use an exact identity (`repetitionIdentity`, `src/rules/repetition.ts`): four 32-bit board words, the state flags, the card-unlock delay and the row of resource access. A word match is only a candidate. The search then compares the board itself.
- The numeric key stays for the transposition table, receipts, archives and puzzles.
- A position after a held action stores its action count as FEN token `p<N>`. Server FENs and the v1 replay checksum omit it, so older clients still read them.
- Black's double opening keeps `Position.doubled` and FEN token `s`.

## Tickets

- [01 Position identity and eight rules fixes](issues/01-live-rules-and-search.md)
- [02 Exact paged search table](issues/02-exact-search-table.md)
