/** A JPEG: the painting is under 1 MB and looks the same, where its PNG was 1.2 to 2.4 MB. The canvas is opaque. */
const JPEG_QUALITY = .92;
export const jpegOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));

/** Safari's engine, which every iPhone uses too. On Linux its tab crashed in a browser worker thread just after a match
 * ended (three times), once caught while this worker printed. The fault itself is not proven, so there the page prints:
 * about 10 ms. */
const riskyWorker = () => typeof navigator !== 'undefined' && navigator.vendor?.startsWith('Apple');

/** Keep the original canvas for the thumbnail and as an offline fallback.
 * The worker receives only the finished pixels. It never reads game data. */
export async function printJpeg(canvas: HTMLCanvasElement) {
  if (!riskyWorker() && typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function') {
    let worker: Worker | undefined, bitmap: ImageBitmap | undefined, timer = 0;
    try {
      const printer = worker = new Worker(new URL('./print.worker.ts', import.meta.url), { type: 'module' });
      const reply = new Promise<Blob | null>(resolve => {
        printer.onmessage = ({ data }) => resolve(data instanceof Blob && data.type === 'image/jpeg' && data.size ? data : null);
        printer.onerror = event => { event.preventDefault(); resolve(null); };
        printer.onmessageerror = () => resolve(null);
        timer = window.setTimeout(() => resolve(null), 3800);
      });
      bitmap = await createImageBitmap(canvas);
      printer.postMessage(bitmap, [bitmap]);
      const jpeg = await reply;
      if (jpeg) return jpeg;
    } catch { /* The page can export its copy without a worker. */ }
    finally { clearTimeout(timer); worker?.terminate(); bitmap?.close(); }
  }
  return jpegOf(canvas);
}
