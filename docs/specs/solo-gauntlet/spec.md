# Solo Gauntlet

Status: spec draft on `feat/gauntlet-balance`; waits for the owner's approval. The engine, the interface and the share card are built in their own branches (`feat/gauntlet-core`, `feat/gauntlet-ui`, `feat/gauntlet-share`); an integration step joins them. Nothing is deployed.

## Purpose

The Solo Gauntlet is a run of five battles against the computer. Each battle has a stronger boss than the last. After each win the player claims one spoil: a card, a new piece, a new king power or a new order of the back rank. The player has two Hearts. A lost or drawn battle spends one Heart and the player plays the same battle again. When no Heart is left, the run ends.

There are two modes:

- **Daily**: one run for each UTC day. All players get the same starting army, the same five bosses and the same spoils offers. The result is a short text and a card to share.
- **Practice**: a run from a seed. The player picks one of three starting armies.

## Owner vocabulary

Player-facing text uses the owner's words. "Sky" for the Stratus king. "Earth" for the Mud king. "Hop" for the Vault card, "Sky Lift" for SkyLift. "New pieces", never the old word for them. "Capture", never the other verb. No skill name (`beginner`, `casual`, `club`, `strong`) and no model or agent name in player-facing text.

## 1. Entry and gating

The Gauntlet opens only from a URL flag. The default page `/` does not change: no new button, no new network request, no new storage key, no new code in its first load.

| URL | Opens |
|---|---|
| `/?daily=1` | The Daily run of today (UTC). The link then names the date, so a reload after 00:00 UTC resumes the same run. An open run of the day before comes back first. |
| `/?daily=YYYY-MM-DD` | The saved Daily run of that UTC date (Resume or its Chronicle). A Daily begins only on its own UTC day and only once: a saved run or a result of the day gives no Begin. An earlier date with no saved run opens Practice. A date after today, or a bad date, opens today's run. |
| `/?gauntlet=1` | A new Practice run with a random seed. |
| `/?gauntlet=seed:<id>` | The Practice run of seed `<id>`. The same seed always gives the same run. |
| `/?gauntletTest=1` | Test only: the QA hook `window.__kdGauntletTest` for the browser checks. It exists in the dev server and a `KINGDOWN_TEST_PAGES=1` build only, never in a production build. |

- `parseGauntletRoute(search)` in `src/gauntlet/rng.ts` reads the flags. With no flag it returns null and nothing of the Gauntlet loads (a dynamic import).
- Daily number: 2026-11-29 is Daily #1. Each UTC day adds one.
- The seed is a string. The random source is Mulberry32, seeded by a FNV-1a hash of the seed or the date key.

## 2. The ladder

The player plays White. Each battle starts from a FEN with the boss's back rank on rank 8 and the player's on rank 1; both sides have eight pawns. The rules are `POWERS_BALANCED` with a king and a hand for each side (`Rules.kings`, `Rules.hands`).

Each run picks one boss per tier from this table, by the seed.

| Battle | Tier | Boss skill | Boss | Back rank | Boss king | Boss cards |
|---|---|---|---|---|---|---|
| 1 | Outpost | `beginner` | Border Patrol | `RNBAKBNR` | none | none |
| 1 | Outpost | `beginner` | Iron Vanguard | `RNBGKBNR` | none | none |
| 2 | Vanguard | `casual` | Archer Volley | `RNBAKANR` | none | Flight |
| 2 | Vanguard | `casual` | Ogre Phalanx | `RNBOKBNR` | none | Control |
| 3 | Champion | `casual` | Frost Warden | `RNBGKBNR` | Frost: Freeze (spendable) | none |
| 3 | Champion | `casual` | Flame Champion | `RNBOKLNR` | Flame: Strike (spendable) | none |
| 3 | Champion | `casual` | Sky Raider | `RNBAKSNR` | Sky: Flight (spendable) | none |
| 4 | Warden | `club` | Spirit Bastion | `RNBGKMLR` | Spirit: Holy Light (always on) | Firewall, Salvation |
| 4 | Warden | `club` | Earth Juggernaut (`mud-juggernaut`) | `ROBMKGLR` | Earth: March (always on) | Burn, Hop |
| 5 | Sovereign | `strong` | Shadow Sovereign | `RNBGKSLR` | Shadow: Death Touch or Darkness (always on) | Freeze, Strike, Sacrifice |

Letters (`LETTERS` in `src/rules/engine.ts`): A archer, L paladin, G guard, M maester, S beast, O ogre.

- A Tier 3 boss has a spendable king power and no hand: `setRules` refuses a hand beside a spendable power.
- A Tier 4 or Tier 5 boss has an always-on king and a hand.
- Every back rank passes the draft invariants of section 4 at module load.

## 3. The card pool

The fair band holds 11 cards, in deal order (`DEAL_CARDS` in `src/gauntlet/cards.ts`):

`Freeze`, `Strike`, `Flight`, `Sacrifice`, `Salvation`, `Firewall`, `Burn`, `Control`, `Mimic`, `Vault` (Hop), `SkyLift` (Sky Lift).

The player's king is one of the five always-on kings: Spirit: Holy Light, Spirit: Mercy, Shadow: Death Touch, Shadow: Darkness, Earth: March. An always-on king may hold a hand. The hand holds at most 4 cards.

## 4. Spoils Draft

After a win in Battles 1 to 4, the player sees three options and claims one. An option is a card, a piece change, a king change or a new order of the back rank. The draft is deterministic: the same run state gives the same three options.

Every option keeps these six invariants:

1. At most one guard (`G`).
2. At most one beast (`S`).
3. The guard stands next to the king.
4. Two bishops stand on squares of different colours.
5. A queen never changes to a piece of lower value.
6. No Hop (Vault) offer when the army has no rook, bishop or queen. No card offer that the hand already holds. With 4 cards in the hand, the draft offers a piece, a king, a new order or a card swap.

## 5. Hearts and retry

- A run starts with 2 Hearts (`maxHearts = 2`). One constant changes this to 1 Heart (Ironman).
- A loss or a draw spends one Heart. With a Heart left, the player plays the same battle again from its start.
- A battle won after a retry shows as `won-retry`; a first-try win shows as `won-clean`.
- With no Heart left, the run ends: the battle shows `lost` and the run status is `lost`.
- A win in Battle 5 ends the run: status `won`.

## 6. Persistence

- The Gauntlet stores only two keys: `kingdown.gauntlet.run.v1` (the run state) and `kingdown.gauntlet.stats.v1` (Daily streak and totals).
- The Gauntlet never reads or writes `kingdown.save` or any other key of the main game.
- A run in progress stores the start FEN, the moves and the staged actions of the battle. A reload replays them and keeps the history and the repetition counts.
- Bad JSON or a wrong version gives null. The page then starts a new run; it does not fail.

## 7. Interface

The interface uses the Papercraft Illuminated Folio style: the tokens of `src/interface/play/paper-skin-tokens.css`, parchment, ink and wax seals. It adds no new image file.

- **Battle strip**: at most 32 px high, above the opponent bar on a phone and in the wordmark slot on a wide screen. It shows the mode (`Daily #N` or `Gauntlet`), five wax seals (`locked`, `current`, `won-clean`, `won-retry`, `lost`), the Hearts, the boss and tier, and a Leave button.
- **Start sheet**: Daily shows the date, the fixed army, its king and cards, and the five bosses. Practice shows three starting armies to pick from and the seed.
- **Boss banner**: before each battle: "Battle N of 5", the tier and boss name, the boss king and its number of cards, and a Fight button.
- **Spoils sheet**: "Battle N Cleared — Choose 1 Spoil", three option cards, the army for context. Keys 1, 2, 3 and Enter work. It is a modal dialog.
- **Chronicle**: at the end, "Gauntlet Cleared!" or "Run Ended at Battle N", the seals, Hearts left, turns, the final army and cards, the streak, and the buttons Share Result, Retry or Play Practice, and Back to Home.
- Every button and option card is at least 44 px high on a phone. `prefers-reduced-motion: reduce` stops the entrance motion. Every control has a visible focus ring.

## 8. Share

- **Text**: no boss name and no boss card (no spoilers). One mark per battle: ⚔️ a clean win, 🛡️ a win after a retry, 👑 a Battle 5 win, 💀 the lost battle, ⬜ a battle not reached. Then the score (`N/5`), the Hearts, the turns, the king, the streak and the link (`https://kingdown.dev/?daily=YYYY-MM-DD` or `https://kingdown.dev/?gauntlet=seed:<id>`).
- **Card**: a `1200×630` PNG in the Folio style: the title, the Daily number or the seed, the five seals, the headline (`5 / 5 CLEARED` or `FALLEN AT BATTLE N`), Hearts, turns, streak, the king, the back rank and the cards, and the link.
- Share uses the Web Share API with the file when the browser supports it. Otherwise it downloads the PNG and copies the text.

## 9. Balance

`tools/gauntlet-balance.ts` plays a `club` player through the five tiers with the adopted residual net. The results and the deep-sweep command are in [balance-report.md](balance-report.md). The target: each tier is harder than the one before it; Tier 1 is a near-sure win for a new player; Tier 5 is a real fight for a `club` player.

## 10. Verification gates

Before the merge:

1. `npm run typecheck` passes (the source and `tsconfig.tools.json`).
2. `npm test` passes, with the Gauntlet tests: a fuzz of 10,000 UTC days (50,000 battles) gives 0 bad FENs, 0 `setRules` throws, 0 invariant faults and the same run for the same seed.
3. `npm run test:docs` gives 0 failures: no model name, no skill name and no old vocabulary in player-facing text.
4. A test shows that `/` with no flag loads no Gauntlet code and writes no `kingdown.gauntlet.*` key.
5. A browser check (`npm run check:browser`) at `375×667`, `390×844` and `1280×800`: the strip is at most 32 px high and covers nothing; every target is at least 44 px.
6. A reload in the middle of a battle gives the same position, history and repetition counts.
7. `tools/gauntlet-balance.ts --from-engine` against the merged engine, then the 200-game sweep on the M1.
8. The owner approves a rendered sample of each screen and of the share card before the build of the visual parts is final.
