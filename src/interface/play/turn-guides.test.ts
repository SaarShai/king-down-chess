import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { parseSq as sq } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { DraftTurn, isDirect } from './turn';
import { heldBy, showGuides, signsOf, turnGuides } from './turn-guides';
import { guideBounds, placePaperGrid, stillRect } from './board-cursor';
import { armedCost, targetCue } from './texts';
import { floorArrow, guideFloor, type FloorRow } from '../../render/papercraft/guide-floor';
import { LIFT } from '../../render/lands/signs';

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
  expect(armedCost(moves, game.rules)).toBe('You can still move');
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

it('says in the stone what each square lets you do, and keeps a danger apart from a capture', () => {
  const guides = { squares: new Map([[27, 'actor'], [35, 'capture'], [26, 'both'], [28, 'special'], [12, 'pick'], [3, 'move']] as const), routes: [], outcomes: [{ kind: 'push' as const, from: 26, to: 25 }, { kind: 'push' as const, from: 28, to: 29 }] };
  expect(signsOf(guides, { at: 6, from: 41 }, true)).toEqual([
    { square: 27, kind: 'picked' }, { square: 35, kind: 'capture' }, { square: 26, kind: 'both', to: 25 }, { square: 28, kind: 'push', to: 29 }, { square: 12, kind: 'choose' }, { square: 3, kind: 'step' }, { square: 6, kind: 'danger', to: 41 },
  ]);
  expect(signsOf(guides, undefined, false).some(s => s.kind === 'choose')).toBe(false); // Symbols keep the corners there
  // A tapped piece of the other side: with the sword its square and its reach lie under the figures; without it the page draws them as before.
  const looks = { squares: new Map([[43, 'inspect'], [35, 'attack'], [27, 'capture']] as const), routes: [] };
  expect(signsOf(looks, undefined, true, true)).toEqual([{ square: 43, kind: 'looked' }, { square: 35, kind: 'reach' }, { square: 27, kind: 'capture' }]); expect(signsOf(looks, undefined, true)).toEqual([{ square: 27, kind: 'capture' }]);
});
it('lights the stone of a piece that you hold for your lineup, and the same one opposite', () => {
  expect(signsOf({ squares: new Map([[1, 'actor'], [18, 'move']] as const), routes: [], lineup: true }, undefined, true)).toEqual([{ square: 1, kind: 'gold', to: 57 }, { square: 18, kind: 'step' }]);
});
it('marks the King for Firewall and keeps the dedicated sign for choosing a piece', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [['Firewall'], []] });
  game.load(game.context.fromFen('4k3/7p/8/8/8/8/7P/4K3 w - - 0 9'));
  const draft = new DraftTurn(game);
  draft.arm('firewall');
  const info = turnGuides(draft.now, null, draft.armedMoves, !draft.armedMoves.every(isDirect), [], []);
  expect(signsOf(info, undefined, true, true)).toEqual([{ square: sq('e1'), kind: 'target' }]);
  expect(signsOf(info, undefined, true, false)).toEqual([]);

  const pick = { squares: new Map([[sq('h2'), 'pick']] as const), routes: [] };
  expect(signsOf(pick, undefined, false, true)).toEqual([{ square: sq('h2'), kind: 'target' }]);
  expect(signsOf(pick, undefined, true, true)).toEqual([{ square: sq('h2'), kind: 'choose' }]);
});
it('asks for a Freeze and an Ice Wall each in its own way', () => {
  const targets = (king: 'Freeze' | 'IceWall', power: string) => {
    const game = new Game(undefined, { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: king }, null] });
    game.load(game.context.fromFen('4k3/8/8/3n4/3N4/8/8/3K4 w - - 0 9'));
    const now = game.pos, options = game.context.legalMoves(now).filter(m => m.power === power);
    expect(options.length).toBeGreaterThan(0);
    const guides = turnGuides(now, null, options, false, [], []);
    expect(signsOf(guides, undefined, true, true)).toEqual(signsOf(guides, undefined, true));
    return new Set(signsOf(guides, undefined, true).map(s => s.kind));
  };
  expect(targets('Freeze', 'freeze')).toEqual(new Set(['freeze']));
  expect(targets('IceWall', 'ward')).toEqual(new Set(['wall']));
});
it('keeps a staged piece in your hand until End turn, but never the target of a Freeze', () => {
  const pos = position('4k3/8/8/3n4/3N4/8/8/3K4 w - - 0 9').now, step = { from: 27, to: 37, captures: [] };
  expect(heldBy([{ before: pos, move: step }])).toBe(37);
  expect(heldBy([{ before: pos, move: { from: 3, to: 35, captures: [], power: 'freeze' } }])).toBeUndefined();
  expect(heldBy([])).toBeUndefined();
  expect(signsOf({ squares: new Map(), routes: [[27, 37]], held: 37 }, undefined, true)).toEqual([{ square: 37, kind: 'picked' }]);
});
it('follows a leaning file in single board dots and stops clear of the raised destination', () => {
  for (const dot of [.5, 1, 1.5]) {
    const point = (x: number, y: number) => ({ x: x * dot + .25, y: y * dot + .75 });
    const rows: FloorRow[] = [], origin = point(0, 216);
    floorArrow(rows, point(36, 180), point(42, 36), [point(6, 0), point(78, 0), point(78, 72), point(6, 72)], true, origin, dot);
    expect(rows.every(r => [r.x, r.y, r.w, r.h].every(n => Number.isInteger(n / dot)))).toBe(true);
    expect(Math.min(...rows.map(r => 216 - (r.y + r.h) / dot))).toBeGreaterThan(72);
    const shaft = (y: number) => rows.filter(r => r.y <= y * dot && y * dot < r.y + r.h).sort((a, b) => a.x - b.x);
    const section = shaft(110);
    expect(section.map(r => r.ink)).toEqual(['edge', 'light', 'own', 'shade', 'edge']);
    expect(section.map(r => (r.x - section[0].x) / dot)).toEqual([0, 1, 2, 3, 4]);
    expect(section.every(r => r.w === dot)).toBe(true);
    const left = Array.from({ length: 60 }, (_, i) => shaft(55 + i)[0].x / dot);
    expect(left.at(-1)!).toBeGreaterThan(left[0]);
    expect(left.slice(1).every((x, i) => x === left[i] || x === left[i] + 1)).toBe(true);
    const down: FloorRow[] = [];
    floorArrow(down, point(36, 36), point(36, 180), [point(0, 144), point(72, 144), point(72, 216), point(0, 216)], true, origin, dot);
    expect(Math.max(...down.map(r => 216 - r.y / dot))).toBe(144 - LIFT - 1);
  }
});

it('gives the arrow of a move and the frame where it ends to a board that draws them on its floor, in the same blocks, and takes it away with the marks', () => {
  const box = () => ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400 }), canvas = { getBoundingClientRect: box }, board = { dataset: { engine: 'papercraft' }, querySelector: () => canvas };
  const made: Record<string, string>[] = [], el = () => { const a: Record<string, string> = {}; made.push(a); return { setAttribute(k: string, v: unknown) { a[k] = String(v); }, dataset: {}, append() {}, replaceChildren() {}, remove() {} }; };
  const host = (seal = false) => ({ querySelector: (s: string) => s.includes('data-engine') ? board : null, closest: (s: string) => seal && s === '[data-seal]' ? {} : null, getBoundingClientRect: box, append() {} }) as unknown as HTMLElement;
  const route = { squares: new Map(), routes: [[sq('a1'), sq('d1')]] }, laid: FloorRow[][] = [];
  vi.stubGlobal('document', { createElementNS: el, createDocumentFragment: el }); vi.stubGlobal('__kdPaperBoard', { block: () => 1, screenOf: (s: number) => ({ x: s % 8 * 50 + 25, y: 375 - (s >> 3) * 50 }) });
  guideBounds.set(canvas as unknown as Element, { grid: box() as DOMRect, canvas: box() as DOMRect });
  const paths = () => made.filter(a => a.class?.startsWith('guide-px') && a.d).map(a => a.d);
  try {
    showGuides(host(), 0, route); const page = paths(); expect(page.length).toBeGreaterThan(3); // without a floor the page draws it, as before
    guideFloor.set(canvas as unknown as Element, rows => { laid.push([...rows]); });
    made.length = 0; showGuides(host(), 0, route); expect(page).toHaveLength(6); expect(paths()).toEqual([]); expect(laid).toHaveLength(1);
    // The same blocks: counted from the lower left corner of the canvas, and the dark edge first.
    const [rows] = laid, all = page.join(''), ink = rows.map(r => r.ink); expect(rows.filter(r => r.ink !== 'wash').map(r => `M${r.x} ${400 - r.y - r.h}h${r.w}v${r.h}H${r.x}z`).join('')).toBe(all); expect([ink[0], ink.at(-1)]).toEqual(['edge', 'own']);
    const wash = rows.filter(r => r.ink === 'wash'), last = ink.lastIndexOf('wash'); expect(wash.length).toBeGreaterThan(40); expect(new Set(wash.map(r => r.w)).size).toBe(1); // the thin colour of the whole square, between the arrow and its frame
    expect(wash[0].w).toBeCloseTo(44, -1); expect(ink.slice(last + 1)).toContain('edge'); expect(ink.slice(0, ink.indexOf('wash'))).toContain('own');
    made.length = 0; showGuides(host(true), 0, route); expect(paths()).toHaveLength(page.length); expect(laid).toHaveLength(1); // an exercise keeps it on the page
    // The Beast after his last bite is still the chosen piece: his frame lies on the floor too. With somewhere to go the frame stays in the page, where the style hides it.
    made.length = 0; showGuides(host(), 0, { squares: new Map([[sq('d1'), 'actor' as const]]), routes: [] }); expect(paths()).toEqual([]); expect(new Set(laid.at(-1)!.map(r => r.ink))).toEqual(new Set(['wash', 'edge', 'own']));
    made.length = 0; showGuides(host(), 0, { squares: new Map<number, 'actor' | 'capture'>([[sq('d1'), 'actor'], [sq('d4'), 'capture']]), routes: [] }); expect(paths()).toHaveLength(4); expect(laid.at(-1)).toEqual([]);
    showGuides(host(), 0, null); expect(laid.at(-1)).toEqual([]);
    // A live match uses the character dot even if the older guide grid rounds it up.
    const match = Object.assign(host(), { classList: { contains: (name: string) => name === 'play-board' } });
    vi.stubGlobal('__kdPaperBoard', { block: () => .5 });
    showGuides(match, 0, { ...route, held: sq('d1') });
    const arrow = laid.at(-1)!;
    expect(new Set(arrow.map(r => r.ink))).toEqual(new Set(['edge', 'light', 'own', 'shade']));
    expect(arrow.filter(r => r.x < 100 && r.x + r.w > 100).map(r => r.h)).toEqual([.5, .5, .5, .5, .5]);
    showGuides(match, 0, null);
    expect(laid.at(-1)).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});
