# Gameplay decisions

[Rules for this version](../RULES.md) · [Work queue](../QUEUE.md)

**Try** permits a test, not a rule change. **Ship** chooses a rule for new games.
Neither is a release receipt. A merge does not tell us which build a player has.

## KD-2026-12-12-BEAST-03

**1 · 12 December 2026, 12:38 London · Saar · Ship** — “cap at 3”

- **Scope:** Count the first capture. The same Beast may stop after one, two or three captures if its king is safe. A second action in the turn does not restart the count. Control and Mirror follow the limit too.
- **Replaces:** Unlimited continuation in [the previous Beast rule](https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/RULES.md#3-pieces). This does not change how many Beasts can start in an army. Keep older games and the 2017 and 2021 presets playable with unlimited chains.
- **Implementation:** [king-down-chess#522](https://github.com/SaarShai/king-down-chess/pull/522) (pending at recording). [Decision text](https://github.com/SaarShai/king-down-chess/blob/10b0930a8/docs/RULES.md#6-decisions-2026-09-13-chosen-for-balance-and-fun) · [legal stops, search and borrowed moves](https://github.com/SaarShai/king-down-chess/blob/10b0930a8/src/rules/beast-cap.test.ts).
