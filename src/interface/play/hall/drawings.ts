/** Each different sequence of colours in the film has a number. The map gives that
 * number for each dot, and the ink sheet holds its colours in time order. Both are
 * lossless. Seeking skips straight to a drawing without decoding earlier frames. */
async function dots(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const pen = canvas.getContext('2d')!;
  pen.drawImage(image, 0, 0);
  return new Uint32Array(pen.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
}

export async function drawings(canvas: HTMLCanvasElement, path: string, count: number, overlay = false) {
  const [map, ink] = await Promise.all(['map', 'ink'].map(part => dots(`${path}-${part}.webp`)));
  const pen = canvas.getContext('2d')!, sheet = pen.createImageData(canvas.width, canvas.height);
  const out = new Uint32Array(sheet.data.buffer);
  if (map.length !== out.length) throw new Error('Wrong drawing size');
  for (let i = 0; i < map.length; i++) map[i] = (map[i] & 65535) * count;
  // Black in the two loops means leave the painting alone.
  if (overlay) for (let i = 0; i < ink.length; i++) if (!(ink[i] & 0xffffff)) ink[i] = 0;
  return (frame: number, keys = 1) => {
    for (let i = 0; i < out.length; i++) out[i] = ink[map[i] + frame];
    if (keys < 1) {
      // Let the player's own Play or Continue, second stone and sign show through.
      const alpha = Math.round(keys * 255);
      for (let y = 0; y < 80; y++) for (let x = 0; x < 151; x++) sheet.data[(y * canvas.width + x) * 4 + 3] = alpha;
      for (let i = 610 * canvas.width * 4 + 3; i < sheet.data.length; i += 4) sheet.data[i] = alpha;
    }
    pen.putImageData(sheet, 0, 0);
  };
}
