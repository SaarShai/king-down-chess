# King Down interface trial

Branch `codex/quiet`. This local trial starts with the previous interface on `codex/king-table`. Both copies start at `8e977cb14`. The screen comparison uses the previous interface as its baseline.

## Start with the position

Show the reason for the next action. Keep the action close to the board. A fresh Home shows an Archer and a target. One saved match gets its own board and Continue. Several matches get a list with a position, opponent and turn for each match. Intro loads the film on demand.

Start the default Bot game in one tap. Put custom choices in New game. Keep Start game on the main setup screen. Done returns from a power or card choice to setup.

See `src/interface/play/home.ts:227–268,327–361,394–401`, `src/interface/play/main.ts:931–959` and `src/interface/play/setup-table.ts:126–159,562–585,733–748`.

## A move has a beginning and an end

- Pick a piece, a power or a card. Show legal steps and captures on the board.
- Show the last reply on the board. In a match two scrolls keep the moves: the rival's stands above the board and yours stands below it. The scroll of the newest move is gold. A capture names the lost piece.
- A press on a scroll opens the whole log. On a wide screen, and in a tall window without cards, the log stands open. A press on a move shows the board of that moment in grey. A press on the scroll, on the board or on Escape brings the match back.
- A Daily, a Learn puzzle and an exercise have the screen of a match. A paper lies in the place of your scroll: the goal in large words, one line below it, and in an exercise a small drawing. The steps of the run stand on the rival's side. The round Menu holds the one way out. The goal keeps its place from the first look to the solution. A long text gets smaller letters, then the whole paper (`fitPaper` in task.ts): no reason and no explanation is cut off.
- A used card leaves its place empty until the turn ends. The words then name the choice: "The Knight captures which piece?"
- The rings beside a protected king show for two seconds, with the power open, or with one of those pieces chosen.
- Replay stands in the open log and never changes the position. Undo and Cancel stand beside End turn, and Undo reverses one step.
- One place says what to do now: the place of End turn. The clock hangs on the edge of your own side.
- End turn finishes the local turn. Send asks the service to confirm a turn. Keep the position until the first answer or a later check settles the turn.
- Keep the board in place when controls change. On a phone, keep the actions below it. On a wide screen, keep them at the side.
- A time claim is a separate request. Hide the duplicate action while it travels. Show a win only when the service confirms it.

See `src/interface/play/main.ts:1268–1315,1782–1811,2219–2259,3109–3124`, `src/interface/play/turn.ts:14–104` and `src/interface/people/host/games.ts:69–92`.

## Use one Guide

Open Guide with a piece, card or power selected. Show its rule and a small example. Keep the position in sight. Practice opens a separate board. Return to the same unfinished turn.

With nothing selected, Guide names the pieces on the board. Select one to see its rule. Tap an enemy piece: red corners mark each of your pieces that it can capture in one turn without a card or a counted power, a whole Beast chain included. All topics opens the complete Guide. Hold Guide for a brief look at names. Menu also offers Piece names. Use the square under each piece as its target. A tall piece must leave other targets in reach.

See `src/interface/play/main.ts:1268–1281,3333–3348,3421–3521`, `src/interface/play/piece-names.ts:8–83`, `src/interface/play/field-guide/page.ts:82–207,245–284,335–365` and `src/interface/play/turn-guides.ts:59–97`.

## Teach one decision at a time

The Archer shot teaches aim and confirmation. The first Beast challenge gives a count. End turn stays available during the chain. The last challenge tests when to stop. Never change the colour of its End turn button to signal the answer.

Home and Learn share one count. The three opening puzzles and the twenty campaign puzzles share one Beast puzzle. Count it once. Keep all 22 wins, the original puzzle IDs and saved moves. Practice leaves the saved match intact.

See `src/interface/play/seals.ts:6–15,45–66`, `src/interface/play/seal-table.ts:195–265,300–313`, `src/interface/learn/trail.ts:8–55`, `src/interface/play/shell.ts:132–161` and `src/interface/play/match-replay.ts:7–27`.

## Oak Gate: what the controls are made of

The owner approved this look for the match and the menus (“Yes, finish it”). The owner also decided: hand cards may grow into free space on phones, every other size stays, and the Guide keeps its paper pages.

The match and the menus are parts of one castle gate. Each material has one meaning on every screen.

| Material | Use |
| --- | --- |
| Oak in an iron frame with brass corners | Panels, sheets and the Home shelf: the place where you choose |
| Gold plaque with a chipped edge | The one action that goes on: PLAY, End turn, Continue, Start, Accept |
| Iron plate | Every other button |
| Iron slot with a brass plate | A choice of one: the plate marks the chosen word |
| Iron slot with a brass stud | On and off. The stud is grey when off |
| Round iron button with a brass rim | Close, Back, Settings and the match menu |
| Parchment | What you read: cards, the Learn map, and the Guide with its card list and its small choices |
| Brass medal and padlock | The power of your king, and a card that you cannot use now |

- The frame keeps its corner size. Only the straight metal between the corners stretches. A low screen uses the same frame with smaller corners.
- The board, the enemy king and the scenery stay outside the oak. New game keeps the two kings in the scenery.
- Text on wood is cream or tan, never blue-grey. Text on brass is dark brown.
- The oak behind words is calm: a brown wash quiets the joints. Section heads on oak are gold.
- A hand card keeps its lock, cost and name inside its own paper. On the narrowest cards the cost and a long name take two lines.
- Do not add straps to the gold plaque, or leather, stitching, crates or metal frames round cards.
- Coral marks captures and warnings. Mint marks a free card and completed steps. Pair colour with words, marks or shapes.
- Cinzel sets titles and names. Alegreya Sans sets controls, rules, numbers and instructions.

The styles are `src/interface/play/oak/match.css` and `menus.css`, with their painted parts beside them. They win over the older sheets through one wrapper, so add no `!important`. Check the finished build too: the build drops `translate: none` beside `transform`, and turns `border-image: none` into nothing (use `border-image-source`). The cards in hand use `public/ui/hand`; the full paintings stay in `public/ui/cards`.

## Respect the player’s time

Keep the clock and both board styles. Wait until the first board is ready before accepting a move. Delay the film and optional detail until needed. Keep the offline installation under 5 MB. When motion is off, keep the final position and feedback visible.

After a match, keep the result, Share and the next game in view: a sent win is how friends find the game. When the result offers a game with cards and powers, put New game in Menu too. Keep match review read-only.

See `src/interface/play/main.ts:1214,1357–1379,1794–1811,2479–2485,3317–3327,3527–3569`, `src/interface/play/setup-table.ts:69–176` and `vite.config.ts:30–70,131–135`.

## What still needs people

Watch the first move without giving a task. Ask why the player stops the Beast. Ask the player to identify a free card and its effect. Return the next day to find the saved match. Use two real devices to test an invitation and a lost reply. The local simulations cannot establish comprehension, joy or return play.
