# Friends

A player can choose a friend and send an invitation. New friends connect after a shared game. The page requires
`VITE_FRIENDS=1`, server opt-in `KINGDOWN_FRIEND_CONTACT=1`, account access and migration 0038. The server advertises
this combination at `/api/status?friends=1`. An unavailable status keeps the existing page. The page switch alone
cannot open contact.

## What the owner asked for

> regarding playing a friend... link is fine if the friend doesn't have an account. but of course you should be able to
> choose from any friend you are 'connected' to, and you can connect to a friend using their account handle when you search

## What the player sees

| Place | With the switch |
| --- | --- |
| Play a friend | Powers and Cards each have a switch. Their current settings apply to both a named invitation and a link. Connected players first. Tap a portrait to select it, then "Send invite". Tap the selected portrait to remove, report or block that player. |
| Search | Filter the permitted friends, incoming requests and former opponents on the device. The typed name stays there. A whole name selects the exact account ahead of prefix matches. On a miss, offer the link with one neutral line. "Add friend" sends a request. Only "Send invite" sends a match. |
| Get invite link | For a friend without an account. The first page offers it even when signed out. The player sending the link still needs to sign in. |
| Your games | Open an invitation from Home to accept or decline it. The inviter’s portrait opens Report or block. Arrows reach all invitation pages and groups of up to eight match boards. Decline reports the state returned by the server, including an acceptance on another device. |
| When a friend joins | The sender who kept the invitation open sees who moves first and can press "Start game" or return Home. |
| Home | One request in a visit: Accept, Not now, Report or block. The next one waits for the next visit. |
| The card of a finished match | "Add friend", when the opponent qualifies and can receive a request. |
| Settings, Account | "Invites and friend requests", On or Off. |

After Accept or Not now, another request needs a separate "Next request" press. A removed friend keeps their place with
"Removed" until the player finishes editing. A request that arrives while the picker is open waits for the next visit.
The public preview at `/j` uses the falling King. The invitation stays in the URL fragment, outside the preview request.

There is no chat or free text in a request or reply. A report has its own separate route.

## Who can connect

There is no public name discovery. A name, an account ID or an old game ID alone gives no access. Both versions of
lookup, requesting, accepting and offering a game by name require an existing friendship or a genuinely finished shared
game between accounts. The latter must be a found opponent or a game joined by link. The join command must identify
an account in a seat. New signed-in link joins record only a boolean alongside the join. Older links require the
matching accepted invitation as evidence. An opened link, abort, guest seat even after a claim, or missing proof
cannot establish contact. The filter reads up to 200 friends, 200 recent eligible opponents and 20 incoming requests.

The server checks permissions again on action. Blocked, refused, closed, hidden and unknown targets give the same
answer for a given operation. The caller cannot learn an account number or picture by trying names. This does not
guarantee anonymity. A game, the availability of a player name and the player's own block list are separate.

## The rules

The rows are in `public.relations`. `A` asks `B`. Times come from the database clock.

| Meaning | Rows |
| --- | --- |
| Asked | Explicit `A→B follow` with no explicit reverse follow, younger than 30 days |
| Friends | `A→B follow` and `B→A follow`, either both legacy or both explicit |
| Not now | `A→B follow` stays, and `B→A decline` is added |
| Taken back, or ended by a block | `A→B withdrawn` with the time of the request, and no `follow` |
| Blocked | `block`, and no `follow` in either direction |

- **Add friend** uses `POST /api/relations` with `kind: 'follow'`. It asks or agrees to a request in the other direction. This explicit action lets a player change their mind after Not now.
- **An answer belongs to one request.** Home, the picker, whole-name search and the result card send the displayed `user_id` and `request_id` with `kind: 'accept'` or `'decline'`. Only the recipient sees the request ID. An acceptance copies the ID onto the reverse follow. Not now can reverse that specific acceptance. Accept cannot override a refusal or send a request of its own. Renewing a withdrawn request changes its ID. Blocks, expiry and later independent friendships invalidate old answers.
- **Not now** keeps the answer private for 90 days. The sender gets the same miss as for any unavailable account. A pending request still counts for the original 30 days. A withdrawal in flight cannot defeat the refusal.
- **A request comes once.** One that is taken back, or that a block ended, leaves a private `withdrawn` row with its first time. The same player can ask again: the request keeps its place in the list, ends on the same day and costs no second request slot.
- **An end has two sides.** It deletes both rows, tells nobody, and hides new requests from that player for 90 days. A `DELETE` with no friendship takes back only your own request.
- **Invites and friend requests** uses `profiles.accepting_games`. Closing it hides requests and prevents new contact by name, including joining through an old named invitation. Existing friendship records remain. A separately shared link is subject to the host's challenge settings and blocks. New rematches require both players to take invitations. A pending offer can be answered after a settings change. A block stops acceptance. Deletion hides retained presets and disables rematches.
- **A new name stays private.** During a refusal or removal the other player's lists, games, history, invitation replies and limit errors withhold a later name. The server compares the current handle with `handle_at_refusal` on the private refusal and never displays that saved value. After a block or closed invitations, both preview modes use the same name as the invitation list, which may be the game's starting name. A block also hides the blocking player's new name in the other player's block list. Previously sent invitations may return on unblock within their lifetime.
- **Activity** defaults to Friends only. In a shared game an unblocked mutual opponent can read elapsed time since the other player's last activity in that game. A request alone does not grant that access.
- **A suspended player's requests do not show** until the suspension ends. The notices to that player say it (`public.notifications`): the server role may not read the sign-in accounts.
- **Limits:** 10 requests a day, 20 open requests, 200 whole names looked up a day, for each player. The check of a free player name counts as a lookup. Accept is always free, and so is the same request again. A request that was taken back or blocked counts as open until its 30 days end, so that the number tells nothing. The server checks expiry and charges under both account locks. Each counter in `public.friend_tries` keeps its most recent 24-hour window and count until a later counted attempt replaces them or account deletion removes them.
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

1. Review legacy counts. Apply 0038 before the new server. Keep it in place.
2. Use the privacy-aware server. Verify contact is closed when the startup opt-in is absent.
3. Test the database stop and recovery with the serving version before enabling contact or the page.

**Recovery starts by closing contact.** Use the existing web account switch in `public.web_account_access` to close
account traffic. This also shuts contact on running instances of the new shared service. Drain prior requests and
verify all routes. Keep the records and keep the privacy-aware service. Disable the server opt-in on every instance
before restoring ordinary web account play. During containment the friend cleanup step pauses. Never use the undo
script or reopen an older server after new writes. Older code can expose a later name.

## Before the switch goes on

- The owner checks the words of the two privacy pages. The safety files need a new assessment (`docs/safety`, "Significant change").
- The claim "King Down has no way to follow a player yet" already overlooks mutual follows through the API in `src/plugin/index.html` and `docs/submission/review-notes.md`. `tools/privacy-policy.docs.test.ts` holds both.
- Count and classify existing follows before enabling. Mutual follows stay friends. A one-sided legacy follow is hidden and exempt from request cleanup. The migration assigns version 4 UUIDs to existing rows. Only a deliberate new request uses an application-specific version 8 UUID. A mixed pair cannot share activity or count as a friendship. An explicit new ask or acceptance can replace the actor's own old subscription.
