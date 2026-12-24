/**
 * Two signs of a turn, the same as in the lesson clips: the Beast's count of captures on End turn, and the line from the
 * piece that lends its move with Mimic or Control. They show what the rules already decided, and never which move is good.
 */
import { S, typeOf, type Color, type Move } from '../../rules/engine';
import { cardLender } from '../../render/effects/card-action';
import { guideBounds, paperProjection, squareQuad, stillRect, type Point, type ScreenOf } from './board-cursor';
import { blocks, markBlock } from './pixel-marks';
import type { DraftTurn } from './turn';
import './turn-signs.css';

/** One stone for each capture that the Beast has in a turn. A capture fills one. They stand on the edge of End turn, so nothing moves. */
export function beastCount(finish: HTMLElement, draft: DraftTurn, source: number | null): void {
  const max = draft.game.rules.beastChainMax ?? 0, done = draft.beastCaptures;
  const on = max > 0 && max < 6 && (done > 0 || source != null && typeOf(draft.now.board[source]) === S && draft.options(source).some(m => m.captures.length));
  let row = finish.querySelector<HTMLElement>(':scope > .beast-count');
  if (!on) { row?.remove(); return; }
  if (!row) { row = document.createElement('span'); row.className = 'beast-count'; row.setAttribute('aria-hidden', 'true'); finish.append(row); } // the words of the tray say the count
  while (row.children.length < max) row.append(document.createElement('i'));
  [...row.children].forEach((stone, i) => stone.toggleAttribute('data-full', i < done));
}

/** Who lends the move, if that is certain: the piece behind the staged move, or the only piece that can lend to the chosen one. */
export function lenderOf(draft: DraftTurn, source: number | null, focus?: number): { from: number; to: number } | null {
  const { context } = draft.game, lends = (m: Move) => m.power === 'mimic' || m.power === 'control', last = draft.steps.at(-1);
  if (last && !draft.armed && lends(last.move)) { const from = cardLender(context, last.before, last.move); return from == null ? null : { from, to: last.move.from }; }
  if (source == null || !draft.armed) return null;
  const all = draft.options(source).filter(lends), near = all.filter(m => m.to === focus), from = new Set((near.length ? near : all).map(m => cardLender(context, draft.now, m)));
  const [only] = from; return from.size === 1 && only != null ? { from: only, to: source } : null;
}

const svg = (name: string, attributes: Record<string, string>) => { const n = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [k, v] of Object.entries(attributes)) n.setAttribute(k, v); return n; };
const between = (p: Point, q: Point, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** White blocks from the lender to the piece that borrows, and white corners round the lender. */
export function lenderLine(host: HTMLElement, player: Color, line: ReturnType<typeof lenderOf>): void {
  let layer = host.querySelector<SVGSVGElement>(':scope > .lender-line');
  if (!line) { layer?.remove(); return; }
  // The place of a square, as in showGuides: the projection of the drawn board, or a flat board.
  const board = host.querySelector('[data-engine=papercraft]'), canvas = board?.querySelector('canvas'), bounds = canvas && guideBounds.get(canvas), box = bounds?.grid ?? stillRect(host);
  const paper = board ? paperProjection(bounds?.canvas, true) : null, unit = box.width / 8, grain = board && bounds ? markBlock(unit) : 0;
  const at: ScreenOf = s => { const cell = player ? 63 - s : s, p = paper?.(s); return p ? { x: p.x - box.left, y: p.y - box.top } : { x: ((cell & 7) + .5) * unit, y: (7.5 - (cell >> 3)) * box.height / 8 }; };
  const a = at(line.from), b = at(line.to), long = Math.hypot(b.x - a.x, b.y - a.y), step = unit * .2, dots: [Point, Point][] = [];
  const key = [line.from, line.to, grain, a.x.toFixed(1), a.y.toFixed(1), b.x.toFixed(1), b.y.toFixed(1)].join(); if (layer?.dataset.key === key) return;
  for (let d = unit * .42; d <= long - unit * .36; d += step) { const p = between(a, b, d / long); dots.push([p, p]); }
  const quad = squareQuad(line.from, at).map(p => between(a, p, .8)), corners = quad.flatMap((p, i) => [[p, between(p, quad[(i + 3) % 4], .22)], [p, between(p, quad[(i + 1) % 4], .22)]] as [Point, Point][]);
  if (!layer) { layer = svg('svg', { class: 'lender-line', 'aria-hidden': 'true', focusable: 'false' }) as SVGSVGElement; host.append(layer); }
  layer.dataset.key = key; layer.replaceChildren();
  for (const [edge, tone] of [[1, 'edge'], [0, 'ink']] as const) {
    if (grain && bounds) {
      const grid = { grain, x: bounds.canvas.left - box.left, y: bounds.canvas.bottom - box.top }, wide = Math.max(3, Math.round(unit * .1 / grain)), thin = Math.max(1, Math.round(unit * .045 / grain));
      layer.append(svg('path', { d: blocks(dots, wide + 2 * edge, grid) + blocks(corners, thin + 2 * edge, grid), class: 'lender-' + tone }));
    } else {
      const d = (list: [Point, Point][]) => list.map(([p, q]) => `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('');
      layer.append(svg('path', { d: d(dots), class: 'lender-stroke lender-' + tone, 'stroke-width': String(unit * .1 + 3 * edge) }), svg('path', { d: d(corners), class: 'lender-stroke lender-' + tone, 'stroke-width': String(unit * .045 + 2.4 * edge) }));
    }
  }
}
