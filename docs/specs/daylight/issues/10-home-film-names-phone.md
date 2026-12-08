# Keep the piece names of the Home film clear of the top buttons on a phone

Status: ready-for-review

## Fault

Home on a phone with a game in progress has a square art box, so it plays the
square film. The film paints the name of each piece along its top edge. The top
buttons lie over that edge: each name passed under the Sign in button at
320x568, 360x640 and 390x844. Home with no game plays the portrait film, whose
names start below the buttons.

## Scope

Change only the film layer, and only while it shows a name. Keep the still, the
logo, the Home layout, Home with no game, the tablet layout and the desktop
layout as they are.

- While a name shows, the film sits smaller on the foot of the art box. The top
  of a name is 8 px below the top buttons. The figures keep their feet.
- The last name is gone at 21.0 s. From then to 21.45 s the film grows to the
  whole art box, together with the painting in the film. The still takes its
  place at 23 s with no jump.
- The size is a function of the film time, so a stall or a seek cannot leave
  the film small at the end.

## Options that were not used

- Move the art box down: this moves the still under the logo, and the top
  buttons lose the sky behind them.
- Move the film down with no change of size: the foot of the art box cuts the
  legs of the figures.
- The portrait film in the square art box: the box shows only the top 59% to
  74% of that film, and the still changes.
- A new square film: no script for the delivered film is in the project. A
  second encode from the delivered files loses quality and adds three files.

## Check

`npm run check:browser home-film-names` (by name, not in CI). It fails on the
commit before this repair.

## Owner review

The owner approved the look of the smaller film on 2026-12-07, from the before and after pictures.
