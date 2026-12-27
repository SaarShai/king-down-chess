import { filmInk, pastInk } from './past-ink';
import { puzzleSigns } from './pool';
export { CORNER, STROKES } from './past-ink';
import { swordAsked } from './bar-asked';
import type { Sheet } from './painted';
import { LIFT, anySign, drawSigns, type Cue, type Dot, type Signs, type Square } from './signs';

/** The signs in the stone (signs.ts) and who asks for them: the board gives the last move, a check and a checkmate, the marks of the page give what you can do now.
 * A painted board draws them on its own stones (papercraft/PixelCourt.ts). Every other board, and Symbols, lays them over its squares (papercraft/PaperMarks.ts). */
export type StoneMarks = Omit<Signs, 'chosen' | 'cues'>;

let marks: StoneMarks | undefined, chosen: number | undefined, cues: readonly Cue[] = [], count = 0, said = '';
const listeners = new Set<() => void>();
/** The window of the sword has finer marks over the board. The marks ask here and not at the match: a quick first press comes before the sword hangs. */
export const swordHere = () => swordAsked() && globalThis.innerWidth === 718 && globalThis.innerHeight === 937;
export function layInStone(next: StoneMarks | undefined): void { marks = next; count++; }
/** The piece that you took: its stone comes up, until it moves or you let it go. */
export function chooseInStone(square?: number): void { if (square === chosen) return; chosen = square; count++; for (const tell of listeners) tell(); }
/** What the player can do now. The board that hangs here draws again. */
export function cueInStone(next: readonly Cue[]): void {
  const key = JSON.stringify(next); if (key === said) return;
  said = key; cues = next; count++; for (const tell of listeners) tell();
}
export const cuesNow = () => late ? [] : cues;
/** A press that cannot be gets a red cross on its square for a moment, and nothing else moves. */
const REFUSED_MS = 600;
let refused: { square: number; until: number } | undefined;
export function refuseInStone(square: number): void {
  refused = { square, until: performance.now() + REFUSED_MS };
  for (const tell of listeners) tell();
  setTimeout(() => { for (const tell of listeners) tell(); }, REFUSED_MS + 20);
}
/** The squares round which the light of a puzzle lies (pool.ts), or none: the whole board is in the light of its land. */
let pool: readonly number[] | undefined;
export const poolNow = () => pool;
export function lightInStone(next: readonly number[] | undefined): void { if (next === pool) return; pool = next; for (const tell of listeners) tell(); }

const MISS = [[0, 74], [33, 193], [66, 255], [200, 212], [233, 161], [267, 94], [300, 41], [333, 0]] as const;
let missed: { square: number; part: number } | undefined;
export function missInStone(square: number): void {
  if (pool) for (const [ms, part] of MISS) setTimeout(() => { missed = part && pool ? { square, part: part / 255 } : undefined; count++; for (const tell of listeners) tell(); }, ms);
}
export const refusedNow = () => refused && performance.now() < refused.until ? refused.square : undefined;
export function onCues(tell: () => void): () => void { listeners.add(tell); return () => { listeners.delete(tell); }; }
/** The piece of your first row that you hold before the match: it hangs in the air over a golden stone, with a line of light round it. */
export const goldNow = (): number | undefined => cues.find(cue => cue.kind === 'gold')?.square;
/** A painted capture still ends on its square: the last move and what you can do wait for it. Only a new check shows at once. The check that this capture answers goes when it begins:
 * its red would lie on the floor after the one who gave it. */
let late = false, answered: string | undefined;
const told = (signs?: StoneMarks) => signs?.check === undefined ? undefined : JSON.stringify([signs.check, signs.lines]);
export function waitInStone(on: boolean): void { if (on === late) return; late = on; answered = on ? told(marks) : undefined; count++; for (const tell of listeners) tell(); }
/** The marks of the match without the ones that wait. */
export const inTime = <T extends StoneMarks>(signs: T): T => late ? { ...signs, last: [], walks: [], hits: [], ...answered !== undefined && told(signs) === answered && { check: undefined, lines: [], guards: [], watch: [] } } : signs;
/** The square whose stone is up. */
export const handNow = (): number | undefined => late || goldNow() !== undefined ? undefined : cues.find(c => c.kind === 'picked')?.square ?? chosen;
/** An earlier moment of the match (interface/play/after/look.ts): the square that a piece left is blue, its new square is gold with corners, and a bright arrow goes from one to the other.
 * What a turn cost you is red, with the shot or the capture that followed as a red line. */
export interface LookMarks { from?: number; to: number; newest?: boolean; dear?: boolean; blow?: { from: number; to: number }; /** How cool the board is, 0 to 1 (light.ts). */ cool?: number }
let past: LookMarks | undefined;
export function lookInStone(next: LookMarks | undefined): void { past = next; count++; }
/** A clip of the match (interface/play/shelf/clip-page.ts): the King in check stands on red, each piece that gives check stands on gold, and one that shuts his way out has gold corners. No line goes over the board. */
export interface FilmMarks { king?: number; gold: readonly number[]; guard: readonly number[] }
let film: FilmMarks | undefined;
export function filmInStone(next: FilmMarks | undefined): void { film = next; count++; }
/** The match is over and its decree hangs (interface/play/after/end.ts): only the mate stays marked, with its corners and its line and no colour on the squares. */
let over: HTMLElement | undefined;
export function endInStone(game: HTMLElement): void { over = game; }
const ended = () => !!over?.isConnected && over.hasAttribute('data-ends');
/** After the end only the check or the mate stays, without the last move, a piece in the hand or what you can do. */
const now = (): Signs | undefined => marks && (ended() ? { ...marks, last: [], chosen: undefined, cues: [] } : { ...inTime(marks), chosen: handNow(), cues: cuesNow() });
/** Leave the corners of a marked square to the move, selection or check. */
export function markedInStone(square: number): boolean {
  const s = now();
  return !!past || !!film || square === handNow() || square === refusedNow() || cuesNow().some(c => c.square === square) ||
    !!s && (s.check === square || s.last.includes(square) || !!s.hits?.includes(square) || !!s.guards?.includes(square) || s.lines.some(l => l.from === square || l.to === square));
}
/** The signs lie on the board that hangs here: the pixel board and its Symbols, not the printed one. */
let laid = false;
export const signsLie = () => laid;
export function signsHere(on: boolean): void { laid = on; }
/** How far the piece on a square goes with its stone, in dots, to the right and down: up in your hand, or the way that you can push it. */
export function stoneShift(square: number, flipped: boolean): Dot | undefined {
  if (square === handNow()) return [0, -LIFT];
  const cue = !late && cues.find(c => c.square === square && c.to !== undefined && (c.kind === 'push' || c.kind === 'both')), way = flipped ? -1 : 1;
  return cue ? [way * 6 * Math.sign((cue.to! & 7) - (square & 7)), -way * 5 * Math.sign((cue.to! >> 3) - (square >> 3))] : undefined;
}
/** The drawings that stand round a piece are on this board: not before their sheet is here, and not with Symbols. */
let figures = false;
export const figuresNow = () => figures;
export function figuresHere(on: boolean): void { figures = on; }
export const stoneKey = () => { const signs = now(); return signs && (film || past || missed || anySign(signs)) ? count + (ended() ? .5 : 0) : 0; };

/** The letters of the frame, with the signs laid on the squares below them. `at` gives the four corners of a square and the foot of its piece, in dots. */
export function inkWith(letters: Sheet, squares: Sheet, at: (square: number) => Square): Sheet {
  const signs = now(); if (!signs) return letters;
  if (film) return filmInk(letters, squares, at, film);
  if (past) return pastInk(letters, squares, at, past, signs);
  const { width, height } = letters, data = letters.data.slice(), places = new Map<number, Square>(), ground = { width, height, data, stone: squares }, spot = (square: number) => { let place = places.get(square); if (!place) places.set(square, place = at(square)); return place; };
  if (pool) puzzleSigns(ground, signs, spot, missed);
  drawSigns(ground, pool ? { ...signs, last: [], walks: [], check: undefined, lines: [], guards: [] } : signs, spot);
  return { width, height, data };
}
