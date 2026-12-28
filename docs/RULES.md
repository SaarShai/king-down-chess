# King Down: how to play

White moves first. **Checkmate the other king while keeping yours safe.** Start with Pieces, add kings’ powers or cards, or use both. These rules describe this version of the game. See [decisions](gameplay/DECISIONS.md) for choices and [the queue](QUEUE.md) for open questions.

## 1. Base rules

Play on an 8×8 chessboard. Move one piece per turn unless a power or card changes the turn. A capture removes the other piece. If you are in check, your first action must end it, also with Haste or Rally. A whole Beast chain is one action. You cannot move into check, and you never play a move that captures a king.

- **Checkmate:** If you are in check and have no legal reply, you lose. This takes priority over draw limits.
- **Stalemate:** If you are safe and have no legal action, the game is drawn. A playable free mark counts as an action.
- **Repetition:** The third occurrence of the same position is a draw. The board, side to move, marks, available powers and cards, pending actions, eligible returns and relevant castling and en passant rights count.
- **Fifty moves:** Draw after 100 counted actions without a capture or pawn move. Pushing or swapping a pawn resets the count. A free mark does not advance it.
- **Material:** The game draws when it can rule out every possible mate. Bare kings, a lone bishop or knight against a bare king, and bishops confined to one colour are examples in Classic. Guards and Paladins cannot mate on their own, but can block escapes beside a minor piece. In King Down, bare kings or a lone Archer against a bare king draw immediately unless a power, card or return still allows mate. For example, a lone king can mate a king with Mercy. In a match that began before the first update, Death Touch and an Archer can also mate. A pawn still on the board can promote.
- **Online:** Resigning loses. Against another person you may offer a draw up to three times. An accepted offer draws. Filling the game history also draws at a turn boundary. Daily gives three days per move: setup or opening expiry can end an unstarted game; a later timeout loses.
- **When the Bot gives up** the match ends immediately and you win. A clearly beaten Bot can resign from his tenth turn.
- **Solo Speed Play:** Only your clock runs. Quick turns count from your first turn. Another lineup before the first move fills it again. The time of the whole match keeps its free opening turns. Your time runs while you choose a promotion. It rests while the Bot plays, another dialog or the Bot’s cards are open, or the page is hidden.
  - **Whole match:** Choose 3+3, 5+5 or 15+10. Minutes + seconds per turn after your first. At zero you have one second before you lose.
  - **Quick turns:** Choose 30 or 15 seconds for each turn. Every turn starts with all of it, and a Beast chain or Haste is one turn. At zero the move that stands on the board is played, as if you had pressed End turn. If the promotion choice is open, the pawn becomes a Queen when available. Otherwise it becomes the most valuable piece offered by the Bot’s values. A Beast that must capture again does so. With no move or free mark on the board, you lose one second after zero.
  - **Both at once** (only on the new Home, which is on trial): Each time runs as it does alone, over the same thinking time. The one that runs out first counts. At zero of the turn, your turn ends as above. At zero of the match, you lose.

This device keeps your score against each Bot king. When you win a crown, the result shows the crown in place of the score. From the day after a win, Home can say that the king you beat wants a rematch, until you finish another match. The saved final move counts even if you leave while the Bot is playing. If another tab already saved that result, your tab cannot count it again.
Each king keeps the same score with either colour. Without king powers, the Bot is the Shadow King as Black and the Spirit King as White. Each of them has his own score. A draw or a resignation before you finish your first turn changes neither number.

After a full Bot loss, **Show my mistake** can point to a turn where another move still gave you a chance. Retry starts before that whole turn, including any card or power. A retry changes no score or crown. The result stays silent when the search finds no clear explanation.

### The six crowns

Win a full match against the Bot with king powers to earn your opponent’s crown. Either colour, any Bot level and any of his powers count. You can win by checkmate or when he gives up. Short battles, puzzles, set positions, games after **Retry move** and games against people give no crown.

Home shows your crowns and who waits next. The kings come in order, **Earth, Sky, Spirit, Frost, Flame, Shadow**. You can choose another king. He stays until you finish a match against him. With cards, Earth, Spirit and Shadow can play. Turn cards off to meet the others.

The first time you beat each king, you keep his crown on this device. The main button starts a match against the next king who can play, with colours swapped. If you beat the same king again, you win his ghost crown and can **Play again**. Ghosts count towards the size of his crown in **Your numbers**. Home and your player page show each crown once. The king you beat holds out his crown before the result. The road ends when all six crowns are yours.

## 2. Setup

In Play a person, the friend you invite plays White and moves first. This applies when you invite by name, invite a previous opponent or send a link.

After a link match, either player can offer **Rematch** when the game allows it for both players. If the result shows **Play a friend** instead, one of you can share a new link. That starts a new match with a fresh lineup.

Each side starts with eight pawns on its second rank. Draw seven pieces from the pool and add a king. These eight pieces, in their order on the first rank, are the **lineup**. Both sides start with the same lineup. In manual setup, each may then reorder the lineup. The pool letters show the available copies, not a fixed layout. You can start with at most one Guard and one Beast.

On a first visit, **New match** opens full setup. Powers and Cards can each be switched on immediately. **Play** starts the Archer and Beast exercises and one short battle with pieces only. The battle counts in the score. Win or skip it to play a full match. After a loss, retry or go to the full match. The teaching lineup is QRNAKBBS, which includes the Archer and Beast. This lineup waits until the player has made a turn with it: a match that is left before that does not count. Later random lineups use the ordinary draw. A Queen can appear or be absent. A rematch keeps the lineup, swaps the colours and deals the cards again, with the Bot and with a friend. Rematch and Retry use the same time limit as the game you just played. With king powers, each player in a Bot match also keeps their king; two friends choose again.

White can win on the first turn, even with a card. Both players keep the original deal.

You can shuffle or swap pieces before your first move against the Bot. Press the bookmark beside the name to save the lineup on this device. Press again to remove it. Press the name to see up to four saved lineups, then the eight set ones. Press a row to load it, or use the arrows. The pen lets you rename a saved lineup in up to 20 characters. The bookmark in the list removes a lineup and offers Undo. In **Settings**, open **Lineups** to save your current choice or choose a starting lineup. Both sides still get the same pieces. A saved lineup keeps the original deal and must pass the current rules. Matches with friends and ranked matches keep their own draws.

In new Bot matches, Friendly adjusts to your starting lineup. With a Queen he plays carefully for three turns, then misses more chances, especially with powers. The first match without powers or cards keeps its gentler opening. On that same lineup, Friendly also keeps his earlier play when White has Mercy or Holy Light against Darkness without cards. A saved match keeps the Bot it started with.

When a new player has yet to try king powers, a first win can offer **Beat the Earth King**. After a loss the offer can be **Try king powers**. Both start a match with powers and no cards. **Try cards** adds four cards after a match with powers. These offers keep your lineup and start you as White. A new crown takes priority over other offers.

In new Bot matches with powers and no cards, the Shadow King with **Darkness** likes to step his pawns diagonally in front of your pieces at **Focused** and **Fierce**. He can then capture straight ahead. **Friendly** keeps its usual play with every power. The Spirit King keeps his usual play at every level. A saved match keeps the Bot it started with.

In a new Bot match with king powers you start with Holy Light unless you have already chosen a king or power. You can change either king before Play.
The Friend preview keeps the host's Black king and leaves White to the invited player.
You can play cards without king powers. With both, each king needs a power that is always on. If a choice cannot play, the preview explains the change. Turning cards off restores that choice.
The Bot can match your king when you select that pairing.
Focused and Fierce keep Freeze for the first three turns unless it prevents immediate checkmate or is their only legal action.
In new matches with powers and no cards, the Earth King with **Leap** and a Queen in his lineup holds his pawns back for the first 20 turns at **Focused**.
In new full matches, Fierce goes after your king when he leads by five pawns or more. As the Sky King he keeps **Flight** for a good moment. A saved match keeps the Bot it started with.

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
| Default deck | Freeze, Strike, Flight, Sacrifice, Salvation, Firewall, Burn, Control, Mimic, Hop, Lift |
| Full deck in catalogue order | Freeze, Ice Wall, Strike, Haste, Flight, Sacrifice, March, Leap, Salvation, Mirror, Firewall, Earthquake, Burn, Fire Starter, Control, Rally, Morph, Mimic, Hop, Curse, Lift |

**Classic chess** uses the normal chess start, castling and en passant. King Down has neither of these moves by default.

- To castle, the king and rook must not have moved, the path must be empty, and the king must start, cross and finish on safe squares.
- En passant is the immediate diagonal pawn capture after an enemy pawn advances two squares from home. A free action that holds the turn keeps this chance open for the following move. A two-square step that was the first move of Haste or Rally gives no such capture. Darkness pawns neither give nor receive this capture. Only a legal en passant opportunity affects repetition.

## 3. Pieces

The king (K), queen (Q), rook (R), bishop (B), knight (N) and pawn (P) move as in chess unless a power or card says otherwise.

**Promotion in a new lineup match.** On the last row, your pawn can become any lineup piece except the king. Choose from the types that started on your first row, once each in their starting order. You can choose a type even if all its pieces remain on the board or all have been captured. A Guard or any other new piece in the lineup is a choice. No starting Queen means no Queen. The new piece starts fresh. The opposite-colour rule for Bishops applies only at setup.

The same choice applies on a capture, during Haste, with March or with Darkness. Only a Beast makes a Beast chain. A pawn that becomes a Beast can use its capture rules from then on. Morph still offers a Knight or Bishop.

| Where | Promotion choices |
| --- | --- |
| Quick match, full first lineup, custom Bot lineup or Bot rematch | Each side’s starting lineup |
| Match between two people, online or on one device, while compatibility is required | Queen, Rook, Bishop or Knight |
| Gauntlet battle, including Daily and Practice runs | Player’s lineup for White, boss’s lineup for Black |
| Learn, Daily puzzle, Gauntlet puzzle, first short battle, exercise or standalone position without a lineup | Queen, Rook, Bishop or Knight |
| Continue, undo, retry from a move, replay, shared game or an existing Gauntlet run | The original rule and original choices |

New matches use each player’s starting lineup. When two people play online, both pages or apps must support this rule. Otherwise each pawn has the four chess choices. Existing games keep their original choices.

| Piece | Move | Capture and special rules |
| --- | --- | --- |
| **Archer** (A) | Step one square in any direction. | Shoot without moving, exactly two squares straight in any direction or two diagonally forward. Ignore blockers. The Archer checks on these six squares, never adjacent ones. |
| **Paladin** (L) | Move like a queen, passing only through friendly pieces. | Capture by landing. Stay after capturing a pawn; leave the board after any other capture, even with a power or card. Never give check, so a king may capture a piece that only a Paladin defends. |
| **Guard** (G) | Step one square in any direction to empty ground. | Block lines but never capture or check. Only a king can capture a Guard. A push or swap may move it. |
| **Maester** (M) | Step one square in any direction. | Capture an adjacent enemy or swap with a nearby friend. Swap with your king at any distance if both are on your home rank and your king finishes safe. |
| **Beast** | Step one square in any direction to empty ground (S). | Capture an adjacent enemy in any direction. Make **up to 3 captures in one turn**, counting the first. Continue from each landing or stop when your king is safe. Never continue onto a king. The same Beast keeps its count across actions. Control and Mirror share this limit. |
| **Ogre** (O) | Step one square in any direction. | Capture an adjacent enemy or push a neighbouring piece one square directly away into empty space. Follow it into its old square. You may push a Guard, not a king. |

No power, push or swap can leave a pawn on either back rank. A pawn that advances to the far rank, even with March, promotes immediately. All movement must respect landing restrictions. One Beast chain is one move, however many pieces it captures.

## 4. Kings’ powers

Choose a king and one power, or play without a power. A numbered power has that many uses for the game. An always-on power stays active. Spendable powers do not add squares to a piece’s normal check pattern.

| King | Power | Uses | Effect |
| --- | --- | --- | --- |
| Frost | Freeze | 1 | Mark an enemy non-king. On its next turn it cannot act, and its own side cannot push, swap or change it. It still gives check. |
| Frost | Ice Wall | 1 | Shield a non-king from captures and Curse through the next turn. |
| Flame | Strike | 1 | Move a friendly non-pawn, non-king like a queen to an empty square. Use a normal move if possible. |
| Flame | Haste | 1 | Move the same piece once or twice. Neither move can capture. |
| Sky | Flight | 1 | Move a friendly non-king to an empty square in your half. A pawn cannot land on your home rank. |
| Sky | Sacrifice | 1 | Replace a pawn with a lost friendly piece other than a king, pawn or Guard. A Paladin that removed itself qualifies. Returning a Beast may give you a second Beast. |
| Earth | March | Always | Your pawns may move two squares straight ahead from any rank with both squares empty. The step can promote. |
| Earth | Leap | 3 | A rook, bishop or queen may pass through friendly pawns along its line. It may capture the first enemy behind them. |
| Spirit | Holy Light | Always | Enemy pawns cannot capture or check your king. Your king can capture pawns, and pieces that only pawns defend. Friendly pieces one square directly beside, ahead or behind your king cannot be captured. |
| Spirit | Mercy | Always | Your king can move one or two squares in any direction, jumping friends. The middle square may be attacked, but the landing square must be safe. The king can capture only adjacent pawns and Guards, so a queen beside him can be checkmate even if nothing defends her. Only pawns can capture its adjacent friends. |
| Shadow | Death Touch | Always | Your king captures adjacent enemies without moving, even if another enemy defends them. He must then be out of check. Ice Wall and Firewall still stop him. A match that began before the first update keeps the earlier reach: also two squares straight ahead or back, if the square between is empty. |
| Shadow | Darkness | Always | Your pawns can also step one square diagonally forward, but capture and check only straight ahead. Your king can move two squares in any direction, including diagonally. Both squares must be empty. The middle square may be attacked, but the landing square must be safe. |

**Free marks:** Freeze, Ice Wall and Firewall cannot answer check. After marking, make an ordinary move or end your turn if safe. A Freeze or Ice Wall mark follows its piece when it is pushed. An Ice Wall also follows a swap and the piece’s own move. A mark ends if its piece leaves the board. A held turn does not give another card play.

The [power trials](gameplay/DECISIONS.md) leave this table and all card deals unchanged.

## 5. Cards

Both players see the same four cards. Each player can use each of their copies once, at most one card per turn. A card takes the place of your move, except the free marks Freeze, Ice Wall and Firewall. A custom deck must contain at least four cards. With powers and cards together, only always-on powers are available.

The cards Freeze, Ice Wall, Strike, Haste, Flight, Sacrifice and Leap have the effects in §4, once per card. The limits in that table apply to powers. Freeze, Sacrifice and Ice Wall each have one use per match as a power. Leap has three. **March** gives one pawn the two-square step only from outside its starting rank. An always-on March leaves no extra March card move. When four alternatives remain, Play skips March for a March king; Match skips it with powers enabled.

| Card | Effect |
| --- | --- |
| Salvation | Return a lost piece, not a king, pawn or Guard, to an empty home-rank square without giving up a pawn. A promoted pawn returns as its new piece. |
| Mirror | Play another card in your hand. Spend Mirror and keep the copied card. |
| Firewall | Block captures and Curse through the opponent’s turn. Even the enemy king cannot capture, so your queen alone beside him can be checkmate. The enemy can still push your pieces. It is a free mark. |
| Earthquake | Choose a centre. Push each neighbouring non-king one square outward if it can land there. |
| Burn | Capture like a queen on d4, e4, d5 or e5. No pawn, Guard or king. No chain. Use a normal capture if possible. |
| Fire Starter | As Burn, but capture on the enemy home rank. |
| Control | Copy a friendly neighbour of another type. No pawns or kings. Copy moves, shots and Beast chains. No pushes or swaps. A Guard still cannot capture. |
| Rally | Move one piece, then optionally a different one. Neither may capture. |
| Morph | Turn one of your pawns into a knight or bishop where it stands. |
| Mimic | Move to an empty square like a different friendly type on the board. No pawns, kings or captures. |
| Hop | A bishop, rook or queen passes over one piece along its line. It lands on any empty square behind it, or captures the next piece on the line. |
| Curse | Move an enemy non-king 1 step to an empty square. |
| Lift | Swap two friendly pieces of different types. Neither may be a pawn or king. |

### Cards in private tests

Both cards stay outside public deals. A test hand can name either card.

Crash Landing moves a friendly piece other than a King or pawn to an empty square. Two enemy pieces other than Kings must touch that square from opposite sides. A diagonal counts. Nobody is captured. This costs the turn. A Guard must still land on a permitted square.

Gift Ring gives a friendly piece to the opponent on its square. The gift and enemy pieces on the eight adjacent squares freeze for the next turn. Kings cannot change sides or freeze. Frozen pieces still attack. Make an ordinary move or end the turn. Neither player can use this free action to answer check.

## 6. Daily Puzzles

Everyone sees the same three puzzles on the same local date. A wrong move goes back, and the game says “Not this move.” Try as often as you like.
The result names each puzzle that you solved on the first try. A shared clip shows the last puzzle as it started. Your moves and the answer stay hidden.

At midnight, a new set opens. If you are playing, finish your set or leave it for later.
After your first match, exercise or Daily, a dot on Daily shows when three new puzzles are ready. Opening the set clears the dot.
Open **Earlier sets** from the start or result to continue with the same seals. If an update replaces a puzzle, a set you started keeps its original boards, seals and first tries.
Finish the Daily to add its date to your streak. If midnight passes during play, that finish still counts for the date you started.
Playing from Earlier sets never changes your streak. Home ticks only the set for the current date.

[Owner's decision, 23 December 2026](specs/daily-puzzles/issues/01-three-puzzle-daily.md) · [No lives in puzzles, 25 December 2026](gameplay/DECISIONS.md)
