/** The Guide speaks to the owner of a piece or power ("your pawns"). About the rival's, it names the side instead. */
const RULES: readonly [RegExp, string][] = [
  [/\bYour pawns cannot capture diagonally\. They capture\b/, '§ pawns capture'],
  [/\bthen make your move\b/g, 'then move'],
  [/\banother of your (piece|pawn)s\b/g, 'another § $1'], [/\b[Yy]ou have\b/g, '§ has'],
  [/\bAny of your (piece|pawn)s\b/g, 'Any § $1'], [/\bany of your (piece|pawn)s\b/g, 'any § $1'],
  [/\b([Oo])ne of your (piece|pawn)s\b/g, '$1ne § $2'],
  [/\bof your own (pieces|pawns)\b/g, '§ $1'], [/\bof your (pieces|pawns)\b/g, '§ $1'],
  [/\b[Yy]our own (pieces|pawns)\b/g, '§ $1'], [/\b[Yy]our (pieces|pawns)\b/g, '§ $1'],
  [/\b[Yy]our own piece\b/g, 'its own piece'], [/\b(in|on) your (path|line)\b/g, '$1 its $2'],
  [/\byour (pawn|piece)\b/g, 'a § $1'], [/\bYour Rook, Bishop or Queen\b/g, 'A § Rook, Bishop or Queen'], [/\bYour Rook, Bishop and Queen\b/g, 'The § Rook, Bishop and Queen'], [/\bYour Rooks, Bishops and Queen\b/g, 'The § Rooks, Bishops and Queen'],
  [/\bYour (pawn|piece)\b/g, 'A § $1'],
  [/\b(pawn|piece) of yours\b/g, '§ $1'],
  [/\bYour ([Kk]ing)\b/g, 'The § $1'], [/\byour ([Kk]ing)\b/g, 'the § $1'],
  [/\b[Yy]our (lineup|half|side|hand|first row|whole move|move|turn)\b/g, '§’s $1'],
  [/\b[Yy]ou choose\b/g, '§ chooses'], [/\b[Yy]ou stop\b/g, '§ stops'], [/\b[Yy]ou\b/g, '§'],
  [/ \(ranks 1 to 4 for White\)/g, ''],
];
export const sideWords = (line: string, side: 'White' | 'Black') =>
  RULES.reduce((words, [from, to]) => words.replace(from, to), line).replaceAll('§', side);
