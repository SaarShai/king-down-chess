# Adversarial regression tests for Play a Friend

Status: ready-for-human
Type: task

## Scope

Audit the online write path (`src/match/service.ts`, `src/match/store.ts`, `src/api/http.ts`, `src/online/client.ts`,
`src/interface/people/`) before many players use Play a Friend. Add unit tests that lock the behaviour. Change no
schema, no route and no game rule.

## Result

- No proven P0 or P1 fault. The audit changes no app code.
- `src/match/online-resilience.test.ts` (17 tests): the real game service and the real engine over an in-memory
  store that runs one transaction at a time (the game row lock). It covers double sends with one command ID, races
  with new IDs, a move against a resign, a double join, a stale tab, a stale tab after the deadline, a reconnect
  read, crafted payloads, 11-card pools and the handle rule against markup.
- `src/interface/people/resilience.test.ts` (7 tests): the people controller against the fake server. It covers a
  double click on Send, Send with Resign, two tabs of one account, a closed tab that comes back (twice), a late poll
  answer and a lost poll during a card turn.
- The SQL layer (row lock, receipt query, the unique key on game, seat and command ID) stays with the
  `*.db.test.ts` files. They need PostgreSQL, and they did not run in this lane.

## Open points for the owner

See the lane report: the open points are rate limits on turn commands, the `sent` note after a tab comes back, and the
first-turn abort window.

## Comments
