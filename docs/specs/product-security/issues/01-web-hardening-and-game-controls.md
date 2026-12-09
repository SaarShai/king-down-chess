# Workstream E1 — Web hardening and game controls

Status: in review

## Scope

- Add security headers to the built site. Use report-only CSP with hashes from the built HTML.
- Rate-limit guest requests by Vercel's client address. Restrict browser profile reads to the signed-in player's row.
- Guard HTML string sinks and publish the guest and invite count disclosures. Add game metadata and page canonicals.
- Share finished solo and online results. Enable piece dragging on both boards alongside tap input.
- Offer recovery after an uncaught runtime error. Add M for sound and Copy moves for KDGN with the current FEN.

## Release order

Apply migration 0029 before release. The game server reads opponent profiles through the existing runtime role.

## Checks

Typecheck, the production build, the selected unit tests and the compiled site check pass.
A disposable PostgreSQL database returns only the signed-in player's row.
Browser checks cover drag, tap, share, mute, export and recovery. The result card fits at five viewport sizes.
