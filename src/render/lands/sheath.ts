import { inkBox } from './sword-grid';
/** Offsets on the sword painting, at 60 poses per second. The mouth starts
 * outside the phone too. The tip (497) meets the lip (131) at pose 3,
 * then the strap centres (184 and 396) at poses 5 and 14. */
const TRAVEL = [
  417, 403, 386, 366, 341, 313, 285, 258, 232, 207, 183, 160, 139,
  119, 101, 84, 68, 54, 41, 30, 21, 13, 7, 3, 0,
];
const STOP = TRAVEL.length - 1;
const FADE = 100;
type State = 'drawn' | 'rival' | 'other';
type Pose = { slide: number; onset?: number; crown: number; dip: number; cold: number } | { fade: number };

/** Follow the accepted turn. A redraw, a second press or a reload on
 * the rival's turn cannot start another slide. */
export class Sheath {
  private drawn = false;
  private passed?: number;
  private run?: { start: number; reduced: boolean };

  /** The Bot starts work before the first paint. Count that time too,
   * so the guard still meets the sound 400 ms after handover. */
  pass(now: number): void {
    if (this.drawn) this.passed ??= now;
  }

  at(state: State, now: number, reduced: boolean): Pose | undefined {
    const start = this.drawn && state === 'rival';
    if (state !== 'rival') this.run = undefined;
    else if (start) this.run = { start: this.passed ?? now, reduced };
    if (state !== 'drawn') this.passed = undefined;
    this.drawn = state === 'drawn';
    if (!this.run) return;
    const elapsed = Math.max(0, now - this.run.start);
    if (this.run.reduced) {
      if (elapsed < FADE) return { fade: elapsed / FADE };
    } else if (!reduced && elapsed < 500) {
      const tick = Math.floor(elapsed * 60 / 1000);
      return {
        onset: start ? elapsed : undefined,
        slide: TRAVEL[Math.min(tick, STOP)],
        crown: Math.min(1, Math.max(0, (tick - STOP + 3) / 3)),
        dip: tick > STOP && tick < STOP + 5 ? 1 : 0,
        cold: Math.max(0, (tick - STOP) / 6),
      };
    }
    this.run = undefined;
  }
}

const MOUTH = 131, GRIP = 101;
/** Paint in sword-local dots. The blade already has its own strip of fire.
 * The opaque mouth passes over that light. Only the two straps project
 * above row 10. Leave the tips of the guard on the stationary sword. */
export function drawSheath(g: CanvasRenderingContext2D, pose: Pose, blade: HTMLImageElement, cover: HTMLImageElement, cold: HTMLImageElement): void {
  g.save();
  if ('fade' in pose) {
    g.drawImage(blade, 0, 0);
    g.globalAlpha = pose.fade;
    g.drawImage(cold, 0, 0);
  } else if (pose.slide) {
    const x = MOUTH + pose.slide, w = cover.width - MOUTH;
    g.drawImage(blade, 0, 0);
    g.drawImage(cover, MOUTH, 10, w, 80, x, 10, w, 80);
    g.drawImage(cover, 166, 9, 248, 1, 166 + pose.slide, 9, 248, 1);
    // The last light picks out the stitched crown after the point enters.
    g.fillStyle = '#151b2d'; // plain leather between the two gold rules
    g.globalAlpha = 1 - pose.crown;
    inkBox(g, 266 + pose.slide, 31, 35, 30);
  } else {
    // The guard stays on its chain. Only the grip dips, once, by one dot.
    const seated = (image: HTMLImageElement) => {
      const w = image.width - GRIP, h = image.height;
      g.drawImage(image, 0, 0, GRIP, h, 0, pose.dip, GRIP, h);
      g.drawImage(image, GRIP, 0, w, h, GRIP, 0, w, h);
    };
    seated(cover);
    g.globalAlpha = pose.cold;
    seated(cold);
  }
  g.restore();
}
