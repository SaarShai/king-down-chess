import { cubeAt, paletteCube } from './PixelPalette';

/** Each painting behind the board, and the part that shows it at its own size. */
const PAINTINGS = [
  ['valley', '.play-game', '::before', 1], ['crossing', '.play-game', '::before', 1],
  ['landing', '.kd-cliff', '', 1.14], ['river', '.kd-river.west, .kd-river.east', '', 1], ['standard', '.kd-standard', '--cloth', 1],
] as const;
type Name = typeof PAINTINGS[number][0];

const paintings = new Map<Name, Promise<HTMLImageElement>>();
const painting = (name: Name) => paintings.get(name) ?? paintings.set(name, new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = reject;
  image.src = `/ui/papercraft/${name}.webp`;
})).get(name)!;

/** One painting in whole art pixels and palette colours. */
function draw(image: HTMLImageElement, width: number, height: number): HTMLCanvasElement | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, width, height);
  const picture = g.getImageData(0, 0, width, height), { data } = picture, inks = new Uint32Array(paletteCube().buffer), out = new Uint32Array(data.buffer);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = data[i + 3] < 128 ? 0 : inks[cubeAt(data[i], data[i + 1], data[i + 2]) >> 2];
  g.putImageData(picture, 0, 0);
  return canvas;
}

const drawn = new Map<Name, { width: number; url: string }>();
let turn = 0;

/** Bring the paintings behind the board to the figures' pixels. Landscape.css then shows these in their
 * place. `grain` is the size of one art pixel in CSS pixels. The latest board on the page decides. */
export async function drawValley(host: HTMLElement, grain: number): Promise<void> {
  const own = ++turn, root = document.documentElement, game = host.closest('.play-game');
  root.style.setProperty('--art-pixel', grain + 'px');
  if (!game) return;
  for (const [name, part, box, tall] of PAINTINGS) {
    const at = part === '.play-game' ? game : [...game.querySelectorAll(part)].sort((a, b) => b.clientWidth - a.clientWidth)[0];
    if (!at) continue;
    const pseudo = box === '::before', style = getComputedStyle(at, pseudo ? box : null);
    if (part === '.play-game' && !style.backgroundImage.includes(name) && !(name === 'valley' ? innerWidth > 500 : innerWidth <= 500)) continue;
    try {
      const image = await painting(name);
      // The pennant is cut from one strip of cloth, 34% as tall as it is long.
      const wide = name === 'standard' ? parseFloat(getComputedStyle(at.querySelector('.kd-tail') ?? at).width) / .32 : parseFloat(style.width);
      if (own !== turn || !(wide > 1)) return;
      const width = Math.round(wide / grain), height = Math.max(1, Math.round(name === 'landing' || pseudo ? parseFloat(style.height) * tall / grain : width * image.naturalHeight / image.naturalWidth));
      if (drawn.get(name)?.width === width) continue;
      const canvas = draw(image, width, height);
      const blob = canvas && await new Promise<Blob | null>(done => canvas.toBlob(done));
      if (!blob || own !== turn) return;
      const old = drawn.get(name)?.url, url = URL.createObjectURL(blob);
      drawn.set(name, { width, url });
      root.style.setProperty('--pixel-' + name, `url(${url})`);
      if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
    } catch { /* offline on a first visit: the plain backdrop stays */ }
  }
}
