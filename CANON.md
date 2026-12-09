# Live Field Guide rules

The Field Guide compiler replays each example with the current game rules. Each example has a legal move and a blocked move with a legal comparison.

The tables describe the [rules engine](src/rules/engine.ts).

## The six new pieces

| Piece | Rule |
|---|---|
| Archer | Steps to an empty adjacent square. Shoots two squares along a rank or file or two diagonally forward. The Archer stays on its square. The shot can cross a Guard. Only a King can capture a Guard. |
| Paladin | Moves along Queen lines. It can cross friendly pieces. It leaves the board after it captures a piece other than a pawn. Burn never gives a Paladin an extra capture. Its ordinary move already covers the open capture. |
| Guard | Steps to an empty adjacent square. It cannot capture. It blocks a Rook, Bishop or Queen. An Archer can shoot across it. A Paladin can cross a friendly Guard. An Ogre can push a Guard. |
| Maester | Steps or captures on an adjacent square. It can swap with a friendly neighbour. It can swap with its King across the home rank. A swap cannot put a pawn on the first or last rank. |
| Beast | Steps or captures on an adjacent square. A capture can start a chain of adjacent captures. A chain cannot continue onto a King. |
| Ogre | Steps or captures on an adjacent square. It can push a neighbouring piece one square into an empty space and enter the vacated square. It cannot push a King or push a pawn onto the first or last rank. |

## Powers and cards

| Rule | Standard game |
|---|---|
| Strike | Strike adds a quiet Queen move for a friendly piece other than a pawn or King. It excludes ordinary moves. A Queen and a Paladin have no Strike move. Burn, Mimic, Hop and Control also exclude ordinary duplicates. |
| Darkness | The King can also step two squares in any of the eight directions. Both the middle square and the destination must be empty. Friendly pawns can step diagonally forward and capture directly ahead. |
| Salvation | Return a lost friendly piece other than a pawn, Guard or King to an empty square on the home rank. This uses the move. |
| Firewall | Protect the friendly army from capture during the next opposing turn. The card is a free action. Firewall, Freeze and Ice Wall cannot be played while the friendly King is in check. |
| Leap | A Rook, Bishop or Queen crosses at least one friendly pawn on its line. The counted Leap cannot capture a King. The landing piece can give check. |
| Control | Borrow moves and captures from an adjacent friendly piece of another type. The lender and borrower must be pieces other than pawns or Kings. Control cannot lend a Maester swap or an Ogre push. |
