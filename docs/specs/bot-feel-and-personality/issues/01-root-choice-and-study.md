# Root choice and Gauntlet style

Type: task
Status: claimed

Use the last completed search depth to score a small set of root actions. Spend only the time and nodes that remain. Keep the primary move when the scores disagree or the mate check cannot prove the new move safe.

Use one seeded policy on both play pages, the match search helper and both study runners. Carry the saved boss style into a Gauntlet battle. Keep the enforcement archive and the save format.

The ladder and direct battle study use their registered starts on the M1. The local tests check search depth, root scores, held turns, style, saved games and enforcement identity.

## PR-1 review fixes

- Limit the time for cold probes. Keep the full time limit for primary search.
- Keep the primary move on a held turn for either side. Resume version-1 runs from the saved battle fields. Use Focused for an unknown saved skill.
- Count eligible choice groups and check coverage against cold scores on the registered bank for both evaluators.
- Check the style lift on the named moves for Iron Vanguard and Mud Juggernaut.
- Use the canon source inputs for studies. Record the timing tool hash separately. Offer a retry when the retained page cannot match the bot move.
