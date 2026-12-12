# King Down Chess

- Verify edits with `npm run typecheck` and `npm test` (use `KINGDOWN_TEST_FILE=<path> npm test` for targeted runs).
- Never print secrets, `.secrets/`, or process environments (`env`, `printenv`, `ps aux`, `pgrep -l`).
- Never write AI model names in code, docs, or commits.
- Keep player-facing copy in plain English (`capture` not `take`, `Bot` not `Computer`).
- Do not commit changes unless asked.

## Gameplay

- Change the affected pages in the same PR as the code. `docs/RULES.md` explains this version. `docs/gameplay/DECISIONS.md` records the date, Saar's words (mark unverified attribution as reported), Try or Ship, PR or commit and what it replaces. `docs/QUEUE.md` holds open work, training plans and reasons to revisit parked ideas. Link each row to a PR or branch.
- For gameplay defaults, change RULES and cite a real `Decision: KD-…` in the PR body. For a refactor instead, end the body with `No-rule-change: <reason>`. Add a behaviour test. Keep the Bot record in sync with its loader.
- Keep raw results and training records private. Link only small decision evidence from `docs/balance/evidence/`. Measurements cannot authorize a release. Do not start another tracker.
