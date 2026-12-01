# Build guest friend links

Status: in-progress
Type: task

## Scope

Build [the spec](../spec.md) on `feat/guest-friend-links`: migrations 0027 and 0028, the guest routes,
the web screens, the checks. Both switches stay off. No deploy, no merge.

## Acceptance checks

- `npm run typecheck`, `npm run test:docs` and the full `npm test` pass.
- `npm run check:browser guest-link` passes on Chromium and WebKit.
- An independent review has no open P0 or P1 finding.

## Evidence

- Before the CI repairs (`e9c47f54a`): `npm run typecheck` exit 0; `npm run test:docs` 222 passed; full `npm test` 523 files and
  9,924 tests passed, exit 0.
- `npm run check:browser guest-link` passes on Chromium and WebKit.
- Review: three rounds by three independent reviewers (security, client, contract), then one repair pass with a
  second reviewer. No open P0, P1 or P2 finding.
- Visual proof: 64 PNG files (16 states, Chromium and WebKit, 390x844 and 1280x800). Not approved: ready for
  the owner's review.
- CI: all 19 checks passed on `ca15c8d2d`.
- Later repair: the invite landing does not wait for a slow switch read. The browser check holds the status read
  and fails when the bounded wait is removed.
- Not done: the staging pass with two accounts.

## Backlog (open P3 findings)

With both switches off:

- `POST /api/f` answers 204; on main the path answered 404.
- The app preflight allows the `X-Kingdown-Seat` header.
- Link creation waits for the read of the counts switch.

With the join switch on:

- A well-formed random seat key or invite key costs database reads with no limit. A used or expired invite row
  spends the instance join window.
- The server passes the guest seat ID to `invitationRow`, and a guest's view holds the host's account ID.
- A claim from a finished guest game says "saved" and moves no game.
- `Close` on the keep line drops focus to the page body, and its name is only `Close`.
- The first person-game card draws `New game`, then draws again as `Challenge a friend`.
- A signed-in player whose guest game gets `GUEST_OFF` sees a sign-in offer.
- A key refused on a signed-in page opens the game as the account, not the lost-seat page.
- A provider sign-in from the lost-seat panel or from `Challenge a friend` returns to the New game table.
- `Challenge a friend` on an account's own game tries to claim an old guest seat of the browser.
- A device that holds the opponent's guest key opens an account's own game as the guest seat.
- Claim lines: said twice in the page, not said after a provider return; a refusal closes after 1.8 s.
- A claim discards the guest's saved command receipt when the account has one.
- Two tabs: a poll in the second tab during a claim can leave a lost mark.
- Test gaps in the client claim paths.

## Comments
