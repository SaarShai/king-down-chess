/** What the clips of the king powers draw beside their figures: the far half, the numbers of two moves, and the piece that comes back. */
import { colorOf, type Position, type PowerName } from '../../rules/engine';
import type { Rules } from '../../rules/rules';
import { usesAllowed } from '../../powers-ui';
import type { Cell } from './motion';
import { STRUCK } from './motion-powers';
import { FILES, ME, type Script } from './script';

type Rect = (x: number, y: number, w: number, h: number, colour: string) => void;
type Corner = (sq: number) => readonly [number, number];
const SIZE = 69;

/** How often a power works. Null: always, and March says that with a zero. */
export const usesOf = (power: PowerName, rules: Rules): number | null => usesAllowed(power, rules) || null;
/** The clip opens with a move of the opponent, and this is still going on. */
export const opens = (script: Script, t: number): boolean => { const p = script.plays[0]; return script.start.turn !== ME && !!p && t < p.at + p.ms; };

/** Flight: the far half of the board grows dark while the player chooses a square. */
export function farHalf(script: Script, t: number, rect: Rect, corner: Corner, posed = false): void {
  const top = script.origin + 8 * (script.ranks - 1), armed = script.marks.filter(m => m.armed), tool = script.taps.find(p => p.at === armed[0]?.from)?.spot;
  if (top >> 3 < 4 || tool !== 'Flight' && !(tool === 'power' && script.clip.kings?.[ME]?.power === 'Flight')) return;
  const dark = posed ? Number(t >= armed[0].from && t < armed.at(-1)!.to) : Math.floor(5 * Math.min(1, (t - armed[0].from) / 200, 1 - (t - armed.at(-1)!.to) / 240)) / 5; if (dark <= 0) return;
  const [x, y] = corner(top), high = ((top >> 3) - 3) * SIZE; rect(x, y, FILES * SIZE, high, `rgba(20,14,34,${.62 * dark})`); if (dark < 1) return;
  rect(x, y + high - 2, FILES * SIZE, 4, '#241827'); for (let i = 0; i < FILES * SIZE; i += 15) rect(x + i, y + high - 1, 9, 2, '#ffd768');
}

const DIGITS = [['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'], ['##.', '..#', '..#', '.#.', '#..', '#..', '###']];
/** Two moves in one turn: each landing square keeps its number until the end of the turn. */
export function stepNumbers(script: Script, t: number, rect: Rect, corner: Corner): void {
  const two = script.plays.filter(p => p.mine && (p.after.haste !== undefined || p.before.haste !== undefined));
  two.forEach((p, i) => {
    const from = p.at + p.ms * .75, until = script.taps.find(e => e.spot === 'end' && e.at > p.at)?.at ?? Infinity; if (t < from || t >= until + 200) return;
    const [X, Y] = corner(p.move.to), big = t < from + 120 ? 2 : 0, x = X + 4 - big, y = Y + 4 - big;
    rect(x, y, 16 + 2 * big, 22 + 2 * big, '#241827'); rect(x + 2, y + 2, 12 + 2 * big, 18 + 2 * big, big ? '#ffffff' : '#ffd768');
    DIGITS[i].forEach((row, j) => [...row].forEach((c, n) => { if (c === '#') rect(X + 9 + n * 2, Y + 8 + j * 2, 2, 2, '#241827'); }));
  });
}

/** A lost piece waits below the board, pale as a ghost. Sacrifice calls it: it flies to the pawn. */
export function lostPiece(script: Script, t: number, home: readonly [number, number], foot: (x: number, y: number) => readonly [number, number], cell: Cell, draw: (code: number, x: number, y: number, gone: number) => void): void {
  const call = script.plays.find(p => p.move.power === 'sacrifice'); if (!call) return;
  const loss = script.plays.find(p => p.at < call.at && p.move.captures.some(sq => p.before.board[sq] && colorOf(p.before.board[sq]) === ME)); if (!loss) return;
  const since = t - loss.at - loss.ms, code = codeOf(loss.before, loss.move.captures), u = Math.max(0, Math.min(1, (t - call.at - 60) / (STRUCK - 60))); if (since < 0 || u >= 1) return;
  const c = cell(call.move.from), [x, y] = foot(c.x, c.y), k = u * u * (3 - 2 * u), rise = since < 320 ? Math.round(14 * (1 - since / 320)) : 0;
  draw(code, Math.round(home[0] + (x - home[0]) * k), Math.round(home[1] + (y - home[1]) * k - 26 * Math.sin(Math.PI * k)) - rise, since < 320 ? 6 - 2 * Math.floor(since / 107) : 0);
}
const codeOf = (pos: Position, captures: readonly number[]) => pos.board[captures[0]];
