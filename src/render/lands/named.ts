import { widthOf, write } from '../../interface/play/page/letters';

/** THE NAME OF THE PIECE IN YOUR HAND before its rule, in the darker ink: "Ogre: moves or captures 1 square." A new player learns there what the piece is called. It runs on in the same rows, so the letters stay as large as they were. */
const PIECE = /^(Pawn|Knight|Bishop|Rook|Queen|King|Archer|Paladin|Guard|Maester|Beast|Ogre)$/;
export const isPiece = (title: string): boolean => PIECE.test(title);
export const named = (name: string, rule: string): string => `${name}: ${/^[A-Z][a-z]+( [A-Z][a-z]+)?: /.test(rule) ? rule : rule.charAt(0).toLowerCase() + rule.slice(1)}`;
/** "Black Paladin on d6": a piece of the other side that you tapped. The frame on the board shows which one, so its rule begins with its name alone, as yours does. */
export const nameOnBoard = (title: string): string | undefined => { const name = /^(?:White|Black) (\w+) on [a-h][1-8]$/.exec(title)?.[1]; return name && isPiece(name) ? name : undefined; };
/** "Knight f3 to e5", "Maester swaps with Paladin": the board shows the same. Beside a clock there is no room to say it twice. */
export const isStep = (title: string): boolean => /^\w+ (?:[a-h][1-8] to [a-h][1-8]|(?:captures|shoots|pushes|swaps with) [^,]+)$/.test(title);
/** The name and the rest of a row that begins with one. */
export function partsOf(row: string): [name: string, rest: string] | undefined {
  const at = row.indexOf(': '), name = row.slice(0, Math.max(0, at)); return isPiece(name) ? [row.slice(0, at + 1), row.slice(at + 2)] : undefined;
}
/** A row of the letters of the page, with the name in ink. */
export function writeNamed(pen: CanvasRenderingContext2D, text: string, look: Parameters<typeof write>[2]): void {
  const parts = partsOf(text); if (!parts) { write(pen, text, look); return; }
  const wide = widthOf(text, look.size, look.face), x = look.x - Math.floor(wide * (look.anchor ?? .5));
  write(pen, parts[0], { ...look, tone: 'ink', x, anchor: 0 }); write(pen, parts[1], { ...look, x: x + wide - widthOf(parts[1], look.size, look.face), anchor: 0 });
}
