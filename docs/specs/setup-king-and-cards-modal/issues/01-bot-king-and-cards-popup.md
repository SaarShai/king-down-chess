# 01 — New game: a random Bot king, the Bot's king picker, and a Cards popup

Status: needs-triage
Type: task

## Problem

On New game, the Bot's seat showed "Random king" and did not open a picker. The Cards box only flipped its
switch, and no popup told a player what cards are. The Powers popup had no line on what powers are.

## Design

- Each entry to New game gives the Bot a random king (`randomKing`, `rollBotKing` in `new-game.ts`). Each king that the
  game type allows has the same chance, then each of its legal powers. With Cards on, only Earth, Spirit and Shadow
  can play (docs/RULES.md §5, Q19), so the pick is from those three.
- The Bot's seat shows that king (figure, name and power when Powers is on) and reads "Bot's king >". A press opens
  the Bot's king picker. A king press sets the Bot's king; Random king deals a new random king. Start game plays the
  king on the seat, because the seat reads the deal.
- A random Bot king that Cards rule out gives way to a new random king when Cards go on. A picked king stays.
- The Cards box opens a Cards popup; only its switch turns cards on or off. The popup has one line
  ("Both players get the same 4 cards, and each player can play each card one time.", docs/RULES.md §5), a
  "Play with cards" switch, and the 21 cards of the deal. A press on a card shows its cost and rule; a second press
  hides it. With `?custom=1` the popup keeps the card pool editor under the same line and switch.
- The Powers popup (your king and the Bot's king) starts with one line: "Each king plays with one power: pick a
  king, then its power."
- The New game screen itself gets no new text.

## Checks

- `src/interface/play/new-game.test.ts`: random entry king (all six kings reachable, three with cards, shown king
  equals played king) and a manual Bot king that stays through a change of your king, side and level.
- `tools/verify-setup-king-cards.mjs` (Playwright, `PLAYABLE_URL`, `PLAYABLE_OUT`): the Bot's king changes between
  entries, the seat opens the picker, a pick reaches the saved game, the Cards box opens the popup and leaves the
  switch, 21 cards, a card press shows its rule, the popup switch and the screen switch, no sideways scroll at
  1440x900 and 390x844.

## Comments
