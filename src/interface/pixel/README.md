# The pixel interface

The skin of the whole interface when the board style is Pixel. It is a translation: the places, the sizes, the words and the
touch areas belong to the other sheets. Paper never loads these files.

## One grid
- `--u` is one drawn pixel (2 CSS px on a 1x, 2x or 3x screen). Plates, frames, icons, titles, pictures and lines use it.
- `--t` is half of it. Only reading letters, small medals and the rival's portrait use it.
- `index.ts` sets both, always as whole device pixels. Write sizes as `calc(6 * var(--u))`, never `1px` or `.5em`.
- No gradient, blur, round corner, soft shadow or turned picture. Light comes from the palette steps and from dots in a 4x4 order.

## How a rule is written
Put each rule inside `:root:not(#_#_#_)[data-gui=pixel] { & .thing { … } }`. That wrapper outranks the oak sheets, so you need
no `!important`, except against another `!important`. `skin.css` holds the tokens, the letters, the icons, Home, New game and the match.
Give other screens their own file beside it and import it in `index.ts`.

## The parts (`parts/`, one sheet)
Each token is a whole `border-image`. Use it as `border: 0 solid transparent; border-image: var(--px-plate); background: none;`.
The corners stay, the edges and the middle repeat. Nothing is stretched.

| Token | Part | Use |
|---|---|---|
| `--px-bar`, `--px-bar-down` | gold bar | the one action that goes on |
| `--px-plate`, `-down`, `-off` | iron plate | a button that helps; `-off` cannot go yet |
| `--px-slot` | dark slot with an iron edge | a field, a switch, the track of a choice |
| `--px-tab` | gold tab | the chosen part of a slot |
| `--px-card`, `--px-card-off` | parchment | a page or card that is read |
| `--px-frame` | brass corners with rivets | a panel that stands free (no middle: give it `--px-oak`) |
| `--px-brackets` | bright corners | the chosen thing |
| `--px-chip` | small dark label | a count |
| `--px-disc`, `-down` | round iron button (`background`) | menu, back, guide |
| `--px-oak`, `--px-beam` | wood and the iron beam (`background`) | the tray; the beam closes its top |

`parts/` also has the lock, the gem of a title, the stud of a switch, the ring, the badge and the rivet.

## Letters
`dress.ts` gives each text the drawing that is nearest to its size (`data-pxt`): Text 14, 16, 18, 22, 24 and Title 16, 18, 24,
28, 34. A pixel letter is sharp only at the size in its name. To change a text, change its normal `font-size`; the mark follows.
`data-pxt="no"` leaves an element alone.

## Icons and pictures
- `icons/`: a line drawing (`svg.table-icon`, `svg.kd-icon`) gets `data-ico=<name>` from `dress.ts` and shows the drawn icon in
  the colour of its text. A new icon: add the file, one line in section 3 of `skin.css` and the start of its path in `ICONS`.
- A pixel picture in an `<img>` gets whole device pixels for each of its cells (`data-pxi`). Its layout box keeps its place.
- Pictures that the game swaps by board style live in `public/ui/pixel-art/` and go through `piece-art.ts` or `power-mark.ts`.
