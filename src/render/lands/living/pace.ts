import type { Painting } from '../painted';
import type { LandName } from '../pick';

/** The place moves where its painter drew it: in the window of 718 x 937 dots, with the lower board and its new edge. `&living=off` keeps it still. */
export const livingAt = ({ cols, rows, drop, edged }: Pick<Painting, 'cols' | 'rows' | 'drop' | 'edged'>, search: string = globalThis.location?.search ?? ''): boolean =>
  !!edged && cols === 718 && rows === 937 && drop === 42 && new URLSearchParams(search).get('living') !== 'off';

/** The time of one picture, in ms. */
export const every = (land: LandName, level: number): number => level > 1 ? 0 : (land === 'sky' ? 100 : 40) * (1 + level);

/** When the place may move: nobody asked for calm, the page is seen, and nothing lies over the match. */
export const mayMove = (seen: { calm: boolean; hidden: boolean; dialog: boolean }): boolean => !seen.calm && !seen.hidden && !seen.dialog;

/** Reads how evenly the page draws and steps down when the device gets slow: level 0 is every picture, 1 every second one, 2 the still picture. It never goes up again in the same match, so nothing changes back and forth. */
export class Pace {
  level: 0 | 1 | 2 = 0;
  private slow = 0;
  /** The usual time between two frames of this page before the place moved. */
  private usual = 0;
  /** One look: the times between frames, in ms, and the middle time that a picture of the place took. True when the level changed. */
  judge(gaps: readonly number[], took = 0, step = 40): boolean {
    if (!gaps.length || this.level > 1) return false;
    const middle = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
    if (!this.usual) { this.usual = Math.min(34, middle); return false; }
    const late = Math.max(24, this.usual * 1.7), slow = gaps.filter(gap => gap > late).length > gaps.length / 4 || middle > 45 || took > step * .7;
    this.slow = slow ? this.slow + 1 : 0; // one heavy moment is a capture, not a slow device
    if (this.slow < 3) return false;
    this.slow = 0; this.level++; return true;
  }
}
