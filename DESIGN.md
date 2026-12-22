# King Down interface trial

Branch `codex/quiet`. This local trial starts with the previous interface on `codex/king-table`. Both copies start at `8e977cb14`. The screen comparison uses the previous interface as its baseline.

## Start with the position

Show the reason for the next action. Keep the action close to the board. A fresh Home shows an Archer and a target. One saved match gets its own board and Continue. Several matches get a list with a position, opponent and turn for each match. Intro loads the film on demand.

Start the default Bot game in one tap. Put custom choices in New game. Keep Start game on the main setup screen. Done returns from a power or card choice to setup.

See `src/interface/play/home.ts:227–268,327–361,394–401`, `src/interface/play/main.ts:931–959` and `src/interface/play/setup-table.ts:126–159,562–585,733–748`.

## A move has a beginning and an end

- Pick a piece, a power or a card. Show legal steps and captures on the board.
- Show the last reply on the board. Replay shows it again. After a step, the same button says Undo. Undo reverses one step. Replay never changes the position.
- End turn finishes the local turn. Send asks the service to confirm a turn. Keep the position until the first answer or a later check settles the turn.
- Keep the board in place when controls change. On a phone, keep the actions below it. On a wide screen, keep them at the side.
- A time claim is a separate request. Hide the duplicate action while it travels. Show a win only when the service confirms it.

See `src/interface/play/main.ts:1268–1315,1782–1811,2219–2259,3109–3124`, `src/interface/play/turn.ts:14–104` and `src/interface/people/host/games.ts:69–92`.

## Use one Guide

Open Guide with a piece, card or power selected. Show its rule and a small example. Keep the position in sight. Practice opens a separate board. Return to the same unfinished turn.

With nothing selected, Guide names the pieces on the board. Select one to see its rule. All topics opens the complete Guide. Hold Guide for a brief look at names. Menu also offers Piece names. Use the square under each piece as its target. A tall piece must leave other targets in reach.

See `src/interface/play/main.ts:1268–1281,3333–3348,3421–3521`, `src/interface/play/piece-names.ts:8–83`, `src/interface/play/field-guide/page.ts:82–207,245–284,335–365` and `src/interface/play/turn-guides.ts:59–97`.

## Teach one decision at a time

The Archer shot teaches aim and confirmation. The first Beast challenge gives a count. End turn stays available during the chain. The last challenge tests when to stop. Never change the colour of its End turn button to signal the answer.

Home and Learn share one count. The three opening puzzles and the twenty campaign puzzles share one Beast puzzle. Count it once. Keep all 22 wins, the original puzzle IDs and saved moves. Practice leaves the saved match intact.

See `src/interface/play/seals.ts:6–15,45–66`, `src/interface/play/seal-table.ts:195–265,300–313`, `src/interface/learn/trail.ts:8–55`, `src/interface/play/shell.ts:132–161` and `src/interface/play/match-replay.ts:7–27`.

## Use contrast with a purpose

| Element | Use |
| --- | --- |
| Gold | Primary action, selected piece or current step |
| Deep teal | Quiet controls and the area around the board |
| Warm white | Main text and the pages of the Guide and Learn map |
| Mint | Free actions and completed steps |
| Coral | Capture squares and warnings |
| Cinzel | Titles and names |
| Alegreya Sans | Controls, rules, numbers and instructions |

Pair colour with words, marks or shapes. Use the board angle to place the last move on its two squares. Keep the same rule in reach by touch, keyboard and pointer.

See `src/interface/play/table.css:10–50`, `src/interface/play/table-game.css:80–121`, `src/interface/play/turn-guides.ts:59–105` and `src/interface/play/main.ts:3069–3125`.

## Respect the player’s time

Keep the clock and both board styles. Wait until the first board is ready before accepting a move. Delay the film and optional detail until needed. Keep the offline installation under 5 MB. When motion is off, keep the final position and feedback visible.

After a match, keep the result and the next game in view. Put Share result in Menu. When the result offers a game with cards and powers, put New game in Menu too. Keep match review read-only.

See `src/interface/play/main.ts:1214,1357–1379,1794–1811,2479–2485,3317–3327,3527–3569`, `src/interface/play/setup-table.ts:69–176` and `vite.config.ts:30–70,131–135`.

## What still needs people

Watch the first move without giving a task. Ask why the player stops the Beast. Ask the player to identify a free card and its effect. Return the next day to find the saved match. Use two real devices to test an invitation and a lost reply. The local simulations cannot establish comprehension, joy or return play.
