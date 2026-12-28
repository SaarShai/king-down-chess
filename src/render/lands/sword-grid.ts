/** Layout and paint are separate. The hit boxes use the size of the drawing
 * (dot). PixelCourt publishes the actual size of a sample through PixelValley
 * (pixel). The last row of the board, counted from below, anchors the grid. */
export interface SwordGrid {
  dot: number; pixel: number;
  left: number; top: number;
  x: number; y: number;
}

export function layerBox({ dot, pixel, left, top, x, y }: SwordGrid, u: number, v: number, w: number, h: number) {
  const scale = dot / pixel;
  return {
    left: x + Math.round((left + u * dot - x) / pixel) * pixel,
    top: y + Math.round((top + v * dot - y) / pixel) * pixel,
    cols: Math.max(1, Math.round(w * scale)), rows: Math.max(1, Math.round(h * scale)), scale,
  };
}

const drawings = new WeakMap<HTMLCanvasElement, SwordGrid>();
export const gridOf = (canvas: HTMLCanvasElement) => drawings.get(canvas);

/** Size the backing store in board samples. All coordinates supplied to the
 * painter remain in the original drawing, including those of moving parts. */
export function placeLayer(canvas: HTMLCanvasElement, grid: SwordGrid, u: number, v: number, w: number, h: number): boolean {
  const { left, top, cols, rows, scale } = layerBox(grid, u, v, w, h);
  const changed = canvas.width !== cols || canvas.height !== rows;
  if (canvas.width !== cols) canvas.width = cols;
  if (canvas.height !== rows) canvas.height = rows;
  Object.assign(canvas.style, {
    left: `${left}px`, top: `${top}px`, width: `${cols * grid.pixel}px`, height: `${rows * grid.pixel}px`,
  });
  const pen = canvas.getContext('2d')!;
  pen.imageSmoothingEnabled = false;
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  drawings.set(canvas, grid);
  return changed;
}

export function clearLayer(pen: CanvasRenderingContext2D): void {
  pen.save();
  pen.resetTransform();
  pen.clearRect(0, 0, pen.canvas.width, pen.canvas.height);
  pen.restore();
}

/** Translations of the paper are in drawing coordinates, even when its
 * backing store has more or fewer columns. Keep the original touch boxes. */
export function paperPlace(pen: CanvasRenderingContext2D) {
  const { canvas } = pen, grid = gridOf(canvas), { a, d, e, f } = pen.getTransform();
  return {
    dot: grid?.dot ?? (parseFloat(canvas.style.width) / canvas.width || 1),
    left: grid?.left ?? (parseFloat(canvas.style.left) || 0),
    top: grid?.top ?? (parseFloat(canvas.style.top) || 0),
    e: e / a, f: f / d,
  };
}

/** The court can finish resizing after the table. Listen only for its
 * published pitch and canvas size, never for animation frames. */
export function watchCourt(game: HTMLElement, draw: (pixel: number, x: number, y: number) => void): () => void {
  const root = game.ownerDocument.documentElement;
  const board = game.querySelector<HTMLCanvasElement>('.kd-paper-board');
  const pitch = () => parseFloat(root.style.getPropertyValue('--art-pixel')) || 1;
  let last = 0, left = NaN, bottom = NaN;
  const update = () => {
    const pixel = pitch(), box = board?.getBoundingClientRect(), page = game.getBoundingClientRect();
    const x = box ? Math.round((box.left - page.left) * devicePixelRatio) / devicePixelRatio : 0;
    const y = box ? Math.round((box.bottom - page.top) * devicePixelRatio) / devicePixelRatio : 0;
    if (last === pixel && left === x && bottom === y) return;
    last = pixel; left = x; bottom = y;
    draw(pixel, x, y);
  };
  const observer = new MutationObserver(() => { if (pitch() !== last) update(); });
  observer.observe(root, { attributes: true, attributeFilter: ['style'] });
  const resize = new ResizeObserver(update);
  if (board) resize.observe(board);
  update();
  return () => { observer.disconnect(); resize.disconnect(); };
}

/** Canvas antialiases a rectangle on a fractional boundary, even with
 * image smoothing off. Snap both ends, retaining single-dot rules. */
export function inkBox(pen: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  if (!gridOf(pen.canvas)) { pen.fillRect(x, y, w, h); return; }
  const { a, d, e, f } = pen.getTransform();
  const left = Math.round(x * a + e), top = Math.round(y * d + f);
  const right = Math.round((x + w) * a + e), bottom = Math.round((y + h) * d + f);
  pen.fillRect((left - e) / a, (top - f) / d, (right - left || Math.sign(w)) / a, (bottom - top || Math.sign(h)) / d);
}
