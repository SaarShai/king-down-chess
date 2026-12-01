# 02 — One deal pool on every surface, and the open F10 rule repairs

Status: ready-for-human
Type: task
Branch: feat/t1-01-canon-pool-feel

## Scope (Track 1, T1-01; the owner approved the start, 2026-12-01)

1. The plugin, the account games, ranked games, the Muse connector and the Gauntlet deal from the same 11 fair-band cards as the web game. This closes the second open point of issue 01.
2. The open P2 items of the F10 rules audit: C9 (Strike), C7 (the March card), C4 and C10 (player text and docs).
3. The bot feel wiring (O4-A): a check only.

## Work

- `FAIR_BAND_CARDS` moves to `src/match/setup.ts`; `src/interface/play/new-game.ts` exports it again. `DEFAULT_OPTIONS.cardPool` and `RANKED_OPTIONS.cardPool` use it. `DEAL_CARDS` keeps all 21 released cards for `?custom=1` and for a custom pool.
- The plugin Cards switch (`withToggle` in `src/plugin/screens/setup-model.ts`) checks the 11 cards, not 21. The plugin card grid still shows all 21; the other 10 start unchecked.
- C9: Strike offers no square that the piece reaches by its own moves (`ownReach`, as Burn, Hop, Mimic and Control). A Queen gets no Strike move. The capture reading (`strikeMode: 'capture'`) does not change.
- C7: `dealPool` in `src/match/setup.ts` leaves the March card out of a deal when a king has, or can choose, the March power, while four cards remain. The web deal (`rulesFor`) knows the kings; an account game draws before the seats choose, so it leaves March out whenever King powers are on. `cardText('March')` gives the card its own line: one double step from a rank other than the start rank.
- C4: the free action follow-up line says "you can move a piece. You can also select End turn." `docs/RULES.md` already states the stalemate rule with a free card.
- C10: `src/read.ts` and `learning-content.ts` state the pawn-rank limit of the Ogre push and the Maester swap, the Paladin that leaves after a card capture, the frozen pawn under Sacrifice and the Archer that captures by moving only with a card. `docs/RULES.md` marks decisions 3 and 18 as replaced. `docs/MATRIX.md` lists the default deal, the 10 benched cards, C1 to C3, C9 and the Earth Quake pawn-rank limit. `engine.ts` names six new pieces.
- The worker bundle changed, so the branch adds its engine archive pair (`npm run plugin:archive:runtime`).

## Tests

- `src/rules/rules-edge.test.ts` T21 (Strike), `src/match/setup.test.ts` (default and ranked pool, `dealPool`, the draw), `src/interface/play/new-game.test.ts` (March king deal), `src/powers-ui.test.ts` (March card line), `src/gauntlet/draft.test.ts` (same 11 cards), `src/content/cards.test.ts`, `src/plugin/screens/setup-model.test.ts`, `tools/plugin-setup-owner.test.ts`, `tools/plugin-motion.test.ts`, `src/read.test.ts`, `src/interface/play/shell.test.ts`.

## Open

- O4-A: `feelSelect` is not wired. The O4-D shortlist search (`candidates`) is not on main, and the search returns no scored candidate list. The wiring needs that search change, a worker protocol change, the four callers and a new calibration smoke.
- A stored plugin setup with 21 cards keeps them: the plugin card grid is a visible choice, not a `?custom=1` tool.
