# "No power" on the setup sheet is not teal

Status: claimed

## Scope

"No power" under each king was teal, so it looked like a link.

## Change

- `paper-skin-screens.css`: `.setup-seat-power` without a power emblem uses muted ink (`--kd-ink-3`). A chosen king's
  power name keeps teal. The Cards switch inlay does not change.

Evidence: `runs/bonus-lanes/lane-y-visual-s1/screenshots/crops/nopower-before-after.png`, `runs/bonus-lanes/lane-y-visual-s1/screenshots/before|after/02-setup-*.png`. READY FOR OWNER REVIEW.
