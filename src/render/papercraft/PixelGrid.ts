import { lookOf } from '../lands/look';
import atlas from '../pixel/atlas.json';
import type { Sole } from './FootLight';

export type Cell = readonly [x: number, y: number, width: number, height: number, pivot: number, below?: number];
export const cells = atlas.frames as unknown as Record<string, Cell>;
export const attacks = atlas.attacks as Record<string, { ms: number[]; hit: number; reach: number; up: number; star?: boolean; shot?: string; tip?: number[] }>;
/** One size of pixel for everything. A trial: `?pixels=one`. The measure is the pixel of the board, as fine as it is today; the interface is drawn in it too (onepixel/wear.ts). */
export const onePixel = lookOf().get('pixels') === 'one';
/** A figure grows to the pixel of the board, by a quarter at most. It never shrinks, and the board never gets coarser for it. In a window where the board has the finer pixel
 * (1440 x 900, 1920 x 1080) this drawing cannot be even at its size: some of its pixels are one screen pixel wider than others, as today. A second drawing of about 88 rows would be. */
export const wholeZoom = (zoom: number): number => { const board = Math.max(1, Math.round(zoom)); return board > zoom - 1e-6 && board / zoom <= 1.25 ? board : zoom; };
/** The step on which feet, effects and marks stand, in device pixels. */
export const stepOf = (zoom: number): number => Number.isInteger(zoom) ? zoom : 1;
export const height = atlas.foot;
export const pitch = atlas.square;
export const breathMs = 340;
export const breath = (beat: number, index: number) => Number((beat + index * 3) % 4 > 1);
export const facing = (name: string) => name === 'archer' || name === 'maester' ? -1 : 1;

/** A poised drawing must still fit between two neighbours. Wide weapon arcs
 * belong to the attack itself. Keep the braced breathing pose in that case. */
export function stance(name: string, army: string) {
  const key = `${name}-attack-${army}-1`, cell = cells[key];
  if (cell) {
    const [,,w,h,pivot] = cell;
    if (Math.max(pivot, w-pivot) <= pitch/2 && h <= height) return key;
  }
  return `${name}-${army}-1`;
}

/** The Ogre reaches in the direction of the push, including after a board flip.
 * Artwork direction and attack direction differ for two left-facing characters. */
export function attackPose(name: string, fromX: number, toX: number, dz: number, stationary: boolean, push: boolean) {
  const dx = toX - fromX;
  const key = push ? name + (Math.abs(dx) > .05 ? '-side' : dz < 0 ? '-up' : '-down')
    : stationary && attacks[name + '-cast'] ? name + '-cast' : name;
  if (!attacks[key]) return;
  const side = stationary || push ? Math.sign(dx) || (push ? 1 : fromX > 3 ? -1 : fromX < -3 ? 1 : facing(name))
    : attackSide(fromX, toX, facing(name) < 0);
  return { key, side, mirror: side * facing(name), offsetZ: push ? -Math.sign(dz) * (key.endsWith('-side') ? .35 : .85) : 0 };
}

/** Fit all eight ranks together. A king needs 66 rows, even behind another king.
 * Each foot may slide within the bottom part of its own tile. Only the viewport
 * changes this grid. Camera recoil and travel never change the pixel pattern. */
export function fitRanks(rows: number[], width: number, phone: boolean) {
  const gap = Math.max(1, Math.round(width * .026));
  const room = width * .115;
  let limit = width - gap;
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      limit = Math.min(limit, (rows[j] - rows[i] + 2 * room) / (j - i) - gap);
    }
  }
  const whole = Math.floor(limit / height);
  // On a phone check the largest (nearest) square too. Otherwise a 2x phone
  // gets the desktop's 66 rows on an 85-row tile. Give every rank the same extra
  // rows, sampled nearest about the pivot so the pattern never crawls on a push.
  // A desk has room to spare: there each art pixel stays one whole block.
  const near = phone ? rows.at(-1)! - rows.at(-2)! : 0;
  const size = whole > 0 && whole * height >= Math.max(.82 * limit, .8 * near)
    ? whole * height : Math.max(1, Math.floor(limit));
  const step = size + gap;
  const feet = rows.map((y, i) => {
    let lower = y, upper = y;
    for (let j = 0; j < i; j++) lower = Math.max(lower, rows[j] + (i - j) * step);
    for (let j = i + 1; j < rows.length; j++) upper = Math.min(upper, rows[j] - (j - i) * step);
    return (lower + upper) / 2;
  });
  return { zoom: size / height, feet };
}

/** The two darkest strips of the drawn soles, expressed in hundredths of body height. */
export function soles(alpha: Uint8ClampedArray, w: number, h: number, pivot: number): Sole[] {
  const runs: [number, number][] = [];
  for (let x = 0; x < w; x++) {
    if (!alpha[(h - 1) * w + x] && !alpha[(h - 2) * w + x]) continue;
    const prev = runs.at(-1);
    if (prev && x - prev[1] < 3) prev[1] = x + 1;
    else runs.push([x, x + 1]);
  }
  if (!runs.length) return [[-15, 15, 0]];
  // A paw can end in several toes. Keep the largest separation.
  while (runs.length > 2) {
    let at = 1;
    for (let i = 2; i < runs.length; i++) if (runs[i][0] - runs[i-1][1] < runs[at][0] - runs[at-1][1]) at = i;
    runs[at-1][1] = runs[at][1];
    runs.splice(at, 1);
  }
  return runs.map(([a,b]) => [(a - pivot) * 100 / h, (b - pivot) * 100 / h, 0]);
}

/** Preserve the drawn timing either side of the game's actual contact beat.
 * Holding the beat freezes the first contact drawing with the blow. */
export function swingFrame(key: string, elapsed: number, span: number, landed: boolean): number {
  const { ms, hit } = attacks[key];
  const start = landed ? hit : 0, end = landed ? ms.length : hit;
  let duration = 0;
  for (let i = start; i < end; i++) duration += ms[i];
  let time = duration * Math.max(0, elapsed) / Math.max(1, span);
  for (let i = start; i < end; i++) {
    if (time < ms[i]) return i;
    time -= ms[i];
  }
  return end - 1;
}

export function attackSide(fromX: number, toX: number, left: boolean) {
  const side = Math.sign(toX - fromX) || (left ? -1 : 1);
  return Math.abs(toX - side) > 3.7 ? -side : side;
}

/** Somebody on the square beside the one who is hit. Art pixels from his foot: how far he is drawn towards that one and away from him, his
 * height, and how far he can step away (0: ice holds him). */
export interface Beside { toward: number; away: number; high: number; room: number }
/** Where a painted blow is struck from: `side` as in attackSide, `round`: he leaps past the one he hits, `aside`: so far the one who stands
 * there steps away, `low`: he still covers something of him, so he stands a little nearer to the viewer: before him, and not in him. */
export interface Stand { side: number; round: boolean; aside: number; low: boolean }
/** The most that somebody steps aside. */
const ASIDE = 24;
/** A painted blow brings its whole way: he stands `gap` art pixels before the one he hits, and is drawn `behind` art pixels behind his own foot.
 * So he takes the free side. To the side he comes over free squares, and up, down and across somebody can stand there: then he takes the
 * other side. Both are taken: the one where he covers less. */
export function freeSide(fromX: number, toX: number, left: boolean, gap: number, behind: number, beside: (side: number) => Beside | undefined): Stand {
  const side = attackSide(fromX, toX, left), dx = Math.sign(toX - fromX), stand = (own: number) => {
    const who = beside(own), need = who ? Math.max(0, Math.ceil(behind + who.toward - (pitch - gap))) : 0, aside = Math.min(need, ASIDE, Math.max(0, Math.floor(who?.room ?? 0)));
    return { side: own, round: !!dx && own !== dx, aside, low: need > aside, covers: (need - aside) * (who?.high ?? 0), taken: !!who };
  };
  const best = stand(side), other = Math.abs(toX + side) > 3.7 ? undefined : stand(-side);
  const { side: own, round, aside, low } = other && best.taken && (!other.taken || other.covers < best.covers) ? other : best;
  return { side: own, round, aside, low };
}
