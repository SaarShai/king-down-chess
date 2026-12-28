import { A, S, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { CORNER, STROKES, cueInStone, figuresNow, signsLie, swordHere } from '../../render/lands/stone';
import { swordAsked } from '../../render/lands/bar-asked';
import type { Cue as Sign } from '../../render/lands/signs';
import { guideBounds, paperBlock, paperProjection, squareQuad, stillRect, type Point, type ScreenOf } from './board-cursor';
import type { Label } from './piece-names';
import type { MarkAction } from './marks';
import { blockRows, blocks, markBlock, squareRows, type Grid } from './pixel-marks';
import { targetOf } from './turn';
import { bendSide, shotCurve } from './first/flight';
import { warnings } from './warn';
import { floorArrow, guideFloor, type FloorRow } from '../../render/papercraft/guide-floor';

/** `pick`: a piece the armed card or power can use. `card`: an empty square it can go to; `special`: a piece it acts on. */
type Cue = 'inspect' | 'attack' | 'actor' | 'move' | 'capture' | 'special' | 'pick' | 'card' | 'both';
/** What a move does to the pieces: an arrow flies, a piece is pushed, two pieces trade places, or a Beast bites in order. */
export interface Outcome { kind: 'shot' | 'push' | 'swap' | 'bite'; from: number; to: number; n?: number; staged?: true }
export interface Guides {
  squares: Map<number, Cue>;
  routes: number[][];
  outcomes?: Outcome[];
  /** The squares that Freeze or Ice Wall asks for. */
  asks?: Map<number, 'freeze' | 'wall'>;
  /** Where a piece stands whose move waits for End turn: it is still in your hand. */
  held?: number;
  /** Before the match: the piece that you hold changes places in your first row. */
  lineup?: boolean;
}

function outcomesOf(pos: Position, options: readonly Move[], bites: readonly number[], staged = false): Outcome[] {
  const out = new Map<string, Outcome>();
  const add = (o: Outcome) => { const key = `${o.kind}:${o.kind === 'bite' ? '' : o.from}:${o.to}`, seen = out.get(key); if (!seen || (o.n ?? 0) < (seen.n ?? 0)) out.set(key, o); };
  for (const m of options) {
    const type = typeOf(pos.board[m.from]);
    if (m.shove) add({ kind: 'push', from: m.shove.from, to: m.shove.to });
    else if (m.swap && (staged || !m.power)) add({ kind: 'swap', from: m.from, to: m.to });
    else if (type === A && m.from === m.to && m.captures.length) add({ kind: 'shot', from: m.from, to: m.captures[0] });
    else if (type === S && m.captures.length) m.captures.forEach((to, i) => { if (i === bites.length + 1) add({ kind: 'bite', from: m.from, to, n: i + 1 }); });
  }
  return [...out.values()];
}

/** Use exactly the selectable first steps. A projected continuation is never itself a tap target. */
export function turnGuides(pos: Position, source: number | null, options: readonly Move[], actors: boolean,
  bites: readonly number[], staged: readonly MarkAction[]): Guides {
  const squares = new Map<number, Cue>(), asks = new Map<number, 'freeze' | 'wall'>();
  if (source != null) squares.set(bites.at(-1) ?? source, 'actor');
  for (const move of options) {
    if (move.pass) continue;
    const beast = typeOf(pos.board[move.from]) === S && move.captures.length;
    const square = actors ? move.from : beast ? move.captures[bites.length] : targetOf(move);
    if (square == null || square < 0 || square > 63) continue;
    const kind = actors ? 'pick' : move.captures.length ? 'capture'
      : move.shove || move.power || move.swap || move.drop != null || move.castle ? pos.board[square] ? 'special' : 'card' : 'move';
    if (!actors && (move.power === 'freeze' || move.power === 'ward')) asks.set(square, move.power === 'ward' ? 'wall' : 'freeze');
    const other = squares.get(square);
    squares.set(square, other && other !== kind && other !== 'actor' ? 'both' : kind);
  }
  const routes: number[][] = [];
  for (const { before, move } of staged) {
    if (move.pass) continue;
    if (move.from === move.to && !move.captures.length) {
      if (!move.pushes?.length && move.power !== 'firewall') routes.push([move.from]);
    } else if (move.captures.length > 1 || typeOf(before.board[move.from]) === S && move.captures.length) {
      routes.push([move.from, ...move.captures]); // a Beast, or a piece that Control or Mimic lends its chain
    } else {
      routes.push([move.from, targetOf(move)]);
    }
    if (move.shove) routes.push([move.shove.from, move.shove.to]);
    if (move.castle) routes.push([move.castle.from, move.castle.to]);
  }
  const outcomes = actors ? [] : outcomesOf(pos, options, bites);
  for (const { before, move } of staged) for (const o of outcomesOf(before, [move], [], true)) if (o.kind === 'shot' || o.kind === 'swap') outcomes.push({ ...o, staged: true });
  return { squares, routes, ...outcomes.length && { outcomes }, ...asks.size && { asks } };
}

/** The square of the piece that the last staged step moved. A power on another piece moves nobody. */
export const heldBy = (staged: readonly MarkAction[]): number | undefined => {
  const move = staged.at(-1)?.move;
  return move && !move.pass && move.from !== move.to && move.drop == null && move.power !== 'freeze' && move.power !== 'ward' ? move.to : undefined;
};

/** What lies in the stone of the pixel board for these guides (render/lands/signs.ts). `figures`: the board also has the drawings that stand round a piece; Symbols has not. */
export function signsOf(info: Guides, warning: { at: number; from: number } | undefined, figures: boolean, sword = false): Sign[] {
  const out: Sign[] = [];
  for (const [square, kind] of info.squares) {
    if (sword && (kind === 'attack' || kind === 'inspect')) { out.push({ square, kind: kind === 'attack' ? 'reach' : 'looked' }); continue; }
    const to = info.outcomes?.find(o => o.kind === 'push' && !o.staged && o.from === square)?.to, ask = info.asks?.get(square);
    if (kind === 'actor') out.push(info.lineup ? { square, kind: 'gold', to: square ^ 56 } : { square, kind: 'picked' });
    else if (kind === 'capture') out.push({ square, kind });
    else if (kind === 'both') out.push(to === undefined ? { square, kind: 'capture' } : { square, kind, to });
    else if (kind === 'special' && to !== undefined) out.push({ square, kind: 'push', to });
    else if (kind === 'special' && ask && (ask === 'freeze' || figures)) out.push({ square, kind: ask });
    else if (kind === 'pick' && figures) out.push({ square, kind: 'choose' });
    else if (sword && (kind === 'special' || kind === 'pick')) out.push({ square, kind: 'target' });
    else if (kind === 'move' || kind === 'card') out.push({ square, kind: 'step' });
  }
  if (info.held !== undefined && !out.some(s => s.kind === 'picked' || s.square === info.held)) out.push({ square: info.held, kind: 'picked' });
  if (warning) out.push({ square: warning.at, kind: 'danger', to: warning.from });
  return out;
}

const ns = 'http://www.w3.org/2000/svg';
const svg = <T extends keyof SVGElementTagNameMap>(name: T, attributes: Record<string, string | number>) => {
  const node = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};
const point = (p: Point) => p.x.toFixed(1) + ',' + p.y.toFixed(1);
const between = (p: Point, q: Point, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

const arms = (points: readonly Point[], only?: number) => points.flatMap((p, i) => only !== undefined && i !== only ? [] :
  [[p, between(p, points[(i + 3) % 4], .22)], [p, between(p, points[(i + 1) % 4], .22)]] as [Point, Point][]);
/** One mark on the pixel board, `wide` blocks thick. `ink` replaces the colour of its kind. */
const drawn = (strokes: readonly (readonly [Point, Point])[], wide: number, grid: Grid, kind = '', ink = '') =>
  svg('path', { d: blocks(strokes, wide, grid), class: ('guide-px ' + kind).trim(), ...ink && { style: '--mark:' + ink } });

/** The marks on the painted table with the sword: the same dots as the board and the corners of the still, straight, with a dark and a light edge. No colour lies over a piece. */
const TONES: Record<string, string> = { capture: CORNER.red, special: '#5dede1', both: CORNER.red, inspect: '#e1d8ff' };
const run = (tone: string, d: string) => svg('path', { d, class: 'guide-px', style: '--mark:' + tone });
/** The corners of a square with the sword, in the blocks of the board: each tone and its bars. */
const fineCorners = (points: readonly Point[], centre: Point, { grain, x, y }: Omit<Grid, 'line'>) => {
  const cell = (v: number, from: number) => Math.round((v - from) / grain);
  return STROKES.map(([tone, wide, long]) => [tone, points.flatMap(p => {
    const dx = p.x < centre.x ? 1 : -1, dy = p.y < centre.y ? 1 : -1, a = cell(p.x, x) + CORNER.inset * dx, b = cell(p.y, y) + CORNER.inset * dy, half = Math.round(wide / 2);
    const bar = (u: number, v: number) => ({ x: x + (Math.min(a, u) - half) * grain, y: y + (Math.min(b, v) - half) * grain, w: (Math.abs(u - a) + wide) * grain, h: (Math.abs(v - b) + wide) * grain });
    return [bar(a + dx * long, b), bar(a, b + dy * long)];
  })] as const);
};
function finely(points: Point[], centre: Point, kind: string, grid: Grid) {
  const group = svg('g', { class: 'guide-' + kind });
  for (const [tone, bars] of fineCorners(points, centre, grid)) group.append(run(tone === 'ink' ? TONES[kind] ?? CORNER.gold : CORNER[tone], bars.map(({ x, y, w, h }) => `M${x} ${y}h${w}v${h}h${-w}z`).join('')));
  return group;
}
/** How far an arrow goes: to the piece, or only to the edge of its square where it would run into a corner mark. */
function reachOf(a: Point, b: Point, quad: Point[], unit: number): number {
  const length = Math.hypot(b.x - a.x, b.y - a.y), near = 1 - unit * .31 / length, half = { x: (Math.max(...quad.map(p => p.x)) - Math.min(...quad.map(p => p.x))) / 2, y: (Math.max(...quad.map(p => p.y)) - Math.min(...quad.map(p => p.y))) / 2 };
  const edge = 1 - Math.min(half.x / (Math.abs(b.x - a.x) || 1e-6), half.y / (Math.abs(b.y - a.y) || 1e-6)), at = between(a, b, edge), corner = Math.min(...quad.map(p => Math.hypot(p.x - at.x, p.y - at.y)));
  return corner < unit * .34 ? Math.max(.3, Math.min(near, edge - 5 / length)) : near;
}

/** The corners of one square. `points` are its four corners in order; `only` keeps one of them. */
function cornerMark(points: Point[], kind: string, wash: boolean, only?: number, grid?: Grid) {
  const group = svg('g', { class: 'guide-' + kind });
  if (wash) group.append(svg('polygon', { points: points.map(point).join(' ') }));
  if (grid) {
    const strokes = arms(points, only);
    group.append(drawn(strokes, grid.line + 2, grid, 'guide-edge'), drawn(strokes, grid.line, grid));
    return group;
  }
  const d = points.map((p, i) => only !== undefined && i !== only ? '' :
    `M${point(between(p, points[(i + 3) % 4], .22))}L${point(p)} ${point(between(p, points[(i + 1) % 4], .22))}`).join('');
  group.append(svg('path', { d, class: 'guide-edge' }), svg('path', { d }));
  return group;
}
/** The same corners on a flat square button: an opening puzzle uses the marks of a match. */
export function cellCorners(kind: 'actor' | 'capture' | 'staged') {
  const layer = svg('svg', { class: 'turn-guides', viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' });
  layer.append(cornerMark([[5.5, 5.5], [94.5, 5.5], [94.5, 94.5], [5.5, 94.5]].map(([x, y]) => ({ x, y })), kind, true));
  return layer;
}

/** Which board has the arrow of this layer on its floor. */
const floors = new WeakMap<Element, ReturnType<typeof guideFloor.get>>();
/** Only the optional Names view accepts input, at the true square centres of either board. */
export function showGuides(host: HTMLElement, player: Color, info: Guides | null, labels: readonly Label[] = [], pickNames = false) {
  let layer = host.querySelector<SVGSVGElement>(':scope > .turn-guides');
  // An exercise draws its own arrow and its own order.
  const outcomes = host.closest?.('[data-seal]') ? [] : info?.outcomes ?? [];
  const board = host.querySelector('[data-engine=papercraft]'), canvas = board?.querySelector?.('canvas'), match = !!board && !!host.classList?.contains('play-board');
  // The painted board draws the arrow of a move on its floor, under the figures. An exercise has an arrow of its own over it.
  const floor = canvas && !host.closest?.('[data-seal]') ? guideFloor.get(canvas) : undefined, rows: FloorRow[] = [];
  if (!info || !(info.squares.size || info.routes.length || labels.length)) { floor?.([], { width: 1, height: 1 }); layer?.remove(); if (match) cueInStone([]); return; }
  const bounds = canvas && guideBounds.get(canvas);
  const box = bounds?.grid ?? stillRect(host);
  const paper = board ? paperProjection(bounds?.canvas, true) : null;
  // The marks share the blocks of the pixel board (PixelCourt.ts), which count from the canvas's lower left corner.
  const fine = swordHere();
  const unit = box.width / 8, dot = board ? paperBlock() : 0, grain = fine ? dot : markBlock(unit, dot), line = Math.max(1, Math.round(unit * .045 / grain));
  const grid = grain && bounds ? { grain, line, x: bounds.canvas.left - box.left, y: bounds.canvas.bottom - box.top } : undefined;
  // The pixel board says it in its stone. A sign that lies there gets no second mark above it, only its empty group.
  const signs = match && (grid || signsLie()) && !pickNames ? signsOf(info, warnings.get(host), figuresNow(), swordAsked()) : [], told = new Set(signs.map(s => s.square));
  if (match) cueInStone(signs);
  const cache = new Map<number, Point>();
  const at: ScreenOf = s => {
    const seen = cache.get(s);
    if (seen) return seen;
    const cell = player ? 63 - s : s, p = paper?.(s);
    const center = p ? { x: p.x - box.left, y: p.y - box.top }
      : { x: ((cell & 7) + .5) * box.width / 8, y: (7.5 - (cell >> 3)) * box.height / 8 };
    cache.set(s, center);
    return center;
  };
  const below = !pickNames && labels.length === 1 && host.closest?.('[data-seal=shot], [data-seal=chain]');
  const warning = warnings.get(host);
  const key = [fine, ...signs.map(s => s.kind + s.square), warning?.at, warning?.from, pickNames, !!below, grain, dot, point(at(0)), point(at(63)), ...info.squares.entries(), ...info.routes, ...outcomes.map(o => Object.values(o).join()), ...labels.map(n => `${n.first}:${n.last}:${n.side}:${n.text}:${!!n.under}`)].join('|');
  if (layer?.dataset.key === key && floors.get(layer) === floor) return;
  if (!layer) {
    layer = svg('svg', { class: 'turn-guides', 'aria-hidden': 'true', focusable: 'false' });
  }
  const art = document.createDocumentFragment();
  const lay = (runs: readonly Omit<FloorRow, 'ink'>[], ink: FloorRow['ink']) => rows.push(...runs.map(({ x, y, w, h }) => ({ x: x - grid!.x, y: grid!.y - y - h, w, h, ink })));
  function corners(square: number, kind: string, wash = false) {
    if (told.has(square)) { art.append(svg('g', { class: 'guide-' + kind, 'data-cell': square })); return; }
    // A Beast after his last bite: still the chosen piece, with nowhere to go. With somewhere to go the board marks his stone itself (Court.css).
    const last = kind === 'actor' && info!.squares.size === 1;
    const c = at(square);
    const quad = squareQuad(square, at), points = quad.map(p => between(c, p, .89)), below = floor && grid && (kind === 'staged' || last);
    if (below && fine) for (const [tone, runs] of fineCorners(quad, c, grid)) lay(runs, tone === 'ink' ? 'own' : tone === 'dark' ? 'edge' : 'light');
    else if (below) { lay(squareRows(points, grid), 'wash'); lay(blockRows(arms(points), line + 2, grid), 'edge'); lay(blockRows(arms(points), line, grid), 'own'); }
    const group = below ? svg('g', { class: 'guide-' + kind }) : fine && grid ? finely(quad, c, kind, grid) : cornerMark(points, kind, wash, undefined, grid);
    group.setAttribute('data-cell', String(square));
    art.append(group);
  }
  const taken = new Set<string>(outcomes.filter(o => o.staged).map(o => o.from + ':' + o.to));
  for (const route of info.routes) {
    const stop = route.at(-1)!;
    for (let i = 1; i < route.length; i++) {
      if (taken.has(route[i - 1] + ':' + route[i])) continue;
      const a = at(route[i - 1]), b = at(route[i]);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1) continue;
      if (grid && floor && match) {
        floorArrow(rows, a, b, squareQuad(route[i], at), route[i] === info.held, grid, dot);
        art.append(svg('g', { class: 'guide-route' }));
        continue;
      }
      if (grid) {
        const reach = fine ? reachOf(a, b, squareQuad(route[i], at), unit) : 1 - unit * .31 / length, tip = between(a, b, reach), tick = unit * .12, ux = (b.x - a.x) / length * tick, uy = (b.y - a.y) / length * tick;
        const arrow: [Point, Point][] = [[a, tip], [tip, { x: tip.x - ux + uy, y: tip.y - uy - ux }], [tip, { x: tip.x - ux - uy, y: tip.y - uy + ux }]];
        const start: [Point, Point][] = [[a, a]], mark = svg('g', { class: 'guide-route' }), wide = Math.round(2 * Math.max(3.5, unit * .095) / grain);
        const up = (list: [Point, Point][]) => list.map(pair => pair.map(p => ({ x: p.x, y: p.y - grain })) as [Point, Point]);
        /** The strokes, how thick, their class on the page, and with the sword the colour of the signs. */
        const parts: readonly (readonly [[Point, Point][], number, string, string?])[] = fine
          ? [[[...arrow], 7, '', CORNER.dark], [start, 15, '', CORNER.dark], [arrow, 4, '', '#ffc354'], [start, 11, '', '#ffc354'], [up(arrow), 1, '', CORNER.light], [start.map(([p]) => [{ x: p.x - 3, y: p.y - 3 }, { x: p.x + 1, y: p.y - 3 }]), 2, '', CORNER.light]]
          : [[arrow, line + 2, 'guide-edge'], [start, wide + 2, 'guide-edge'], [arrow, line, ''], [start, wide, '']];
        if (floor) for (const [strokes, thick, kind, tone] of parts) lay(blockRows(strokes, thick, grid), kind || tone === CORNER.dark ? 'edge' : tone === CORNER.light ? 'light' : 'own');
        else mark.append(...parts.map(([strokes, thick, kind, tone]) => drawn(strokes, thick, grid, kind, tone)));
        art.append(mark);
        continue;
      }
      const group = svg('g', { class: 'guide-route', transform: `translate(${point(a)}) rotate(${Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI})` });
      const tip = length - unit * .31, tick = unit * .12;
      const d = `M${unit * .14} 0H${tip}m-${tick} -${tick}L${tip} 0l-${tick} ${tick}`;
      group.append(svg('path', { d, class: 'guide-edge' }), svg('path', { d }),
        svg('circle', { cx: 0, cy: 0, r: Math.max(3.5, unit * .095) }));
      art.append(group);
    }
    if (!info.squares.has(stop) && stop !== warning?.at) corners(stop, 'staged', true);
  }
  for (const [s, kind] of info.squares) {
    const { x, y } = at(s);
    if (kind === 'attack' && told.has(s)) art.append(svg('g', { class: 'guide-attack', 'data-cell': s }));
    else if (kind === 'attack') {
      // Keep the dashed line at the foot of the square, clear of the figures on either side of it.
      const corners = squareQuad(s, at).map(p => between({ x, y }, p, .87));
      const [a, b] = player ? corners.slice(2) : corners;
      const d = `M${point(between(a, b, .19))}L${point(between(b, a, .19))}`;
      const mark = svg('g', { class: 'guide-attack', 'data-cell': s });
      mark.append(svg('polygon', { points: corners.map(point).join(' ') }));
      if (grid) {
        const from = between(a, b, .19), to = between(b, a, .19), dashes = [0, 5, 10].map(n => [between(from, to, n / 13), between(from, to, (n + 3) / 13)] as const);
        mark.append(drawn(dashes, line + 2, grid, '', '#302950'), drawn(dashes, line, grid, '', '#e1d8ff'));
      } else mark.append(svg('path', { d, pathLength: 13 }), svg('path', { d, pathLength: 13 }));
      art.append(mark);
    } else if (kind === 'move' || kind === 'card') {
      // A card's square: the same strong dot as a move, in the card's teal.
      const dot = svg('g', { class: 'guide-' + kind, 'data-cell': s }), card = kind === 'card';
      if (told.has(s)) { /* its disc lies in the stone */ } else if (grid && fine) {
        const here = (dy = 0) => [[{ x, y: y + dy * grain }, { x, y: y + dy * grain }]] as const;
        dot.append(drawn(here(), 17, grid, '', CORNER.dark), drawn(here(-1), 13, grid, '', card ? '#5dede1' : CORNER.gold), drawn([[{ x: x - 3 * grain, y: y - 4 * grain }, { x: x + grain, y: y - 4 * grain }]], 2, grid, '', card ? '#ecffff' : CORNER.light));
      } else if (grid) {
        const here = [[{ x, y }, { x, y }]] as const, wide = Math.round(unit * .25 / grain), core = wide - 2 * Math.round(unit * .055 / grain);
        dot.append(drawn(here, wide + 2, grid, '', '#102d34'), drawn(here, wide, grid, '', card ? '#5dede1' : '#e8e6bd'), drawn(here, core, grid, '', card ? '#0b3a40' : '#166268'));
      } else dot.append(svg('circle', { cx: x, cy: y, r: unit * .158 }), svg('circle', { cx: x, cy: y, r: unit * .085 }));
      art.append(dot);
    } else {
      corners(s, kind, true);
      // One mark for one thing: a card target has its quiet corners only; the gem stays where a capture meets a card.
      if (kind === 'both' && !outcomes.some(o => o.kind === 'push' ? o.from === s : o.to === s)) {
        const corner = squareQuad(s, at)[player ? 3 : 1];
        const p = between({ x, y }, corner, .64);
        const size = Math.max(5, unit * .115);
        if (grid) {
          const n = Math.round(size / grain), rows = (r: number) => Array.from({ length: 2 * r + 1 }, (_, i) => {
            const half = (r - Math.abs(i - r)) * grain, row = p.y + (i - r) * grain;
            return [{ x: p.x - half, y: row }, { x: p.x + half, y: row }] as const;
          });
          art.append(drawn(rows(n + 1), 1, grid, 'guide-gem', '#ecffff'), drawn(rows(n - 1), 1, grid, 'guide-gem', '#008d89'));
        } else art.append(svg('path', { d: `M${p.x} ${p.y - size}l${size} ${size}-${size} ${size}-${size}-${size}Z`, class: 'guide-gem' }));
      }
    }
  }
  // The outcome is drawn last, over the squares. Only the Beast's order needs a sign: a number at the corner of its victim.
  const stroke = (points: Point[], heads: Point[][], kind: string, dots = false) => {
    const group = svg('g', { class: 'guide-outcome ' + kind });
    if (grid) {
      const pairs = (list: Point[]) => list.slice(1).map((p, i) => [list[i], p] as [Point, Point]);
      const run = pairs(points).filter((_, i) => !dots || i % 3 < 2), tips = heads.flatMap(pairs);
      group.append(drawn([...run, ...tips], line + 3, grid, 'guide-edge'), drawn([...run, ...tips], line + 1, grid));
    } else {
      const d = 'M' + points.map(point).join('L'), tips = heads.map(h => 'M' + h.map(point).join('L')).join('');
      group.append(svg('path', { d: d + tips, class: 'guide-edge' }), svg('path', { d, ...(dots && { class: 'guide-dots' }) }), svg('path', { d: tips }));
    }
    art.append(group);
    return group;
  };
  const head = (tip: Point, from: Point, size: number) => {
    const l = Math.hypot(tip.x - from.x, tip.y - from.y) || 1, x = (tip.x - from.x) / l * size, y = (tip.y - from.y) / l * size;
    return [{ x: tip.x - x - y * .8, y: tip.y - y + x * .8 }, tip, { x: tip.x - x + y * .8, y: tip.y - y - x * .8 }];
  };
  for (const o of outcomes) {
    const a = { ...at(o.from) }, b = { ...at(o.to) }, gold = o.staged ? 'guide-route' : '';
    if (o.kind === 'shot') {
      const rise = unit * .22, curve = shotCurve({ x: a.x, y: a.y - rise }, { x: b.x, y: b.y - rise * .5 }, unit, bendSide(o.from, o.to));
      const run = Array.from({ length: 25 }, (_, i) => ({ x: curve.x(.12 + i / 24 * .76), y: curve.y(.12 + i / 24 * .76) }));
      stroke(run, [head(run[24], run[22], unit * .17)], gold || 'guide-shot', !o.staged);
    } else if (o.kind === 'push') {
      if (told.has(o.from) && !o.staged) continue; // its stone slides that way
      // Only the way that it goes: corners on its next place would say "tap here".
      stroke([between(a, b, .36), between(a, b, .92)], [head(between(a, b, .92), a, unit * .19)], 'guide-push');
    } else if (o.kind === 'swap') {
      if (swordAsked() && figuresNow() && Math.floor(o.from / 8) === Math.floor(o.to / 8)) for (const p of [a, b]) p.y += unit * .27; // along a row it runs at the feet, below the dot of a square between the two
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1, from = between(a, b, Math.min(.28, unit * .36 / length)), to = between(a, b, 1 - Math.min(.18, unit * .3 / length));
      stroke([from, to], [head(from, to, unit * .13), head(to, from, unit * .13)], gold || 'guide-push');
    } else {
      // The next bites already wear capture corners. One step further, a small quiet dot hints at what may follow; no numbers.
      const corner = squareQuad(o.to, at)[player ? 1 : 3], c = between(b, corner, .7), r = Math.max(3.5, unit * .08);
      const mark = svg('g', { class: 'guide-outcome guide-bite', 'data-later': '' });
      mark.append(svg(grid ? 'rect' : 'circle', grid ? { x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r } : { cx: c.x, cy: c.y, r }));
      art.append(mark);
    }
  }
  // Before a loss: red corners on your piece alone. On the rival's piece they would say "capture this".
  if (warning) corners(warning.at, 'capture', true);
  if (pickNames) {
    // A tall piece can hide a pawn behind it. Names lets a player choose by square.
    for (const { first, last } of labels) for (let s = first; s <= last; s++) {
      art.append(svg('polygon', { class: 'name-square', 'data-name-square': s, points: squareQuad(s, at).map(point).join(' ') }));
    }
  }
  for (const { first, last, text, side, under } of labels) {
    const { x, y } = between(at(first), at(last), .5), quad = squareQuad(first, at);
    const span = Math.abs(quad[0].x - quad[1].x), size = Math.min(19, Math.max(11, span * .31));
    const width = Math.min(span * .97, size * (.52 * text.length + .55));
    const height = size * 1.28;
    // Below its square, or above the figure and its crown when a piece stands in front.
    const labelY = !below ? y + span * .23 : under ? Math.min(...quad.map(p => p.y)) - span * .6 : Math.max(...quad.map(p => p.y)) + height / 2;
    const group = svg('g', { class: 'guide-name', 'data-side': side, 'data-cell': first,
      transform: `translate(${x} ${labelY})` });
    const box = svg('rect', { rx: size * .25, x: -width / 2, y: -height / 2, width, height });
    const caption = svg('text', { y: size * .31, 'font-size': size, 'text-anchor': 'middle' });
    if (size * text.length * .49 > width - 3) {
      caption.setAttribute('textLength', String(Math.max(6, width - 3)));
      caption.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
    caption.textContent = text;
    group.append(box, caption); art.append(group);
  }
  // Finish projecting the next capture before any guide writes can force a second layout.
  layer.dataset.key = key; floors.set(layer, floor);
  layer.replaceChildren(art); if (bounds) floor?.(rows, bounds.canvas);
  if (!layer.parentNode) host.append(layer);
}
