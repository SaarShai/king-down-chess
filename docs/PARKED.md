# Parked features

The web build is lean: it holds the game against the computer, online play and their features. The features below are parked in rounds 1 (2026-10-28) and 3 (2026-10-29). The player cannot open them. The production bundle does not ship the code of round 1; round 3 removes only the entry points, so some of its code stays in the bundle. Their source files stay in the tree, so that we can return to them later.

The ticket, [specs/park-lean/spec.md](specs/park-lean/spec.md), holds the owner's request, the plan, the verification and the reviews.

## Round 1 (2026-10-28)

| Feature | What the player no longer sees | Source that stays |
| --- | --- | --- |
| Workshop | The Workshop button on the title (`#title-workshop`), the Workshop row of the menu (`#workshop-btn`), the `?design=` link, and "Bring a design" in New game | `src/workshop/` (with `play-design.ts`, the design-in-a-game code from `new-game.ts`) |
| Lessons | Learn on the title (`#title-learn`), the lesson shelf in the Guide, `#lesson-progress`, `#next-lesson` and Show me. The new page has its own Learn entry: the game menu row "Learn the pieces" opens the Learn campaign at `?learn=1` (owner decision, 2026-12-01, PR 497; [specs/teaching-campaign/ui.md](specs/teaching-campaign/ui.md)). | `src/lessons.ts` and `src/lesson-store.ts`; the lesson engine in `src/screen/play.ts` (no entry point; the play tests use it). This old lesson source stays parked. |
| Tricks and seals | The Tricks row and page, the seal dots, and the seals at the end of a turn | The seal code and tests are in commit `61eb21dec`. |
| Today's lineup | `#home-today`, the Extra row, the Today option in New game, and "Copy today's result" | `todayDeal` in `src/ui/home.ts`, `shareResultText` in `src/screen/moments.ts` |
| Lab armies | The example armies, the Catapult lab, Ogre practice and the Custom army prompt under "More…" in New game | The Catapult piece stays in the engine |
| Card mode | The "Coming: Card mode" row | — |
| The Extra page | Extra, and its This game section (army code and Copy moves). Account moves to the main menu. | `src/clipboard.ts`, `movesText` in `src/screen/links.ts` |
| Online Badges and Collection | The Badges part of the profile, the Collection row and the Collection screen in `/play/` | The server still writes badges to its table. `src/plugin/screens/collection.ts` stays. The badge art stays in `src/plugin/assets/`, but `src/account-game/art.ts` leaves it out of the build. The badge display code is in git at commit `a55859ac` (`src/plugin/screens/profile.ts`). |

### How old data loads (round 1)

- A saved New game setup that names `daily`, `custom`, `ogre`, an example army code or a Workshop design falls back to a Random army (`parseSetup` in `src/new-game.ts`).
- A saved game keeps loading. Its `daily` field stays in the save format.
- A bare `?design=` link opens the page as a plain visit does (title or Home), and the game removes `design` from the address. A game link (`?moves=`), with or without a design, is parked in round 3 (below).
- The online router sends `collection` to the profile.

## Round 3 (2026-10-29)

The owner: "park all of these outside the build. we'll return to them later."

| Feature | What the player no longer sees | Source that stays |
| --- | --- | --- |
| Pass-and-play (two people on one device) | "A friend" in New game (`#mode-two`). A rematch of a two-person game plays against the computer. | Mode `two` in `src/new-game.ts`, the `device` turn mode in `src/turn.ts`. The `?players=human,human` check fixture stays, with no visible link. |
| The serverless game link | "Send the game link" (`#share`) in the menu. A link with `?moves=` opens as a plain visit, says "This version cannot open game links.", and loses its parameters. | `gameUrl` and `gameLink` in `src/screen/links.ts`, the link restore in `src/main.ts` and `src/screen/play.ts`, `src/ui/previously.ts` |
| Key moments | The key-moment search that Review started, and its list in Moves (`#over-moments` stays empty) | `listMoments` in `src/screen/moments.ts`, `keyMoments` in `src/moment.ts` |
| Code typing and code tiles in `/play/` | "Join with a code" in New game, the code field on the Join screen, the six code tiles on the friend screen and the code in the Your games row | `src/plugin/screens/join.ts` keeps the preview and join; the server still makes and checks codes |
| Named invitations and the invitation inbox on the old pages | Old pages (`index.html`, `/play/`, ChatGPT tools) call no named invitation or inbox route (`src/parked.test.ts`). The new page (`next.html`) un-parks them (lead decision 73). With the build switch `VITE_FRIENDS` the new page also has friends (`docs/specs/friends/README.md`); the old pages have none. | The server tables (migration 0022), `GET /api/friends`, `POST /api/invites/:id/decline`, `GET /api/me/games?invitations=1`, and the new page host (`src/interface/people/host/index.ts`) |

Key moments, 2026-12-05: the What If line on the result card of the new page (`next.html`, `src/interface/play/what-if.ts`) is in the week 2 release candidate at the owner's request. The old key-moment search stays parked.

A friend joins an online game by the invite link only. The friend screen shows and sends the link (`/j#<key>`); the key is the token or the code. The link join path (`/j`, `/g/<id>` and the invite flow) works as before.

### How old data loads

- A remembered New game setup with Mode `two` opens as a game against the computer (with Kings' powers when its box was on).
- A saved two-person game loads and finishes. Its next game is against the computer: Rematch (`rematchPlayers` in `src/new-game.ts`) and New game both seat the computer, and Rematch gives the person Black.
- A saved game from a game link loads as a game against the computer (`parkedLinkPlayers`): the computer plays the friend's side, and the game says "This version cannot send game links. The computer plays your friend's side." It shows no "Send your turn".

## Parked checks

The browser checks `lessons`, `lesson-return`, `workshop-cast` and `link-game` are removed (2026-11-25). Each stopped at its first step, because the entry point of its feature is not in the page, so no repair could make it green while the feature is parked. A return most likely builds on the new page and needs a new check. Commit `ad92b6583` is the last one that holds the four scripts; they are the same at `ab67fccc1` on main. To restore one: `git show ab67fccc1:tools/verify-lessons.mjs > tools/verify-lessons.mjs`, then add its entry to `tools/lib/registry.mjs` again. `lesson-return`, `link-game` and `workshop-cast` also need their helper in `tools/app-ui.mjs` again from `ab67fccc1` (`lessonPath`, `seeAgain`, `workshopCopyLink`). The live Guide assertions of `lessons` moved to `menu-extra` and `read-piece`. When lessons return, the risk "a lesson replaces the saved match" needs a browser check again.

The browser check `workshop` stays and runs only by name. It fails until the Workshop returns, but `src/workshop/review.docs.test.ts` reads its groups.

The checks that start a two-person game use the `?players=` fixture (`startGame` with `mode: 'two'` in `tools/new-game-ui.mjs`). The design-game steps of `painted-game` moved into `link-game`, because a design game opens only from a game link. They left with `link-game` (removed 2026-11-25).

## How to return a feature

Put its entry point back in `index.html` (or `src/plugin/index.html` and `src/plugin/screens/setup.ts`) and its wiring in `src/main.ts` (or `src/ui/menu.ts`), and remove it from this page. Give it a browser check: restore its old check (see Parked checks) or write a new one. `git log -- docs/PARKED.md` names the commit that parked it; its diff shows each removed line.
