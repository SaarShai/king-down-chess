// The living figures: which drawing of a figure shows at which moment. No picture, no board and no clock in here: a board
// tells it what happens (a walk, a blow, a hit, a fall) and how much time has passed, and asks for the pose.
// The game owns the time and the square. A clip is fitted between the game's own moments: up to the contact it follows the
// wind-up, then it waits for the blow, then it is on its square when the game is. What is left of it (a settling cloak) plays
// after the move and ends at once when something new begins. tools/cast-sheets.mjs writes the sheets.
export type CastCell = readonly [x: number, y: number, w: number, h: number, pivot: number, below?: number];
/** A drawing, where its foot is (art pixels from the start, along the look and up), and for how long. */
export type CastFrame = readonly [cell: number, x: number, y: number, ms: number];
interface Strike { contact?: number[]; release?: number }
export interface CastClip { loop: boolean; frames: readonly CastFrame[];
  /** Painted as one whole act (painted.ts): the drawings keep their own times against each other. A blow brings its own hold and its own
   *  way to the square, and its end is the end of the winner. A fall brings its own way and lasts to its last drawing. */ painted?: boolean;
  /** Today's drawings of a king who dissolved into loose dots, drawn whole again (tools/cast-whole.mjs): the same times and the same way. */ whole?: boolean;
  /** Painted: from this moment of the clip on the medal of the captured one may leave (interface/motion/kings.ts). */ medal?: number }
export interface CastSheet {
  /** The sheet looks to the right where the approved drawing looks to the left. */
  mirror: boolean;
  /** The approved standing figure. */
  rest: number;
  codes: number;
  /** The clips that carry their own star, lines or dust. */
  fx: readonly string[];
  cells: readonly CastCell[];
  clips: Readonly<Record<string, CastClip>>;
  marks: { attack?: Strike; push?: Strike; bash?: Strike; power?: { sign?: number }; lose?: { crownOff?: number }; ready?: { loop?: number | readonly [number, number] }; hit?: { from?: string }; fall?: { from?: string };
    /** When a sole comes down. */ step?: { plant?: readonly number[] }; /** The King stamps for Firewall. */ stamp?: { plant?: readonly number[]; footX?: number };
    /** The clip `burst`: what his blow does to the other one. It starts this long after (or, below 0, before) the contact. */ burst?: { from?: number } };
  colours: { white: readonly string[]; black: readonly string[] };
}

/** What the painter says beside the drawings of a movement (movement.json). Times are ms on its own clock, lengths are dots. */
export interface PaintedMarks {
  /** A walk: how many squares, when he stands on the last one (what follows is the settling), and when a sole comes down. */ squares?: number; run?: boolean; arrive?: number; plant?: readonly number[];
  /** She stands with her back to the way: up to the first time she turns to it, from the second time on she turns back. */ turns?: readonly [number, number];
  /** [from, width]: how wide his shade is. */ shadow?: readonly (readonly [number, number])[];
  /** A fall. The light of the blow is in its drawings, from and to: the game adds no white and no star. */ flash?: readonly [number, number];
  /** From here on the drawings lose their own dots, and at the end nothing is left: the game adds no break of its own. */ fade?: number;
  /** The blow comes from behind him: he looks the way it goes. */ back?: boolean;
  /** [from, up]: the stone under him jumps too. */ tile?: readonly (readonly [number, number])[];
}
export const paintedMarks = (sheet: CastSheet, clip: string): PaintedMarks | undefined => sheet.clips[clip]?.painted ? (sheet.marks as Record<string, PaintedMarks | undefined>)[clip] : undefined;
const lastOf = (list: readonly (readonly [number, number])[], ms: number, before: number): number => { let v = before; for (const [at, own] of list) if (at <= ms + .01) v = own; else break; return v; };

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** One movement, ready to be read at any moment. */
export class Reel {
  private readonly at: number[] = [];
  readonly ms: number = 0;
  constructor(readonly clip: CastClip, readonly marks: PaintedMarks = {}) { for (const frame of clip.frames) { this.at.push(this.ms); this.ms += frame[3]; } }
  /** The frame at a moment. `half`: every second drawing only. */
  index(ms: number, half = false): number {
    let t = this.clip.loop ? ((ms % this.ms) + this.ms) % this.ms : ms, i = 0;
    t += .01;
    while (i + 1 < this.at.length && this.at[i + 1] <= t) i++;
    return half && i % 2 ? i - 1 : i;
  }
  start(i: number): number { return this.at[i]; }
  cell(ms: number, half = false): number { return this.clip.frames[this.index(ms, half)][0]; }
  /** Where the foot is in the drawing that shows. It goes on with the next drawing and not between two: a sole that is on the
   *  ground in both then stays on one spot of the board. */
  foot(ms: number, axis: 1 | 2, half = false): number { return this.clip.frames[this.index(ms, half)][axis]; }
  get far(): number { return this.clip.frames.at(-1)![1]; }
  /** How wide his shade is (1 at the start). Undefined: the painter says nothing about it. */
  wide(ms: number): number | undefined { const { shadow } = this.marks; return shadow && lastOf(shadow, ms, shadow[0][1]) / shadow[0][1]; }
  /** The drawings in which she stands with her back to the way, or turns. */
  turning(ms: number): boolean { const { turns } = this.marks; return !!turns && (ms + .01 < turns[0] || ms + .01 >= turns[1]); }
  /** How many dots the stone under him is up. */
  stone(ms: number): number | undefined { const { tile } = this.marks; return tile && lastOf(tile, ms, 0); }
  /** The start of the first frame after `from` that passes the test. */
  first(from: number, test: (frame: CastFrame, next: CastFrame | undefined) => boolean): number | undefined {
    const { frames } = this.clip;
    for (let i = this.index(from); i < frames.length; i++) if (test(frames[i], frames[i + 1])) return this.at[i];
  }
}

/** The parts of one square of walk: he leaves his foot, he is on the next square, the end. */
export function walkOf(reel: Reel) {
  const { far } = reel, there = reel.first(0, f => f[1] >= far - 1) ?? reel.ms;
  let away = 0;
  for (const [i, f] of reel.clip.frames.entries()) if (reel.start(i) < there && f[1] <= 0) away = reel.start(i);
  return { away, there };
}
/** Straight up or down the board a side view cannot take the ground with its soles. A figure that goes at an even speed then takes
 *  it in little hops: he moves between two soles that come down, and rests on them. The others rest there in their own drawing. */
export function hopsOf(reel: Reel, plants: readonly number[] = []): number[] | undefined {
  const { away, there } = walkOf(reel), inside = plants.filter(ms => ms > away + 25 && ms < there - 25);
  let most = 0;
  for (const [i, f] of reel.clip.frames.entries()) if (i && reel.start(i) > away && reel.start(i) <= there) most = Math.max(most, (f[1] - reel.clip.frames[i - 1][1]) / reel.clip.frames[i - 1][3]);
  return inside.length && most * (there - away) < 1.6 * reel.far ? [away, ...inside, there] : undefined;
}
const HOP = 2;

/** A walk over whole squares, or one long bound. `u` is the game's own time from 0 to 1. The last tenth belongs to the foot that lands. */
export function walkAt(reel: Reel, squares: number, u: number, ms: number, stops = false, hops?: readonly number[]) {
  const { away, there } = walkOf(reel), stride = there - away, rest = stops ? 0 : Math.min(reel.ms - there, ms * .1);
  const all = away + stride * squares + rest, t = clamp(u) * all;
  if (t <= away) return { ms: t, along: 0, rate: all / ms };
  const gone = t - away, k = Math.min(squares - 1, Math.floor(gone / stride));
  if (gone >= stride * squares) return { ms: there + gone - stride * squares, along: 1, rate: all / ms };
  const at = away + gone - k * stride;
  if (hops) {
    const now = reel.start(reel.index(at)), i = Math.max(1, hops.findIndex(h => h > now)), a = hops[i - 1], b = hops[i], p = clamp((now - a) / (b - a));
    const from = (a - away) / stride, to = (b - away) / stride, eased = p * p * (3 - 2 * p);
    return { ms: at, along: (k + from + (to - from) * eased) / squares, rate: all / ms, rise: Math.round(HOP * Math.sin(Math.PI * p)) };
  }
  return { ms: at, along: (k + clamp(reel.foot(at, 1) / reel.far)) / squares, rate: all / ms };
}

/** A figure that strikes again can land a little before the middle of the square (the Beast: 8 pixels). */
const NEAR = 9;
/** The least time for the leap of a painted blow, in its own painted time. */
const LEAP_MS = 100;
/** One blow of an attack. A figure that captures three times in one move has three of them in one clip. */
export interface Blow { from: number; back: number; /** the last drawing at the far end of the wind-up: from here a painted one leaps beside him */ go: number; contact: number; leave: number; there: number; settle: number; still: boolean }
export function blowsOf(reel: Reel, contacts: readonly number[]): Blow[] {
  const square = reel.far / contacts.length, still = !(square > 40), blows: Blow[] = [];
  for (const [i, ms] of contacts.entries()) {
    const contact = reel.start(reel.index(ms)), from = i ? blows[i - 1].there : 0;
    if (still) { blows.push({ from, back: from, go: from, contact, leave: contact, there: contact, settle: contact, still }); continue; }
    const hit = reel.foot(contact, 1), goal = (i + 1) * square;
    // The far end of the wind-up: from here he goes to the one he hits.
    let back = from, low = Infinity;
    for (const [k, f] of reel.clip.frames.entries()) { const t = reel.start(k); if (t >= from && t < contact && f[1] <= low) { low = f[1]; back = t; } }
    let go = back;
    for (const [k, f] of reel.clip.frames.entries()) { const t = reel.start(k); if (t >= back && t < contact && f[1] <= low + 2) go = t; }
    const there = reel.first(contact, (f, next) => f[1] >= goal - NEAR && !(next && next[1] > f[1])) ?? reel.ms;
    let leave = contact;
    for (const [k, f] of reel.clip.frames.entries()) { const t = reel.start(k); if (t >= contact && t < there && f[1] <= hit + 4) leave = t; }
    blows.push({ from, back, go: Math.max(back, Math.min(go, contact - LEAP_MS)), contact, leave, there, settle: there, still });
  }
  for (const blow of blows) blow.settle = blows.at(-1)!.settle;
  return blows;
}
/** One square of a sheet, in art pixels. */
const SQUARE = 76;
/** One square of a painted walk. Only the share of the way counts, so his feet stay on the stone of a wider square too. */
const PAINTED_SQUARE = 72;
/** The longest that a taken figure is seen, and the end of it, in which it breaks into its pixels. */
export const FALL_MS = 900, FALL_FLASH_MS = 70, FALL_BREAK_MS = 280;
/** A painted fall is over by then: the flat board does not look longer. */
const PAINTED_FALL_MS = 950;
/** The hold on the hit, the most that the way to the square is hurried for it, and the least hold at any pace. */
const HOLD_MS = 80, HURRY = 1.7, LEAST_MS = 45;
/** The game gives a painted wind-up less time than the painter did. The drawings that lead into the held pose pay for it, down to this part
 * of the time: then the pose is still seen, and the turn still has a frame for each drawing. */
const INTO = .22;
/** A board lifts a leap by its length (`bound`). To the side, one square, it is still this many art pixels high: they come off again there,
 * because the painter drew the height himself. Up, down and across the board he really leaps. */
const SIDE_LEAP = 3.5;
/** After a blow that another one can follow, he stays low for this long before he stands up. */
const NEXT_MS = 160;

/** What a board draws. `x` and `y` are art pixels from the foot, along the look of the sheet and up. */
export interface CastPose {
  cell: number; x: number; y: number;
  /** In a blow: 0 on his own foot, 1 beside the one he hits; then 0 beside him, 1 on the square. */
  near: number; on: number;
  /** He jumps beside the one he hits: 1 at the top. A figure that strikes on the spot needs it, and a painted blow, and only when he stands elsewhere. */
  bound?: number;
  /** The second half of a leap round the one he hits: he looks the other way now. */ round?: boolean;
  /** This drawing turns to the way or back from it (`turns`). Who goes the way he looks at rest has no turn to do: the board shows the standing figure for it. */ turning?: boolean;
  /** A fall: struck white, and how much of him is gone. */
  white: boolean; gone: number;
  /** Painted: how wide his shade is (1 at rest), and how many dots the stone under him is up. */ wide?: number; stone?: number;
}
type Move = { kind: 'walk' | 'tail' | 'hit' | 'act' | 'fall' | 'ready'; reel: Reel; t: number; rate: number; end: number; ground: boolean; rise?: number; /** a painted walk: so many art pixels he is beside the way of the board (his weight) */ sway?: number; /** a painted walk to the side of the board */ aside?: boolean; /** a quiet moment: the finger ends it */ quiet?: boolean; struck?: boolean; /** until this moment he keeps the picture of another one */ low?: { until: number; at: number } }
  | { kind: 'blow'; reel: Reel; blow: Blow; t: number; lead: number; follow: number; /** he does not go to the square before this moment after the contact */ stay: number; /** he strikes from the far side */ round: boolean; landed: boolean; over?: Reel; /** the start of the drawing in which he draws himself in again */ home: number };

/** One figure on the board. */
export class CastPlayer {
  private readonly reels = new Map<string, Reel>();
  private readonly blows = new Map<string, Blow[]>();
  private move?: Move;
  private chosen = false;
  private loop?: { reel: Reel; from: number; ms: number; t: number };
  /** A slow device: every second drawing of a calm loop. A move shows all of its drawings, 30 a second at most. */
  half = false;

  /** `leaps`: the board lifts a figure by the `bound` of his pose. The flat one does not. */
  constructor(readonly sheet: CastSheet, private readonly leaps = true) {
    for (const [name, clip] of Object.entries(sheet.clips)) this.reels.set(name, new Reel(clip, paintedMarks(sheet, name)));
    for (const name of ['attack', 'push', 'bash'] as const) {
      const reel = this.reels.get(name), { contact, release } = sheet.marks[name] ?? {}, at = contact?.length ? contact : release === undefined ? [] : [release];
      if (reel && at.length) this.blows.set(name, blowsOf(reel, at));
    }
    // A king who strikes with his power stays where he is and gives his sign.
    const power = this.reels.get('power'), sign = sheet.marks.power?.sign;
    if (power && sign) this.blows.set('power', blowsOf(power, [sign]));
  }

  get busy(): boolean { return !!this.move; }
  get blowing(): boolean { return this.move?.kind === 'blow'; }
  get falling(): boolean { return this.move?.kind === 'fall'; }
  get taking(): boolean { return this.move?.kind === 'hit'; }
  get acting(): boolean { return this.move?.kind === 'act'; }
  get walking(): boolean { return this.move?.kind === 'walk'; }
  /** He plays a drawn landing: no other dust. */
  get landing(): boolean { return this.move?.kind === 'walk' || this.move?.kind === 'tail'; }
  /** A calm loop (standing or chosen) that a slow beat moves on. */
  get idling(): boolean { return !!this.loop && !this.move; }
  has(name: string): boolean { return this.reels.has(name); }
  /** Keep the fire in time with the King's own drawing. Where there is no painted stamp,
   * his existing stationary power has its own contact frame. Never borrow another King's pose. */
  get firewall(): { clip: 'stamp' | 'power'; contact?: number } {
    const plant = this.sheet.marks.stamp?.plant?.[0];
    return this.has('stamp') && plant !== undefined ? { clip: 'stamp', contact: plant }
      : { clip: 'power', contact: this.has('power') ? this.sheet.marks.power?.sign : undefined };
  }

  /** A walk on the game's clock. Returns how far along he is (0 to 1), or undefined: this figure walks as before. `up`: straight up or down the board. */
  walk(u: number, squares: number, ms: number, ground: boolean, stops: boolean, up = false, running = false): number | undefined {
    const own = ms > 0 ? this.painter(squares, running) : undefined; if (own) return this.stroll(own, u, ms, stops, up);
    const reel = ground ? this.reels.get('step') ?? this.reels.get('leap') : this.reels.get('leap') ?? this.reels.get('step');
    if (!reel || !(ms > 0)) return;
    const { ms: t, along, rate, rise } = walkAt(reel, ground ? squares : 1, u, ms, stops, up && ground ? hopsOf(reel, this.sheet.marks.step?.plant) : undefined);
    this.loop = undefined;
    this.move = u < 1 || stops ? { kind: 'walk', reel, t, rate: 0, end: Infinity, ground, rise } : { kind: 'tail', reel, t, rate: clamp(rate, 1, 1.6), end: reel.ms, ground };
    return along;
  }
  /** The painted walk over just so many squares. */
  private painter(squares: number, running: boolean): Reel | undefined {
    for (const reel of this.reels.values()) if (reel.marks.squares === squares && !!reel.marks.run === running && reel.marks.arrive) return reel;
  }
  /** The time that a painted walk needs until he stands on the square, at the normal pace. Undefined: he has none, and the game keeps its own time. */
  paces(squares: number, running = false): number | undefined { return this.painter(squares, running)?.marks.arrive; }
  /** A flat board replaces the whole figure when a move ends. Let the runner stand up first. */
  get settlingMs(): number { return this.move?.kind === 'tail' ? (this.move.end - this.move.t) / this.move.rate : 0; }
  /** Every drawing has its own time and its own place: no part is repeated, and his height is in the drawings, so the board adds no arc. He is on the square with the
   *  board; the settling comes after it and ends at once when something new begins. Straight up or down the board nobody painted him: there he goes from sole to sole. */
  private stroll(reel: Reel, u: number, ms: number, stops: boolean, up: boolean): number {
    const { arrive = reel.ms, plant } = reel.marks, t = clamp(u) * arrive, { far } = reel, hops = up && !reel.marks.run ? hopsOf(reel, plant) : undefined; // the run already has lift and foot plants on every axis
    let along = reel.foot(t, 1) / far, rise: number | undefined;
    if (hops) {
      const i = Math.max(1, hops.findIndex(h => h > reel.start(reel.index(t)))), a = hops[i - 1], b = hops[i], p = t >= hops.at(-1)! ? 1 : clamp((t - a) / (b - a)), all = hops.at(-1)! - hops[0], from = (a - hops[0]) / all, to = (b - hops[0]) / all;
      along = p >= 1 && t >= hops.at(-1)! ? 1 : from + (to - from) * p * p * (3 - 2 * p); rise = Math.round(HOP * Math.sin(Math.PI * p));
    }
    const on = u >= 1 ? 1 : clamp(along), sway = up ? 0 : (reel.foot(t, 1) / far - on) * far * SQUARE / PAINTED_SQUARE;
    const was = this.move?.kind === 'walk' && this.move.reel === reel && this.move.t <= t ? this.move.t : -1; this.tread(reel, was, t);
    this.loop = undefined;
    this.move = u < 1 || stops ? { kind: 'walk', reel, t, rate: 0, end: Infinity, ground: true, rise, sway } : { kind: 'tail', reel, t, rate: clamp(arrive / ms, 1, 1.82), end: reel.ms, ground: true, aside: !up };
    return on;
  }
  private trod = 0;
  private tread(reel: Reel, from: number, to: number): void { for (const ms of reel.marks.plant ?? []) if (ms > from && ms <= to) this.trod++; }
  /** The guard can plant two feet in one display frame. Count both. */
  get contacts(): number { const { trod } = this; this.trod = 0; return trod; }
  get stepped(): boolean { return this.contacts > 0; }
  /** A blow: `lead` to the contact, `follow` from there to the square. `stationary`: he stays on his own square. `push`: he pushes, and takes nothing.
   * `stay`: he waits so long after the contact before he goes to the square, so that the one he hit is seen.
   * `round`: a painted leap goes round the other one, and he turns in the air (`CastPose.round`).
   * False: this figure strikes as before. */
  strike(lead: number, follow: number, turn: number, stationary: boolean, push = false, stay = 0, round = false): boolean {
    const name = push ? this.reels.has('push') ? 'push' : 'bash' : stationary && !this.blows.get('attack')?.[0].still ? 'power' : 'attack', reel = this.reels.get(name), blows = this.blows.get(name);
    const blow = blows?.[Math.min(turn, blows.length - 1)], over = blow?.still && !stationary ? this.reels.get('step') : undefined;
    if (!reel || !blow || !blow.still && stationary || blow.still && !stationary && !over) return false;
    this.loop = undefined;
    this.move = { kind: 'blow', reel, blow, t: 0, lead: Math.max(1, lead), follow: Math.max(1, follow), stay: Math.min(stay, follow - 1), round, landed: false, over, home: over ? this.home(reel, blow.contact) : 0 };
    return true;
  }
  /** A painted blow beside the one he hits brings its own time to the contact, how far he reaches behind his foot there, and when the medal
   * may leave (ms after the contact, when he is on the square after `follow`). Undefined: he has none, and the game keeps its own. */
  painted(turn = 0): { windup: number; behind: number; medal(follow: number): number | undefined } | undefined {
    const reel = this.reels.get('attack'), blows = this.blows.get('attack'), blow = blows?.[Math.min(turn, blows.length - 1)];
    if (!reel?.clip.painted || !blow || blow.still) return;
    const { contact, there } = blow, { medal } = reel.clip;
    const behind = Math.max(...reel.clip.frames.filter((_, i) => reel.start(i) >= contact && reel.start(i) <= blow.leave).map(f => this.sheet.cells[f[0]][4]));
    return { windup: contact - blow.from, behind, medal: follow => medal === undefined ? undefined : medal < there ? (medal - contact) * follow / (there - contact) : follow + medal - there };
  }
  /** How far he reaches before the middle of the taken square on his way onto it, and there, in art pixels: the one he hit has to be out of it. */
  front(turn = 0): number {
    const { cells, rest } = this.sheet, reel = this.reels.get('attack'), blows = this.blows.get('attack'), blow = blows?.[Math.min(turn, blows.length - 1)], stands = cells[rest][2] - cells[rest][4];
    if (!reel || !blow || blow.still) return stands;
    const goal = reel.foot(blow.there, 1); return Math.max(stands, ...reel.clip.frames.filter((_, i) => reel.start(i) > blow.leave && reel.start(i) <= blow.settle).map(([cell, x]) => x - goal + cells[cell][2] - cells[cell][4]));
  }
  /** He leaps past the one he hits, and strikes from the far side. */
  get rounds(): boolean { return this.move?.kind === 'blow' && this.move.round; }
  /** How far beside the one he hits he would stand at the contact of his attack, in art pixels. */
  reachOf(turn = 0): number { const reel = this.reels.get('attack')!, blows = this.blows.get('attack')!, blow = blows[Math.min(turn, blows.length - 1)]; return SQUARE - (reel.foot(blow.contact, 1) - reel.foot(blow.from, 1)); }
  /** His painted fall. */
  get falls(): boolean { return !!this.reels.get('fall')?.clip.painted; }
  /** The light of the blow is painted in his fall: no star, no white and no held picture beside it. */
  get lit(): boolean { return !!this.reels.get('fall')?.marks.flash; }
  /** He is on his square, and the end of his painted blow still plays. */
  get ending(): boolean { return this.move?.kind === 'tail' && !!this.move.reel.clip.painted; }
  /** His walk ends with him turned back to his own side: the board does not turn him again. */
  get returns(): boolean { return this.move?.kind === 'tail' && !!this.move.reel.marks.turns; }
  /** After a lunge from his own square: the drawing that is so much narrower than the one before it. */
  private home(reel: Reel, contact: number): number {
    const { cells } = this.sheet, { frames } = reel.clip; let at = reel.ms, most = 0;
    for (let i = reel.index(contact) + 1; i < frames.length; i++) { const less = cells[frames[i - 1][0]][2] - cells[frames[i][0]][2]; if (less > most) { most = less; at = reel.start(i); } }
    return at;
  }
  /** What his blow does to the one who is hit, `ms` after the contact: a cell that counts from that one's foot. */
  burst(ms: number): number | undefined {
    const reel = this.reels.get('burst'), t = ms - (this.sheet.marks.burst?.from ?? 0);
    return reel && t >= 0 && t < reel.ms ? reel.cell(t) : undefined;
  }
  /** One moment of a movement whose clock is the board's: a king who wins or loses. Before its time he stands. */
  at(name: string, ms: number): CastPose | undefined {
    const reel = this.reels.get(name), t = reel && clamp(ms, 0, reel.ms - .02);
    return reel && { cell: ms < 0 ? this.sheet.rest : reel.cell(t!), x: reel.foot(t!, 1), y: reel.foot(t!, 2), near: 0, on: 0, white: false, gone: 0 };
  }
  /** How far beside the one he hits he stands at the contact, in art pixels. Undefined: he strikes from his own square. */
  get reach(): number | undefined { const { move } = this; return move?.kind !== 'blow' || move.blow.still ? undefined : SQUARE - (move.reel.foot(move.blow.contact, 1) - move.reel.foot(move.blow.from, 1)); }
  /** A movement of his own on his square: an exchange, a power, a warning. It takes `ms`, or its own time. */
  act(name: string, ms?: number, quiet = false): boolean {
    const reel = this.reels.get(name); if (!reel || this.move && this.move.kind !== 'tail' && this.move.kind !== 'ready') return false;
    this.loop = undefined; this.move = { kind: 'act', reel, t: 0, rate: ms ? reel.ms / ms : 1, end: reel.ms, ground: true, quiet }; return true;
  }
  /** Learn only the late quiet acts. A move keeps the matching set of attacks, walks and falls. */
  learnIdle(sheet: CastSheet): void {
    for (const name of ['idle', 'idle-2']) if (sheet.clips[name]) this.reels.set(name, new Reel(sheet.clips[name], paintedMarks(sheet, name)));
  }
  /** A quiet moment of his own, when nobody moves (the clip `idle`). Who has more than one (`idle-2`) does them in turn. */
  muse(turn = 0): boolean { const ways = ['idle', 'idle-2'].filter(way => this.has(way)); return ways.length > 0 && !this.chosen && !this.move && this.act(ways[turn % ways.length], undefined, true); }
  get musing(): boolean { return this.move?.kind === 'act' && !!this.move.quiet; }
  /** Time to the next drawn frame. Sleep through a held pose. */
  get museWait(): number {
    const move = this.move;
    if (move?.kind !== 'act' || !move.quiet) return 0;
    const { reel, t, end } = move;
    const at = reel.index(t), frames = reel.clip.frames;
    let next = at + 1;
    while (next < frames.length && frames[next][0] === frames[at][0]) next++;
    return Math.max(1, Math.ceil((reel.start(next) ?? end) - t));
  }
  /** The finger, or a move: his quiet moment is over at once. */
  wakes(): boolean { if (!this.musing) return false; this.move = undefined; return true; }
  /** The player has him in his hand. */
  get picked(): boolean { return this.chosen; }
  /** The game's own contact. */
  contact(): void { if (this.move?.kind === 'blow' && !this.move.landed) { this.move.landed = true; this.move.t = 0; } }
  /** He takes a blow and stays. */
  hit(rate = 1): boolean {
    const reel = this.reels.get('hit'); if (!reel) return false;
    this.loop = undefined; this.move = { kind: 'hit', reel, t: 0, rate, end: reel.ms, ground: true }; return true;
  }
  /** He is taken. `rate`: the game's pace. `within`: nobody struck him; he gives himself up, and all of it takes this time. */
  fall(rate = 1, within?: number): boolean {
    // Who gives himself up was not struck: his painted fall begins with the light of a blow, so he keeps the fall of before for this.
    const reel = (within ? this.reels.get('leave') : undefined) ?? this.reels.get('fall'); if (!reel) return false;
    const own = !within && reel.marks.fade !== undefined;
    const end = reel.clip.painted ? reel.ms : Math.min(FALL_MS, reel.ms);
    this.loop = undefined;
    this.move = { kind: 'fall', reel, t: 0, rate: own ? 1 : within ? Math.max(1, end / within) : reel.clip.painted ? Math.max(rate, end / PAINTED_FALL_MS) : rate, end: within ? Math.max(end, within) : end, ground: true, struck: !within };
    return true;
  }
  /** Somebody uncovers his square soon: a fall that still plays is over within `ms`. */
  hasten(ms: number): void { const { move } = this; if (move?.kind === 'fall') move.rate = Math.max(move.rate, (move.end - move.t) / Math.max(1, ms)); }
  /** Chosen by the player, or put down again. `still`: only the pose, no movement. */
  ready(on: boolean, still = false): void {
    if (on === this.chosen) return;
    this.chosen = on;
    // The finger wins over a calm loop and over a sign of his own. Put down, he goes back the way he came, quicker.
    const posed = this.move?.kind === 'ready' ? this.move.t : this.loop ? this.loop.from : 0;
    this.loop = undefined; if (this.move?.kind === 'ready' || this.move?.kind === 'act') this.move = undefined;
    if (!on && !still && !this.move && posed > 0) this.move = { kind: 'ready', reel: this.reels.get('ready')!, t: posed, rate: -2.5, end: Infinity, ground: true };
    if (on && !this.move) this.pose_(still);
  }
  private pose_(still = false): void {
    const reel = this.reels.get('ready'); if (!reel) return;
    const [from, to] = this.readyLoop(reel);
    if (still) this.loop = { reel, from, ms: 0, t: 0 };
    else { this.move = { kind: 'ready', reel, t: 0, rate: 1, end: from, ground: true }; this.loop = { reel, from, ms: to - from, t: 0 }; }
  }
  private readyLoop(reel: Reel): [number, number] {
    const loop = this.sheet.marks.ready?.loop;
    return typeof loop === 'number' ? [loop, reel.ms] : loop ? [loop[0], Math.min(loop[1], reel.ms)] : [reel.start(reel.clip.frames.length - 1), reel.ms];
  }
  /** He has already held the opening still on the board. Keep at most one beat of it when staggering figures. */
  stand(lead = Infinity): void {
    const reel = this.reels.get('stand');
    if (!reel || this.move || this.loop || this.chosen) return;
    const first = reel.first(0, frame => frame[0] !== this.sheet.rest) ?? 0;
    this.loop = { reel, from: 0, ms: reel.ms, t: Math.max(0, first - lead) };
  }
  get standing(): boolean { return !!this.loop && !this.chosen && !this.move; }
  /** The slow beat of the calm loops. True when another drawing shows. `once`: a standing loop ends after one turn. */
  beat(ms: number): boolean {
    const { loop } = this; if (!loop || this.move) return false;
    const frame = () => this.chosen ? loop.reel.index(loop.from + loop.t, this.half) : loop.reel.cell(loop.from + loop.t, this.half);
    const before = frame(); loop.t += ms;
    if (loop.t >= loop.ms) { if (!this.chosen) { this.loop = undefined; return before !== this.sheet.rest; } loop.t = loop.ms ? loop.t % loop.ms : 0; }
    return frame() !== before;
  }
  /** Movement is off now: a calm loop ends at once, and a chosen figure keeps one pose. True when another drawing shows. */
  rest(): boolean { if (this.wakes()) return true; const { loop } = this; if (!loop || !loop.ms) return false; if (this.chosen) { loop.t = loop.ms = 0; } else this.loop = undefined; return true; }
  /** Time passes. True while a movement still has to be drawn. */
  update(ms: number): boolean {
    const { move } = this; if (!move) return false;
    if (move.kind === 'blow') { move.t += ms; return true; }
    if (move.kind === 'walk') return true;
    const was = move.t; move.t += ms * move.rate; if (move.kind === 'tail') this.tread(move.reel, was, move.t);
    if (move.t >= move.end || move.t <= 0 && move.rate < 0) { this.move = undefined; if (this.chosen && !this.loop) this.pose_(); }
    return true;
  }
  /** The game says that this blow is over and he is on his square. `within`: something else begins so soon that he hurries. */
  settle(within = Infinity): void {
    if (this.move?.kind !== 'blow') return;
    const { reel, blow, t, follow, over, stay } = this.move, hurry = (left: number) => within < left ? Math.min(2.2, left / Math.max(1, within)) : 1;
    if (over) { const at = this.stepOver(this.move, over).t; this.move = { kind: 'tail', reel: over, t: at, rate: hurry(over.ms - at), end: over.ms, ground: true }; return; }
    const at = this.after(reel, blow, t, follow, stay).t;
    // A painted end keeps the pace of his way.
    this.move = { kind: 'tail', reel, t: at, rate: Math.max(hurry(reel.ms - at), reel.clip.painted ? clamp((blow.there - blow.contact) / follow, 1, 1.8) : 1), end: reel.ms, ground: true, low: { until: blow.settle, at: blow.there } };
  }
  /** How long his own blow still plays when he is on the square. A painted one has its own ending: no other one comes after it. */
  get tail(): number {
    const blow = this.blows.get('attack')?.at(-1), step = this.reels.get('step');
    if (this.reels.get('attack')?.clip.painted) return Infinity;
    return !blow ? 0 : !blow.still ? this.reels.get('attack')!.ms - blow.settle : step ? step.ms - walkOf(step).there : 0;
  }
  /** The game cuts everything short. A chosen figure stays chosen. */
  cancel(): void { this.move = undefined; if (!this.chosen) this.loop = undefined; else if (!this.loop) this.pose_(); }

  /** The moment of a painted wind-up, `t` after its start. */
  private wind({ from, back, contact }: Blow, t: number, lead: number): number {
    const into = Math.min(lead * (back - from) / (contact - from), Math.max(INTO * lead, lead - (contact - back)));
    return t < into ? from + (back - from) * t / into : back + (contact - back) * (t - into) / (lead - into);
  }
  /** After the contact: hold, go to the square, settle. */
  private after(reel: Reel, blow: Blow, t: number, follow: number, stay = 0): { t: number; on: number } {
    if (blow.still) return { t: blow.contact + t, on: 0 };
    if (reel.clip.painted) {
      // From the contact to the square in the painted times, all of them longer or shorter by one measure: his feet and his way are one drawing.
      const at = blow.contact + t * (blow.there - blow.contact) / follow;
      return t >= follow ? { t: blow.there + t - follow, on: 2 } : { t: at, on: Number(at >= blow.leave) };
    }
    const hold = blow.leave - blow.contact, way = blow.there - blow.leave;
    if (stay) {
      // The blow plays out, he holds the last drawing of it, and then he goes.
      const go = Math.max(1, Math.min(way, follow - stay));
      if (t < stay) return { t: Math.min(blow.contact + t, blow.leave), on: 0 };
      return t < stay + go ? { t: blow.leave + (t - stay) * way / go, on: 1 } : { t: blow.settle + t - stay - go - (blow.there < blow.settle ? NEXT_MS : 0), on: 2 };
    }
    // First the hold gets shorter, then he hurries. The picture of the blow always shows.
    const go = Math.min(way, Math.max(way / HURRY, follow - Math.min(hold, HOLD_MS)), Math.max(1, follow - Math.min(hold, LEAST_MS))), wait = Math.max(0, Math.min(hold, follow - go));
    if (t < wait) return { t: blow.contact + t, on: 0 };
    if (t < wait + go) return { t: blow.leave + (t - wait) * way / go, on: 1 };
    return { t: blow.settle + t - wait - go - (blow.there < blow.settle ? NEXT_MS : 0), on: 2 };
  }

  /** After a contact from his own square: the blow holds, he draws himself in, then he takes one step onto the square. */
  private stepOver({ reel, blow, home, t, follow, stay }: Extract<Move, { kind: 'blow' }>, step: Reel): { t: number; on: number; held: boolean } {
    const { away, there } = walkOf(step), back = clamp(follow * .22, 0, 90), wait = stay ? Math.max(LEAST_MS, stay - back) : clamp(follow * .3, LEAST_MS, 120), go = Math.max(1, follow - wait - back);
    if (t < wait) return { t: stay ? Math.min(blow.contact + t, Math.max(blow.contact, home - 1)) : blow.contact + t, on: 0, held: true };
    // The last drawing of the lunge, and the first three after it.
    const from = reel.start(Math.max(0, reel.index(home) - 1)), all = Math.min(4 * 33, reel.ms - from);
    if (t < wait + back) return { t: from + (t - wait) / back * all, on: 0, held: true };
    const at = away + Math.min(1, (t - wait - back) / go) * (there - away) + Math.max(0, t - follow);
    return { t: at, on: clamp(step.foot(at, 1) / step.far), held: false };
  }

  pose(): CastPose | undefined {
    const { move, loop, half } = this, still: Pick<CastPose, 'near' | 'on' | 'white' | 'gone' | 'round'> = { near: 0, on: 0, white: false, gone: 0 };
    if (!move) {
      if (loop) {
        const at = loop.from + loop.t;
        // Only the chosen pose can lift the figure. A standing loop keeps its planted pivot.
        return { cell: loop.reel.cell(at, half), x: this.chosen ? loop.reel.foot(at, 1, half) : 0, y: this.chosen ? loop.reel.foot(at, 2, half) : 0, ...still };
      }
      return this.chosen ? undefined : { cell: this.sheet.rest, x: 0, y: 0, ...still };
    }
    const { reel } = move;
    if (move.kind === 'blow') {
      const { blow, lead, follow, landed, over } = move, { from, back, contact } = blow;
      if (over) {
        // On his own feet, and beside the other one in time. The jump is over before the blow comes down.
        const u = landed ? 1 : clamp((move.t / lead - .12) / .6), near = u * u * (3 - 2 * u);
        const { t: at, on, held } = landed ? this.stepOver(move, over) : { t: Math.min(contact - .02, contact * move.t / lead), on: 0, held: true };
        if (held) return { ...still, cell: reel.cell(at), x: reel.foot(at, 1), y: reel.foot(at, 2), near, bound: 4 * u * (1 - u) };
        return { ...still, cell: over.cell(at), x: 0, y: over.foot(at, 2), near, on, turning: over.turning(at) || undefined };
      }
      if (!landed) {
        const painted = reel.clip.painted && !blow.still, at = Math.min(contact - .02, painted ? this.wind(blow, move.t, lead) : from + (contact - from) * move.t / lead), x = reel.foot(at, 1), start = reel.foot(from, 1);
        const cell = reel.cell(at), y = reel.foot(at, 2);
        // A painted blow holds its pose where she stands. In the last drawing of it she leaves the ground, and she turns in the air on her
        // way beside him. To the side it is the painted foot, dot for dot, whatever `near` is.
        if (painted) {
          const near = clamp((at - blow.go) / (contact - blow.go)), bound = this.leaps ? 4 * near * (1 - near) : 0, air = { ...still, cell, y: y - SIDE_LEAP * bound, near, bound };
          if (!move.round) return { ...air, x: x - start - near * (reel.foot(contact, 1) - start) };
          // Round the other one: the way is the game's alone, and he turns with the first drawing after its middle.
          return { ...air, x: near ? (reel.foot(blow.go, 1) - start) * (1 - near) : x - start, round: reel.start(reel.index(at)) >= (blow.go + contact) / 2 };
        }
        if (blow.still || at < back) return { ...still, cell, x: x - start, y };
        const low = reel.foot(back, 1), near = clamp((x - low) / Math.max(1, reel.foot(contact, 1) - low));
        return { ...still, cell, x: (low - start) * (1 - near), y, near };
      }
      const { t: then, on } = this.after(reel, blow, move.t, follow, move.stay), at = on === 2 && then < blow.settle ? blow.there : then, cell = reel.cell(at), y = reel.foot(at, 2), x = reel.foot(at, 1);
      if (move.round) still.round = true;
      if (blow.still) return { ...still, cell, x, y, near: 1 };
      if (on === 2) return { ...still, cell, x: 0, y, near: 1, on: 1 };
      const a = reel.foot(blow.leave, 1), b = reel.foot(blow.there, 1);
      const hit = reel.foot(contact, 1), gone = on ? clamp((x - a) / (b - a)) : 0;
      return { ...still, cell, x: on ? (a - hit) * (1 - gone) : x - hit, y, near: 1, on: gone };
    }
    const { t, end } = move, fall = move.kind === 'fall';
    const at = Math.min(move.low && t < move.low.until ? move.low.at : t, reel.ms - .02);
    const { marks } = reel, x = move.sway ?? (move.aside ? (reel.foot(at, 1) - reel.far) * SQUARE / PAINTED_SQUARE : move.kind === 'walk' || move.kind === 'tail' ? 0 : reel.foot(at, 1));
    return { ...still, cell: reel.cell(at), x, turning: reel.turning(at) || undefined, wide: reel.wide(at), stone: reel.stone(at), y: move.ground ? reel.foot(at, 2) + (move.rise ?? 0) : 0,
      white: !!move.struck && !marks.flash && t < FALL_FLASH_MS, gone: fall && marks.fade === undefined ? clamp((t - end + FALL_BREAK_MS) / FALL_BREAK_MS) : 0 };
  }
  /** Which way a taken or a pushed figure goes in its own drawing: 1 along its look, -1 back, 0 neither. */
  push(kind: 'hit' | 'fall'): number {
    const reel = this.reels.get(kind), far = reel?.far ?? 0; if (kind === 'fall' && reel?.marks.fade !== undefined) return reel.marks.back ? 1 : -1;
    return Math.abs(far) > 2 ? Math.sign(far) : this.sheet.marks[kind]?.from === 'front' ? -1 : 0;
  }
}
