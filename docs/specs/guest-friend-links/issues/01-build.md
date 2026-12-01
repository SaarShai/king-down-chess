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


## Independent review and repair

The independent Class C review requested changes on `35fa5b0ce8990be6c0070e587192d924147b6e89`. It covered 43 commits from base `34ef4e067807b22163bde61f03cc4d33392823c8`. The reviewer ran 304 selected tests and two client fixtures. The database transfer passed. Findings 1 to 3 blocked release.

The single repair commit is `50960212ba2a5354e3ea9eaae92982fcfe3d2ff1`.

| Finding | Repair and evidence |
|---|---|
| 1. A later Settings sign-in could claim a guest seat. | Keep saves the seat ID with the provider flow. The return checks the flow, seat and signed-in account. A failed Keep start followed by a successful Settings return sends zero claim requests. |
| 2. A lost join reply could strand a seat during a drain. | A read-only lookup matches the accepted invitation and live seat key. New joins still take the switch lock. The database test discards the first reply, closes admission and recovers one seat, one game and one join. A different key cannot join. An explicit account claim with the saved key works with an empty local list, including under the emergency stop. |
| 3. A second tab could discard a pending move after claim. | Before the request, the shared seat record saves the claiming account and the exact command receipt. A second tab that receives `SEAT_CLAIMED` keeps the key. The tests cover a lost reply and a failed local write. A different account sends no claim. The original account retries, receives the original command ID and clears the shared record. |
| 4. Guest join bodies could be read before admission. | The peer and instance checks and the three-request limit precede body reads. With three readers held, another join and a command both get 429 before either starts reading. An account creates a game while all three readers are held. |
| 5. A beacon waited for its database writer. | The beacon uses the same background count writer as game creation and commands. The HTTP test receives an empty 204 with the writer still held. The database tests wait for writes before checking stored counts. |
| 6. The local 20-game limit could hide an active Daily board. | A board missing from the local list checks the live seat. The regression adds 20 newer IDs, reopens the active Daily board during a drain and checks its ID, speed and guest ownership. |
| 7. Two earlier unit assertions were replaced. | In `601f3b8d6`, each of four specified legal moves replaces a check for any move. In `a4230745c`, the test checks the released archive fingerprint and compares its play against the local worker. Both checks pass. The trailer hook counts registered browser and probe assertions. This repair removes zero registered assertions. |

### Repair verification

| Check on the repair commit | Result |
|---|---|
| `npm run typecheck` | Both TypeScript projects pass. |
| `npm test` with a focused file selection and two workers | 569 tests in 31 files pass, with zero skips. The selection includes all five guest database suites on disposable PostgreSQL 17.11, guest storage and claims, admission, HTTP, counts, provider returns, iOS Build 8, the client routes and the people controller and host. |
| `npm run test:docs` | 21 files pass. 222 tests pass. The pinned-history check skips in this shallow checkout. |
| `npm run build` | 591 modules transform. The build passes. |
| Chromium guest-link browser journey | 1/1 passes in 95.4 s. With status held, the landing controls appear in 335.4 ms on the phone and 168.4 ms on desktop. |
| WebKit guest-link browser journey | 1/1 passes in 84.0 s. With status held, the landing controls appear in 168 ms on the phone and 112 ms on desktop. |
| Repository checks | The worktree status with all untracked files and the whitespace check from `origin/main` are empty on the repair commit. The protected paths have no repair diff. |

During verification, the route sample check required a sample for the recovery lookup. Two beacon fixtures required explicit waits for the background writes. The first Chromium run reached the returning-player notice because the fixture installed a session before Home opened. The repair adds a wait for Home before that fixture step. Both browsers then passed on a clean checkout of the repair commit inside the worktree.

### Browser claim re-check and repair

The re-check on `af72269524dac0964fadef603657d3fe2d8d5c3f` requested changes for three browser cases. Each new regression failed on that head. Local repair commit `9eb0caf08047f060592c88023843a3edd7ac1629` changes the guest seat store, the browser host and their tests.

- A tab saves the key, then fails to save a game ID. A second tab reopens the invite and loses its claim reply. The first tab receives `SEAT_CLAIMED` and reads the latest shared record under the seat lock. The record stays byte-for-byte intact. A third tab recovers the original command receipt for the claiming account.
- The opponent gets a 503 and then `OWN_GAME`. The refusal releases the account binding and keeps the key and receipt. The eligible account sends the next request and receives the original receipt. This also passes when only the pending claim holds a copy of the receipt.
- During an emergency stop, a saved guest game A and an unverified account board B use separate sign-in paths. Ordinary provider sign-in returns to B and sends zero claims. A known guest board still offers Keep.

| Local check | Result |
|---|---|
| `npm run typecheck` and `npm run build` | Both TypeScript projects pass. The build passes with 591 modules. |
| Focused `npm test -- --maxWorkers=2` | 595 tests in 32 files pass with zero skips. The selection covers all people and host files, the client and provider return, all five guest database suites, HTTP, admission, counts, seat display and iOS Build 8. The database is disposable PostgreSQL 17. |
| `npm run test:docs` | 222 tests pass in 21 files. The shallow checkout skips the pinned-history check. |
| `PLAYABLE_BROWSER=chromium npm run check:browser guest-link` | The phone and desktop journey passes in 88.2 s. |
| `PLAYABLE_BROWSER=webkit npm run check:browser guest-link` | The phone and desktop journey passes in 85.2 s. |

The browser checks use a local provider. The earlier full-suite result applies to the earlier head. The repair stays local. Independent review, fresh CI, two-account staging and owner approval remain release gates.

## Class C release record

The earlier [CI run](https://github.com/SaarShai/king-down-chess/actions/runs/46642142717) passed 19 checks on the prior remote head `1ec15509481fcfc8939ab1e1297ffc49d3470339`. The review and repair above supersede the earlier review record. Keep the PR in draft until these gates pass.

1. Record the re-check verdict on the PR when authorized. Obtain independent review of the browser repair before release. Push only with owner authority and record fresh CI for that SHA.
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
