import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { parseSq as sq } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { DraftTurn, isDirect } from './turn';
import { showGuides, turnGuides } from './turn-guides';
import { guideBounds, placePaperGrid, stillRect } from './board-cursor';
import { armedCost, targetCue } from './texts';

const position = (fen: string) => {
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen(fen));
  return new DraftTurn(game);
};
it('reuses the board bounds after contact but projects from the resized canvas on rotation', () => {
  let width = 410;
  const rect = () => ({ width, height:width, left:0, top:4 });
  const canvas = { getBoundingClientRect: vi.fn(rect) };
  const board = { dataset: { engine:'papercraft' }, querySelector: () => canvas };
  const grid = { isConnected:true, previousElementSibling:board, getBoundingClientRect:rect, querySelectorAll:() => [] };
  const host = { querySelector:(s:string) => s.includes('data-engine') ? board : null, getBoundingClientRect:vi.fn(rect), append() {} };
  const el = () => ({ setAttribute() {}, dataset:{}, append() {}, replaceChildren() {} });
  const frames: number[] = [];
  vi.stubGlobal('document',{createElementNS:el,createDocumentFragment:el});
  vi.stubGlobal('__kdPaperBoard',{screenOf:(s:number, _up:number, view:DOMRect, still:boolean) => {
    // The marks and the squares take the place at rest: a capture's close-up may still be on its way back.
    expect(still).toBe(true);
    frames.push(view.width);
    return {x:s%8,y:s>>3};
  }});
  try {
    for (width of [410,685]) {
      frames.length = 0;
      placePaperGrid(grid as unknown as HTMLElement);
      showGuides(host as unknown as HTMLElement,0,{squares:new Map([[36,'capture']]),routes:[]});
      expect(frames.length).toBeGreaterThan(3);
      expect(new Set(frames)).toEqual(new Set([width]));
    }
    expect(canvas.getBoundingClientRect).toHaveBeenCalledTimes(2);
    expect(host.getBoundingClientRect).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
it('keeps the bounds of the board at rest while the close-up of an ending moves it', () => {
  // The board is 400 px wide at (10, 100). The close-up scales it 1.25 times around its centre and moves it by (-20, 30).
  const scale = 1.25, still = { left:10, top:100, width:400, height:400 };
  const live = (r: typeof still) => ({ left: 210 - 20 + (r.left - 210) * scale, top: 300 + 30 + (r.top - 300) * scale, width: r.width * scale, height: r.height * scale });
  const board = { getBoundingClientRect: () => live(still) };
  const part = (r: typeof still) => ({ getBoundingClientRect: () => live(r), closest: () => board });
  const view = { left:-24, top:80, width:492, height:556 }, canvas = part(view), host = { dataset: { engine:'papercraft' }, querySelector: () => canvas };
  const grid = { ...part(still), isConnected:true, previousElementSibling:host, querySelectorAll:() => [] };
  vi.stubGlobal('getComputedStyle', () => ({ transform:`matrix(${scale}, 0, 0, ${scale}, -20, 30)`, transformOrigin:'200px 200px' }));
  vi.stubGlobal('DOMMatrix', class { a = scale; d = scale; e = -20; f = 30; });
  vi.stubGlobal('DOMRect', class { constructor(public left: number, public top: number, public width: number, public height: number) {} });
  vi.stubGlobal('__kdPaperBoard', { screenOf: () => ({ x:0, y:0 }) });
  try {
    placePaperGrid(grid as unknown as HTMLElement);
    const bounds = guideBounds.get(canvas as unknown as Element)!;
    expect(bounds.canvas).toEqual(view);
    expect(bounds.grid).toEqual(still);
    vi.stubGlobal('getComputedStyle', () => ({ transform:'none' }));
    expect(stillRect(grid as unknown as Element)).toEqual(live(still));
  } finally { vi.unstubAllGlobals(); }
});
it('places the squares for Black while the board still turns, for a Rematch after a match as White', () => {
  // A kept board turns for 0.75 s. In the middle of the turn a rank runs from right to left, and the page places its squares once.
  const view = readFileSync(new URL('../../render/papercraft/PapercraftView.ts', import.meta.url), 'utf8');
  expect(view).toMatch(/const v = \(still \? at : scene\.boardGroup\.localToWorld\(at\)\)\.project\(scene\.camera\);/);
  const rows = Array.from({ length: 8 }, (_, rank) => ({ style: { setProperty: vi.fn() },
    firstElementChild: { dataset: { square: String(rank * 8 + 7) } }, lastElementChild: { dataset: { square: String(rank * 8) } } }));
  const box = () => ({ left: 0, top: 0, width: 400, height: 400 });
  const grid = { isConnected: true, previousElementSibling: { dataset: { engine: 'papercraft' } }, getBoundingClientRect: box, querySelectorAll: () => rows, setAttribute: vi.fn() };
  const black = (s: number) => ({ x: (7 - s % 8) * 50 + 25, y: (s >> 3) * 50 + 25 });
  vi.stubGlobal('__kdPaperBoard', { screenOf: (s: number, _up: number, _view: DOMRect, still: boolean) => { const p = black(s); return still ? p : { x: 400 - p.x, y: 400 - p.y }; } });
  try {
    placePaperGrid(grid as unknown as HTMLElement);
    expect(grid.setAttribute).toHaveBeenCalledWith('data-projected', '');
    expect(rows[0].style.setProperty).toHaveBeenCalledWith('--rank-x', '0%');
  } finally { vi.unstubAllGlobals(); }
});
it('projects the next capture before attaching the guide layer', () => {
  const order: string[] = [];
  const el = () => ({ setAttribute() {}, dataset: {}, append() {}, replaceChildren() {} });
  vi.stubGlobal('document',{ createElementNS: el, createDocumentFragment: el });
  vi.stubGlobal('__kdPaperBoard',{screenOf: (s: number) => { order.push('project'); return {x:s%8, y:s>>3}; }});
  const host = {
    querySelector: (selector: string) => selector.includes('data-engine') ? {} : null,
    getBoundingClientRect: () => ({width: 400, height: 400, top: 0, left: 0}),
    append: () => order.push('attach'),
  };
  try {
    showGuides(host as unknown as HTMLElement,0,{squares:new Map([[36,'capture']]),routes:[]});
    expect(order.length).toBeGreaterThan(3);
    expect(order.at(-1)).toBe('attach');
    expect(order.slice(0,-1).every(e => e==='project')).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

it('puts the name of a first target above it when a piece stands in front, and below it otherwise', () => {
  const made: Record<string, string>[] = [];
  const el = () => { const a: Record<string, string> = {}; made.push(a); return { setAttribute(k: string, v: unknown) { a[k] = String(v); }, dataset: {}, append() {}, replaceChildren() {} }; };
  vi.stubGlobal('document', { createElementNS: el, createDocumentFragment: el });
  const host = { querySelector: () => null, closest: () => ({}), getBoundingClientRect: () => ({ width: 400, height: 400, top: 0, left: 0 }), append() {} };
  const height = (under: boolean) => {
    made.length = 0;
    showGuides(host as unknown as HTMLElement, 0, { squares: new Map(), routes: [] }, [{ first: sq('d7'), last: sq('d7'), side: 1, text: 'Queen', under }]);
    return Number(made.find(a => a.class === 'guide-name')!.transform!.match(/ ([\d.-]+)\)/)![1]);
  };
  try {
    // Row 7 of a board of 400 px lies between 50 and 100 px; the Pawn of d6 starts at 100.
    expect(height(false)).toBeGreaterThan(100);
    expect(height(true)).toBeLessThan(50);
  } finally { vi.unstubAllGlobals(); }
});

const choose = (turn: DraftTurn, name: string) => {
  const from = sq(name);
  const pending = turn.previewMove ? [{ before: turn.now, move: turn.previewMove }] : turn.steps;
  const { squares, routes } = turnGuides(turn.now, from, turn.options(from), false, turn.captures, pending);
  const targets = [...squares.keys()].filter(square => squares.get(square) !== 'actor');
  expect(targets.sort()).toEqual(turn.targets(from).sort());
  return { squares, routes };
};

it('keeps an Archer at the source of a shot and points to the square that lost a piece', () => {
  const turn = position('7k/7p/8/8/3p4/3P4/3A4/K7 w - - 0 1');
  expect(choose(turn, 'd2').squares.get(sq('d4'))).toBe('capture');
  turn.stage(turn.at(sq('d2'), sq('d4'))[0]);
  const pending = turnGuides(turn.now, null, [], false, [], turn.steps);
  expect(pending.routes).toEqual([[sq('d2'), sq('d4')]]);
  turn.undo();
  expect(choose(turn, 'd2').routes).toEqual([]);
});

it('shows one legal bite at a time, even with three captures in reach', () => {
  const turn = position('7k/6p1/5p2/4p3/3S4/8/8/K7 w - - 0 1');
  const first = choose(turn, 'd4').squares;
  expect(first.get(sq('e5'))).toBe('capture');
  expect(first.has(sq('f6'))).toBe(false);
  turn.bite(sq('d4'), sq('e5'));
  const second = choose(turn, 'd4');
  expect(second.squares.get(sq('f6'))).toBe('capture');
  expect(second.squares.has(sq('g7'))).toBe(false);
  turn.bite(sq('d4'), sq('f6'));
  expect(choose(turn, 'd4').routes).toEqual([[sq('d4'), sq('e5'), sq('f6')]]);
});

it('points a chain that Control lends to a Knight at each capture in its order', () => {
  const turn = position('7k/8/8/8/1pp5/1N6/8/K7 w - - 0 1');
  const move = { from: sq('b3'), to: sq('b4'), captures: [sq('c4'), sq('b4')], power: 'control' } as never;
  expect(turnGuides(turn.now, null, [], false, [], [{ before: turn.now, move }]).routes).toEqual([[sq('b3'), sq('c4'), sq('b4')]]);
});

it.each([['Freeze', 'freeze', 'enemy'], ['IceWall', 'ward', 'protect']] as const)('shows valid %s targets and the effect', (id, key, cue) => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: id }, null] });
  const draft = new DraftTurn(game);
  draft.arm(key);
  const moves = draft.armedMoves;
  const options = turnGuides(draft.now, null, moves, !moves.every(isDirect), [], []);
  expect([...options.squares.keys()].sort()).toEqual([...new Set(moves.map(move => move.from))].sort());
  // A piece the power acts on has four strong corners (showGuides), never a dot.
  expect(new Set(options.squares.values())).toEqual(new Set(['special']));
  expect(targetCue(id, moves, draft.now, null, 0)).toContain(cue);
  expect(armedCost(moves, game.rules)).toBe('Free + move');
});

it('identifies an ambiguous Ogre capture or push with one combined marker', () => {
  const turn = position('7k/7p/8/4p3/3O4/8/8/K7 w - - 0 1');
  expect(choose(turn, 'd4').squares.get(sq('e5'))).toBe('both');
});

it('marks a card\'s empty square with a strong dot and a piece it acts on with corners', () => {
  const turn = position('7k/8/8/8/8/8/3P4/K2N4 w - - 0 1');
  const flight = { from: sq('d1'), to: sq('d4'), captures: [], power: 'flight' } as never;
  const swap = { from: sq('d1'), to: sq('d2'), captures: [], swap: true } as never;
  const { squares } = turnGuides(turn.now, sq('d1'), [flight, swap], false, [], []);
  expect(squares.get(sq('d4'))).toBe('card');
  expect(squares.get(sq('d2'))).toBe('special');
  // Before the piece choice, the pieces the card can use.
  expect(turnGuides(turn.now, null, [flight], true, [], []).squares.get(sq('d1'))).toBe('pick');
});
