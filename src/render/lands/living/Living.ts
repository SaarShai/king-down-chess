import type { Sheet } from '../painted';
import type { LandName } from '../pick';
import { every, mayMove, Pace } from './pace';
import type { Ask, Tell } from './place.worker';

/** What each place is made of. The pictures lie in public/ui/lands/living/<land>. */
const SPECS: Record<LandName, () => Promise<{ default: unknown }>> = { flame: () => import('./flame.json'), earth: () => import('./earth.json'), frost: () => import('./frost.json'),
  spirit: () => import('./spirit.json'), shadow: () => import('./shadow.json'), sky: () => import('./sky.json') };
const BEAT = 500, FADE = 450;

/** The living place of one match: a second canvas over the still picture and under the squares. The still picture comes first and stays below it, so there is always a place, also when this one is late, stands still or cannot come.
 * `bare(true)`: the board leaves its own edge out, because the edge of this canvas moves. */
export class Living {
  private canvas?: HTMLCanvasElement;
  private worker?: Worker;
  private width = 0;
  private height = 0;
  private rim?: Sheet;
  private wings = 0;
  private padding = 0;
  private land?: LandName;
  private pace = new Pace();
  private wanted?: LandName;
  private calm = true;
  private shown = false;
  private step = 0;
  private took: readonly [number, number] = [0, 0];
  private beats = 0;
  private beat = 0;
  private leaving = 0;
  constructor(private readonly still: HTMLCanvasElement, private readonly bare: (on: boolean) => void) {}

  /** The place that the match shows now, or nothing where only the still picture belongs. `calm`: it must not move. */
  want(land: LandName | undefined, calm: boolean, rim?: Sheet, wings = 0): void {
    this.wanted = land; this.calm = calm; this.rim = rim;
    // Only Sky has moving clouds reaching beyond the painting on both sides.
    this.wings = land === 'sky' ? wings : 0;
    if (this.land && land && land !== this.land) this.drop();
    if (this.wanted && !this.beat && this.pace.level < 2) this.beat = window.setInterval(this.look, BEAT);
    this.look();
    if (!this.wanted && (this.canvas || this.beat) && !this.leaving) this.drop(); // the match is over, and nobody has seen it yet
  }
  gust(power: number): void { if (this.step) this.ask({ gust: power }); }

  private ask(asked: Ask, give: Transferable[] = []): void { this.worker?.postMessage(asked, give); }

  private readonly look = (): void => {
    const { canvas, still } = this, on = !!this.wanted && this.pace.level < 2;
    if (!canvas) {
      // The board, its King and the first move come first.
      if (on && !this.calm && !still.parentElement?.querySelector('.play-versus') && ++this.beats > 2) void this.open(this.wanted!);
      return;
    }
    this.lay(canvas);
    const moves = on && this.shown && mayMove({ calm: this.calm, hidden: document.hidden, dialog: !!document.querySelector('dialog[open],[aria-modal="true"]') });
    const step = moves ? every(this.land!, this.pace.level) : 0;
    if (step !== this.step) { this.ask({ every: this.step = step }); canvas.dataset.every = `${step}`; }
    if (this.shown && on !== canvas.hasAttribute('data-on')) this.fade(on);
    if (step && ++this.beats % 4 === 0) this.measure();
  };

  private async open(land: LandName): Promise<void> {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || !HTMLCanvasElement.prototype.transferControlToOffscreen) { this.pace.level = 2; return; }
    const canvas = this.canvas = document.createElement('canvas'); this.land = land; canvas.className = 'kd-living'; canvas.ariaHidden = 'true'; canvas.dataset.place = land;
    this.padding = 0; canvas.width = this.width = this.still.width; canvas.height = this.height = this.still.height; this.lay(canvas);
    this.measure(); // the page by itself
    try {
      const spec = (await SPECS[land]()).default; if (canvas !== this.canvas) return;
      const worker = this.worker = new Worker(new URL('./place.worker.ts', import.meta.url), { type: 'module' }), stop = () => { if (worker === this.worker) { this.pace.level = 2; this.drop(); } };
      worker.onerror = event => { event.preventDefault(); stop(); };
      worker.onmessage = ({ data }: MessageEvent<Tell>) => {
        if (worker !== this.worker) return;
        if (data.failed) stop();
        if (data.took) { this.took = data.took; canvas.dataset.took = data.took.map(ms => ms.toFixed(1)).join(' '); }
        if (data.ready) { this.shown = true; this.look(); }
      };
      // Flame has the frame baked into its ground. Give the painter just
      // the coverage of that frame so it keeps its original colours.
      const rim = this.rim;
      let keep: Uint8Array<ArrayBuffer> | undefined;
      if (land === 'flame' && rim) {
        keep = new Uint8Array(rim.width * rim.height);
        for (let i = 0; i < keep.length; i++) keep[i] = rim.data[4 * i + 3];
      }
      const sheet = canvas.transferControlToOffscreen();
      this.ask({ canvas: sheet, land, spec, keep }, keep ? [sheet, keep.buffer] : [sheet]);
      this.lay(canvas);
    } catch { if (canvas === this.canvas) { this.pace.level = 2; this.drop(); } }
  }
  private lay(canvas: HTMLCanvasElement): void {
    const { width, height, style } = this.still, pad = this.wings;
    if (this.worker && (width !== this.width || height !== this.height || pad !== this.padding)) {
      this.width = width; this.height = height; this.padding = pad;
      this.ask({ size: [width, height, pad] });
    }
    for (const side of ['left', 'top', 'width', 'height'] as const) {
      let value = style[side];
      if (pad && (side === 'left' || side === 'width')) {
        const extra = pad * parseFloat(style.width) / width;
        value = `${parseFloat(value) + (side === 'left' ? -extra : 2 * extra)}px`;
      }
      if (canvas.style[side] !== value) canvas.style[side] = value;
    }
    if (canvas.previousElementSibling !== this.still) this.still.after(canvas);
  }
  /** The two pictures are the same at the start, so the change is only seen where something moves. */
  private fade(on: boolean): void {
    clearTimeout(this.leaving); this.leaving = 0; this.canvas!.toggleAttribute('data-on', on);
    // The still picture stands there again. A match that is over needs no painter and no beat any more; the next one starts them again.
    if (on) this.bare(true); else this.leaving = window.setTimeout(() => { this.leaving = 0; this.bare(false); if (this.pace.level > 1 || !this.wanted) this.drop(); }, FADE);
  }
  private measure(): void {
    const { canvas } = this, gaps: number[] = []; let last = 0;
    const frame = (now: number): void => {
      if (last) gaps.push(now - last); last = now;
      if (canvas !== this.canvas || document.hidden) return;
      if (gaps.length < 30) requestAnimationFrame(frame); else if (this.pace.judge(gaps, this.took[0], this.step || 40)) this.look();
    };
    requestAnimationFrame(frame);
  }
  /** Away at once: another window, another land, or the end of the board. */
  drop(): void {
    clearInterval(this.beat); clearTimeout(this.leaving); this.worker?.terminate(); this.canvas?.remove();
    this.bare(false);
    this.canvas = this.worker = this.land = undefined; this.shown = false; this.step = this.beat = this.beats = this.leaving = 0;
  }
}
