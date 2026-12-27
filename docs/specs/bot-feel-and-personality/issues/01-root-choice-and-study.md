# Root choice and Gauntlet style

Type: task
Status: claimed

Use the last completed search depth to score a small set of root actions. Spend only the time and nodes that remain. Keep the primary move when the scores disagree or the mate check cannot prove the new move safe.

Use one seeded policy on both play pages, the match search helper and both study runners. Carry the saved boss style into a Gauntlet battle. Keep the enforcement archive and the save format.

The ladder and direct battle study use their registered starts on the M1. The local tests check search depth, root scores, held turns, style, saved games and enforcement identity.

## PR-1 review fixes

- Keep the full time limit and stopping rule for primary search. Limit cold probes to 24 ms through depth 2 and 8 ms at greater depths. Apply the 8% limit and leave 4 ms before the deadline. Since 23 December 2026, Friendly and Focused in a match on the website use what is left of their clock instead (`steady` in `CandidateRequest`), so a slow phone gets the same human choice.
- Keep two sets of root scores. Invalidate the table keys before each cold probe. Test one legal piece move before generating a full list at the capture horizon. Track drops and promotions when skipping attack tests for absent piece types.
- Measure each search call from entry to return. Record primary time, verification time and thread CPU time. Compare each root against live and K=1. Repeat K=1 in each group to measure timing variation on the same host.
- Keep the primary move on a held turn for either side. Resume version-1 runs from the saved battle fields. Use Focused for an unknown saved skill.
- Count eligible choice groups and check coverage against cold scores on the registered bank for both evaluators.
- Check the style lift on the named moves for Iron Vanguard and Mud Juggernaut.
- Use the canon source inputs for studies. Record the timing tool hash separately. Offer a retry when the retained page cannot match the bot move.

On the loaded M1, all three arms reach median depth 17 on linear root 40. At fixed depth 15 they search the same 139,107 nodes. Median thread CPU time is 141.786 ms for the fix, 210.083 ms for the prior version and 211.519 ms for live.

Across 480 repeats, K=6 preserves all 90 winning mates and matches or exceeds live depth on all 96 roots. P95 added time is 29.325 ms. K=1 against itself gives 29.439 ms. K=6 loses one ply against K=1 on linear roots 1 and 42 and residual root 3. All 15 repeats on those roots use zero verification nodes. The idle M1 depth check stays open.
