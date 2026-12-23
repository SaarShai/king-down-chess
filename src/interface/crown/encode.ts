export const pngOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));

/** Keep the original canvas for the thumbnail and as an offline fallback.
 * The worker receives only the finished pixels. It never reads game data. */
export async function printPng(canvas: HTMLCanvasElement) {
  if (typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function') {
    let worker: Worker | undefined, bitmap: ImageBitmap | undefined, timer = 0;
    try {
      const printer = worker = new Worker(new URL('./print.worker.ts', import.meta.url), { type: 'module' });
      const reply = new Promise<Blob | null>(resolve => {
        printer.onmessage = ({ data }) => resolve(data instanceof Blob && data.type === 'image/png' && data.size ? data : null);
        printer.onerror = event => { event.preventDefault(); resolve(null); };
        printer.onmessageerror = () => resolve(null);
        timer = window.setTimeout(() => resolve(null), 3800);
      });
      bitmap = await createImageBitmap(canvas);
      printer.postMessage(bitmap, [bitmap]);
      const png = await reply;
      if (png) return png;
    } catch { /* The page can export its copy without a worker. */ }
    finally { clearTimeout(timer); worker?.terminate(); bitmap?.close(); }
  }
  return pngOf(canvas);
}
