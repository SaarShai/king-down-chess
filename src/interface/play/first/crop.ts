import { guideBounds } from '../board-cursor';
import { duelCrop } from '../../../render/papercraft/vfx/Duel';

/** The canvas extends past the grid. Scale around its centre, then apply the
 * camera's pan, with down positive in the overlay. Never read layout mid-shot. */
export function followCrop(canvas: HTMLCanvasElement, ...art: (HTMLElement | SVGElement)[]) {
  for (const el of art) el.style.transformOrigin = '0 0';
  function apply(scale: number, x: number, y: number) {
    const box = guideBounds.get(canvas);
    let transform = '';
    if (box && scale !== 1) {
      const { canvas: view, grid } = box;
      const dx = (1 - scale) * (view.left - grid.left + view.width / 2) + x * view.width / 2;
      const dy = (1 - scale) * (view.top - grid.top + view.height / 2) - y * view.height / 2;
      transform = 'matrix(' + scale + ',0,0,' + scale + ',' + dx + ',' + dy + ')';
    }
    for (const el of art) el.style.transform = transform;
  }
  duelCrop.set(canvas, apply);
  return () => {
    if (duelCrop.get(canvas) === apply) duelCrop.delete(canvas);
    apply(1, 0, 0);
  };
}
