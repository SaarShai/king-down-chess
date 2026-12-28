import type { PickMask } from './AnimatedPaperPiece';
import { height, pitch, type Cell } from './PixelGrid';
import type { PixelInk } from './PixelInk';

/** The colour numbers of a living drawing, or the alpha mask of a still. */
type Drawing = { numbers: Uint8Array; width: number } | PickMask;
type Run = [left: number, up: number, width: number, value: number];

// Evening light from the upper right. A turned piece mirrors its weapon,
// never the light. The two rows above the sole sit behind the boots.
const HALF = Math.ceil(pitch / 2), WIDTH = HALF * 2, FLOOR = 2;
const THROW = 12, ROWS = FLOOR + THROW + 1;
const EDGE = 1, TIP = 2, CAST = 3, CONTACT = 4, SOLE = 5;
const ink = [0, .25, .48, .66, .81, .97];

/** One dot gets one value, even where a cloak, a boot and a staff meet.
 * Only the visible pose changes the mask. Moving the whole piece reuses it. */
export class PixelShadow {
  private readonly mask = new Uint8Array(WIDTH * ROWS);
  readonly runs: Run[] = [];
  private drawing?: Drawing;
  private cell?: Cell;
  private face = 0;
  private thin = 0;
  private lift = 0;
  private offset = 0;
  private down = false;
  private depth = 0;

  project(drawing: Drawing, cell: Cell, face: number, thin: number, lift: number, offset = 0, depth = THROW, down = false) {
    if (drawing === this.drawing && cell === this.cell && face === this.face && thin === this.thin &&
        lift === this.lift && offset === this.offset && depth === this.depth && down === this.down) return;
    this.drawing = drawing; this.cell = cell; this.face = face; this.thin = thin;
    this.lift = lift; this.offset = offset; this.depth = depth; this.down = down;
    const [sx, sy, w, h, pivot, below = 0] = cell;
    const live = 'numbers' in drawing;
    const { mask, runs } = this;
    const fall = (Math.min(depth, THROW) - 1) / Math.max(height, (down ? w : h - below) + lift);
    mask.fill(0);
    runs.length = 0;
    for (let y = 0; y < h; y++) {
      const row = live ? (sy + y) * drawing.width + sx : Math.floor(y * drawing.h / h) * drawing.w;
      for (let x = 0; x < w; x++) {
        if (live ? !drawing.numbers[row + x] : drawing.a[row + Math.floor(x * drawing.w / w)] < 128) continue;
        const up = down ? w - x - .5 : h - below - y - .5;
        if (lift < 0 && up + lift < 0) continue; // still below the stone on arrival
        const across = down ? h - below - y - .5 - Math.floor(h / 2) : (x + .5 - pivot) * face * thin;
        const high = Math.max(0, up + lift);
        // Foreshorten toward the tip. Leave space for a lighter step
        // inside the square, even in a pose with a long weapon.
        const drift = (across + offset) * (1 - Math.min(.46, high / 125)) - high * .31;
        const left = Math.floor(drift), distance = Math.abs(left + .5);
        if (distance > HALF - 2) continue;
        const foot = FLOOR * WIDTH + HALF + left;
        const at = foot + (1 + Math.floor(high * fall)) * WIDTH;
        mask[at] = Math.max(mask[at], distance > HALF - 4 ? EDGE : distance > HALF - 7 || high > 23 ? TIP : CAST);
        // The nearby light is blocked by each boot separately. The tips of
        // swords and the hems of robes touch the stone in the same way.
        if (high < 8 && lift < 4) {
          mask[foot - WIDTH] = CAST;
          mask[foot] = Math.max(mask[foot], high < 4 ? SOLE : CONTACT);
          mask[foot + WIDTH] = Math.max(mask[foot + WIDTH], high < 3 ? SOLE : CONTACT);
          mask[foot + 2 * WIDTH] = Math.max(mask[foot + 2 * WIDTH], high < 2 ? CONTACT : CAST);
        }
      }
    }
    // Broad soles get a deeper contact than a blade. Leave the gaps intact.
    for (let x = 2; x < WIDTH - 2; x++) {
      const i = (FLOOR + 1) * WIDTH + x;
      if (mask[i] === SOLE && mask[i - 2] === SOLE && mask[i + 2] === SOLE) {
        mask[i + WIDTH] = SOLE;
        mask[i + 2 * WIDTH] = CONTACT;
      }
    }
    for (let y = 0; y < ROWS; y++) {
      let start = 0, value = 0;
      for (let x = 0; x < WIDTH; x++) {
        const i = y * WIDTH + x;
        const near = Math.max(mask[i - 1] || 0, mask[i + 1] || 0, mask[i - WIDTH] || 0, mask[i + WIDTH] || 0);
        const next = mask[i] || (near >= CAST ? TIP : near >= TIP ? EDGE : 0);
        if (value === next) continue;
        if (value) runs.push([start - HALF, FLOOR - y, x - start, value]);
        start = x; value = next;
      }
    }
  }

  /** The Rook's painted arm shadow begins beyond his actual stance. */
  edge(side: number) {
    let end = 0;
    for (const [x,,w] of this.runs) end = Math.max(end, side < 0 ? -x : x + w);
    return end;
  }

  paint(target: PixelInk, opacity: number) {
    const strength = opacity * (1 - Math.min(.56, Math.max(0, this.lift) * .025));
    for (const [x, y, width, level] of this.runs) target.block(x, y, width, 1, '#12162a', ink[level] * strength);
  }
}
