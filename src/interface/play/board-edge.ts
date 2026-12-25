const SVG = 'http://www.w3.org/2000/svg';

/**
 * The outer corners of the squares in the space of the board: down the left side, along the bottom, up the right side. The
 * flat grid follows the tilted board (board-cursor.ts), so this fits both.
 */
export function edgePoints(board: DOMRectReadOnly, corners: readonly DOMRectReadOnly[]): string {
  const middle = (side: 'x' | 'y') => corners.reduce((sum, r) => sum + r[side] + (side === 'x' ? r.width : r.height) / 2, 0) / corners.length;
  const x = middle('x'), y = middle('y');
  return [[false, false], [false, true], [true, true], [true, false]].map(([right, low]) => {
    const r = corners.find(r => r.x + r.width / 2 > x === right && r.y + r.height / 2 > y === low)!;
    return `${((right ? r.right : r.left) - board.left).toFixed(1)},${((low ? r.bottom : r.top) - board.top).toFixed(1)}`;
  }).join(' ');
}

/** The last seconds of a quick turn: a line on three sides of the squares, where the player looks. The far side stays free: heads stand there. */
export function lastSeconds(board: HTMLElement, cells: readonly HTMLElement[], on: boolean): void {
  let layer = board.querySelector<SVGSVGElement>(':scope > svg.play-last-seconds');
  if (!on) { layer?.remove(); return; }
  if (!layer) {
    layer = document.createElementNS(SVG, 'svg');
    layer.setAttribute('class', 'play-last-seconds'); layer.setAttribute('aria-hidden', 'true');
    layer.append(document.createElementNS(SVG, 'polyline'), document.createElementNS(SVG, 'polyline')); board.append(layer);
  }
  const points = edgePoints(board.getBoundingClientRect(), [56, 63, 7, 0].map(square => cells[square].getBoundingClientRect()));
  if (layer.firstElementChild!.getAttribute('points') !== points) for (const line of layer.children) line.setAttribute('points', points);
}
