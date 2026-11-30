# Onboarding clarity: short rule lines for pieces, king powers and fair-band cards

Status: ready-for-human
Type: task

Owner concern: new players get too many features (new pieces, king powers, cards). Each short rule line must be clear in under 3 seconds.

## Scope

- The short line of each piece (`pieces[].short` in `src/interface/play/texts.ts`).
- The short line of each of the 12 king powers (6 kings) and the bot's form (`powerLines`, `opponentLines`).
- The short line of the 11 fair-band cards: Control, Firewall, Burn, Strike, Sky Lift, Flight, Hop (`Vault`), Sacrifice, Mimic, Freeze, Salvation.
- The Darkness pawn line in `src/interface/play/learning.ts`.
- The other 10 released cards keep their lines.

## Rules for each line

- 60 characters or fewer, 14 words or fewer, a capital first and a full stop last.
- It states the surprise of the item and its main limit. The Rule sheet keeps the full rule and the limits.
- Game words only: "capture", not "take"; "bot", not "computer"; the card name "Hop", not "Vault".
- Each line agrees with the engine (`src/rules/engine.ts`) under `POWERS_BALANCED`, which every game with powers or cards uses.

## Checks

- `src/interface/play/texts.test.ts`: the clarity guard holds the rules above.
- `src/interface/play/shell.test.ts` holds the exact lines; `src/interface/play/finish.test.ts` holds the main limit of each line.
- Screenshots at 390x844 and 1280x800: the piece reader, the king power coin and Rule sheet, the card Rule sheet and the Guide lists.

## Open items for the owner

- A tap on a king power coin shows "Your power · Always on", not the rule. A new player must tap Rule to learn what the power does.
- An own piece with no move shows "No move now", not its rule.
- An armed card shows its next step, not its rule.

## Comments

- 2026-11-29: the lines changed on `feat/onboarding-clarity`. The owner approves the copy before the merge.
