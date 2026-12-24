const SVG = 'http://www.w3.org/2000/svg';

/** The outer corners of the squares, in the space of the board. The flat grid follows the tilted board (board-cursor.ts), so this fits both. */
export function edgePoints(board: DOMRectReadOnly, corners: readonly DOMRectReadOnly[]): string {
  const middle = (side: 'x' | 'y') => corners.reduce((sum, r) => sum + r[side] + (side === 'x' ? r.width : r.height) / 2, 0) / corners.length;
  const x = middle('x'), y = middle('y');
  return corners.map(r => `${((r.x + r.width / 2 > x ? r.right : r.left) - board.left).toFixed(1)},${((r.y + r.height / 2 > y ? r.bottom : r.top) - board.top).toFixed(1)}`).join(' ');
}

/** The last seconds of a quick turn: a line around the squares, where the player looks. It takes no room and no press. */
export function lastSeconds(board: HTMLElement, cells: readonly HTMLElement[], on: boolean): void {
  let layer = board.querySelector<SVGSVGElement>(':scope > svg.play-last-seconds');
  if (!on) { layer?.remove(); return; }
  if (!layer) {
    layer = document.createElementNS(SVG, 'svg');
    layer.setAttribute('class', 'play-last-seconds'); layer.setAttribute('aria-hidden', 'true');
    layer.append(document.createElementNS(SVG, 'polygon'), document.createElementNS(SVG, 'polygon')); board.append(layer);
  }
  const points = edgePoints(board.getBoundingClientRect(), [56, 63, 7, 0].map(square => cells[square].getBoundingClientRect()));
  if (layer.firstElementChild!.getAttribute('points') !== points) for (const line of layer.children) line.setAttribute('points', points);
}
