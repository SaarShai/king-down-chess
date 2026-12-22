// Resizing a four-million-pixel WebP can block the browser thread even when createImageBitmap returns a
// promise. Transfer the final bitmap to the existing sprite cache. Each short-lived worker owns one job.
export async function decodeCollapse(blob: Blob, options: ImageBitmapOptions): Promise<ImageBitmap> {
  if (typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('./collapse.worker.ts', import.meta.url), { type: 'module' });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await new Promise<ImageBitmap>((resolve, reject) => {
          timer = setTimeout(reject, 2500);
          worker.onmessage = ({ data }) => data ? resolve(data) : reject();
          worker.onerror = e => { e.preventDefault(); reject(); };
          worker.onmessageerror = reject;
          worker.postMessage({ blob, options });
        });
      } finally { clearTimeout(timer); worker.terminate(); }
    } catch { /* Workers can be unavailable in a web view. Keep the board's usual decode path. */ }
  }
  return createImageBitmap(blob, options);
}
