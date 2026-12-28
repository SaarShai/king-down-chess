// The approved films in the game. A film is one act of two figures on one clock: the one who captures, the one who is captured, and what flies. Each
// drawing shows at its own moment and in its own place, as in the film; the board only says where the two squares lie. No picture, no board and no
// clock in here. tools/film-sheets.mjs writes the sheets (sheets/film), one file for each film, so a blow never meets a fall that is not its own.
// Lengths are dots of the figures. `x` goes to the right, `y` and `up` go up the screen. Times are ms on the clock of the film, at the normal pace.
import { armFoot, round, type ArmData } from './arm';
import type { CastSheet } from './clips';

type Line = readonly (readonly number[])[];
/** What a clip of a film knows besides its drawings (movement.json of the painters, and FILMS in tools/film-sheets.mjs). */
export interface FilmMarks {
  contact?: number; /** he stands on the square */ there?: number; medal?: number;
  /** Point of release in the drawing, from the foot in image coordinates. These poses look left. */
  muzzle?: readonly [number, number];
  /** A shot: when it leaves the bow, and when it hits. The hit is the contact of the film. */ release?: number; hit?: number;
  /** In this time he comes beside the one he hits, when he does not stand there. */ leap?: readonly [number, number];
  /** One capture goes over into the next one of the same move. */ leave?: number; enter?: number;
  /** Left out when the captured one has no crown to throw. */ skip?: readonly [number, number];
  /** The Pawn is gone, and another figure stands there. */ swap?: number;
  /** [ms, share of the way to the side, share up the board], for a way that is not one square to the side; `courseDown`: down the board; `courseLast`: the last square. */
  course?: Line; courseDown?: Line; courseLast?: Line; /** So many dots to the side are in the drawings; without it one square of 76. */ reach?: number; /** He is in the air from here, and on the ground again. */ leaves?: number; lands?: number;
  /** His place changes only with the drawing. */ held?: boolean;
  backUp?: Line; hold?: number; /** a jump: from, to, how high */ rise?: readonly [number, number, number]; low?: Line; glide?: Line;
  /** He breaks into his dots in the last so many ms. */ vanish?: number; /** he is bitten from behind */ back?: boolean;
  /** ms after the contact (below 0: before it) */ start?: number; first?: number; /** it lies before the winner from here on */ front?: number; /** the captured one is drawn before him */ above?: 'taken';
  shadow?: Line; floor?: Line; /** light on the stone: what the numbers of the clip `floor` mean, and whether his round shade is in it */ codes?: Readonly<Record<string, string>>; floor_only?: string; shade?: readonly (readonly [at: number, x: number, half: string])[];
}
export const marksOf = (sheet: CastSheet, clip: string): FilmMarks => (sheet.marks as { film?: Record<string, FilmMarks> }).film?.[clip] ?? {};

/** Evenly from one point to the next; before the first and after the last it stands. */
const line = (points: Line, t: number, k = 1): number => {
  let i = -1; while (i + 1 < points.length && points[i + 1][0] <= t + 1e-6) i++;
  if (i < 0) return points[0][k]; if (i + 1 === points.length) return points[i][k];
  const a = points[i], b = points[i + 1]; return a[k] + (b[k] - a[k]) * (t - a[0]) / (b[0] - a[0]);
};
const held = (points: Line, t: number, k = 1, before = 0): number => { let v = before; for (const p of points) if (p[0] <= t + 1e-6) v = p[k]; else break; return v; };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (u: number) => u * u * (3 - 2 * u);

/** Where he is: `x` along his look and `y` up the screen, both from his own first foot; the floor under him; and how wide his shade is (1 at rest). */
export interface Spot { i: number; cell: number; x: number; y: number; floorX: number; floorY: number; wide: number }
/** One figure of a film. The places are the painters' own rule (their rule.py), which was compared with every picture of the films. */
export class Track {
  private readonly at: number[] = []; readonly end: number = 0; readonly marks: FilmMarks;
  /** `smooth`: he goes on between two drawings on every way, also when it is not as long as the way that was drawn. Without it the drawings go forward by steps and the rest of the way by the clock. */
  constructor(readonly sheet: CastSheet, readonly clip: string, private readonly smooth = false) { this.marks = marksOf(sheet, clip); for (const f of sheet.clips[clip].frames) { this.at.push(this.end); this.end += f[3]; } }
  index(t: number): number { let i = 0; while (i + 1 < this.at.length && this.at[i + 1] <= t + 1e-6) i++; return i; }
  startOf(i: number): number { return this.at[i]; }
  /** `D` dots to the side and `U` up the board lie before him; `last` is how wide the last square is. */
  place(t: number, D: number, U: number, last: number): Spot {
    const { marks: m, sheet } = this, i = this.index(t), frame = sheet.clips[this.clip].frames[i], x = frame[1]; let y = frame[2], dx = 0, dy = 0;
    const floor = m.floor?.find(p => Math.abs(p[0] - this.at[i]) < .02 /* the sheet rounds both numbers, each in its own way */), sx = floor ? floor[1] : x, up = floor ? floor[2] : 0;
    if (m.glide) dx = round(line(m.glide, t)) - x;
    else if (m.course) {
      const read = m.held ? held : line, way = m.course;
      dx = m.courseLast ? (D - last) * read(way, t) + (last - 76) * line(m.courseLast, t) : this.smooth ? D * read(way, t) - (m.reach ?? 76) * read(way, this.at[i]) : (D - (m.reach ?? 76)) * read(way, t);
      if (U && way[0].length > 2) { const hold = m.hold ?? 0; dy = (U - hold) * read(way, t, 2) + (hold ? hold * line(way, this.at[i], 2) : 0); if (U < 0 && m.courseDown) dy = U * held(m.courseDown, t); }
      if (U > 0 && m.backUp) dx -= line(m.backUp, t);
    }
    let rise = dy;
    if (m.rise && t >= m.rise[0] && t <= m.rise[1]) { const [a, b, high] = m.rise, f = (t - a) / (b - a); rise += high * 4 * f * (1 - f); y = held(m.low!, t); }
    dx = round(dx); dy = round(dy); rise = round(rise);
    return { i, cell: frame[0], x: x + dx, y: y + rise, floorX: sx + dx, floorY: up + dy, wide: m.shadow ? held(m.shadow, t, 1, m.shadow[0][1]) / ((m.swap !== undefined && t >= m.swap ? m.shadow.at(-1)! : m.shadow[0])[1] /* he, or the one who stands there from the swap on */ || 1) : 1 };
  }
}

/** What a figure of a film shows at a moment. Counted from the first foot of the one who captures, or from the foot of the captured one. */
export interface FilmAct { cell?: number; x: number; y: number; floorX: number; floorY: number; wide: number; /** 1 looks to the right */ face: number; gone: number; /** Where he is in the order of drawing, when his part in a capture does not say it. */ rank?: number;
  /** The Rook's long arm: its moment, how far it reaches, and the foot it counts from. */ arm?: { t: number; d: number; x: number; y: number };
  /** The shade of an arm on the floor: its first column along his look, and for each column how many dots above and below the line of his foot. */ shade?: { x: number; y: number; half: readonly number[] };
  /** The drawing of the light on the stone, from the foot where the film began. `alone`: it has his shade too. */ light?: { cell?: number; alone: boolean } }
/** How the two squares lie: the captured one is `x` to the right of the other one and `up` the board; one square there is `square` wide, one row `row` high. */
export interface Ground { x: number; up: number; square: number; row: number }
export interface Take {
  /** The names of the two figures. */ by: string; taken: string;
  /** 1: the blow goes to the right. */ side: number; /** he comes past the one he hits */ round?: boolean; /** both squares beside the other one are taken: he stands a little nearer to the viewer */ low?: boolean;
  /** In a chain: the first moment that shows, and the capture after this one goes on from `leave`. */ enters?: boolean; leaves?: boolean;
}
const sheetCell = (track: Track, t: number) => track.sheet.clips[track.clip].frames[track.index(t)][0];
/** How high he leaps when the board brings him beside the other one, and how far down he stands when both squares are taken (in rows). */
const LEAP = 14, LOW = .3;

/** One film on the board. */
export class Film {
  readonly by: Track; readonly fall?: Track; readonly thing?: Track; readonly light?: Track; readonly bolt?: Track; readonly spark?: Track;
  readonly contact: number; readonly from: number; readonly to: number; readonly there: number;
  private readonly cut?: readonly [number, number];
  readonly arm?: ArmData;
  constructor(readonly sheet: CastSheet, readonly take: Take) {
    this.by = new Track(sheet, 'a'); const { marks } = this.by, own = `fall-${take.taken}`;
    if (sheet.clips[own]) { this.fall = new Track(sheet, own); if (sheet.clips.thing) this.thing = new Track(sheet, 'thing'); }
    if (sheet.clips.bolt && sheet.clips.spark) { this.bolt = new Track(sheet, 'bolt'); this.spark = new Track(sheet, 'spark'); }
    if (sheet.clips.floor) this.light = new Track(sheet, 'floor');
    this.arm = (sheet.marks as { film?: { arm?: ArmData } }).film?.arm;
    this.contact = marks.hit ?? marks.contact ?? 0; this.from = take.enters ? marks.enter ?? 0 : 0;
    this.cut = this.fall ? undefined : marks.skip;
    const short = this.cut ? this.cut[1] - this.cut[0] : 0;
    this.there = marks.there ?? this.by.end; this.to = take.leaves && marks.leave !== undefined ? marks.leave : this.by.end - short;
  }
  /** The moment when the medal of the captured one may leave: when nobody stands in its way any more. */
  get medal(): number { const { marks } = this.by, end = this.fall ? this.contact + (this.fall.marks.start ?? 0) + this.fall.end - (this.fall.marks.vanish ?? 0) : 0; return Math.max(Math.min(marks.medal ?? this.there, this.to), end); }
  /** Who is drawn before the other one. */
  get over(): 'winner' | 'taken' { return this.by.marks.above ?? 'winner'; }
  /** Until here something of the captured one still shows. */
  get gone(): number { return this.fall ? this.contact + (this.fall.marks.start ?? 0) + this.fall.end : 0; }
  get last(): number { const { thing } = this; return thing ? Math.max(this.to, this.contact + (thing.marks.start ?? 0) + (thing.marks.first ?? 0) + thing.end) : this.to; }
  /** Until here something flies. */
  get flown(): number { return this.thing ? this.last : this.spark ? this.contact + (this.spark.marks.start ?? 0) + this.spark.end : 0; }
  /** He keeps his last drawing, and his side, as long as something lies on his head: the crown of the Rook. */
  get rests(): number { return this.thing?.marks.front !== undefined && !this.take.leaves ? this.last : this.to; }
  /** So far beside the one he hits he stands at the contact, and so far he is drawn behind his foot there: who stands on that square is in his way. */
  static needs(sheet: CastSheet): { gap: number; behind: number } | undefined {
    const by = new Track(sheet, 'a'), { marks: m } = by; if (m.contact === undefined || !m.leap && !m.courseLast) return;
    const at = m.courseLast ? (m.rise ?? [0, 0])[1] : m.contact, i = by.index(at), { frames } = sheet.clips.a, gap = 76 - frames[i][1];
    let behind = 0; for (let k = i; k < frames.length && by.startOf(k) <= m.contact; k++) behind = Math.max(behind, sheet.cells[frames[k][0]][4]);
    return { gap, behind };
  }
  winner(at: number, { x: dx, up, square, row }: Ground): FilmAct {
    const { side, round: past, low } = this.take, { by } = this, { marks: m } = by, t = this.cut && at >= this.cut[0] ? at + this.cut[1] - this.cut[0] : Math.min(at, by.end - .02), D = dx * side;
    // Some films bring him over any distance. The others show him beside the one he hits: the way there is the board's, in a time in which he is in the air anyway.
    const comes = !!m.leap && (!m.course || Math.abs(up) > 20), far = comes && (Math.abs(D - 76) > 20 || Math.abs(up) > 20), spot = by.place(t, comes ? 76 : D, comes ? 0 : up, comes ? 76 : square), { cell, wide } = spot;
    let { x, y, floorX, floorY } = spot, face = m.muzzle ? (Math.abs(dx) < 1 ? 1 : -side) : side, near = 1, baseX = 0, baseY = 0; const travel = Math.sign(dx) || side;
    if (comes) {
      const [a, b] = m.leap!, u = clamp(((far ? t : by.startOf(spot.i)) - a) / (b - a)); near = far ? smooth(u) : u;
      baseX = round((D - 76) * near); baseY = round(up * near); x += baseX; floorX += baseX; y += baseY; floorY += baseY;
      if (far) { const high = round(LEAP * 4 * near * (1 - near) * clamp(Math.hypot(D - 76, up) / 76 - .15)); y += high; }
    } else if (m.course) near = clamp(line(m.course, t));
    if (past && near < .5) { // He looks where he goes, and turns in the air. His own steps count the other way until then.
      face = travel; if (travel !== side) { const own = by.sheet.clips.a.frames[spot.i][1]; x -= 2 * own; floorX -= 2 * own; }
    }
    if (low) { const on = clamp((t - this.contact) / Math.max(1, this.there - this.contact)), down = round(LOW * row * near * (1 - on)); y -= down; floorY -= down; baseY -= down; }
    const act: FilmAct = { cell, x: x * side, y, floorX: floorX * side, floorY, wide, face, gone: 0 };
    if (this.light) { const { light } = this, on = t - (light.marks.start ?? 0); act.light = { cell: on < 0 || on >= light.end ? undefined : sheetCell(light, on), alone: !!m.floor_only }; }
    if (this.arm && t >= this.arm.stamps[0] && t < this.arm.stamps.at(-1)!) { // His arm is built for the real distance.
      const d = comes ? 76 : D, foot = armFoot(this.arm, t, d); act.arm = { t, d, x: baseX * side, y: baseY }; act.floorX = (baseX + foot.x) * side; act.wide = foot.wide / (m.shadow?.[0][1] || 1);
    }
    const lies = act.arm || face !== side ? undefined : m.shade?.filter(([at]) => at <= t + 1e-6 && at >= by.startOf(spot.i) - 1e-6).at(-1); if (lies) act.shade = { x: x - by.sheet.clips.a.frames[spot.i][1] + lies[1] /* it goes as far as he does */, y: baseY, half: [...lies[2]].map(Number) };
    return act;
  }
  /** The captured one, from his own foot. Before his first drawing he keeps the one of the board. */
  taken(at: number, { x: dx, square }: Ground): FilmAct | undefined {
    const { fall } = this; if (!fall) return; const { marks: m } = fall, { side } = this.take, face = m.back ? side : -side, t = at - this.contact - (m.start ?? 0);
    if (t < 0) return { x: 0, y: 0, floorX: 0, floorY: 0, wide: 1, face, gone: 0 };
    const { cell, x, y, floorX, floorY, wide } = fall.place(Math.min(t, fall.end - .02), dx * side, 0, square), vanish = m.vanish ?? 100;
    return { cell, x: x * face, y, floorX: floorX * face, floorY, wide, face, gone: clamp((t - fall.end + vanish) / vanish) };
  }
  /** The bolt of the Archer, and the light where it hits. The bolt was painted for a shot along the row, over any distance. On another way it flies from the point of her glove, turned (`turned`), in the same steps. */
  shoots(at: number, { x: dx, up }: Ground): FilmShot | undefined {
    const { bolt, spark, take: { side } } = this, t = at - this.contact, now = t < 0 ? bolt : spark; if (!now) return; const ms = t - (now.marks.start ?? 0); if (ms < 0 || ms >= now.end) return;
    const { frames } = now.sheet.clips[now.clip], [cell, x, y] = frames[now.index(ms)], flat = Math.abs(dx) / (Math.hypot(dx, up) || 1), left = side < 0, way = ms / now.end;
    if (now === spark) return { of: 'taken', cell, x: -round(x * flat) * side, y, left: !left, way }; // on his side to the Archer, as painted
    const first = frames[0][1], last = frames.at(-1)![1];
    if (this.by.marks.muzzle) {
      const [mx, my] = this.by.marks.muzzle, ox = Math.abs(dx) < 1 ? mx : -mx * side, oy = -my;
      const to = [dx - round(HIT * flat) * side - ox, up + TIP[1] - oy] as const;
      return { of: 'winner', cell, x: ox, y: oy, left, to, way: (x - first) / (last - first) };
    }
    if (Math.abs(up) > 20) { const to = [dx - (TIP[0] + HIT * flat) * side, up] as const, long = Math.hypot(...to), out = first - TIP[0]; return { of: 'winner', cell, x: TIP[0] * side, y: TIP[1], left, to, way: (out + (x - first) * (long - out) / (last - first)) / long }; }
    return { of: 'winner', cell, x: round(first + (x - first) * (Math.abs(dx) - HIT - first) / (last - first)) * side, y, left, way };
  }
  /** What flies: the crown of the Rook, the petals of the rose. From the foot of the captured one. */
  flies(at: number): { cell: number; x: number; y: number; left: boolean; before: boolean; /** it belonged to the captured one */ taken: boolean; gone: number } | undefined {
    const { thing } = this; if (!thing) return; const { marks: m } = thing, t = at - this.contact - (m.start ?? 0) - (m.first ?? 0); if (t < 0 || t >= thing.end) return;
    const { side } = this.take, [cell, x, y] = this.sheet.clips.thing.frames[thing.index(t)], vanish = m.vanish ?? 0;
    return { cell, x: x * side, y, left: side < 0, before: m.front === undefined || at >= m.front, taken: m.front !== undefined, gone: vanish ? clamp((t - thing.end + vanish) / vanish) : 0 };
  }
}

/** Where the bolt leaves the glove of the Archer, and how far before the foot of the other one it hits. */
const TIP = [46, 36] as const, HIT = 10;
/** What a shot shows at a moment, from the foot of the Archer or of the one who is hit: a drawing of the film. `to`: it is turned, and its point is so far (`way`) on the way from `x` and `y`. */
export interface FilmShot { of: 'winner' | 'taken'; x: number; y: number; left: boolean; cell: number; to?: readonly [x: number, y: number]; way: number }

/** A drawing that looks to the right, turned round its point to a direction on the screen, in whole dots. Its upper side stays above. */
export function* turned(blocks: Iterable<readonly [x: number, y: number, w: number, h: number, colour: string]>, ux: number, uy: number): Iterable<[x: number, y: number, w: number, h: number, colour: string]> {
  const rows = new Map<number, Map<number, string>>(), flip = ux < 0 ? -1 : 1; let far = 0;
  for (const [x, y, w, h, colour] of blocks) for (let j = y; j < y + h; j++) { const row = rows.get(j) ?? new Map<number, string>(); rows.set(j, row); for (let i = x; i < x + w; i++) { row.set(i, colour); far = Math.max(far, Math.ceil(Math.hypot(i, j)) + 1); } }
  for (let j = -far; j <= far; j++) for (let i = -far, run = 0; i <= far; i += run) {
    const at = (n: number) => rows.get(Math.floor(((j + .5) * ux - (n + .5) * uy) * flip))?.get(Math.floor((n + .5) * ux + (j + .5) * uy)), colour = at(i);
    for (run = 1; i + run <= far && at(i + run) === colour;) run++;
    if (colour) yield [i, j, run, 1, colour];
  }
}

/** The films that a figure can need in a match. They come with him, before his first move. */
export const FILMS_OF: Readonly<Record<string, readonly string[]>> = {
  rook: ['rook', 'rook-scoop'], queen: ['queen-rose'], knight: ['knight'], archer: ['archer', 'archer-up', 'archer-down', 'archer-corner-up', 'archer-corner-down'], bishop: ['bishop'], pawn: ['pawn'], paladin: ['paladin', 'paladin-2', 'paladin-2-rook', 'paladin-rise'], maester: ['maester'], beast: ['beast', 'beast-2', 'beast-3'],
};
/** The film in which a Pawn becomes this figure. They come when a Pawn has half of his way behind him (PixelCast.ts), the one of the Queen with him. */
export const RISES: Readonly<Record<string, string>> = { queen: 'queen-rise', ...Object.fromEntries(['rook', 'bishop', 'knight', 'paladin', 'guard', 'archer', 'maester', 'ogre', 'beast'].map(name => [name, `${name}-promote`])) };
/** These bring him the whole way, from any square: the game's own walk before the blow stays out. */
export const WHOLE = new Set(['knight', 'bishop', 'pawn']);
const TEETH: Readonly<Record<string, string>> = { pawn: 'beast', maester: 'beast-2', rook: 'beast-3' };

/** Which film shows a capture. `dx` and `dy`: squares to the right and up the screen. `turn`: which capture of a move this is, from 0. `second`: it is the turn
 * of his second way. Undefined: he strikes in the way that he has without a film (the spin of the Queen). */
export function filmFor(by: string, taken: string, dx: number, dy: number, turn: number, second: boolean, done: readonly string[] = []): string | undefined {
  if (by === 'archer' && dy) return 'archer-' + (dx ? 'corner-' : '') + (dy > 0 ? 'up' : 'down');
  const beside = taken === 'pawn' && !dy && Math.abs(dx) === 1;
  if (by === 'queen') return beside && second ? 'queen-rose' : undefined;
  if (by === 'rook') return beside && second ? 'rook-scoop' : 'rook';
  if (by === 'paladin') return !second ? 'paladin' : taken === 'rook' ? 'paladin-2-rook' : 'paladin-2';
  // Each bite was drawn for one captured figure. Anybody else gets the bite of this place in the chain; and nobody sees one of them three times.
  if (by === 'beast') { const own = TEETH[taken]; return own && done.filter(d => d === own).length < 2 ? own : ['beast', 'beast-2', 'beast-3'][Math.min(turn, 2)]; }
  return FILMS_OF[by] && by !== 'king' ? FILMS_OF[by][0] : undefined;
}
/** He has two ways to take this one, so they take turns. */
export const twoWays = (by: string, taken: string, dx: number, dy: number): boolean => filmFor(by, taken, dx, dy, 0, true) !== filmFor(by, taken, dx, dy, 0, false);
