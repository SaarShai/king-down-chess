# Home hero seams

Status: claimed

## Scope

Phone: the painting faded into a flat cream fill, and the paper grain of the page started on a straight line. Desktop
(1280x800): the Guide, Sign in and settings buttons sat on the Ogre's arm, above the card.

## Change

- `menus.css`, phone portrait: no flat fill on `.home-hero`; the mask fade is 120 px with a soft tail, so the painting
  multiplies into the same paper as the page.
- `menus.css`, wide desktop: the card sits above the utility buttons, and the buttons sit on the floor tiles at the bottom
  edge. `fitHome` still keeps the wide layout at 1280x720, 1280x800, 1440x900 and 1920x1080.

## Open

The card still covers most of the Beast at 1280x800 and 1440x900: the Beast stands in the lower right corner of the
painting, where the card is. At 1920x1080 its head now shows. A full fix needs a new place for the card or a new crop of
the painting: owner call.

Evidence: `runs/bonus-lanes/lane-y-visual-s1/screenshots/before|after/01-home-*.png`, `runs/bonus-lanes/lane-y-visual-s1/screenshots/after/06-home-desktop-*.png`, `runs/bonus-lanes/lane-y-visual-s1/screenshots/crops/home-seam-before-after.png`.
READY FOR OWNER REVIEW.
