/** A small figure beside words shows every second pixel of his drawing (interface/pixel/dress.ts, `half`), 32 rows. Where the common pixel is finer, he keeps his size and gets more rows. */
const minis = new Map<string, string>();
/** `cell`: how many pixels of the file make one drawn pixel, 8 for a figure and 1 for the picture of a card. */
export function mini(image: HTMLImageElement, w: number, h: number, cell = 8): string {
  const key = `${image.currentSrc || image.src} ${w} ${h}`, known = minis.get(key); if (known) return known;
  const cols = Math.round(image.naturalWidth / cell), rows = Math.round(image.naturalHeight / cell), from = document.createElement('canvas'), to = document.createElement('canvas'); from.width = cols; from.height = rows; to.width = w; to.height = h;
  const g = from.getContext('2d')!, out = to.getContext('2d')!; g.imageSmoothingEnabled = false; g.drawImage(image, 0, 0, cols, rows);
  const { data } = g.getImageData(0, 0, cols, rows), cells = new Uint32Array(data.buffer), small = out.createImageData(w, h), ink = new Uint32Array(small.data.buffer);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [l, r, t, b] = [x * cols / w, (x + 1) * cols / w, y * rows / h, (y + 1) * rows / h], share = new Map<number, number>(); let full = 0;
    for (let j = Math.floor(t); j < Math.min(rows, Math.ceil(b)); j++) for (let i = Math.floor(l); i < Math.min(cols, Math.ceil(r)); i++) {
      const c = cells[j * cols + i], a = (Math.min(r, i + 1) - Math.max(l, i)) * (Math.min(b, j + 1) - Math.max(t, j)); if (c >>> 24 > 127) { full += a; share.set(c, (share.get(c) ?? 0) + a); }
    }
    if (full * w * h > .5 * cols * rows) ink[y * w + x] = [...share].reduce((best, one) => one[1] > best[1] ? one : best)[0];
  }
  out.putImageData(small, 0, 0); const url = `url(${to.toDataURL()})`; minis.set(key, url); return url;
}
