// One atlas per request. Transfer ownership, including the cache's responsibility to close the bitmap.
self.onmessage = async ({ data }: MessageEvent<{ blob: Blob; options: ImageBitmapOptions }>) => {
  try {
    const bitmap = await createImageBitmap(data.blob, data.options);
    self.postMessage(bitmap, { transfer: [bitmap] });
  } catch { self.postMessage(null); }
};
export {};
