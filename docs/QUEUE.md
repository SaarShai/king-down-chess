# Gameplay queue

[Rules](RULES.md) · [Decisions](gameplay/DECISIONS.md) · [Historical simulation queue](https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/QUEUE.md)

The last column links the work or its baseline, not permission to run it. Keep training plans here. Put actual attempts in the [private results store](COMPUTE.md#results-storage-and-backup), including failures. Remove answered questions when the decision or implementation lands.

## In progress

| ID | Work | state | Why / next proof | PR or branch |
| --- | --- | --- | --- | --- |
| PIXEL-LOOK | Pixel as a third board style | Checking | [KD-2026-12-22-PIXEL](gameplay/DECISIONS.md#kd-2026-12-22-pixel). Papercraft stays the default. Next proof: Saar plays it before a release. | [feat/pixel-look](https://github.com/SaarShai/king-down-chess/tree/feat/pixel-look) |
| HISTORY | Retire the old lists and generated measurements | Checking | First verify the historical run index, private rebuild and archived source links. Keep the original exports available by revision. | [PR 531](https://github.com/SaarShai/king-down-chess/pull/531) |

## Next

| ID | Question | Why / next proof | PR or branch |
| --- | --- | --- | --- |
| DAILY | When do we need more puzzles? | Before 21 February 2027. [Daily #84](gameplay/DECISIONS.md#kd-2026-12-23-daily) repeats set 1 unless new sets extend the table. | [thousand/daily](https://github.com/SaarShai/king-down-chess/tree/thousand/daily) |
| T1-01 | Which starts and modes are comparable after the Beast cap? | Pin a fresh reference; separate Play, Match and Lab. Remove reused starts before counting confirmations. | [PR 522](https://github.com/SaarShai/king-down-chess/pull/522) |
| T1-02 | Do linear and browser evaluators agree? | Reconcile overlapping returns first. Compare the [actual loaders](gameplay/bot-brain.json) on matched starts in both modes, with mirror controls and independent grading. | [PR 527](https://github.com/SaarShai/king-down-chess/pull/527) |
| T1-03 | What changes when each side gets four cards? | Compare four each with empty hands on the same starts. Count natural draws and comebacks separately. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T1-04 | Which power and card combinations still lack evidence? | Check each combination against the shipped evaluator, not just the marginal totals. | [PR 515](https://github.com/SaarShai/king-down-chess/pull/515) |
| T1-05 | Which card pairs change the result together? | Set an interaction size the comparison can detect. Co-occurrence alone cannot establish an interaction. | [PR 514](https://github.com/SaarShai/king-down-chess/pull/514) |
| T1-06 | Is Mercy weak across opponents? | Separate rules from Bot policy. Check both score and draws, including Haste, Flight and Sacrifice. | [PR 517](https://github.com/SaarShai/king-down-chess/pull/517) |
| T1-07 | Are useful cards going unplayed? | Compare early returns and wasted Strike or Sky Lift opportunities without forced opening moves. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T1-08 | What changed when the Paladin returned? | Isolate its starting advantage, Archer captures and non-pawn self-removal from the Beast change. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T1-09 | Are adjacent Bot levels distinct with cards? | Check the four-card ladder, held-out styles and coaching examples independently. | [PR 518](https://github.com/SaarShai/king-down-chess/pull/518) |
| T1-10 | Does the draft separate tiers? | Keep Gauntlet off until draft and pick policy are checked at the actual move budget. | [PR 519](https://github.com/SaarShai/king-down-chess/pull/519) |
| LEARN | Does [Three Seals, the first lesson](gameplay/DECISIONS.md#kd-2026-12-13-lesson), help a new player decide when to stop? | Observe understanding, retries and willingness to play again. Bot difficulty is not player feedback. | [PR 522](https://github.com/SaarShai/king-down-chess/pull/522) |
| CHALLENGE | Which challenges belong in the rotation? | Try the strongest ten and one matched pair with new players. Watch for confusion, boredom and demand for optional hints before cutting or rotating puzzles. | [PR 510](https://github.com/SaarShai/king-down-chess/pull/510) |
| INVITE | Should guests be able to join without signing in? | The invited friend moves first in Play a person. Guest access still needs a separate decision. | [PR 499](https://github.com/SaarShai/king-down-chess/pull/499) |

## Parked or retired

| ID | Idea | Why / reopen when | PR or branch |
| --- | --- | --- | --- |
| HINTS | Hints and clues: the Learn Hint, Start's Hint and Show me (challenges, card game, opening), and the Week one and Week two clues | [Parked by Saar](gameplay/DECISIONS.md#kd-2026-12-13-hints): “let's park hints altogether.” Off behind `HINTS_ON` (Learn) and `KD_HINTS` (studies); `hints=on` in the link shows them for checks. Reopen when Saar asks. First make the opening hint aim at a plan (develop, protect, use a card) and never suggest undoing the previous move; the 12 December play-test lost a rook, a knight and the bishop following it. | [park/hints](https://github.com/SaarShai/king-down-chess/tree/park/hints) |
| PAPER-ART | The illustrated piece and board art (Original) | [Parked by Saar](gameplay/DECISIONS.md#kd-2026-12-13-paper): “let's take the paper engine and park it.” Players keep seeing it; no new work. Reopen if Saar rejects the pixel art directions or asks for it. First make each piece readable at a glance: the play-test read the knight as a Roman soldier and the rook as a rock monster. | [PR 520](https://github.com/SaarShai/king-down-chess/pull/520) |
| PAPER-RENDER | The Papercraft renderer: `src/render/papercraft/` and the paper skin in `src/interface/play/paper-skin*` | [Parked with the art](gameplay/DECISIONS.md#kd-2026-12-13-paper). It stays the default board; no new work beyond a fix Saar approves to keep the current game working. Reopen when the pixel art project chooses how pieces and boards are rendered, or if Saar keeps Papercraft. | [PR 492](https://github.com/SaarShai/king-down-chess/pull/492) |
| TRAIN-NET | Train another residual network | No training approved. Reopen if T1-02 identifies a specific deficit. Before fitting, agree a budget and a held-out comparison against the current v3 weights, with strength and latency targets. | [PR 527](https://github.com/SaarShai/king-down-chess/pull/527) |
| TRAIN-POLICY | Replace search with a learned move policy | Retired: the trial missed its latency and playing-strength targets. Reopen only with a credible way to meet both. | [PR 507](https://github.com/SaarShai/king-down-chess/pull/507) |
| T2-01 | Crown Card | Reopen after the shared-hand baseline, with a clear phone layout and rule for the extra power. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T2-02 | Blitz Skirmish | First define how to distinguish shorter play from unfinished games. | [PR 511](https://github.com/SaarShai/king-down-chess/pull/511) |
| T2-03 | Ogre Ram or Daze | Reopen after T1-08, one push change at a time. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T2-04 | Guard Crossing | Establish the current Guard’s draw effect before adding a promotion. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T2-05 | Far Maester swap | Restore landing constraints before testing new shots and chains. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T2-06 | Bring back nondefault cards | Reopen when the default deck is understood; compare Mirror with Control explicitly. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T2-07 | Rework Curse, Earth Quake, Rally, Ice Wall or Fire Starter | Require a measured problem with the existing reading before changing one effect. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T2-08 | Siege | Start with one board and a player outcome before designing a campaign. | [PR 507](https://github.com/SaarShai/king-down-chess/pull/507) |
| T2-09 | Workshop intake and new pieces | Reopen after the current roster has witnessed interactions and the intake criteria separate controls. Keep [criterion 4b separate from the strongest-phase judgment](gameplay/DECISIONS.md#kd-2026-12-13-phase). See the [lean-build ticket](specs/park-lean/spec.md). | [PR 511](https://github.com/SaarShai/king-down-chess/pull/511) |
