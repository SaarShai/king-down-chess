/** What lies around a page in another window than that of its picture (fitOf in hall/asked.ts): the same picture, dark and soft. It is made once and very small, and the browser draws it large. A filter of the style sheet would look alike, but it costs time and power for every frame while something on the page moves. */
const made = new Map<string, string>(), WIDE = 90, DARK = .42, MOST = 56, REACH = 2;
export function around(image: HTMLImageElement): string {
  const had = made.get(image.src); if (had) return had;
  const w = WIDE, h = Math.round(WIDE * image.naturalHeight / image.naturalWidth), canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true }); if (!pen || !h) return 'none';
  canvas.width = w; canvas.height = h; pen.imageSmoothingQuality = 'high'; pen.drawImage(image, 0, 0, w, h);
  const sheet = pen.getImageData(0, 0, w, h), { data } = sheet, row = new Float32Array(Math.max(w, h));
  // Three passes of a plain mean, each way, are as soft as a round blur. The edge repeats its last dot.
  const mean = (from: number, step: number, long: number) => {
    for (let i = 0; i < long; i++) row[i] = data[from + i * step];
    for (let i = 0; i < long; i++) { let sum = 0; for (let n = -REACH; n <= REACH; n++) sum += row[Math.min(long - 1, Math.max(0, i + n))]; data[from + i * step] = sum / (2 * REACH + 1); }
  };
  for (let part = 0; part < 3; part++) {
    for (let pass = 0; pass < 3; pass++) { for (let y = 0; y < h; y++) mean((y * w) * 4 + part, 4, w); for (let x = 0; x < w; x++) mean(x * 4 + part, w * 4, h); }
  }
  // Dark, and never bright: a sheet of parchment would be a grey wall beside its own page.
  for (let i = 0; i < data.length; i += 4) { const light = .3 * data[i] + .59 * data[i + 1] + .11 * data[i + 2] + 1, k = MOST * (1 - Math.exp(-light * DARK / MOST)) / light; for (let part = 0; part < 3; part++) data[i + part] *= k; }
  pen.putImageData(sheet, 0, 0); const url = `url('${canvas.toDataURL()}')`; made.set(image.src, url); return url;
}
