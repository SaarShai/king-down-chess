# Enforce repository and game rules before the prose ablation

Status: resolved

Replace prose tests with checks that run in the shell gate, simulation runner, claim verifier and test suite.
Keep the steering and lesson documents for all three ablation conditions.

Use `npm run deps:install` or `npm run deps:ci` when installing from a worktree. Those commands check the link before npm starts.
The npm lifecycle fallback depends on the version and command.

The design test covers ordinary movement for every king power and records the existing Darkness and March pawn moves.
It also tests the three marks in both the rules engine and search.

Typecheck, doc lint and the targeted tests passed before the ablation.
