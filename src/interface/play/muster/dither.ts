/** The order in which the cells of a four by four square fill as a tone gets stronger. */
const ORDER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Soft light on a small canvas, in the four strengths of a drawn picture: a tone between two strengths mixes their cells. */
export function dither(g: CanvasRenderingContext2D, strengths = 4, left = 0, top = 0, right = g.canvas.width, bottom = g.canvas.height): void {
  // Start at a complete pattern tile so a moving patch uses the same thresholds as the full canvas.
  const x0 = Math.max(0, Math.floor(left / 4) * 4), y0 = Math.max(0, Math.floor(top / 4) * 4);
  const width = Math.min(g.canvas.width, Math.ceil(right)) - x0, height = Math.min(g.canvas.height, Math.ceil(bottom)) - y0;
  if (width <= 0 || height <= 0) return;
  const image = g.getImageData(x0, y0, width, height), { data } = image;
  for (let y = 0, i = 3; y < height; y++) for (let x = 0; x < width; x++, i += 4) if (data[i]) {
    const tone = data[i] / 255 * strengths, low = Math.floor(tone);
    data[i] = (low + Number(tone - low > (ORDER[y % 4 * 4 + x % 4] + .5) / 16)) / strengths * 255;
  }
  g.putImageData(image, x0, y0);
}
