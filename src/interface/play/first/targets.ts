import { placePaperGrid } from '../board-cursor';
import { showGuides } from '../turn-guides';
import { reducedMotion } from '../fx';
import { followCrop } from './crop';

/** The match suppresses all tap cues during a hit. Keep just the attacked square, then
 * the next legal capture. Ask the same guide painter for the real camera's brackets. */
export function captureMarks(screen: HTMLElement, squares: readonly number[], path: SVGElement) {
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const layer = document.createElement('div');
  layer.className = 'first-targets';
  layer.setAttribute('aria-hidden', 'true');
  board.append(layer);
  let current: number | undefined;
  let detach: (() => void) | undefined;
  function select(square?: number) {
    current = square;
    for (const bracket of layer.querySelectorAll<SVGGElement>('.guide-capture')) {
      const active = Number(bracket.dataset.cell) === square;
      if (active && screen.dataset.seal === 'chain' && bracket.hasAttribute('hidden') && !reducedMotion()) bracket.animate(
        [{ transform: 'scale(1.16)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
      bracket.toggleAttribute('hidden', !active);
    }
  }
  function align() {
    if (!board.isConnected || !squares.length) return;
    const grid = board.querySelector<HTMLElement>('.play-grid')!;
    const paper = board.querySelector<HTMLCanvasElement>('[data-engine=papercraft] canvas');
    if (paper && !grid.hasAttribute('data-projected')) placePaperGrid(grid);
    if (paper && !detach) detach = followCrop(paper, layer, path);
    // Paper needs an ancestor of its own canvas. The other boards use the layer's bounds.
    const host = paper ? screen : layer;
    showGuides(host, 0, { squares: new Map(squares.map(n => [n, 'capture'])), routes: [] });
    const painted = host.querySelector(':scope > .turn-guides');
    if (painted && paper) layer.replaceChildren(painted);
    select(current);
  }
  const resize = new ResizeObserver(align);
  resize.observe(board);
  // The first projection can arrive after the flat board is already fitted.
  resize.observe(board.querySelector('.play-square')!);
  return { select, dispose() { detach?.(); resize.disconnect(); layer.remove(); } };
}
