/** The order in which the cells of a four by four square fill as a tone gets stronger. */
const ORDER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Soft light on a small canvas, in the four strengths of a drawn picture: a tone between two strengths mixes their cells. */
export function dither(g: CanvasRenderingContext2D, strengths = 4): void {
  const { width, height } = g.canvas;
  if (!width || !height) return;
  const image = g.getImageData(0, 0, width, height), { data } = image;
  for (let y = 0, i = 3; y < height; y++) for (let x = 0; x < width; x++, i += 4) if (data[i]) {
    const tone = data[i] / 255 * strengths, low = Math.floor(tone);
    data[i] = (low + Number(tone - low > (ORDER[y % 4 * 4 + x % 4] + .5) / 16)) / strengths * 255;
  }
  g.putImageData(image, 0, 0);
}
