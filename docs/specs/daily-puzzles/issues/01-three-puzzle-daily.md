# 01 — One Daily for each local date

[Owner's decision, 2026-12-23](../../../gameplay/DECISIONS.md#kd-2026-12-23-daily) · [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a)

This replaces rules A and B of the [original three-puzzle Daily](https://github.com/SaarShai/king-down-chess/blob/5efeda26e/docs/specs/daily-puzzles/issues/01-three-puzzle-daily.md).
An unfinished set moves into Earlier sets. It no longer holds the next Daily back.

## Which set opens

[PR 495](https://github.com/SaarShai/king-down-chess/pull/495) introduced the playable `?daily=1` and `?puzzles=1` links and the v1 save on 30 November 2026.
That date is set 1. [PR 501](https://github.com/SaarShai/king-down-chess/pull/501) changed the puzzle pack on 2 December and kept the same saves.
Counting from the original link covers players who started before the Home button appeared.

`FIRST_DAILY_DATE` in `src/puzzles/daily-calendar.ts` sets the starting date. Count calendar dates on the device, without a server.
A clock before the start opens set 1. A summer time change still advances the number by one date.
Numbering continues past 83. Without new puzzles, Daily #84 repeats the three boards of #1 on 21 February 2027.
The two sets have separate progress and share numbers.

## Playing and returning

When a puzzle uses a card, the opening tip explains its rule without giving away the winning square.
For Salvation and Sacrifice, it names the pieces that can return.

- Home ticks the set of the local date. The start and result screens offer **Earlier sets**, newest first.
- At midnight a new Daily opens. Keep a set in play under the player's fingers until they finish or leave.
- Each set has three seals. A wrong move goes back and costs nothing ([25 December 2026](../../../gameplay/DECISIONS.md#kd-2026-12-25-no-lives)).
- Count consecutive completed Daily dates. An uninterrupted board still earns its original date after midnight. Playing from Earlier sets earns no day.
- A share gives the number and date without revealing a move. Every solved puzzle has a gold seal. “First try” stands under a puzzle solved with no wrong move.

## Storage and links

The original key `kingdown.dailyPuzzles.v1` stays readable by older tabs. Save its progress before changing the active number.
Each set has a separate local record under `kingdown.dailyPuzzles.v2.<number>`. The record `kingdown.dailyPuzzles.v2.legacy` lists the runs of the version before dated sets. Each run keeps its first and last completed number, its last date and its streak. A player gets one more run after an undo to that version, so the next release marks only the sets that the player solved.
The old game did not store individual seals for sets before its active one. Never invent those scores.
A date already credited by v1 counts once, even if its old set had a lower number.
Keep the older tab's new solves without erasing existing seals or a known wrong move.
Each record still has `heartsLeft`, because the version before 25 December 2026 refuses a record without a number from 0 to 2. New sets write 2, and nothing reads it.

If a write fails, keep progress in this tab through Home. Retry when the player opens the set again.
Reloading or closing the tab loses any progress the device still refuses to save.

Home reads just the save helper. The puzzle controller loads the [Season 1 pack](../../daily-puzzles-v2/ticket.md) on demand.
Previews with `set`, `puzzle` or `id` stay in memory. A dated Gauntlet link still opens the Gauntlet.
Neither account sync nor the plugin reads this progress. The iOS app bundles the web build.

## Checks

Calendar and save tests live in `src/puzzles/daily.test.ts` and `src/puzzles/daily-history.test.ts`.
The controller and Home tests exercise the screens. The `daily-puzzles` browser check plays the built game.
