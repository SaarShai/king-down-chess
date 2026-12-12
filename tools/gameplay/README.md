# Gameplay canon and certification

Run these from the checkout root after `npm ci`. Use a scratch directory outside the checkout for generated files and private evidence.

```sh
scratch=$(mktemp -d)
node_modules/.bin/tsx tools/gameplay/canon-gen.ts --out "$scratch/canon.json"
node_modules/.bin/tsx tools/gameplay/canon-gen.ts --check "$scratch/canon.json"
node_modules/.bin/tsx tools/gameplay/certify.ts --canon "$scratch/canon.json"
```

`--out` writes deterministic JSON. Keep a previously reviewed copy if you want to detect change; generating a new copy immediately before checking it only proves the tool can reproduce its own output. `--check` never writes: it compares the exact bytes of a fresh emission to the supplied file. Both commands refuse a known fact mismatch. Exit codes are `0` for generated/current, `1` for drift or a missing comparison file, `2` for invalid input or an unreadable source/file.

The canon pulls catalog data from the engine registry, deal data from the game configuration, and mode and layer data from `tools/rules-matrix`. It checks the matrix's stored mode contract and source anchors. A small set of synthetic positions probes Ogre pushes, Maester swaps, Paladin removal, Freeze, Strike and March. The emitted layer map is **stated**, not executed pairwise coverage. There is no matrix dump, stored gameplay evidence, search, or simulation in these commands.

## Certification evidence

Certification reads the canon and any supplied evidence and writes one JSON report to standard output. Without private evidence the checks for it are `missing` and the verdict normally is `INCOMPLETE`; nothing is inferred from the public checkout. For reviewed evidence:

```sh
node_modules/.bin/tsx tools/gameplay/certify.ts --canon "$scratch/canon.json" \
  --evidence "$EVIDENCE_FILE" --harness-id "$CURRENT_HARNESS_SHA256"
```

The evidence is a local JSON object with `schema: "king-down/gameplay-evidence/1"` and the following optional reports. Export only summaries; do not add raw runs, seeds, paths, identities or private metadata to the checkout.

| Report | Fields besides `source` | Pass condition |
| --- | --- | --- |
| `kernel` | `cases`, `failed`, `covered`, `required` (integer counts) | At least one case, no failures, and full nonzero audit coverage. |
| `empirical` (array) | `kind`: `balance`, `playtest`, `synergy` or `oracle`; `samples`: integer count | At least one current non-oracle measurement with samples. Oracle entries are informational only: missing, stale or unusable oracle metadata does not block certification. |
| `playtester` | `harnessId`: full SHA-256; `results`: map for `C1`, `C4`, `C8`, `C9` (`PASS` or `FAIL`) | Harness ID matches `--harness-id`, and all four canaries pass. Obtain the current harness ID independently, not from the ledger being checked. |
| `ladder` | `cardPlays`, `chooserBurns`, `issues` (integer counts), `evaluators` (array of `browser` or `other`), `modes` | Card plays seen, no chooser burns or identity issues, and only the browser evaluator. Every mode (`pieces`, `powers`, `cards`, `both`) needs `focusedVsFriendly` and `fierceVsFocused` score intervals `[low, high]` in `[0, 1]`; both lower bounds must be above `0.5`. |

Each entry's `source` carries the `sourceId` and optionally the full Git `commit` recorded **when it was measured**. The versioned SHA-256 hashes worktree bytes for the checkout's committed source files (non-test JS/TS/JSON under `src`, non-test TypeScript and the mode contract in `tools/rules-matrix`, and package metadata). The clean-source check uses that same scope; historical documents are not inputs. A matching fingerprint can attest source freshness across commits; a mismatching one is `stale` even on the same Git commit. Missing or unsupported fingerprints, a matching commit alone, and a dirty scoped worktree cannot show freshness. The report gives reasons and a fingerprint of the supplied evidence file without echoing its contents or path. Older handoff formats are not accepted as current evidence; do not relabel old reports with a new digest.

Certification exits `0` only if all submitted checks pass, `1` on a failed check, `2` for invalid input, or `3` when required checks are missing, stale or unknown and none failed. It does not authenticate or rerun the producers, prove full matchup coverage, or substitute for release approval.

```sh
KINGDOWN_TEST_FILE=tools/gameplay/canon-drift.test.ts npm test
```
