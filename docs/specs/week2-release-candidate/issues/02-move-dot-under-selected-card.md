# A tap on the move dot in front of the selected piece makes the move

Status: ready-for-review

Branch `fix/picker-move-dot-under-selected`, made from `feat/week2-release-candidate` at `6d7e61440`
and then put on `b21591c21`. The branch is local. It has no push, no pull request and no deploy.

While this work ran, `6837bbc6f` went on the release candidate: it exchanges the two picker steps.
This change keeps that order and adds the dot rule (see The change). It removes the two dot cases of
`6837bbc6f` from `PaperPicker.test.ts`: they tap 0.9 units from the mark, which is the body of the
selected piece under the dot rule. The body case and the pin case of `6837bbc6f` stay.

## The fault

Source: the blind playtest `smoke-01` of the release candidate (commit `5533f5ffa`), friction 1. It is
6 of the 8 judged findings and a kept finding in three canary runs.

- A piece is selected. Its move dot is on the square straight in front of it.
- A tap on that dot clears the selection. No move is made and no message shows.
- This hits each one-step pawn move, and the Guard and King steps from the start row.
- In the played game the only legal move in check was such a dot. The player resigned a game that
  was not lost.

## The cause

- The pick mesh of a card is its whole frame canvas (`AnimatedPaperPiece.ts`: `cardMesh` gets
  `g.full`). The frame is wider and taller than the painted figure, and it is not seen.
- So the card of the selected piece stands over the dot of the next square, also where the dot
  shows beside the head of the figure.
- `PaperPicker.pickNdc` tested the card of the selected piece first, before the move marks. The
  card took the tap, and the caller cleared the selection.
- The scripted browser checks did not find this. They click a cell button on its exact centre, and
  that click goes past the picker (`cellCenterSquare` in `PapercraftView.ts`).

## The change

- `PaperPicker.ts`: with a piece selected, the order is now target pin, ground mark, selected card,
  marked target card. Under the selected card only a tap on a drawn move dot is a mark: the tap is
  within the drawn radius of the dot plus `DOT_MARGIN` (0.06 tile). Each other tap on the selected
  card clears the selection, as before.
- `PaperMarks.ts`: `dotRadius` gives the drawn radius of each move dot. A phone draws the dot 1.3
  times larger, so the tap area grows with it.
- `PapercraftView.ts`: the pick context has `dotRadius`. The `__kdPaperBoard` diagnostics have
  `marks`, so that a browser check can find the drawn dot.
- An exchange of the two steps alone (`6837bbc6f`) is not sufficient. The usual mark area
  (0.45 tile) then covers the head and the middle of the selected figure, and a tap there moves the
  piece. A plain ring on the next square also takes the tap. The unit tests hold this.
- `PaperPicker.test.ts`: this change removes the two dot cases of `6837bbc6f` (King e1, Guard g1).
  They tap a point 0.9 unit from a mark at the square centre, with no drawn dot, and they want a
  move. Under the dot rule that tap clears the selection. Three cases with the real mark plan
  (King, Guard, Pawn) replace them. The body case and the pin case of `6837bbc6f` stay.

## Checks

The unit runs of the three pickers and the first browser runs are on `6d7e61440` plus the change.
After the move to `b21591c21`, the focused unit run, `npm run typecheck`, `test:changed` and the
repro scripts ran again.

- Unit, red first: `KINGDOWN_TEST_FILE=src/render/papercraft/PaperPicker.test.ts npm test`.
  - The picker of the base: 5 of 25 cases fail. They are the dot taps of the King, the Guard and
    the Pawn, the phone dot and the target pin. Each gives `selected` in place of `mark` or `pin`.
  - The two steps exchanged, with no dot rule: 5 of 25 cases fail. They are the body taps of the
    three pieces, the phone dot and the marks that are not move dots.
  - The picker of `b21591c21` (the exchange of `6837bbc6f`) with the test file of this change: the
    same 5 cases fail, of 26.
  - The change: 25 of 25 cases pass. On `b21591c21` the file has 26 cases (the two kept cases of
    `6837bbc6f`; the pin case of this change is gone) and 26 pass. With `PaperMarks.test.ts` and
    `src/read.test.ts`: 123 tests pass.
  - These focused runs did not wait for the machine lease. Runs of other sessions held it for 40
    minutes. The run below waited for it.
- `npm run typecheck`: pass.
- `KINGDOWN_TEST_WEB_ONLY=1 npm run test:changed`, on `b21591c21` plus the change: 473 files pass
  and 22 are skipped; 10,398 tests pass and 429 are skipped. The tool tests: 121 pass.
- `npm run test:docs`: pass (222 tests).
- The repro scripts of the playtest (`runs/playtester-skill/runs/smoke-01/proof/`, run as copies),
  on a build of this branch, at 1280 x 800 and scale 2. The start row is random for each load, so
  the files are not those of the first runs.

| Script and mode | Piece | Click | Before (the playtest proof) | After |
|---|---|---|---|---|
| `pawn-step-repro` | Pawn e4 | (473, 337), on the dot | no move, the selection clears | the Pawn moves to e5 |
| `guard-step-repro` | Guard c1 | (325, 496), on the dot | no move, the selection clears | the Guard moves to c2 |
| `guard-step-repro` | King d1 | (398, 496), on the dot | no move at each of 45 points | the King moves to d2 |
| `guard-step-repro king` | King d1 | 19 points up the middle of the King | no move | no move; the selection clears on the card, as before |
| `guard-step-repro kinggrid` | King f1 | a grid on the square in front | no move at each of 45 points | the 21 points left of the dot clear the selection; (539, 486), beside the dot, moves |
| `guard-step-repro top` | Guard d1 | a scan down the middle | the first move is at y 486 | the same |

- The same scripts on a build of `b21591c21` plus the change:
  - Pawn e4, (473, 337), on the dot: the Pawn moves to e5.
  - King c1, (325, 496), and King e1, (471, 496), on the dot: the King moves.
  - Guard g1, (617, 496), on the dot: the Guard moves to g2.
  - King h1, the scan up the middle: (677, 512) and (677, 508) clear the selection. (677, 504)
    moves the King. See "The edge of the dot" below.
- Control, a build of `b21591c21` with no change (the picker of `6837bbc6f`): with the King on e1
  selected, a click on the middle of the King at (458, 512) moves the King to e2.

- Browser check `next-save`, new case: at 390 x 844 the King on e1 is selected, and a tap on the
  drawn e2 dot stages the move. A direct run of the script with the release driver of
  `fix/rc-stale-browser-checks` (`5536c0ecd`) passes on a build of this branch. It fails at the new
  case on a build with the picker of the base.
- `npm run check:browser next-save` is not run. On this base the check fails before the new case:
  its Home selector is stale (ticket 01, Browser checks). `fix/rc-stale-browser-checks` repairs it
  and does not change `tools/verify-next-save.mjs`.

## The edge of the dot

Open point for the lead. The task says that a tap on the body where no mark is drawn must clear the
selection. On the h file this change does not fully do that.

- The tap area of a dot under the selected card is the drawn radius of the dot plus `DOT_MARGIN`.
  At 1280 x 800 the radius is 11 px and the margin is 4 px. The paint fills 97% of the radius.
- A dot that the figure hides is moved to the right of the figure. On the h file the view angle
  puts the head of a start-row King against that dot.
- Measured, King on h1: the dot centre is at (688, 496) and the middle of the King is at x 675. The
  tap area is about 30 px wide and 26 px high. It reaches the middle of the face.
- So a tap on the face at x 677, from y 488 to y 504, moves the King. Those are nine scan points,
  2 px apart. Lower on the body, and at each other point of the card, the tap clears the selection.
- This is the fault of `6837bbc6f` (a tap on the body moves the piece) in a small form.
- Not measured: the g file, the Guard, a phone (its dot is 1.3 times larger).
- Two needs are in conflict:
  - The point (x + 13, 496) of the repro script must move the piece. On the a file the dot centre
    is at x + 27 (measured). So that point is 3 px off the dot and needs a margin of 3 px or more.
  - The face on the h file needs a margin near zero. Computed, not run: with a margin of zero the
    area starts at x 677.5, which is 3 px right of the middle of the King.
- Recommendation: keep the margin for this release. The playtest fault is a tap on the dot that
  makes no move, and the margin guards against it. A tap that moves the piece by error has Undo. A
  pick that reads the painted part of the frame removes the conflict (see below).

## Not in this change

- A tall start-row figure takes the tap that is meant for the pawn in front of it (friction 3 of the
  playtest). It has the same cause: the frame is the pick mesh.
- The refusal line in check (friction 2): `6837bbc6f` on the release candidate changes it. Not
  examined here.
- A tap on the bare tile beside the dot, under the frame of the selected piece, still clears the
  selection. Only the dot is repaired. A pick that reads the painted part of the frame (its alpha)
  repairs this and friction 3 together.
- A capture ring under the selected card: the target pin takes the tap, the ring does not.
- The dot of the square in front of a pawn sits near the middle of the square, not at the back. The
  marks are planned before the selected frame is larger. Not examined further.
