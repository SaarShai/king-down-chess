# Guest friend links

Status: in-progress
Type: feature (class C: server, database, online play)

A friend opens an invite link and plays with no sign-in. The seat belongs to a random key that the
browser keeps. Later, one tap moves the seat to an account. The server counts four steps of the loop
with no cookie and no personal data.

Base: `0467d5b57`. Branch: `feat/guest-friend-links`. Web app only.

## Decisions (lead)

1. **Seat key, not an anonymous Auth user.** The design note of 2026-11-29 proposed a Supabase
   anonymous user. This build uses a server seat key. Reasons: no live Auth setting changes, the
   session verifier keeps "refuse anonymous", and the claim is one database transaction.
2. **Both switches stay off.** `guest_access.join_enabled` and `guest_access.counts_enabled` are
   `false` after the migration. With both off, each reply and each screen is the same as on main.
3. **The sender keeps an account.** A guest cannot make a link, find a game or offer a rematch.
4. **No privacy page change in this branch.** The text change goes to the owner with the switches.
5. **No new button plate on the result card.** On the person-game card, the `New game` plate
   becomes `Challenge a friend` only on the website and only while `join_enabled` is on (or the viewer is a guest).
   With the switch off, in the iOS app and on the Bot card, the card keeps main's `New game`. Home (`/`) does not change.
6. Seat order does not change. The sender's side decides who moves first.

## Data: `0027_funnel_counts.sql`

- `funnel_counts (day date, event text, source text, detail text default '', count bigint, primary key (day, event, source, detail))`.
  - `event` check: `land`, `first_move`, `game_end`, `second_game`, `share_tap`, `share_done`,
    `challenge_made`, `guest_made`, `guest_upgraded`, `find`, `return`.
  - `source` check: `direct`, `try`, `vs`, `friend`, `daily`, `replay`, `mail`, `other`.
  - `detail` check: `^[a-z0-9-]{0,16}$`.
- `funnel_budget`: one row, at most 20,000 writes in one UTC hour (pattern: `client_error_budget`).
- RLS on, no browser grant, runtime grants and policies, a block in `plugin-deploy/runtime-role.sql`.
- Rows hold no account, no game, no seat, no address.

## Data: `0028_guest_seats.sql`

- `guest_access (singleton, join_enabled boolean default false, counts_enabled boolean default false)`.
- `guest_seats`:
  - `id uuid primary key default gen_random_uuid()`: the guest's actor ID.
  - `token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$')`: SHA-256 of the seat key.
  - `name text not null`: a server-made name in the handle format, for example `bold-ogre-k7m2`.
  - `created_at`, `last_used_at`, `expires_at timestamptz not null` (30 days after the last use).
  - `claimed_by uuid references auth.users (id) on delete set null`, `claimed_at timestamptz`.
  - `made_by uuid references auth.users (id) on delete set null`: the host whose link made the seat (the limit for each host).
  - `claimed_games uuid[] not null default '{}'`: the games of the claim. A repeat claim by the same account
    gives this list, also after the daily cleanup or an account deletion removes the used invitations.
- `guest_budget`: one row, at most 500 new seats in one UTC hour.
- `game_players.guest_id uuid references public.guest_seats (id) on delete set null`.
  - `unique (game_id, guest_id)`; a seat never has `user_id` and `guest_id` together; a Bot seat has no `guest_id`.
  - "Deleted player" now means: no `user_id`, no `guest_id`, not a Bot.
- `game_invites.used_by_guest uuid references public.guest_seats (id) on delete set null`.
- The runtime role gets column grants for the new columns. The migration is repeatable (the test bootstrap runs each file twice).

## Seat key

- The **browser** makes the key: 32 random bytes, base64url, 43 characters. It stores the key before
  the first call, so a lost reply loses no seat. Storage key: `kingdown.guest-seat.v1`.
- The key travels only in the request header `X-Kingdown-Seat`. Never in a URL, a reply body, a log,
  a fault report or a count.
- The server keeps only the hash. It reads the seat row on each request: no cache.
- One browser has one key. One key holds at most 3 active games.
- A request with `Authorization` and `X-Kingdown-Seat` together gets `400 BAD_REQUEST`.

## API (all new fields are optional; old app builds see the same replies)

| Route | Credential | Behaviour |
|---|---|---|
| `GET /api/status?guest=1` | none | Adds `guest_join: boolean` and `guest_counts: boolean` only with `?guest=1`: the shipped parsers refuse an unknown field. |
| `POST /api/guest/join` body `{ token }` (the 43-character invite key) | `X-Kingdown-Seat` | Makes the seat row on first use. Seats the guest on the open link. Returns the game view. The same key and the same invite again return the same view. |
| `GET /api/guest` | `X-Kingdown-Seat` | `{ id, name, games: [game_id] }`: at most 20 games, active first. |
| `GET /api/games/:id`, `POST …/seen`, `POST …/commands`, `POST …/preview` | `X-Kingdown-Seat` | As for an account, for the guest's own seat. `rematch` gives `403 ACCOUNT_NEEDED`. |
| `POST /api/guest/claim` body `{ seat_key }` | account bearer | Moves the guest's active seats to the account in one transaction. Returns `{ games: [game_id] }`. It works also with `join_enabled` off. |
| `POST /api/f` body `{ e, s, d }` | none | Count beacon. Always `204`. Only `land` comes from the browser. |
| each other route | `X-Kingdown-Seat` | `401 UNAUTHENTICATED`. The guest route list is one fixed set in code. With `join_enabled` off, each guest route gives `GUEST_OFF`. An account on `/api/guest/join` or `GET /api/guest` gets `403 FORBIDDEN`. |

Error codes (new): `BAD_REQUEST` 400 (two credentials), `GUEST_OFF` 403 (switch off), `SEAT_INVALID` 401 (unknown, expired or badly formed
key; a badly formed key gets it before the switch read, so also with the switch off; on the claim route it has no `WWW-Authenticate` header and does not mean a lost session), `SEAT_CLAIMED` 409 (the key is claimed; the browser drops it), `ACCOUNT_NEEDED` 403,
`GUEST_GAME_LIMIT` 409, `OWN_GAME` 409 (the claimer sits on the other side). Existing codes keep
their meaning (`INVITE_UNAVAILABLE`, `RATE_LIMITED`, `FORBIDDEN`, `HANDLE_NEEDED`, `FRIEND_GAME_LIMIT`).
Only a missing `guest_access` table, row or grant reads as the switch off. Any other fault of the switch read (a timeout,
a lost connection) gives `UNAVAILABLE` 503 with `Retry-After` on each guest route and the claim. The page keeps the game
and the key and retries, as for an account. On `GET /api/status?guest=1` the same fault gives `guest_join: false`.

Rules:

- A guest joins only an open link (no named invitation, no 6-character code). A host whose challenge setting is
  `nobody` or `follows` takes no guest (`INVITE_UNAVAILABLE`), as for an account with no follow.
- The opponent of a guest sees `opponent.guest: true`, `deleted: false` and the guest's name as `handle`.
  The account's history row (`GET /api/me/record`) carries the same `guest: true`, only on a guest row. A guest's name is
  not an account handle, so the `Play again` rows leave a guest opponent out.
- Block and report need an account on both sides: a block or a report of a guest gets `404 NOT_FOUND`, and a guest has
  no session for them. So no page shows `Player options` in a game with a guest seat (card, menu, waiting and ended
  pages). An account's quiet mode hides a guest's preset messages, as an account's.
- A guest game is `casual`. No rating row, no badge, no history row is written for a guest. A guest
  joins only a `casual` game: an old `legacy` link gives `INVITE_UNAVAILABLE`, so a later claim cannot rate it.
- The join checks: switch on, invite open and in date, seat empty (`user_id` and `guest_id`), sender
  not deleted, guest under 3 active games, the host's seat limit, seat budget.
- Limits with no account: 30 joins in one minute for each server instance (a join counts only when its invite row
  exists, so a badly formed or unknown token spends nothing), the hourly seat budget, 20 new seats in one hour through
  the links of one host (`guest_seats.made_by`; counted under the host's account lock in the join transaction, before the
  global budget, so a refused join keeps no seat and spends no budget; a seat that exists joins past it),
  120 commands in one minute for each guest, the present in-flight limits.
- A join with no account runs the cheap checks first: the key format, the body and its token format (`INVALID_INPUT`
  400, also with the switch off), then a look at the instance join window (`RATE_LIMITED` 429). Only then come the switch
  read and the invite read. A join takes a shared write slot and an engine slot only after its invite row is found, so a
  slow body or a junk token holds no slot that account writes need.
- The claim locks the seat row. It checks: the key is live or already claimed by this account (same
  reply), the claimer has a handle, the claimer is not the opponent, no block between the two, the
  pair limit of 5. It moves only games in `setup` or `playing`. Then it marks the row claimed; the
  key stops working.
- The daily job deletes a seat row 30 days after its last use when it holds no active game.

## Counts (server side, when `counts_enabled`)

| Step | Event | Source | Where |
|---|---|---|---|
| Invite made | `challenge_made` | `friend` | Open link created (a new code for the same link does not count) |
| Invite opened | `land` | `friend` | Browser beacon on the landing page, one time for each device in a day |
| Guest seat made | `guest_made` | `friend` | Guest join |
| Guest move 1 | `first_move` | `friend` | The guest's first turn in a game |
| Seat claimed | `guest_upgraded` | `friend` | Claim |

The beacon accepts only `{ e: 'land', s: 'friend' }` with no detail (an empty `d` at most), so the table gets at most a
few rows a day and needs no cleanup job. Beacon writes use at most 10,000 of the 20,000 hourly writes; the server's own
counts keep the rest. No beacon in the iOS app. The landing sends the beacon only when the status reply says `guest_counts: true`, so with both
switches off the page sends nothing. The device keeps its sent list in `kingdown.funnel.v1`; the list does not leave the device.

## Screens (web)

- **Landing** (`#join=<key>`), switch on, no account: one main button `Play now`, the line
  `No account needed.`, and the link `Have an account? Sign in`. Switch off, or in the iOS app: as on main.
  The page waits at most 400 ms for the switch read after it knows the invite. Then it draws the page of main; an
  "on" answer that comes later draws the offer.
- **Board**: the guest reaches the board after one tap when the rules need no manual arrangement.
- **Keep line**: after the guest's first move, one quiet line near the board status:
  `This game is on this device only.` with the action `Keep this game`. It opens the sign-in sheet.
  After sign-in the page claims the seat and shows `Your seat is saved to your account.` The line
  can be closed. It never covers the board, and it does not show in a card or power panel that floats over the board.
  The line is one row at the top of the reader. The layout gives the reader that row for the whole guest game (and while the
  saved line shows), so the board does not move at move 1 or at Close; the spare space pays first. An offer in the reader
  (draw, claim win) hides the line until the offer ends. A refused claim shows its answer in the game notice, and the keep line stays.
  A seat that the device cannot store (kept in memory only) offers only the email code sign-in: a provider redirect
  reloads the page and would lose the key.
- **Dead link**: the present ended line, with one button that starts a Bot game.
- **Result card, person game**: `Challenge a friend` takes the place of `New game` (decision 5: website, join switch on).
  The page reads the switch at most once (`GET /api/status?guest=1`) when it shows a person-game card, so with
  the switch off it makes this one read that main does not make, and the card stays as on main. It opens the
  present send-link flow (copy, or the system share sheet on a touch device). A guest gets the
  sign-in sheet first.
- **Lost key**: when the server refuses the key (`SEAT_CLAIMED`, `SEAT_INVALID`), the browser drops it and the game
  page of each game of that seat says `This seat is on another device` and offers sign-in. Other game pages keep main's
  state. A signed-in tab whose guest game moved to that account (a claim in another tab) opens the game as the account. A browser whose storage was cleared has no mark of
  the seat, so its game page shows the present sign-in state of main (`Sign in again`).
- **Claim trigger**: only a guest flow claims (Keep this game, Challenge a friend, the guest sign-in state, and the
  provider return that one of them started, marked in the tab as `kingdown.guest-claim`). Any other sign-in keeps the key.
- **Browser storage**: `kingdown.guest-seat.v1` holds JSON `{ key, id, games }` (the key, the local ID, the guest's
  game IDs) or `{ lost: true, games }` (the games of the refused key). `kingdown.guest-keep-closed` lists the games whose keep line is closed.
- **Local records**: the browser names the guest's receipt, seat king and draft records with a local ID
  (`guest-<uuid>`, stored with the key), not the server's seat ID, so a reload works offline.

## Checks to add

- Unit and database tests for each rule above, with the failing test first.
- Adversarial tests: forged, expired, replayed and claimed keys; two browsers on one link; two
  accounts on one claim; claim by the opponent; a guest on each account route; a guest in another
  game; turn order between a guest and an account; reload and offline recovery.
- A browser check `guest-link` on Chromium and WebKit: link, one tap, board, move 1, keep line, claim.
- The result card keeps its button count. Home keeps its markup.

## Owner decisions (open)

1. Turn the guest seat on (`join_enabled`). It changes friend-invites decision P4 ("sign in and choose a handle").
2. Turn the counts on (`counts_enabled`) and approve the privacy page text.
3. Approve `Challenge a friend` in the `New game` slot of the person-game result card.
4. The migration runs on staging and production.
5. Approve no `Player options` in a game with a guest (lead choice of 2026-12-01): the account leaves with `Home`; it
   cannot block or report the guest seat.
