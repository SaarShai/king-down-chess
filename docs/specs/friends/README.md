# Friends

A player chooses a friend and sends an invite to a match with one press. Two players are friends when one asked and the
other agreed. The build switch is `VITE_FRIENDS=1`. It is off by default. Only a server with account access and migration 0038 advertises friends at `/api/status?friends=1`. An older server, an unavailable status or an unmigrated database keeps the existing page.

## What the owner asked for

> regarding playing a friend... link is fine if the friend doesn't have an account. but of course you should be able to
> choose from any friend you are 'connected' to, and you can connect to a friend using their account handle when you search

## What the player sees

| Place | With the switch |
| --- | --- |
| Play a friend | Connected players first. Tap a portrait to select it, then "Send invite". Tap the selected portrait to remove, report or block that player. |
| Search | Enter a whole player name and choose "Search", then "Add friend". While the request is on screen the list checks for acceptance. The newly connected player becomes the selection. Only "Send invite" sends a match. |
| Get invite link | For a friend without an account. The first page offers it even when signed out. The player sending the link still needs to sign in. |
| Your games | Open an invitation from Home to accept or decline it. The inviter’s portrait opens Report or block. Arrows reach further invitations and groups of up to eight match boards. |
| When a friend joins | The sender who kept the invitation open sees who moves first and can press "Start game" or return Home. |
| Home | One request in a visit: Accept, Not now, Report or block. The next one waits for the next visit. |
| The card of a finished match | "Add friend", when the opponent has an account. |
| Settings, Account | "Invites and friend requests", On or Off. |

After Accept or Not now, another request needs a separate "Next request" press. A removed friend keeps their place with
"Removed" until the player finishes editing. A request that arrives while the picker is open waits for the next visit.
The public preview at `/j` uses the falling King. The invitation stays in the URL fragment, outside the preview request.

There is no chat, no text in a request, no list of strangers, no suggestion, no sign of who is online and no search by a
part of a name.

## The rules

The rows are in `public.relations`. `A` asks `B`. Times come from the database clock.

| Meaning | Rows |
| --- | --- |
| Asked | `A→B follow`, no `B→A follow`, younger than 30 days |
| Friends | `A→B follow` and `B→A follow` |
| Not now | `A→B follow` stays, and `B→A decline` is added |
| Taken back, or ended by a block | `A→B withdrawn` with the time of the request, and no `follow` |
| Blocked | `block`, and no `follow` in either direction |

- **One action asks and accepts:** `POST /api/relations {kind:'follow'}`. It answers `{ state: 'asked' }` or `{ state: 'friend' }`.
- **A "Not now" is private.** The player who asked reads "You asked ben to be friends. They must accept first." for 30 days, with or without it. So no page may say "waiting" or "has not answered". The player who refused does not see that player again for 90 days: no request, and no invitation by name that came after the answer. The sender sees no difference. The answer also counts when the request ended a moment before it.
- **A request comes once.** One that is taken back, or that a block ended, leaves a private `withdrawn` row with its first time. The same player can ask again: the request has its old place in the list and ends on the same day.
- **An end has two sides.** It deletes both rows, tells nobody, and hides new requests from that player for 90 days. A `DELETE` with no friendship takes back only your own request.
- **On the friends page, blocked and "takes no invites" read the same:** the state `closed`, with no account number and no figure, and the refusal `FORBIDDEN`. The setting "Invites and friend requests" writes `profiles.accepting_games`. It stops requests and invites by name. It never stops a link, nor an invite that already arrived. Both a block and closed invites keep the original match name in the game, its list and history, and prevent new rematch offers. A block still stops acceptance on the server.
- **A new name stays private.** The lists of a player hold friends of both sides and the player's own blocks. A refused, removed or blocked player finds no new name in them. One way stays, as before this feature: a direct call that blocks or invites by an account number that the player kept shows the name of today. Only a block by the other player hides it.
- **A suspended player's requests do not show** until the suspension ends. The notices to that player say it (`public.notifications`): the server role may not read the sign-in accounts.
- **Limits:** 10 requests a day, 20 open requests, 200 whole names looked up a day, for each player. The check of a free player name counts as a lookup. Accept is always free, and so is the same request again. A request that was taken back or blocked counts as open until its 30 days end, so that the number tells nothing. The counters are in `public.friend_tries`.
- **No limit stops a block or a report of a real name.** Only names that nobody has count there: after 20 in a day, a name does not help until the next day. A block or a report from a match, or from a row, always works.
- The daily job deletes old requests, old `withdrawn` rows and old "Not now" rows (`cleanup` in `src/online/jobs.ts`).

## Where it is

| Part | File |
| --- | --- |
| Database | `supabase/migrations/0038_friends.sql`, `supabase/ops/undo-0038-friends.sql`, block 18 of `plugin-deploy/runtime-role.sql` (for a new database) |
| Server | `src/online/accounts.ts` (ask, end, refuse), `src/match/store.ts` (lists, states, counters), `src/match/service.ts`, `src/api/http.ts` |
| What the page knows and does | `src/interface/people/friends.ts`. It has no page in it. |
| Pixel pages | `src/interface/play/hall/friend-page.ts`, `friend-terrace.ts`, `friend-choice.ts`, `friend-games.ts` and `public/ui/friends/`. The sheet in `src/interface/people/screens/friends.ts` remains available if artwork fails. |
| Home, result card, Settings | `src/interface/play/home.ts`, `src/interface/play/main.ts`, `src/interface/play/invites-switch.ts`, `src/interface/people/host/index.ts` |
| Tests | `src/online/friends.db.test.ts`, `src/interface/people/friends.test.ts`, `src/interface/people/screens/friends.browser.test.ts`, `src/interface/people/host/online.test.ts` |

The fake server for tests and pictures is `src/interface/people/fake-friends.ts`.

## Release gates

Keep 0038 local to development and disposable tests until Saar reviews the migration, both privacy texts
(`public/privacy.html` and `tools/solo-launch/privacy.html`) and the updated safety assessment.
The following sequence describes a future release after that review.

## Order of a release

1. Run migration 0038. It also gives the server role its rights. The older server works with it.
2. Publish the server. Older pages get the limits and the setting of this file from that moment.
3. Build the page with `VITE_FRIENDS=1`.

To go back, put the older server back. Friends stay in the database. The undo of 0038 deletes each "Not now", each `withdrawn` and the counters.

## Before the switch goes on

- The owner checks the words of the two privacy pages. The safety files need a new assessment (`docs/safety`, "Significant change").
- "King Down has no way to follow a player yet" becomes untrue in `src/plugin/index.html` and `docs/submission/review-notes.md`. `tools/privacy-policy.docs.test.ts` holds both.
- Count the `follow` rows of the live database, read only. One that is younger than 30 days shows as a request; the daily job deletes the older ones.
