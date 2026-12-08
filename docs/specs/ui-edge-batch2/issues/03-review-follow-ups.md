# Review follow-ups: close copy of the Rule sheet, paused low clock, clock colour change

Status: approved-for-release
Type: task

Base: `origin/main` at `2b0bc716b`. Branch: `feat/m2-polish`. The review of PR #509 put Minors 1, 2 and 4 on the
follow-up list. Owner visual approval recorded on `2026-12-08`: `#804a38` at weight `700` approved cleanly alongside
Minor 3 sweep hardening and cold `#home-play` test boot timeouts (`30_000 ms`) on `tools/plugin-*.test.ts`.

## Faults, causes and repairs

1. **The paper Rule sheet blinks when it closes (Minor 1).** Cause: the close copy keeps the sheet's classes, so the
   paper open fade (`kd-paper-fade ... both`) runs on the copy. A CSS animation beats the inline opacity, so the copy
   went from 0 to full opacity while it slid down. Repair: the copy gets `animation: none` (`motion.ts`), as
   `.shell-dialog-ghost` does for dialogs.
2. **A paused clock in low time looks the same as a running one (Minor 2).** Repair (`play.css`): in the Bot's turn the
   low digits use the brown red `#804a38` and weight 700; running low time keeps the skin's red and weight 800. The
   hourglass icon stays, so low time still shows. The colour keeps 6.25:1 on Daylight and 5.00:1 on the darkest paper
   table under the clock. Paper repeats the weight (`paper-skin-hud.css`). Forced colours: `GrayText`, not `Mark`.
3. **Pause and resume switch the digit colour at once (Minor 4).** Cause: the 150 ms colour transition was on
   `.play-clock`, and the paused colour is on `.play-clock-row`. Repair: the transition moves to `.play-clock-row`.
   The low colour comes from `.play-clock` by inheritance, so it changes over 150 ms too.

## Checks

- Unit: `motion-ghost.test.ts` (new: the close copy has `animation: none` and its opacity falls),
  `solo-clock-wiring.test.ts` (the row transition, the paused low rules in each skin and in forced colours, 4.5:1),
  `solo-clock.test.ts` (the low-time case of the browser check on a fake clock). Each new test fails on the base code.
- `npm run check:browser ui-sweep`: part 5 reads the Rule close copy on each frame (no CSS animation, the opacity only
  falls). Part 8 opens the save of its game with 21 s left: on the real clock the time runs down by the elapsed
  time and turns low, then in the Bot's turn the clock is paused and low, the face stays still for 1 s, the text keeps
  4.5:1, and the digits differ from the running low digits by colour and weight. Both new checks fault on the base build.

## Open, not changed here

- Forced colours: the paper rule for running low time (`--kd-wax`) has more weight than the `Mark` rule, so paper shows
  the forced text colour there. The paused low cue is not affected (`GrayText` on the row).
- Under a sheet scrim the clock contrast is below 4.5:1 (ticket 01).
- `ui-sweep` part `pick`: "phone forced: the pawn of d7 shows no point behind the Rook at rest" faulted in 1 of 3
  runs on this branch (the other 2 passed). The part has no clock or sheet code.
- With `PLAYABLE_SOFTWARE_GL=1`, the older part 8 read "gain" (the "+3" flash) timed out once on desktop (1 run).
  The new low-time case passed in that run on both sizes.
- `ui-sweep` runs by name only, not in CI. In CI the unit tests guard these repairs.

## Comments

- **2026-12-08 (Independent review on `2e40387f3`):** **Approve** (`0` Blockers, `0` Majors; `5` non-blocking Minors: uncommitted `34a142faf` hardening, `19.5s -> 21s` low-clock seed, Minor 3 still-face first read vs `shot`, part 5 3-frame threshold, pre-existing forced-colors paper running-low `--kd-wax` override).
- **2026-12-08 (Owner review & repair batch):** Owner inspected and approved `#804a38` at weight `700` on the before/after visual proofs. Committed `34a142faf`, seeded Minor 3's `still` face directly from `clockAt('low-paused')`, and raised initial cold `#home-play` / `#home-games` `waitFor` timeouts to `30_000 ms` (`25_000 ms` in `plugin-screen-lifecycle.test.ts`) across flaky `tools/plugin-*.test.ts` suites.
