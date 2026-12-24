/** The order in which a 4 x 4 group of pixels fills: the same dither as the pixel board uses for a figure that goes. */
const ORDER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Take every half-transparent pixel to full or to none. A soft edge becomes hard and a fade becomes a dither. */
export function hard(data: Uint8ClampedArray, width: number): void {
  for (let i = 3, n = 0; i < data.length; i += 4, n++) {
    const a = data[i];
    if (a === 0 || a === 255) continue;
    const x = n % width, y = (n - x) / width;
    data[i] = a > (ORDER[(y & 3) * 4 + (x & 3)] + .5) * 16 ? 255 : 0;
  }
}
export function harden(context: CanvasRenderingContext2D, width: number, height: number): void {
  try { const picture = context.getImageData(0, 0, width, height); hard(picture.data, width); context.putImageData(picture, 0, 0); } catch { /* A page without canvas reading keeps the soft edge. */ }
}
