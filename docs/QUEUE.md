# Gameplay queue

[Rules](RULES.md) · [Decisions](gameplay/DECISIONS.md) · [Historical simulation queue](https://github.com/SaarShai/king-down-chess/blob/be3db0818/docs/QUEUE.md)

The last column links the work or its baseline, not permission to run it. Keep training plans here. Put actual attempts in the [private results store](COMPUTE.md#results-storage-and-backup), including failures. Remove answered questions when the decision or implementation lands.

The [six crowns](gameplay/DECISIONS.md#kd-2026-12-25-six-crowns) leave easier play after two losses off. Saar has yet to see it. Revisit only after his review. [Trial with `?ease=1` on `thousand/tonight-a`](../src/interface/play/crowns/ease.test.ts).

## In progress

| ID | Work | state | Why / next proof | PR or branch |
| --- | --- | --- | --- | --- |
| SAVE-LINEUPS | [Saved Bot lineups](gameplay/DECISIONS.md#kd-2026-12-27-save-lineups) | On device only | Older clients replace account settings with known fields. Before sync, preserve unknown fields on the server and test removal across versions and devices. | [Branch](https://github.com/SaarShai/king-down-chess/blob/thousand/tonight-a/src/interface/play/kept-lineups.ts) |
| POWER-TRIALS | [Freeze, Sacrifice, March and Mercy](gameplay/DECISIONS.md#kd-2026-12-27-power-trials) | Try | Compare all rivals and both colours at Focused and Fierce. Check draws, length and both Queen groups. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| KING-STYLES | [How each king plays](gameplay/DECISIONS.md#kd-2026-12-26-king-styles) | Try | Check Frost and Earth against all eleven powers at Focused and Fierce. Test the opening with players before claiming the match feels different. Keep Friendly and Spirit unchanged. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| NEW-CARDS | [Gift Ring and Crash Landing](gameplay/DECISIONS.md#kd-2026-12-27-new-cards) | Held for proof | Check both colours, the Bot, ordinary lineups and first turns. Keep both cards off until the tests pass. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| GIFT-RING | [Try Gift Ring](gameplay/DECISIONS.md#kd-2026-12-26-gift-ring) | Held for proof | Check the easier Friendly and Focused, the Bot’s attack choices and old saves. One fresh test after a price or Bot adjustment if needed. Saar decides on play. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| PAPER-RENDER | Pixel and Paper share the stone board and the live picker | Checking | [KD-2026-12-23-PIXEL-BOARD](gameplay/DECISIONS.md#kd-2026-12-23-pixel-board) replaces PIXEL-LOOK. Check both armies, staged moves, graphics loss and the phone frame budget. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| HISTORY | Retire the old lists and generated measurements | Checking | First verify the historical run index, private rebuild and archived source links. Keep the original exports available by revision. | [PR 531](https://github.com/SaarShai/king-down-chess/pull/531) |

## Next

| ID | Question | Why / next proof | PR or branch |
| --- | --- | --- | --- |
| DEAD-DRAW | Does the joined engine preserve old matches? | Rebuild the engine archive on the joined branch and check the [material draw](gameplay/DECISIONS.md#kd-2026-12-27-dead-draw) with an older reader. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| SAVED-ENDING | Does leaving during the last move keep the right score? | Check Back, reload and a late resignation on a phone. Confirm [a single result](gameplay/DECISIONS.md#kd-2026-12-26-saved-ending) and one lost heart in Gauntlet. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| LAST-KING | Does Focused finish when only a king is left? | Check the joined Bot on a phone and against people before adopting [the trial](gameplay/DECISIONS.md#kd-2026-12-26-last-king). Test Fierce on his real clock. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| FIERCE-FINISH | Does Fierce finish more quickly against people and with cards? | Check the joined Bot before adopting [the trial](gameplay/DECISIONS.md#kd-2026-12-26-fierce-finish). | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| OPENING-FREEZE | How often does delaying Freeze change the result with the new king styles? | Check the joined Bot before adopting [the trial](gameplay/DECISIONS.md#kd-2026-12-26-opening-freeze). | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| LINEUP-RETURN | Can both players finish a match across an update? | Keep online lineup promotion off until a reading phone version ships. Run the [port checks](../ports/README.md) and test both seats, rematch, sync and rollback on real devices. Protect the original Daily and Practice runs, Retry flag and saved Bot choices. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| FRIENDLY-MERCY | Does the four-sided shelter work with the easier Friendly? | Keep the original shelter and test again with lineup promotion and both colours before adoption. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| BEGINNER-BOT | How do beginners fare against Friendly after the first battle? | [The lineup test](gameplay/DECISIONS.md#kd-2026-12-26-lineup-bot) covers the opening. Check the final card game and rematches as Black. Watch five beginners play the battle, a full match and a card match before deciding which switches to keep. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| DAILY | When do we need more puzzles? | Before 21 February 2027. [Daily #84](gameplay/DECISIONS.md#kd-2026-12-23-daily) repeats set 1 unless new sets extend the table. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| WAY-OUT | [Result review](gameplay/DECISIONS.md#kd-2026-12-27-loss-review) | Keep the live prompt parked until reload and repeat suppression are checked with beginners. Check both colours and manual lineups. | [thousand/tonight-a](https://github.com/SaarShai/king-down-chess/tree/thousand/tonight-a) |
| T1-01 | Which starts and modes are comparable after the Beast cap? | Pin a fresh reference; separate Play, Match and Lab. Remove reused starts before counting confirmations. | [PR 522](https://github.com/SaarShai/king-down-chess/pull/522) |
| T1-02 | Do linear and browser evaluators agree? | Reconcile overlapping returns first. Compare the [actual loaders](gameplay/bot-brain.json) on matched starts in both modes, with mirror controls and independent grading. | [PR 527](https://github.com/SaarShai/king-down-chess/pull/527) |
| T1-03 | What changes when each side gets four cards? | Compare four each with empty hands on the same starts. Count natural draws and comebacks separately. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T1-04 | Which power and card combinations still lack evidence? | Check each combination against the shipped evaluator, not just the marginal totals. | [PR 515](https://github.com/SaarShai/king-down-chess/pull/515) |
| T1-05 | Which card pairs change the result together? | Set an interaction size the comparison can detect. Co-occurrence alone cannot establish an interaction. | [PR 514](https://github.com/SaarShai/king-down-chess/pull/514) |
| T1-06 | Is Mercy weak across opponents? | Separate rules from Bot policy. Check both score and draws, including Haste, Flight and Sacrifice. | [PR 517](https://github.com/SaarShai/king-down-chess/pull/517) |
| T1-07 | Are useful cards going unplayed? | Compare early returns and wasted Strike or Lift opportunities without forced opening moves. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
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
| TRAIN-NET | Train another residual network | No training approved. Reopen if T1-02 identifies a specific deficit. Before fitting, agree a budget and a held-out comparison against the current v3 weights, with strength and latency targets. | [PR 527](https://github.com/SaarShai/king-down-chess/pull/527) |
| TRAIN-POLICY | Replace search with a learned move policy | Retired: the trial missed its latency and playing-strength targets. Reopen only with a credible way to meet both. | [PR 507](https://github.com/SaarShai/king-down-chess/pull/507) |
| T2-01 | Crown Card | Reopen after the shared-hand baseline, with a clear phone layout and rule for the extra power. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T2-02 | Blitz Skirmish | First define how to distinguish shorter play from unfinished games. | [PR 511](https://github.com/SaarShai/king-down-chess/pull/511) |
| T2-03 | Ogre Ram or Daze | Reopen after T1-08, one push change at a time. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T2-04 | Guard Crossing | Establish the current Guard’s draw effect before adding a promotion. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T2-05 | Far Maester swap | Restore landing constraints before testing new shots and chains. | [PR 500](https://github.com/SaarShai/king-down-chess/pull/500) |
| T2-06 | Bring back nondefault cards | Reopen when the default deck is understood; compare Mirror with Control explicitly. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T2-07 | Rework Curse, Earth Quake, Rally or Fire Starter | Require a measured problem with the existing reading before changing one effect. | [PR 494](https://github.com/SaarShai/king-down-chess/pull/494) |
| T2-08 | Siege | Start with one board and a player outcome before designing a campaign. | [PR 507](https://github.com/SaarShai/king-down-chess/pull/507) |
| T2-09 | Workshop intake and new pieces | Reopen after the current roster has witnessed interactions and the intake criteria separate controls. Keep [criterion 4b separate from the strongest-phase judgment](gameplay/DECISIONS.md#kd-2026-12-13-phase). See the [lean-build ticket](specs/park-lean/spec.md). | [PR 511](https://github.com/SaarShai/king-down-chess/pull/511) |
