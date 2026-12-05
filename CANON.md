# Live Field Guide rules

The standard game uses these rules at revision `ed8276347`. The Field Guide compiler replays each example with the current game rules. Each example has a legal move and a blocked move with a legal comparison.

## The six new pieces

| Piece | Rule | Engine source |
|---|---|---|
| Archer | Steps to an empty adjacent square. Shoots two squares along a rank or file or two diagonally forward. The Archer stays on its square. The shot can cross a Guard. Only a King can capture a Guard. | `src/rules/engine.ts:272`, `:448`, `:904` |
| Paladin | Moves along Queen lines. It can cross friendly pieces. It leaves the board after it captures a piece other than a pawn. Burn never gives a Paladin an extra capture. Its ordinary move already covers the open capture. | `src/rules/engine.ts:918`, `:933`, `:1896` |
| Guard | Steps to an empty adjacent square. It cannot capture. It blocks a Rook, Bishop or Queen. An Archer can shoot across it. A Paladin can cross a friendly Guard. An Ogre can push a Guard. | `src/rules/engine.ts:448`, `:882`, `:1062` |
| Maester | Steps or captures on an adjacent square. It can swap with a friendly neighbour. It can swap with its King across the home rank. A swap cannot put a pawn on the first or last rank. | `src/rules/engine.ts:942`, `:975` |
| Beast | Steps or captures on an adjacent square. A capture can start a chain of adjacent captures. A chain cannot continue onto a King. | `src/rules/engine.ts:646`, `:702`, `:979` |
| Ogre | Steps or captures on an adjacent square. It can push a neighbouring piece one square into an empty space and enter the vacated square. It cannot push a King or push a pawn onto the first or last rank. | `src/rules/engine.ts:1029`, `:1062` |

## Powers and cards

| Rule | Standard game | Engine source |
|---|---|---|
| Strike | Strike adds a quiet Queen move for a friendly piece other than a pawn or King. It excludes ordinary moves. A Queen and a Paladin have no Strike move. Burn, Mimic, Hop and Control also exclude ordinary duplicates. | `src/rules/engine.ts:1575`, `:1652`, `:1757`, `:1792`, `:1896`, `:1929` |
| Darkness | The King can also step two squares in any of the eight directions. Both the middle square and the destination must be empty. Friendly pawns can step diagonally forward and capture directly ahead. | `src/rules/engine.ts:830`, `:843`, `:846` |
| Salvation | Return a lost friendly piece other than a pawn, Guard or King to an empty square on the home rank. This uses the move. | `src/rules/engine.ts:1722` |
| Firewall | Protect the friendly army from capture during the next opposing turn. The card is a free action. Firewall, Freeze and Ice Wall cannot be played while the friendly King is in check. | `src/rules/engine.ts:1630`, `:1831`, `:2044`, `:2259` |
| Leap | A Rook, Bishop or Queen crosses at least one friendly pawn on its line. The counted Leap cannot capture a King. The landing piece can give check. | `src/rules/engine.ts:1744`, `:1764` |
| Control | Borrow moves and captures from an adjacent friendly piece of another type. The lender and borrower must be pieces other than pawns or Kings. Control cannot lend a Maester swap or an Ogre push. | `src/rules/engine.ts:1904`, `:1926` |
