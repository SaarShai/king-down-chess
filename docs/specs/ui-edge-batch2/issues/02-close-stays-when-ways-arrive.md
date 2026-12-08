# People sign-in sheet: Close stays in place when the sign-in ways arrive

Status: ready-for-review
Type: task

Class B: the change is in the sign-in sheet code. It touches no account data, no server and no storage. The owner
asked for this repair on 2026-12-08. The owner has not yet seen the pictures.

## Fault

The sheet opened with one line, "One moment…". The answer with the sign-in ways then made the sheet taller. Close
moved 113 to 141 px on desktop and 227 to 304 px on a phone. On desktop "Continue with Google" then stood at the old
place of Close. A failed request moved Close 98 to 215 px.

## Repair

1. **The frame shows at once.** The first view is the full ways view: the line, the area of the ways, "Not now", the
   privacy line and the legal links. "One moment…" stands in the area of the ways.
2. **A place for each possible way.** The host gives the ways that the service can report (`possibleWays`): from the
   build flag and the address, with no request and no storage. A hidden reserve row for each keeps the height. On the
   web that is Google and email. An unsaved guest seat has email only.
3. **The answer fills the frame in place.** There is no second view, so the focus and the scroll stay.
4. **Fewer ways keep the height.** When the service reports fewer ways, an empty row stays above "Not now".
5. **The fail view keeps the height and the place of Close.** "Sign-in does not work now" takes the height of the
   frame. Its longer title makes the head taller, so Close keeps its place from the frame. A longer view scrolls in
   its body.

No keyframe, no open motion and no other people sheet changes. The email step, the code step and the name sheet are as
before. A host with no `possibleWays` (an injected account client) keeps the old one-line view.

## Checks

- `pages.test.ts`: the test "late sign-in ways … keep Close and Not now in the same place" now has proof at five
  sizes, for an equal answer, a smaller answer and a failed request. It was red on the code before the repair. A
  second test holds the fail view at 150% text with one possible way (red before the fix: 32.78 px).
- `guest.test.ts`: the unsaved guest seat gives email as its only possible way.
- `ui-sweep`, part `sheets`: the People sheet gets its ways 60 ms after the open (all, one of two, or a failed
  request) at 1280x800, 390x844 and 320x568. Close and "Not now" move 0 px, and a press at the first place of Close
  lands on Close. On the build before the repair the case has 5 faults at each size.

## Effects to judge

- When the live service reports fewer ways than Google and email, the sheet shows one empty row at rest.
- The fail view after a pending frame is as tall as the frame, with empty space below Cancel.
- With the answer equal to the possible ways, the ways view at rest has no pixel change in the panel.

## Open, not changed here

- The in-app path (Apple and email) and the unsaved guest path did not run in a browser or in the app.
- The Settings "Sign in" opener and the openers that need an account were not measured; they use the same sheet code.
- The kept height of the fail view is a pixel value. It does not follow a later resize; the next view clears it.

## Review record

One review by agents that did not build the change, in three parts (layout measures, the code, the browser check),
each with a second reader. Head read: the working tree before this commit. Findings that held, and the repair of each:

- A head rule of the first build moved Close in other sheets with a title of two or more lines. The rule is gone;
  the fail view now pins Close for that view only.
- With one possible way and large text the fail view was taller than the frame (Close moved 13.5 to 32.78 px). The
  fail view now takes the exact height of the frame.
- The check had no round with fewer ways and no 320x568 run. Both are in the check.
- No test held the guest bound. `guest.test.ts` holds it.

Reconcile note: the lead made these repairs after the review. Proof: `pages.test.ts` 38 of 38, the mutation of the
height rule turns the large-text test red, and the `sheets` part is green at three sizes on the new build and red on
the build before the repair.

## Comments

- 2026-12-08, owner decision: keep the empty row. When the service reports fewer ways than the host can offer, the
  sheet keeps its height and shows one empty row above "Not now".
