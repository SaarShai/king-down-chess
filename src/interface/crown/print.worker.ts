// Read the painted pixels and compress the PNG away from the animation clock.
self.onmessage = async ({ data: picture }: MessageEvent<ImageBitmap>) => {
  try {
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const paint = canvas.getContext('2d');
    if (!paint) throw new Error('No canvas');
    paint.drawImage(picture, 0, 0);
    self.postMessage(await canvas.convertToBlob({ type: 'image/png' }));
  } catch { self.postMessage(null); }
  finally { picture.close(); }
};
export {};
