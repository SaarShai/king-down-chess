/** The small seals and controls on the paper. Draw the rim and the cut-outs
 * at their final size so opposite sides have the same weight. */
type Pen = CanvasRenderingContext2D;
const seals = new WeakMap<HTMLImageElement, Map<number, HTMLCanvasElement>>();

function seal(image: HTMLImageElement, side: number): HTMLCanvasElement {
  let sizes = seals.get(image);
  if (!sizes) seals.set(image, sizes = new Map());
  const known = sizes.get(side);
  if (known) return known;
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = side;
  const pen = stamp.getContext('2d')!, middle = side >> 1;
  pen.imageSmoothingEnabled = false;
  const black = image.src.endsWith('-b.webp'), pawn = image.src.endsWith('-pawn-' + (black ? 'b' : 'w') + '.webp');
  // The same inks as the two sets of seals.
  const rim = black ? '#6e6a74' : '#2b2621', paper = black ? '#4a4850' : '#fffcf4';
  const disc = (radius: number, ink?: string) => {
    pen.fillStyle = ink ?? paper;
    for (let y = -Math.floor(radius); y <= radius; y++) {
      const w = Math.floor(Math.sqrt(radius * radius - y * y));
      if (ink) pen.fillRect(middle - w, middle + y, w * 2 + 1, 1);
      else pen.rect(middle - w, middle + y, w * 2 + 1, 1);
    }
  };
  disc(side / 2, rim);
  disc(side / 2 - Math.round(side * (black ? .065 : .10)), paper);
  if (pawn) {
    // The finial, collar and flared foot share a centre even at 23 dots.
    pen.fillStyle = black ? '#f3ead7' : rim;
    const unit = side / 31, top = Math.round(9 * unit);
    const profile = [1, 2, 2, 2, 3, 4, 4, 4, 3, 2, 3, 4, 5, 5, 6, 6, 7, 7];
    for (let i = 0; i < 2 * top; i++) {
      const w = Math.round(profile[Math.floor((i + .5) * 9 / top)] * unit);
      pen.fillRect(middle - w, middle - top + i, w * 2 + 1, 1);
    }
  } else {
    // Keep the original heraldry, excluding just its outside ring.
    pen.beginPath();
    disc(side * .38);
    pen.clip();
    pen.drawImage(image, 0, 0, side, side);
  }
  if (sizes.size >= 8) sizes.clear();
  sizes.set(side, stamp);
  return stamp;
}

export function pieceSign(g: Pen, image: HTMLImageElement, x: number, y: number): void {
  const { a, d, e, f } = g.getTransform(), half = image.naturalWidth / 2;
  const side = 2 * Math.floor(half * a) + 1;
  g.save();
  g.resetTransform();
  g.drawImage(seal(image, side), Math.round((x + half) * a + e - side / 2), Math.round((y + half) * d + f - side / 2));
  g.restore();
}

/** Match the two chevrons, and leave an open centre and four identical
 * pairs of perforations in the little film strip. */
export function controlSign(g: Pen, name: string, image: HTMLImageElement, x: number, y: number): void {
  if (name !== 'look-back' && name !== 'look-back-off' && name !== 'film') {
    g.drawImage(image, x, y);
    return;
  }
  const { a, d, e, f } = g.getTransform();
  const w = Math.round(image.naturalWidth * a), h = Math.round(image.naturalHeight * d);
  g.save();
  g.setTransform(1, 0, 0, 1, Math.round(x * a + e), Math.round(y * d + f));
  g.fillStyle = name === 'look-back' ? '#291722' : '#6b3829';
  if (name === 'film') {
    const hole = Math.max(1, Math.round(w / 10)), pad = Math.max(1, Math.round(w / 18));
    g.beginPath();
    g.rect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (const left of [pad, w - pad - hole]) {
      g.rect(left, Math.round((i + .5) * h / 4 - hole / 2), hole, hole);
    }
    const radius = Math.round(h / 4);
    for (let k = -radius; k <= radius; k++) {
      g.rect(Math.round(w / 3), (h >> 1) + k, Math.max(1, Math.round(w * .4 * (1 - Math.abs(k) / (radius + 1)))), 1);
    }
    g.fill('evenodd');
  } else {
    const half = (w - 1) >> 1;
    for (let k = 0; k < half; k++) {
      const inset = Math.round((half - k - 1) * h / (2 * half));
      for (const left of [0, w - half]) g.fillRect(left + k, inset, 1, h - 2 * inset);
    }
  }
  g.restore();
}
