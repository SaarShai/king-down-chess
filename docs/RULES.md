# King Down: how to play

White moves first. **Checkmate the other king while keeping yours safe.** Start with Pieces, add kings’ powers or cards, or use both. These rules describe this version of the game. See [decisions](gameplay/DECISIONS.md) for choices and [the queue](QUEUE.md) for open questions.

## 1. Base rules

Play on an 8×8 chessboard. Move one piece per turn unless a power or card changes the turn. A capture removes the other piece. If you are in check, your first action must end it, also with Haste or Rally. A whole Beast chain is one action. You cannot move into check, and you never play a move that captures a king.

- **Checkmate:** If you are in check and have no legal reply, you lose. This takes priority over draw limits.
- **Stalemate:** If you are safe and have no legal action, the game is drawn. A playable free mark counts as an action.
- **Repetition:** The third occurrence of the same position is a draw. The board, side to move, marks, available powers and cards, pending actions, eligible returns and relevant castling and en passant rights count.
- **Fifty moves:** Draw after 100 counted actions without a capture or pawn move. Pushing or swapping a pawn resets the count. A free mark does not advance it.
- **Material:** The game draws when it can rule out every possible mate. Bare kings, a lone bishop or knight against a bare king, and bishops confined to one colour are examples in Classic. Guards and Paladins cannot mate on their own, but can block escapes beside a minor piece. Powers and returns can keep the game alive.
- **Online:** Resigning loses. Against another person you may offer a draw up to three times. An accepted offer draws. Filling the game history also draws at a turn boundary. Daily gives three days per move: setup or opening expiry can end an unstarted game; a later timeout loses.
- **The Bot’s crown:** From his tenth turn, a clearly beaten Bot may offer you his crown. Accept it and you win, or choose **Play on**.
- **Solo Speed Play:** Only your clock runs, after both opening turns. It rests while the Bot plays, a dialog or the Bot’s cards are open, or the page is hidden.
  - **Whole match:** Choose 3+3, 5+5 or 15+10. The first number is minutes; the second is seconds added once per completed turn. Running out loses.
  - **Quick turns:** Choose 30 or 15 seconds for each turn. Every turn starts with all of it, and a Beast chain or Haste is one turn. At zero the move that stands on the board is played, as if you had pressed End turn. An open promotion becomes a Queen, and a Beast that must capture again does so. With no move or free mark on the board, you lose one second after zero.

After a Bot game, the result shows your score against that king on this device.
Each king keeps the same score with either colour. Without king powers, the Bot is the Shadow King as Black and the Spirit King as White. Each of them has his own score. A draw or a resignation before you finish your first turn changes neither number.

## 2. Setup

In Play a person, the friend you invite plays White and moves first. This applies when you invite by name, invite a previous opponent or send a link.

Each side starts with eight pawns on its second rank. Draw seven pieces from the pool and add a king. These eight pieces, in their order on the first rank, are the **lineup**. Both sides start with the same lineup. In manual setup, each may then put its own lineup in another order. The pool letters show the available copies, not a fixed layout. You can start with at most one Guard and one Beast.

On the website, **Play** first gives a new player two exercises and a short battle from a set position. The battle counts in the score. The first full Bot match after it does not draw. It uses the lineup QRNAKBBS, which holds the Archer and the Beast that Home has just taught. This lineup waits until the player has made a turn with it: a match that is left before that does not count. Every later full match draws, and so does a game with a changed pool. A rematch keeps the lineup, swaps the colours and deals the cards again, with the Bot and with a friend. With king powers, each player in a Bot match also keeps their king; two friends choose again.

When White could give checkmate on his first turn in a match with cards, the cards are dealt again. The check runs on the deal and once more on the two lineups that players arrange. If the chosen cards leave no way out, Black's own lineup is drawn again. Against the Bot, only the Bot's lineup changes.

After a Bot game, the result offers a new player one new thing at a time. **Try king powers** starts the same match with king powers and no cards. After a finished match with powers, **Try cards** adds the four cards. Both keep the lineup just played, and start you as White against the Shadow King with Darkness. The first line of each new match says what is new, until your first turn ends. New Game keeps its own king choices and can switch on both at any time.

On a fresh New Game screen, **Add powers & cards** gives the pictured kings Mercy for White and Darkness for Black.
The Friend preview keeps the host's Black king and leaves White to the invited player.
You can play cards without king powers. With both, each king needs a power that is always on. If a choice cannot play, the preview explains the change. Turning cards off restores that choice.
The Bot can match your king when you select that pairing.

| Setting | Current game |
| --- | --- |
| Random lineup pool | QOLRRBBNNAAGMMS |
| New piece types | Archer, Paladin, Guard, Maester, Beast, Ogre |
| Require two different new types when available | Play: yes; Match: no |
| Guard starts next to its king | yes |
| Bishops start on opposite colours | yes |
| Kings and powers | Frost: Freeze / Ice Wall; Flame: Strike / Haste; Sky: Flight / Sacrifice; Earth: March / Leap; Spirit: Holy Light / Mercy; Shadow: Death Touch / Darkness |
| Powers allowed with cards | Holy Light, Mercy, Death Touch, Darkness, March |
| Cards in each shared deal | 4 |
| Default deck | Freeze, Strike, Flight, Sacrifice, Salvation, Firewall, Burn, Control, Mimic, Hop, Sky Lift |
| Full deck in catalogue order | Freeze, Ice Wall, Strike, Haste, Flight, Sacrifice, March, Leap, Salvation, Mirror, Firewall, Earth Quake, Burn, Fire Starter, Control, Rally, Morph, Mimic, Hop, Curse, Sky Lift |

**Classic chess** uses the normal chess start, castling and en passant. King Down has neither of these moves by default.

- To castle, the king and rook must not have moved, the path must be empty, and the king must start, cross and finish on safe squares.
- En passant is the immediate diagonal pawn capture after an enemy pawn advances two squares from home. A free action that holds the turn keeps this chance open for the following move. A two-square step that was the first move of Haste or Rally gives no such capture. Darkness pawns neither give nor receive this capture. Only a legal en passant opportunity affects repetition.

## 3. Pieces

The king (K), queen (Q), rook (R), bishop (B), knight (N) and pawn (P) move as in chess unless a power or card says otherwise. A pawn reaching the far rank becomes a queen, rook, bishop or knight.

| Piece | Move | Capture and special rules |
| --- | --- | --- |
| **Archer** (A) | Step one square in any direction. | Shoot without moving, exactly two squares straight in any direction or two diagonally forward. Ignore blockers. The Archer checks on these six squares, never adjacent ones. |
| **Paladin** (L) | Move like a queen, passing through friends but not enemies. | Capture by landing. Stay after capturing a pawn; leave the board after any other capture, even with a power or card. Never give check, so a king may capture a piece that only a Paladin defends. |
| **Guard** (G) | Step one square in any direction to empty ground. | Block lines but never capture or check. Only a king can capture a Guard. A push or swap may move it. |
| **Maester** (M) | Step one square in any direction. | Capture an adjacent enemy or swap with an adjacent friend. Swap with your king at any distance if both are on your home rank and your king finishes safe. |
| **Beast** | Step one square in any direction to empty ground (S). | Capture an adjacent enemy in any direction. Make **up to 3 captures in one turn**, counting the first. Continue from each landing or stop when your king is safe. Never continue onto a king. The same Beast keeps its count across actions. Control and Mirror share this limit. |
| **Ogre** (O) | Step one square in any direction. | Capture an adjacent enemy or push an adjacent friend or enemy one square directly away into empty space. Follow it into its old square. You may push a Guard, not a king. |

No power, push or swap can leave a pawn on either back rank. A pawn that advances to the far rank, even with March, promotes immediately. All movement must respect landing restrictions. One Beast chain is one move, however many pieces it captures.

## 4. Kings’ powers

Choose a king and one power, or play without a power. A numbered power has that many uses for the game. An always-on power stays active. Spendable powers do not add squares to a piece’s normal check pattern.

| King | Power | Uses | Effect |
| --- | --- | --- | --- |
| Frost | Freeze | 1 | Mark an enemy non-king. On its next turn it cannot act, and its own side cannot push, swap or change it. It still gives check. |
| Frost | Ice Wall | 1 | Protect a friendly non-king from capture through the opponent’s turn. |
| Flame | Strike | 1 | Move a friendly non-pawn, non-king like a queen to an empty square. If an ordinary move has the same effect, use it instead. |
| Flame | Haste | 1 | Move the same piece once or twice. Neither move can capture. |
| Sky | Flight | 1 | Move a friendly non-king to an empty square in your half. A pawn cannot land on your home rank. |
| Sky | Sacrifice | 1 | Replace a pawn with a lost friendly piece other than a king, pawn or Guard. A Paladin that removed itself qualifies. Returning a Beast may give you a second Beast. |
| Earth | March | Always | Your pawns may move two squares straight ahead from any rank with both squares empty. The step can promote. |
| Earth | Leap | 3 | A rook, bishop or queen may pass through your own pawns along its line. It may capture the first enemy behind them. |
| Spirit | Holy Light | Always | Enemy pawns cannot capture or check your king. Your king can capture pawns, and pieces that only pawns defend. Friendly pieces one square directly beside, ahead or behind your king cannot be captured. |
| Spirit | Mercy | Always | Your king can move one or two squares in any direction, jumping friends. The middle square may be attacked, but the landing square must be safe. The king can capture only adjacent pawns and Guards, so a queen beside him can be checkmate even if nothing defends her. Only pawns can capture its adjacent friends. |
| Shadow | Death Touch | Always | Your king captures adjacent enemies without moving, even if another enemy defends them. He must then be out of check. Ice Wall and Firewall still stop him. It can also capture and give check two squares straight forward or back over an empty square. |
| Shadow | Darkness | Always | Your pawns can also step one square diagonally forward, but capture and check only straight ahead. Your king can move two squares in any direction, including diagonally. Both squares must be empty. The middle square may be attacked, but the landing square must be safe. |

**Free marks:** Freeze, Ice Wall and Firewall cannot answer check. After marking, make an ordinary move or end your turn if safe. A Freeze or Ice Wall mark follows its piece when it is pushed. An Ice Wall also follows a swap and the piece’s own move. A mark ends if its piece leaves the board. A held turn does not give another card play.

## 5. Cards

Both players see the same four cards. Each player can use each of their copies once, at most one card per turn. A card takes the place of your move, except the free marks Freeze, Ice Wall and Firewall. A custom deck must contain at least four cards. With powers and cards together, only always-on powers are available.

The cards Freeze, Ice Wall, Strike, Haste, Flight, Sacrifice and Leap have the effects in §4, once per card. **March** gives one pawn the two-square step only from outside its starting rank. An always-on March leaves no extra March card move. When four alternatives remain, Play skips March for a March king; Match skips it with powers enabled.

| Card | Effect |
| --- | --- |
| Salvation | Return a lost piece, not a king, pawn or Guard, to an empty home-rank square without giving up a pawn. A promoted pawn returns as its new piece. |
| Mirror | Play another card in your hand. Spend Mirror and keep the copied card. |
| Firewall | Protect your whole army from capture through the opponent’s turn. Even the enemy king cannot capture, so your queen alone beside him can be checkmate. The enemy can still push your pieces. It is a free mark. |
| Earth Quake | Choose a centre. Push each neighbouring non-king one square outward if it can legally land there. |
| Burn | One of your pieces, not a pawn, Guard or king, makes one capture like a queen on d4, e4, d5 or e5. A Beast does not continue. |
| Fire Starter | As Burn, but capture on the enemy home rank. |
| Control | A friendly non-pawn, non-king borrows the movement and capture pattern of an adjacent ally that is not a pawn or king. Beast chains are included; pushes and swaps are not. |
| Rally | Move one piece, then optionally a different one. Neither may capture. |
| Morph | Turn one of your pawns into a knight or bishop where it stands. |
| Mimic | A friendly non-pawn, non-king moves like another type of piece that you own, not a pawn or king, to an empty square. No capture. |
| Hop | A bishop, rook or queen passes over one piece along its line. It lands on any empty square behind it, or captures the next piece on the line. |
| Curse | Move an enemy non-king one square onto empty ground. |
| Sky Lift | Swap two friendly pieces of different types. Neither may be a pawn or king. |

## 6. Daily Puzzles

Everyone sees the same three puzzles on the same local date. A wrong move goes back, and the game says why. Try as often as you like.
The result names each puzzle that you solved on the first try.

At midnight, a new set opens. If you are playing, finish your set or leave it for later.
After your first match, exercise or Daily, a dot on Daily shows when three new puzzles are ready. Opening the set clears the dot.
Open **Earlier sets** from the start or result to continue with the same seals.
Finish the Daily to add its date to your streak. If midnight passes during play, that finish still counts for the date you started.
Playing from Earlier sets never changes your streak. Home ticks only the set for the current date.

[Owner's decision, 23 December 2026](specs/daily-puzzles/issues/01-three-puzzle-daily.md) · [No lives in puzzles, 25 December 2026](gameplay/DECISIONS.md)
