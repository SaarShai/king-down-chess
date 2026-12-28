import type guide from 'virtual:field-guide';
import { practiceOn } from './practice';

type Entry = typeof guide.entries[number];
/** Who stands where: "archer" is White's, "-archer" is Black's. */
export type Position = ReadonlyMap<string, string>;
export interface Arrow { from: string; to: string; /** How far the middle of the line leaves the straight way, in dots. */ curve?: number; start?: number; end?: number; red?: boolean; dash?: boolean; /** It ends in a red cross: this way is closed. */ stop?: boolean }
/** What happens in one step of the demo: each way is a list of squares, and a shot leaves its archer where he stands. */
export interface Step { ways: readonly (readonly string[])[]; shot?: boolean; after: Position }
/** One example of the Guide as a small board. All squares are names, so the page can draw it in any size. */
export interface Diagram {
  /** The squares of the lower left and the upper right corner. */
  first: string; last: string;
  people: Position; from?: string; take: readonly string[]; ice: readonly string[]; /** Who stands under the dome of the Ice Wall. */ wall: readonly string[]; dots: readonly string[]; numbers: readonly string[]; arrows: readonly Arrow[]; steps: readonly Step[];
}
const file = (square: string) => square.charCodeAt(0) - 97, row = (square: string) => Number(square[1]) - 1, name = (x: number, y: number) => String.fromCharCode(97 + x) + (y + 1);
const people = (spec: string): Position => new Map(spec.split(' ').map(part => part.split(':') as [string, string]));
const after = (before: Position, moves: readonly (readonly [string, string])[], gone: readonly string[] = []): Position => {
  const next = new Map(before); for (const square of gone) next.delete(square); for (const [from] of moves) next.delete(from); for (const [from, to] of moves) next.set(to, before.get(from)!); return next;
};
const drawn = (first: string, last: string, spec: string, rest: Partial<Omit<Diagram, 'people'>>): Diagram => ({ first, last, people: people(spec), take: [], ice: [], wall: [], dots: [], numbers: [], arrows: [], steps: [], ...rest });

/** The examples as Saar approved them on 26 December (guide-all). Every other entry gets its board from the examples of the Guide itself (`diagramOf`). */
const ARCHER = 'c2:archer d3:pawn e4:-knight e2:-queen', BEAST = people('d1:beast e2:-pawn d3:-pawn c4:-knight b2:-bishop'), PALADIN = people('b1:paladin c2:pawn d3:-pawn'), FREEZE = people('d4:-queen f4:-pawn b2:pawn d2:rook');
const HASTE = 'g8:-king-flame d7:-pawn f7:-pawn g7:-pawn h7:-pawn d5:pawn h5:rook', RUN = after(people(HASTE), [['h5', 'e5']]);
/** A Rook runs at the dome and goes back: nothing is captured. */
const CLOSED = 'c4:-rook e4:knight', SHUT = 'c5:-rook e5:knight d3:pawn', LAST = 'e7:pawn';
const APPROVED: Readonly<Record<string, Diagram>> = {
  'piece/A': drawn('b1', 'e4', ARCHER, { from: 'c2', take: ['e4', 'e2'], dots: ['b1', 'b2', 'b3', 'c1', 'c3', 'd1', 'd2'], arrows: [{ from: 'c2', to: 'e4', curve: 40, start: 39, end: 31, dash: true }, { from: 'c2', to: 'e2', curve: 16, dash: true }], steps: [{ ways: [['c2', 'e4']], shot: true, after: after(people(ARCHER), [], ['e4']) }] }),
  'piece/S': drawn('b1', 'e4', 'd1:beast e2:-pawn d3:-pawn c4:-knight b2:-bishop', { from: 'd1', take: ['e2', 'd3', 'c4'], numbers: ['e2', 'd3', 'c4'], arrows: [['d1', 'e2'], ['e2', 'd3'], ['d3', 'c4']].map(([from, to]) => ({ from, to, start: 34, end: 34 })), steps: [{ ways: [['d1', 'e2', 'd3', 'c4']], after: after(BEAST, [['d1', 'c4']], ['e2', 'd3']) }] }),
  'piece/L': drawn('b1', 'e4', 'b1:paladin c2:pawn d3:-pawn', { from: 'b1', take: ['d3'], arrows: [{ from: 'b1', to: 'd3', curve: 40, start: 33, end: 30 }], steps: [{ ways: [['b1', 'd3']], after: after(PALADIN, [['b1', 'd3']]) }] }),
  'power/Freeze': drawn('b2', 'f4', 'd4:-queen f4:-pawn b2:pawn d2:rook', { ice: ['d4'], arrows: [{ from: 'b2', to: 'b3', end: 5 }], steps: [{ ways: [['b2', 'b3']], after: after(FREEZE, [['b2', 'b3']]) }] }),
  'power/IceWall': drawn('c3', 'e5', CLOSED, { wall: ['e4'], arrows: [{ from: 'c4', to: 'd4', start: 36, end: -4, red: true, stop: true }], steps: [{ ways: [['c4', 'd4']], after: after(people(CLOSED), [['c4', 'd4']]) }, { ways: [['d4', 'c4']], after: people(CLOSED) }] }),
  'card/IceWall': drawn('b3', 'f5', SHUT, { wall: ['e5'], arrows: [{ from: 'c5', to: 'd5', start: 31, end: 2, red: true, stop: true }, { from: 'd3', to: 'd4', start: 30, end: 2 }], steps: [{ ways: [['c5', 'd5']], after: after(people(SHUT), [['c5', 'd5']]) }, { ways: [['d5', 'c5']], after: people(SHUT) }, { ways: [['d3', 'd4']], after: after(people(SHUT), [['d3', 'd4']]) }] }),
  'card/Haste': drawn('d5', 'h8', HASTE, { from: 'h5', arrows: [{ from: 'h5', to: 'e5', start: 35, end: 6 }, { from: 'e5', to: 'e8', start: 0, end: 2 }], steps: [{ ways: [['h5', 'e5']], after: RUN }, { ways: [['e5', 'e8']], after: after(RUN, [['e5', 'e8']]) }] }),
  last: drawn('c6', 'g8', LAST, { steps: [{ ways: [['e7', 'e8']], after: people('e8:pawn') }, { ways: [], after: people('e8:pawn') }, { ways: [], after: people('e8:archer') }] }),
  check: drawn('b1', 'f4', 'b1:rook d1:king-spirit f2:bishop d4:-rook', { from: 'f2', take: ['d1'], arrows: [{ from: 'd4', to: 'd1', start: 42, end: 35, red: true }, { from: 'f2', to: 'd4', start: 35, end: 35 }], steps: [{ ways: [['f2', 'd4']], after: after(people('b1:rook d1:king-spirit f2:bishop d4:-rook'), [['f2', 'd4']], ['d4']) }] }),
};
const KIND: Readonly<Record<string, string>> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king', A: 'archer', S: 'beast', G: 'guard', M: 'maester', O: 'ogre', L: 'paladin' };
const between = (from: string, to: string): string[] => {
  const x = file(to) - file(from), y = row(to) - row(from), n = Math.max(Math.abs(x), Math.abs(y)); if (x && y && Math.abs(x) !== Math.abs(y)) return [];
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => name(file(from) + Math.sign(x) * (i + 1), row(from) + Math.sign(y) * (i + 1)));
};
/** The part of the 5 x 5 example that a page has room for: all squares where something happens, then as many pieces as it can show. */
function cut(all: readonly string[], needed: readonly string[], who: Position, wide: number, tall: number): [string, string] {
  const xs = all.map(file), ys = all.map(row), left = Math.min(...xs), low = Math.min(...ys), size = 5;
  const span = (of: (square: string) => number) => { const list = needed.map(of); return [Math.min(...list), Math.max(...list)] as const; }, [x0, x1] = span(file), [y0, y1] = span(row), w = Math.max(wide, x1 - x0 + 1), h = Math.max(tall, y1 - y0 + 1);
  let best: [string, string] = [name(x0, y0), name(x1, y1)], most = -1;
  for (let x = Math.max(left, x1 - w + 1); x <= Math.min(x0, left + size - w); x++) for (let y = Math.max(low, y1 - h + 1); y <= Math.min(y0, low + size - h); y++) {
    const held = [...who.keys()].filter(square => file(square) >= x && file(square) < x + w && row(square) >= y && row(square) < y + h).length; if (held > most) { most = held; best = [name(x, y), name(x + w - 1, y + h - 1)]; }
  }
  return best;
}
/** The board of an entry: the approved one, or the first example of the Guide with its own moves. `wide` and `tall` are the squares that the page has room for. */
export function diagramOf(entry: Entry | 'check' | 'last', wide = 4, tall = 4): Diagram {
  if (entry === 'check' || entry === 'last') return APPROVED[entry]; if (APPROVED[entry.id]) return APPROVED[entry.id];
  const { frames } = entry.demos[0], king = `king-${(entry.king ?? 'Spirit').toLowerCase()}`;
  const who = (icon: string) => { const [side, letter] = icon.split('/'), kind = KIND[letter[0]]; return (side === 'black' ? '-' : '') + (kind === 'king' ? side === 'black' ? 'king-spirit' : king : kind); };
  const stand = frames.map(frame => new Map(frame.cells.flatMap(cell => cell.icon ? [[cell.square, who(cell.icon)] as const] : []))) as Map<string, string>[];
  const steps: Step[] = [], arrows: Arrow[] = [], take = new Set<string>();
  for (let i = 1; i < frames.length; i++) {
    const old = stand[i - 1], now = stand[i], trace = frames[i].trace.filter((square, n, list) => square !== list[n - 1]), moves = [...old].flatMap(([from, kind]) => { if (now.get(from) === kind) return []; const to = [...now].find(([square, other]) => other === kind && old.get(square) !== kind)?.[0]; return to ? [[from, to] as const] : []; });
    const count = (at: Position) => [...at.values()].filter(kind => kind[0] === '-').length, fell = count(old) > count(now), [a, b] = [trace[0], trace.at(-1)!], shot = trace.length > 1 && !moves.length && now.has(a);
    // The Paladin leaves the board with the piece that it captures: he goes there all the same.
    const ways = moves.length ? moves.map(([from, to]) => from === a && to === b ? trace : [from, to]) : trace.length > 1 ? [trace] : [];
    if (fell) for (const square of trace.slice(1)) if (old.get(square)?.[0] === '-') take.add(square);
    if (!ways.length && [...old].join() === [...now].join()) continue;
    steps.push({ ways, ...shot && { shot }, after: now }); const swap = moves.length === 2 && moves[0][0] === moves[1][1];
    for (const way of ways) for (let n = 1; n < way.length; n++) {
      const [from, to] = [way[n - 1], way[n]], over = between(from, to).some(square => old.has(square)), chain = way.length > 2;
      arrows.push({ from, to, ...(over || swap || shot) && { curve: swap ? 26 : 40 }, start: chain ? 34 : 33, end: old.has(to) || chain ? 32 : 10, ...shot && { dash: true } });
    }
  }
  const [begin] = frames, from = begin.marker?.type === 'tap' ? begin.marker.square : undefined, marks = frames.flatMap(frame => frame.cells.flatMap(cell => cell.marks.map(mark => [cell.square, mark] as const))), ice = [...new Set(marks.filter(([, mark]) => mark === 'freeze').map(([square]) => square))];
  // A piece that comes back stands there already: an empty board says nothing.
  const empty = !arrows.length && from !== undefined && !stand[0].has(from), stay = empty ? stand.at(-1)! : stand[0], needed = [...new Set([...from ? [from] : [], ...take, ...ice, ...arrows.flatMap(arrow => [arrow.from, arrow.to])])], [first, last] = cut(begin.cells.map(cell => cell.square), needed, stay, wide, tall);
  const seen = (square: string) => file(square) >= file(first) && file(square) <= file(last) && row(square) >= row(first) && row(square) <= row(last);
  const busy = new Set([...take, ...arrows.map(arrow => arrow.to)]), dots = entry.section === 'piece' && from ? practiceOn(entry, begin)(from).destinations.filter(square => seen(square) && !busy.has(square) && !stay.has(square)) : [];
  return { first, last, people: stay, ...from && !ice.includes(from) && { from }, take: [...take], ice, wall: [], dots, numbers: take.size > 1 ? [...take] : [], arrows, steps: empty ? [{ ways: [], after: stand[0] }, { ways: [], after: stay }] : steps };
}
