# Build guest friend links

Status: in-progress
Type: task

## Scope

Class C. Apply the [guest-seat spec](../spec.md) on `feat/guest-friend-links`. The base is `34ef4e067807b22163bde61f03cc4d33392823c8`, with the gameplay kernel, Teaching Campaign and Daily Puzzles. The two feature switches and the emergency stop start false. Release and activation need separate approval.

## Commit record

These are the local implementation commits, oldest first. The ticket commit follows this list.

```text
8ff3e83d8 becdda12b 9c559ed45 5c7d3a830 600bd52bd c08c5c8d7 61f680331
eb3c9e036 773d87006 580573f75 f67853143 d4a1c89f1 f42b55e1a be9c0fed4
c1c2e0a0c 3ffed150e f9e822f32 d5b07dae3 3c26ac43d 46756610b c860806ba
af63a2aea b553ba9f3 1cab42889 0a1d6f714 5e8bfda74 13c20cd13 5a671908e
b6a2d8f52 640e552b0 1cacb19ce f529f098e 87bdf1325 2dd31b283 c11c6b224
8cb1139e9 1a76b8826 d6470b224 4cc2699ec 2a97fd69c 601f3b8d6 a4230745c
```

The rebase keeps the guest-link, Learn and Daily Puzzles checks. Main already has the 25-second Gauntlet timeout from `ca15c8d2d`. The migration and controller commits carry the check-removal records (`becdda12b` and `eb3c9e036`). The hardening commits are `d6470b224` and `4cc2699ec`. The browser-seat text and Close focus are in `2a97fd69c`. The fixed manual opening and slow-body scheduling checks are in `601f3b8d6`. Commit `a4230745c` compares the local source worker to the released kernel bundle `1dce4e85`.

## Acceptance checks

- A switch change takes effect inside the join transaction. A drain preserves guest read, preview, moves, finish and claim. The emergency stop refuses seat-key requests and permits signed-in claim.
- A bounded counter checks anonymous joins, reads and commands before a database lookup. The connection peer and instance have separate budgets. Signed-in play retains a slot and a separate request allowance.
- A host must permit guests on open links. A host can cancel, abort, resign or mute preset messages. A signed-in-only player stays visible to other accounts in the friend picker.
- A claim moves the seat and its exact active and ended game IDs. The first reply survives a retry. The account keeps its finished board, history, drafts and pending command. Two different pending commands require the player to settle one first.
- A guest view omits account invite metadata. The claim error recorder drops the exception text. The default status response and the fields read by iOS Build 8 retain their shipped shape.
- A count write runs independently of the response. The writer reads the switch before it opens a transaction. The held-status browser check measures the time until the landing shows working controls.
- One database test checks an eleven-card manual setup, four plies, archive fingerprint, saved board replay and claim with the pinned engine.

## Local checks

The application and test head is `a4230745c7c5516ffa4274e46eed9fc8c322fe3d`. The final documentation commit records the evidence, activation copy and release procedure.

| Check | Local result |
|---|---|
| `npm run typecheck` | Both TypeScript projects pass. |
| `npm run test:docs` | 21 files, 223 tests pass. |
| Full `npm test` coverage | 530 Vitest files pass, 1 file skips. 10,190 cases pass and 19 skip. All 121 Node cases pass. |
| Guest and compatibility selection | 11 files, 114 tests pass, zero skips. All five guest database suites run on disposable PostgreSQL 17 with runtime-role connections. The selection includes the iOS Build 8 contract. |
| `npm run build` | 591 modules transform. The production build passes. |
| `PLAYABLE_BROWSER=chromium npm run check:browser guest-link` | 1/1 passes, 95.3 s. Held status: phone 314.2 ms, desktop 163.5 ms. |
| `PLAYABLE_BROWSER=webkit npm run check:browser guest-link` | 1/1 passes, 82.7 s. Held status: phone 119 ms, desktop 117 ms. |

The full run used `npm test -- --maxWorkers=2` for 528 Vitest files (9,841 pass, 19 skip) and the Node tests. Three files used a short path to temporary storage inside the worktree. Separate `npm test` selections pass the tool gate (296), simulation (42) and animation bank (11). Counts above include each case once. An earlier `npm run test:changed` against `origin/main` selected the full suite and found the signed-in friend-picker regression. The final run includes its original account tests.


## Class C release record

The earlier [CI run](https://github.com/SaarShai/king-down-chess/actions/runs/46642142717) passed 19 checks on the prior remote head `1ec15509481fcfc8939ab1e1297ffc49d3470339`. Earlier review rounds have no recorded review of this rebased head. Keep the PR in draft until these gates pass.

1. Record the independent review against the final SHA. Have the same reviewer check any repair. Push only with owner authority and record fresh CI for that SHA.
2. On authorized staging, apply 0027 in one transaction. Apply 0028 phase 1 in one transaction, phases 2 and 3 as separate concurrent index builds, then phase 4 to check indexes and phases 5 and 6 to validate the constraints. Check RLS, runtime grants, browser denial, valid indexes and all three false values. Reapply and check that operator values persist. Follow the [database runbook](../../../../supabase/README.md#release-and-rollback) if a concurrent build fails.
3. With both features off, use two test accounts to create and accept an open link, decline or expire a link, move, reload and check history. Check the old server binary with guest rows present. With temporary staging admission, check the signed-in default and explicit host opt-in, a fresh browser joining, move one and reload, then claim into the second account. Check a finished board after reload. Check request, edge and trace logs with a disposable seat to confirm the credential is absent. Record the transport peer behind the staging proxy and measure poll limits and account play under guest load.
4. Stop new joins with `join_enabled=false`. Keep the compatible server online during the drain. Finish and claim a seated game. Test the emergency stop with `guest_seats_hard_stop=true`, signed-in claim, and recovery with the stop false. Keep counts independent. Retain the additive schema and the server that can recover unclaimed seats.
5. On the shipped iOS 1.0 (8) binary, check sign-in, default status, open link, guest opponent, legal moves and history against the combined server. Record device, build, SHA and observations.
6. Before activation, obtain the owner's decisions on the seat key, the P4 exception and host-wide consent, signed-in-only reports and blocks, the keep line, result-card action and rendered samples. Publish the approved guest privacy copy on both privacy surfaces. Publish the separate count copy before enabling counts. Approve staging, production release, guest activation and count activation separately.

## Forms list

- Web game screen (`src/interface/play`): changed. Website invite, board, Settings and result card.
- Plugin board screen (`src/plugin`): no change. Shared account pages consume the compatible server replies.
- Tool text (`src/plugin/server.ts`, `src/muse/tools.ts`): no change.
- iOS app: no change to the shipped binary or store screenshots. The guest entry is website-only.
- ChatGPT listing (`docs/submission/package`): no change.

## Follow-up

Review account recovery wording during an emergency stop, provider-return destinations, and claim-notice duration with the owner. The dark server accepts the opt-in beacon with 204 and includes the seat header in the app preflight. A web landing or person result card may request guest status. Record acceptance of these differences before release.

## Comments
