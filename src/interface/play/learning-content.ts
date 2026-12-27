// Limits and counter advice from the approved teaching content, corrected for the launch rules.
import type { ReleasedCardId } from '../../content/cards';
import type { PowerName } from '../../rules/rules';

type Note = readonly [string, string];
// Each king power and released card needs a note (type check). Each released piece needs one by its name (tools/forms-drift.test.ts).
export const learningNotes: Record<string, Note> = {
  "Pawn": [
    "The path must be empty. There is no en passant.",
    "Put a piece in front of it. Or attack it from the side."
  ],
  "Knight": [
    "It cannot land on a friendly piece. It cannot capture a Guard.",
    "Attack the squares where it can land."
  ],
  "Bishop": [
    "Pieces block the path. It cannot capture a Guard.",
    "Put a piece in its path. Its moves stay on one colour."
  ],
  "Rook": [
    "Pieces block the path. It cannot capture a Guard.",
    "Put a piece in its row or column."
  ],
  "Queen": [
    "Pieces block the path. It cannot capture a Guard.",
    "Block its path or attack it with a protected piece."
  ],
  "King": [
    "He never ends in check. He never moves next to the other King, unless that King has Mercy.",
    "Give check. When nothing can save him, it is checkmate."
  ],
  "Archer": [
    "The shot goes over pieces. It cannot shoot a piece next to it, and never a Guard. Its shot can give check.",
    "Stand next to it. It cannot shoot there."
  ],
  "Beast": [
    "Each capture starts from the new square. You can stop when your King is safe. Undo removes 1 capture.",
    "Leave a gap between your pieces. The Beast cannot capture a Guard."
  ],
  "Guard": [
    "It blocks paths. An Ogre can push it. It cannot capture.",
    "Capture it with your King, or push it away with an Ogre."
  ],
  "Maester": [
    "The swap captures nothing. It never puts a pawn on the first or last row. Your King must end on a safe square. A Maester cannot capture a Guard.",
    "Attack the square where the King would land. Then he cannot swap."
  ],
  "Ogre": [
    "It cannot push a King. It never pushes a pawn onto the first or last row. The square behind the piece must be empty: nothing falls off the board. It can push a Guard, but not capture it.",
    "Block the square that it would push your piece to. The edge of the board works too."
  ],
  "Paladin": [
    "Enemy pieces block its path. It cannot capture a Guard. It never gives check, so a King can stand next to it. When it captures anything but a pawn, it leaves the board too, also with a card or a power.",
    "Any piece of yours blocks its path. If it captures anything but a pawn, it leaves the board too."
  ],
  "Freeze": [
    "The frozen piece cannot move or capture, but it can still give check. You can capture it, or push it: it stays frozen. The enemy cannot push or swap it. It wakes up after the enemy’s next turn. You cannot use Freeze while your King is in check.",
    "Play with another piece."
  ],
  "IceWall": [
    "The piece can still move, and the wall goes with it. An Ogre or an Earthquake can still push it. Curse cannot move it. The wall ends after the enemy’s next turn. You cannot use Ice Wall while your King is in check.",
    "Attack another piece, or push the protected piece."
  ],
  "Strike": [
    "It cannot jump over pieces, and it cannot capture.",
    "Block its path, or attack the squares where it can land."
  ],
  "Haste": [
    "Neither move captures. You can end your turn after the first move. Undo removes 1 move at a time.",
    "Block its way. It cannot capture what stands there."
  ],
  "Flight": [
    "A pawn can fly too, but not to your first row. Flight captures nothing.",
    "Attack the empty squares in the enemy’s half."
  ],
  "Sacrifice": [
    "Pawns and Guards cannot come back. A promoted pawn returns as its new piece. A Paladin that left the board can come back.",
    "Remember: a strong piece that you capture can come back."
  ],
  "March": [
    "Pawns still capture diagonally. The card is for a pawn that left its start row. On the last row the pawn becomes a new piece.",
    "Put a piece in front of the pawn."
  ],
  "Leap": [
    "All other pieces still block the path. It cannot capture a Guard.",
    "Put a piece of yours in the way. It jumps only over pawns of its side."
  ],
  "HolyLight": [
    "It protects the 4 squares next to your King, not diagonally. Other pieces can still attack your King. He can capture pawns.",
    "Attack the King with a piece, not with a pawn. Push a protected piece away from him."
  ],
  "Mercy": [
    "Your King must land on a safe square. He can jump over your pieces, but enemy pieces block his path. Only pawns can capture your pieces on the 8 squares around him.",
    "Capture a protected piece with a pawn. Attack the squares where the King can land."
  ],
  "DeathTouch": [
    "2 squares away, he reaches only straight ahead and back. That reach can give check. The enemy cannot use a power or a card on him.",
    "Stay out of his reach, or put a piece between him and yours."
  ],
  "Darkness": [
    "Both squares must be empty, and the last one must be safe. With 2 squares the King cannot capture.",
    "Do not stand straight in front of an enemy pawn. And remember that the King can run 2 squares."
  ],
  "Salvation": [
    "Pawns and Guards cannot come back. A promoted pawn returns as its new piece. A Paladin that left the board can come back.",
    "Attack the empty squares of the enemy’s first row."
  ],
  "MirrorB": [
    "You can copy only a card that is still in your hand, and never Mirror. If the copied card uses your move, so does Mirror.",
    "Look at the cards the enemy still has. Mirror can be any of them."
  ],
  "Firewall": [
    "Nobody can capture your pieces or use Curse on them. Pushes and checkmate still work. It ends after the enemy’s next turn. You cannot use Firewall while your King is in check.",
    "Move without a capture, or push a piece."
  ],
  "EarthQuake": [
    "A piece stays if the next square is full or off the board. A frozen piece and the piece in the middle stay. A pawn is never pushed onto the first or last row.",
    "Block the square that it would push your piece to. The edge of the board works too."
  ],
  "Burn": [
    "It cannot capture a Guard, or a piece that Ice Wall, Firewall, Holy Light or Mercy protects. A Beast captures only once.",
    "Block the path, or leave the 4 centre squares."
  ],
  "FireStarter": [
    "It cannot capture a Guard, or a piece that Ice Wall, Firewall, Holy Light or Mercy protects. A Beast captures only once.",
    "Block the path to your first row."
  ],
  "Control": [
    "Both must be pieces, not a pawn or a King, and of different kinds. A Guard still cannot capture. Your piece borrows moves and captures, but no swap and no push.",
    "Drive the 2 pieces apart, or block the path."
  ],
  "Rally": [
    "Neither move captures. You can end your turn after the first move. The second piece cannot swap with the first, or push it.",
    "Block their way. They cannot capture what stands there."
  ],
  "MorphP": [
    "It stays a Knight or a Bishop. A frozen pawn cannot change.",
    "Attack the new piece at once. It has not moved yet."
  ],
  "Mimic": [
    "The pieces must be different types. No pawns or kings. No captures.",
    "Block the path of the borrowed move."
  ],
  "Vault": [
    "It jumps over 1 piece only. It can capture the next enemy unless it is a Guard.",
    "Protect the piece behind the one they jump."
  ],
  "Curse": [
    "It cannot move the King, or put a pawn on the first or last row. Ice Wall and Firewall stop it. It cannot leave your King in check.",
    "Use Ice Wall or Firewall, or fill the squares around the piece."
  ],
  "CrashLanding": [
    "Both enemies must touch the square on opposite sides. Diagonals count. Nobody is captured.",
    "Move one of the two enemies away or guard the gap."
  ],
  "GiftRing": [
    "Both kings must be safe. You cannot give a king, a frozen piece or a second Guard. Diagonals count.",
    "Frozen pieces still guard squares. Keep your best pieces away from a possible gift."
  ],
  "SkyLift": [
    "Lift cannot swap pawns or the King. Your King must stay safe. A frozen piece cannot swap.",
    "Attack both pieces, not one."
  ]
} satisfies Record<PowerName | ReleasedCardId, Note> & Record<string, Note>;
