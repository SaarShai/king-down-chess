import { A, S, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { guideBounds, paperProjection, squareQuad, stillRect, type Point, type ScreenOf } from './board-cursor';
import type { Label } from './piece-names';
import type { MarkAction } from './marks';
import { blocks, markBlock, type Grid } from './pixel-marks';
import { targetOf } from './turn';
import { bendSide, shotCurve } from './first/flight';
import { warnings } from './warn';

/** `pick`: a piece the armed card or power can use. `card`: an empty square it can go to; `special`: a piece it acts on. */
type Cue = 'inspect' | 'attack' | 'actor' | 'move' | 'capture' | 'special' | 'pick' | 'card' | 'both';
/** What a move does to the pieces: an arrow flies, a piece is pushed, two pieces trade places, or a Beast bites in order. */
export interface Outcome { kind: 'shot' | 'push' | 'swap' | 'bite'; from: number; to: number; n?: number; staged?: true }
export interface Guides {
  squares: Map<number, Cue>;
  routes: number[][];
  outcomes?: Outcome[];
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
  const squares = new Map<number, Cue>();
  if (source != null) squares.set(bites.at(-1) ?? source, 'actor');
  for (const move of options) {
    if (move.pass) continue;
    const beast = typeOf(pos.board[move.from]) === S && move.captures.length;
    const square = actors ? move.from : beast ? move.captures[bites.length] : targetOf(move);
    if (square == null || square < 0 || square > 63) continue;
    const kind = actors ? 'pick' : move.captures.length ? 'capture'
      : move.shove || move.power || move.swap || move.drop != null || move.castle ? pos.board[square] ? 'special' : 'card' : 'move';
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
  return { squares, routes, ...outcomes.length && { outcomes } };
}

const ns = 'http://www.w3.org/2000/svg';
const svg = <T extends keyof SVGElementTagNameMap>(name: T, attributes: Record<string, string | number>) => {
  const node = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};
const point = (p: Point) => p.x.toFixed(1) + ',' + p.y.toFixed(1);
const between = (p: Point, q: Point, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** One mark on the pixel board, `wide` blocks thick. `ink` replaces the colour of its kind. */
const drawn = (strokes: readonly (readonly [Point, Point])[], wide: number, grid: Grid, kind = '', ink = '') =>
  svg('path', { d: blocks(strokes, wide, grid), class: ('guide-px ' + kind).trim(), ...ink && { style: '--mark:' + ink } });

/** The corners of one square. `points` are its four corners in order; `only` keeps one of them. */
function cornerMark(points: Point[], kind: string, wash: boolean, only?: number, grid?: Grid) {
  const group = svg('g', { class: 'guide-' + kind });
  if (wash) group.append(svg('polygon', { points: points.map(point).join(' ') }));
  if (grid) {
    const strokes = points.flatMap((p, i) => only !== undefined && i !== only ? [] :
      [[p, between(p, points[(i + 3) % 4], .22)], [p, between(p, points[(i + 1) % 4], .22)]] as [Point, Point][]);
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

/** Only the optional Names view accepts input, at the true square centres of either board. */
export function showGuides(host: HTMLElement, player: Color, info: Guides | null, labels: readonly Label[] = [], pickNames = false) {
  let layer = host.querySelector<SVGSVGElement>(':scope > .turn-guides');
  // An exercise draws its own arrow and its own order.
  const outcomes = host.closest?.('[data-seal]') ? [] : info?.outcomes ?? [];
  if (!info || !(info.squares.size || info.routes.length || labels.length)) { layer?.remove(); return; }
  const board = host.querySelector('[data-engine=papercraft]');
  const canvas = board?.querySelector?.('canvas'), bounds = canvas && guideBounds.get(canvas);
  const box = bounds?.grid ?? stillRect(host);
  const paper = board ? paperProjection(bounds?.canvas, true) : null;
  // The marks share the blocks of the pixel board (PixelCourt.ts), which count from the canvas's lower left corner.
  const unit = box.width / 8, grain = board ? markBlock(unit) : 0, line = Math.max(1, Math.round(unit * .045 / grain));
  const grid = grain && bounds ? { grain, line, x: bounds.canvas.left - box.left, y: bounds.canvas.bottom - box.top } : undefined;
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
  const key = [warning?.at, warning?.from, pickNames, !!below, grain, point(at(0)), point(at(63)), ...info.squares.entries(), ...info.routes, ...outcomes.map(o => Object.values(o).join()), ...labels.map(n => `${n.first}:${n.last}:${n.side}:${n.text}:${!!n.under}`)].join('|');
  if (layer?.dataset.key === key) return;
  if (!layer) {
    layer = svg('svg', { class: 'turn-guides', 'aria-hidden': 'true', focusable: 'false' });
  }
  const art = document.createDocumentFragment();
  function corners(square: number, kind: string, wash = false) {
    const c = at(square);
    const points = squareQuad(square, at).map(p => between(c, p, .89));
    const group = cornerMark(points, kind, wash, undefined, grid);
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
      if (grid) {
        const reach = 1 - unit * .31 / length, tip = between(a, b, reach), tick = unit * .12, ux = (b.x - a.x) / length * tick, uy = (b.y - a.y) / length * tick;
        const arrow: [Point, Point][] = [[a, tip], [tip, { x: tip.x - ux + uy, y: tip.y - uy - ux }], [tip, { x: tip.x - ux - uy, y: tip.y - uy + ux }]];
        const start: [Point, Point][] = [[a, a]], mark = svg('g', { class: 'guide-route' }), wide = Math.round(2 * Math.max(3.5, unit * .095) / grain);
        mark.append(drawn(arrow, line + 2, grid, 'guide-edge'), drawn(start, wide + 2, grid, 'guide-edge'), drawn(arrow, line, grid), drawn(start, wide, grid));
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
    if (!info.squares.has(stop)) corners(stop, 'staged', true);
  }
  for (const [s, kind] of info.squares) {
    const { x, y } = at(s);
    if (kind === 'attack') {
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
      if (grid) {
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
    const a = at(o.from), b = at(o.to), gold = o.staged ? 'guide-route' : '';
    if (o.kind === 'shot') {
      const rise = unit * .22, curve = shotCurve({ x: a.x, y: a.y - rise }, { x: b.x, y: b.y - rise * .5 }, unit, bendSide(o.from, o.to));
      const run = Array.from({ length: 25 }, (_, i) => ({ x: curve.x(.12 + i / 24 * .76), y: curve.y(.12 + i / 24 * .76) }));
      stroke(run, [head(run[24], run[22], unit * .17)], gold || 'guide-shot', !o.staged);
    } else if (o.kind === 'push') {
      // The piece's next place, and the way that it goes.
      const quad = squareQuad(o.to, at).map(p => between(b, p, .7)), mark = svg('g', { class: 'guide-outcome guide-push' });
      if (grid) mark.append(drawn(quad.map((p, i) => [p, between(p, quad[(i + 1) % 4], .3)] as [Point, Point]).concat(quad.map((p, i) => [between(p, quad[(i + 3) % 4], .3), p] as [Point, Point])), line, grid));
      else mark.append(svg('polygon', { points: quad.map(point).join(' '), class: 'guide-ghost' }));
      art.append(mark);
      stroke([between(a, b, .36), between(a, b, .92)], [head(between(a, b, .92), a, unit * .19)], 'guide-push');
    } else if (o.kind === 'swap') {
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
  // A red corner on the piece that you can lose, and a small red arrowhead at each piece that can capture it.
  const red = (points: Point[]) => {
    if (!grid) { art.append(svg('polygon', { points: points.map(point).join(' '), class: 'guide-danger' })); return; }
    // Filled with the blocks of the pixel board, row by row.
    const rows: [Point, Point][] = [], ys = points.map(p => p.y);
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += grid.grain) {
      const xs = points.flatMap((p, i) => { const q = points[(i + 1) % points.length], t = (y - p.y) / (q.y - p.y); return t >= 0 && t <= 1 ? [p.x + (q.x - p.x) * t] : []; });
      if (xs.length) rows.push([{ x: Math.min(...xs), y }, { x: Math.max(...xs), y }]);
    }
    art.append(drawn(rows, 3, grid, 'guide-danger', '#2b0805'), drawn(rows, 1, grid, 'guide-danger', '#ff4a34'));
  };
  if (warning?.from.length) {
    const quad = squareQuad(warning.at, at), foot = quad.indexOf([...quad].sort((p, q) => q.y - p.y || p.x - q.x)[0]);
    const corner = between(at(warning.at), quad[foot], .86);
    red([corner, between(corner, quad[(foot + 1) % 4], .3), between(corner, quad[(foot + 3) % 4], .3)]);
    for (const from of warning.from) {
      const a = at(from), b = at(warning.at), squares = Math.max(Math.abs((from & 7) - (warning.at & 7)), Math.abs((from >> 3) - (warning.at >> 3))) || 1;
      const x = (b.x - a.x) / squares, y = (b.y - a.y) / squares, l = Math.hypot(x, y) || 1, side = { x: y / l * unit * .13, y: -x / l * unit * .13 };
      red([{ x: a.x + x * .48, y: a.y + y * .48 }, { x: a.x + x * .27 + side.x, y: a.y + y * .27 + side.y }, { x: a.x + x * .27 - side.x, y: a.y + y * .27 - side.y }]);
    }
  }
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
  layer.dataset.key = key;
  layer.replaceChildren(art);
  if (!layer.parentNode) host.append(layer);
}
