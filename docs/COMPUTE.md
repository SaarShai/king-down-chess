# Compute

The machine facts for runs: Kaggle, the M1, this Mac's power, the shell limit, the browser-check runner and the run recipes. The run and machine-use rules are in [AGENTS.md](../AGENTS.md). Runs are listed in [QUEUE.md](QUEUE.md).

## Kaggle

- Before a compute task (tournaments, many game sessions, training data), think of Kaggle CPU notebooks beside this Mac.
- `node tools/kaggle-tournament.mjs push|status|pull` records paired tournament shards in the private results store. Push checks a fetched commit from the project’s GitHub origin, requires the matching package lock and registers the schedule before dispatch. Use a new ID, not a legacy manifest. Do not pass `--mirrorOnly`: it has no return leg.
- Each retry has a distinct notebook and attempt ID. If acknowledgement is lost, use `status` and `pull` before retrying. Only matching, verified output can recover acceptance. Provider status alone is not a return. A missing return stays unknown.
- Pull preserves raw files separately and validates the source, hashes, schedule, both colours and endings. It exits nonzero for unresolved attempts, missing complete shards, corrupt output or conflicting games. An earlier failure stays visible after a successful retry. Read the reconciled counts, not the legacy tournament report. Legacy manifests remain readable with `status`, not importable as verified evidence.
- One notebook has 4 CPUs. It plays at about 1/5 the speed of 4 workers on the M3 Max (measured), so about 1/15 of the whole Mac. It is extra capacity beside the Mac, or while the Mac is busy.
- The account runs 5 notebooks at most at one time. Kaggle refuses a push above that ("Maximum batch CPU session count of 5 reached", 2026-10-03), and the tool reports it. Send the refused shards again with `--only`.
- Token: `KAGGLE_API_TOKEN`, or the file `.secrets/kaggle_api_token` in the main checkout (git ignores it). Never print or commit it. [HOSTING.md](HOSTING.md) lists the secret files.

## M1

- The M1 is the network MacBook. Owner, 2026-10-03: "can you have games run on that mac?"
- It plays tournament shards when it is on this Mac's network, on mains power and not busy. Its games are identical to this Mac's games.
- The steps are in [LOCAL-AI-MACBOOK.md](LOCAL-AI-MACBOOK.md), section "Tournament shards".

## Long runs and the shell limit

- An agent's background shell stops at the shell's own timeout or at the session end. The runs that it started stop with it. On 2026-10-03 a card round stopped this way at 2,315 of 2,400 games. Runs resume by game id.
- Thus start each local run that takes more than a few minutes detached: `nohup … &` on the Mac, `setsid nohup … &` in a cloud container.
- Watch the run with a separate check. When the check ends before the run, start it again. Else the results wait unread: on 2026-10-03 a night's runs finished at 18:36, and nobody read them for four hours.

## Power

- On the 61 W USB-C charger the M3 Max runs 16 workers at about half speed (93 → 177 ms a ply, 2026-10-03), and the battery goes down.
- Before a long run, check the battery with `pmset -g batt` and the charger with `ioreg -rn AppleSmartBattery | grep Watts`. If the charger is the small one, ask the owner for the larger charger.

## Browser checks

- `npm run check:browser [name ...]` builds the app, serves the build on 127.0.0.1 at a free port and runs the named checks one at a time in that run. With no name, it runs all checks that are not "by name only". Each run prints and keeps its own output folder under `kingdown-check-runs` in the system's temporary folder.
- `npm run check:browser -- --help` lists the checks, their time limits and the settings each check gets.
- One heavy local command at a time on the machine: each run takes the per-user machine lease (`tools/test-lock.sh --machine`, `$HOME/.cache/kingdown/machine.lock`), which `npm test` and `tools/deploy.sh` share. A second run waits with one line. CI takes no machine lease. Inside one clone the runner also takes one of three slots for its build and for each check. A check that asserts time or shares the test database (`king-effects`, `painted-game`, `qa`, `plugin-oauth`, `plugin-ui-http`) is exclusive: it takes every slot of the clone, and a run that waits for it goes first. The slot count is the constant `SLOTS` in `tools/lib/lock.mjs`; it is 3 since the measurement of the [after-redesign spec](specs/after-redesign/spec.md), §3.4 (ticket 05, 2026-10-10).

## Training inputs and outputs

Keep the question, baseline, budget and promotion criteria in [the gameplay queue](QUEUE.md). A training plan is not permission to fit or ship weights.

The `train` commands in `src/sim/gen.ts` and `src/sim/powers-net.ts`, the Texel fit in `src/sim/tune.ts` and `tools/policy-train.ts` register the corpus hashes, source, settings and candidate before fitting. The CLI prints a study and attempt ID. Full receipts and the primary candidate bytes stay in the private results store. Existing candidate and report outputs are still written; a leftover file from another fit cannot count as success.

Preflight refusal, a failed fit, incomplete outputs and a missing return are different outcomes. An error before inputs are available to register a study does not start a fit. Check the recorded artifact hash before comparing a candidate. Adoption requires separate evidence and a loader record update.

## Recipes

The run recipes of the 2026-10-03 handoff, now in the [tasks archive](tasks-archive/). Follow the run and machine-use rules in [AGENTS.md](../AGENTS.md). For the tests and the browser checks, use `npm test` and `npm run check:browser`.

Run the whole unit suite only as `npm test`. It waits for the machine's test lock, `tools/test-lock.sh`. A bare `vitest run` or `npx vitest` with no file skips the lock. Its load made the deploy's timed judge tests fail on 2026-10-19. Run one file as `KINGDOWN_TEST_FILE=<file> npm test`. Do not put npm or npx between the lock and vitest: Node closes the lease descriptor in its children, so a kill of that layer frees the lease while vitest still runs.

- **Tournament:** `npx tsx src/sim/tournament.ts run --id <id> --none --pairs <n> --depth 3 --seed <n> --armies perPair`. Each game plays the product rules of its mode (`gameConfig('play').rules`); a `--rule key=value` flag overrides one key. `--ruleBase defaults` plays the old base (`DEFAULT_RULES` under the flags): add it to resume or repeat a round whose spec file has no `ruleBase` key, with the flags of that spec (for example `sim/out/kp2-r13.tournament.json`).
- **Sim run:** `npm run sim` without `--spec` plays the product rules of the mode that `--rule kingWhite=`, `kingBlack=` and `hands=` imply. `--ruleBase defaults` plays the old base. A spec file with a king or a hand needs `"ruleBase"`, or the run stops.
- **Card round:** add `--powers none,cards3,cards6 --mirrorOnly` (for example `sim/out/cards-b2.tournament.json`).
- A run continues from its last game id. Start a long run detached (see "Long runs and the shell limit").
- **Legacy local report:** `npx tsx src/sim/tournament.ts report --id <id> [--id <id2> …]`. Do not combine these files with receipt-backed Kaggle returns.
- zsh does not split `$VAR` into words, on this Mac and over `ssh M1`: write each flag in full, and keep a PID list in an array (`pids+=($!)`, then `kill "${pids[@]}"`). A process that a command over `ssh` starts in the background keeps the session open until it ends, unless all its output goes to a file (`> /dev/null 2>&1`). Stop a temporary load or test process with a `trap` on `EXIT`, so that a failed command stops it too; a long run that must outlive the shell starts detached instead (see "Long runs and the shell limit").
- zsh reads a glob and a line of `=` signs before the command does: put each pattern in quotes (`find src -name "*.test.ts"`), and print a divider with `echo "===="`.
- **Kaggle:** `node tools/kaggle-tournament.mjs push --id <id> --shards <n> [--first <i> | --only <i,j>] -- <run flags>`, then `status` and `pull` with the same `--id`. Push the commit first. The notebooks play that commit, so the local shards must play the same commit.
- **M1:** the steps and the `PATH` line are in [LOCAL-AI-MACBOOK.md](LOCAL-AI-MACBOOK.md), section "Tournament shards".
- **Engine:** the tournaments play the linear evaluation; the sim never uses the residual net of the computer player in the browser. Thus the balance numbers are for the linear-evaluation engine at the depth of the run.
- **Raw games:** git does not keep `sim/out/*.jsonl` on the pull-request branches. The branch `claude/kp2-results` on origin holds them: rounds 2–18, `fi-r11..13`, the card rounds and the piece runs. The older branches that the handoff named (`claude/kp2-results-r11-r12`, `claude/kp2-results-r13-cards` and the shard branches) are not on origin (checked 2026-10-07). To get a file: `git fetch origin claude/kp2-results && git checkout origin/claude/kp2-results -- <files>`, then `git restore --staged <files>`.
- **Stop a process:** do not `pkill -f` a pattern that also matches your own shell command; stop it by its PID. A `pgrep -f` wait loop can find itself.

## Results storage and backup

The authoritative result collection on the main Mac is `/Users/za/King Down/results`, on the local drive (the owner, 2026-11-05: "use the local drive"; the card disk was full, and a full card stopped `npm test` and the publish). `~/.config/king-down/results.json` records the folder, its volume and the volume UUID. The shared result-root module stops if the folder is absent or the volume UUID differs. The copy on the card disk (`/Volumes/card disk/King Down`) is the state at the move and gets no new results. A machine without that configuration, such as M1 or Kaggle, uses its local `sim/out` spool. An explicit `KING_DOWN_RESULTS_DIR` selects a test or remote spool. Do not use that override to bypass a missing results folder on the main Mac. Tests set it to a temporary folder, so no test writes to the collection.

The daily Codex maintenance job runs at 06:00 Pacific. It collects local and M1 spools and verifies their Google Drive backup. This Mac must be available and M1 reachable for a complete collection. To collect M1 results before analysis, run `python3 tools/results-store.py collect --m1` on the main Mac. For an immediate cloud backup, use `tools/backup-sim-out.sh`. The collector reads all registered local worktrees and all M1 project `sim/out` folders. It does not delete sources. Strictly appended logs retain their previous version. Other conflicts stay in `.variants/<sha256>/<path>` with source manifests; the balance reader excludes them from automatic samples pending provenance review. Do not concatenate different runs.

Snapshots in `King Down/results-backups` contain a file manifest and compressed source provenance. Large files use immutable objects in `King Down/results-objects`; small files share a verified compressed pack. Unchanged objects are reused, including independently copied legacy Drive data. The job checks decoded content locally and cloud checksums for every referenced object before updating `latest.json`. Old objects and snapshots remain. Missing M1 access or a missing results folder prevents a complete-success report.

To restore a snapshot, read its `manifest.json`. Each file names its object, decoded SHA-256 and size. Decode `gzip` objects, copy `plain` objects, or extract the named member from a `tar-gzip` pack. Verify every restored file against its SHA-256. Never delete `results-objects` while retaining manifests that reference it.

Git does not track `sim/out`. `.gitignore` ignores the whole folder. The old reports are at `1476f55c:sim/out/`. The [removal record](specs/retro-2026-10-20/issues/04-retro-records.md) gives the restore command. The tournament test fixtures are in `src/sim/fixtures/tournaments/`. Old worktrees that lack the new root module remain spools until their code is updated; the collector includes them.

## Study receipts and public evidence

Only receipt-backed launchers produce decision evidence. Treat direct simulator logs, shell jobs and notebook downloads without a matching registered attempt as exploratory. Never backfill a successful launch from a filename or use the size of a file to settle conflicting results.

Register an approved study through `openStudyReceipts()` before dispatch. Only start the work inside `dispatchAttempt`'s callback. Store provider acceptance or refusal there. Import hashed bytes with `stageReturn` before reconciling the study. A failed write stops dispatch; a lost acknowledgement or missing return is unknown. The private `study-receipts/` tree travels with the results collection. Collection prints counts and unresolved attempts, not a success verdict. To inspect it again, run `node tools/reconcile-studies.mjs`.

For a decision, run `node tools/study-evidence.mjs STUDY_ID DECISION_ID` in the checkout with the verified collection. Review the small generated JSON and link it from the corresponding `## KD-…` section of `docs/gameplay/DECISIONS.md` as `[Evidence](../balance/evidence/DIGEST.json)` in the same PR. Use the printed digest in place of `DIGEST`. Do not commit private receipts, inputs, raw games or training artifacts.

The first supported comparison is White score across distinct, paired starts with natural endings. The interval assumes independent starts, not independent games within a pair. The generator rejects incomplete, conflicting and cut-off samples instead of silently dropping rows. Reused starts across studies are not fresh confirmation. A training receipt proves the identity of one completed candidate, not that it is stronger. Other metrics need their own estimator and tests. CI validates public fields and links, not the underlying private games.

## Lab 2 registration inputs

The two December campaigns use a private, versioned registration bundle. An operator installs it independently of the game, the proposed manifest and returned results. The run cannot select a different reference. A missing bundle stops the run. The original staged plans and [historical criteria](balance/lab2-criteria-v1.json) are not permission to launch.

The 1 December plans predate the [three-capture Beast limit](gameplay/DECISIONS.md#kd-2026-12-12-beast-03).
The [archive check](../src/balance/lab2/campaign.ts#L136) expects the original rules with no `beastChainMax` field.
Keep the plans staged. The runner still requires all current rules.

Before retiring the old research folder, copy its `baselines`, `campaigns` and `tools` directories into a **new**, private `~/.config/king-down/registrations/lab2-v1/` on the machine that verifies the campaigns. Preserve the original bytes. Do not replace an existing registration. The `tools` files here are provenance inputs only: the verifier hashes them and never executes them. Keep this bundle and the original snapshot out of Git.

Run `KINGDOWN_TEST_FILE=src/balance/lab2/campaign.test.ts npm test` to check the installed plans and frozen pilot positions. Without the bundle the independent [schedule reference](../tools/lab2-schedule-reference.ts) still checks both tracks in CI. It builds the starts and keys separately from the runner. The manifest’s historical command string remains part of its identity; pass the actual file to `--manifest`.
