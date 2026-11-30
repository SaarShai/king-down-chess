# 01 — The default card deal pool: the 11 fair-band cards

Status: ready-for-human
Type: task
Branch: feat/fair-band-cards-11

## Owner decision (2026-11-29)

1. The first game stays `Friendly · Pieces · Light`.
2. `Powers` and `Cards` stay on the setup sheet.
3. The piece pool, the manual arrangement and the opponent king choice stay behind `?custom=1`.
4. The desktop `Vibration` setting stays hidden.
5. The default deal pool is the 11 released cards whose full 95% interval in `cards-d1` (`docs/balance/evidence.json`, 600 games each) is inside +0.70 to +3.00 pawns: Control, Firewall, Burn, Strike, Sky Lift, Flight, Hop (`Vault`), Sacrifice, Mimic, Freeze, Salvation. All 21 released cards stay in the engine, in saves, in replays and under `?custom=1`.

## Work

- `FAIR_BAND_CARDS` in `src/interface/play/new-game.ts`; `DEFAULT_OPTIONS.cardPool` uses it. `mvpOptions` puts it on every stored pool without `?custom=1`.
- `mvpPanel` also drops a stored panel deal that holds a card outside the active pool.
- The Cards switch in `src/interface/play/setup-table.ts` sets the 11 cards without `?custom=1`, and all 21 with it.
- `DEAL_CARDS`, `RELEASED_CARDS`, the server schema and the plugin do not change.
- Tests: `src/interface/play/new-game.test.ts` (pool, 60 seeds, `?custom=1`, stale storage, bot king), `src/interface/play/saved.test.ts` (saves with the other 10 cards).

## Open

- The Guide Cards section still lists all 21 cards (a reference for saves, replays and friend games). The owner decides if it splits into "In the deal" and "More cards".
- The ChatGPT plugin setup keeps its own card pool (all 21). The owner decides if it follows.

## Comments
