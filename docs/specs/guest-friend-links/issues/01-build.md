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

## Comments
