// What each power draws, and when. Three stages in each one: a wind-up before the contact, one strong shape on it, and a
// quick clean end. The drawings are the approved `fx-*` cells; loose grains are plain blocks. Sizes are art pixels.
import type { PixelInk, Look } from './PixelInk';
import type { Body, Cast, PixelPowers, Spot } from './PixelPowers';
import type { Glide } from './PixelStage';
import type { PaperBoardScene } from './PaperBoardScene';
import { cells } from './PixelGrid';
import { colorOf } from '../../rules/engine';
import { BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle } from './types';

const STRAIGHT = { x: 0, z: 0 };
export type CoverKind = 'freeze' | 'ward' | 'firewall' | 'light';
interface Flight {
  cast: Cast; glide: Glide; piece: PaperPieceHandle; other?: PaperPieceHandle; pace: number; scene: PaperBoardScene;
  /** Report how far the flight is (0 to 1) while the curve runs. */
  drive(curve: (u: number) => number): (u: number) => number;
  /** False after a tap or an undo: start no other movement. */
  live(): boolean;
}
export interface Scene {
  /** How long the end lasts after the contact. */
  life: number;
  draw(c: Cast, p: PixelPowers): void;
  /** The board's own events of the contact: a kick, a tile that dips. */
  land?(c: Cast, scene: PaperBoardScene): void;
  /** The power moves its figure itself. */
  fly?(f: Flight): Promise<void>;
  /** The top of a flight that ends in a blow, in squares. */
  high?: number;
  /** The figure stays and throws: milliseconds to the contact. */
  throws?: number;
  /** A quicker walk: a part of the normal time. */
  dash?: number;
  /** Leave a mark each time the figure has gone this far, in squares. */
  gap?: number;
  /** Only the first of the moves that this card gives. */
  first?: boolean;
  /** The clocks of the one clear picture for a player who wants no movement. */
  still?: readonly [t: number, h: number];
}

// ---- small tools ----------------------------------------------------------------------------------------------------
type Reel = readonly (readonly [frame: number, ms: number])[];
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The frame of a reel at `ms`; -1 before it starts and after its end. */
export function frameOf(reel: Reel, ms: number): number {
  if (ms < 0) return -1;
  for (const [frame, long] of reel) { if (ms < long) return frame; ms -= long; }
  return -1;
}
function play(ink: PixelInk, name: string, reel: Reel, ms: number, x = 0, y = 0, flip = false, gone = 0): void {
  const i = frameOf(reel, ms);
  if (i >= 0) ink.stamp(`fx-${name}-${i}`, x, y, flip, gone);
}
const HOLD = 1e9;
/** The floor patches are drawn from the foot line up. Here they lie round the foot, as its shade does. */
const LIE = -7;
const lie = (ink: PixelInk, name: string, reel: Reel, ms: number, gone = 0, flip = false) => play(ink, name, reel, ms, 0, LIE, flip, gone);
/** A patch on the floor that opens and closes in one breath. */
const RING: Reel = [[0, 40], [1, 50], [2, 80], [3, 80], [4, 90], [5, 80]];
const OPEN: Reel = [[0, 50], [1, 50], [2, 110], [3, HOLD]], SHUT: Reel = [[4, 80], [5, 80]];
const pool = (ink: PixelInk, name: string, ms: number, shut: number) => lie(ink, name, ms < shut ? OPEN : SHUT, ms < shut ? ms : ms - shut);
/** A grain with a dark edge, so it reads on a light and on a dark square. */
function grain(ink: PixelInk, x: number, y: number, size: number, colour: string, edge: string): void {
  x = Math.round(x); y = Math.round(y);
  ink.block(x - 1, y - 1, size + 2, size + 2, edge);
  ink.block(x, y, size, size, colour);
}
/** The way from one spot to another, in art pixels. */
const between = (p: PixelPowers, a: Spot, b: Spot) => ({ x: (b.x - a.x) / p.stage.zoom, y: (b.y - a.y) / p.stage.zoom });
/** Two puffs run out to the sides of a foot. */
function puffs(p: PixelPowers, at: Spot, ms: number, far = 20, big = true): void {
  const reel: Reel = big ? [[1, 40], [2, 50], [3, 50], [4, 80], [5, 60]] : [[1, 60], [4, 70], [5, 60]];
  if (ms < 0) return;
  for (const side of [-1, 1]) play(p.layers.near(at, 2), 'quake-dust', reel, ms, side * Math.round(far + 10 * ease(ms / 200)), 0, side < 0);
}
const tall = (body: Body) => cells[body.frame][3];
/** Copies of the figure stay behind it and break up. They never cover the figure itself. */
function echoes(c: Cast, p: PixelPowers, look: Look): void {
  const mine = c.me?.root.position.z ?? 0;
  c.trail.forEach((m, i) => {
    const gone = 2 + Math.floor((c.t - m.t) / 45), at = p.spot(m.at.x, m.at.z, m.at.y);
    if (!i && c.t - m.t < 60 || gone >= 8) return;
    p.layers.near({ ...at, at: { ...at.at, y: 0, z: Math.min(at.at.z, mine) } }, -1 - gone).stamp(m.frame, 0, 0, m.left, gone, look);
  });
}
/** The contact drives the tile down and the view a little along the way. */
const thud = (dip: number, kick: number) => (c: Cast, scene: PaperBoardScene) => {
  const a = squareToWorld(c.from, scene.flipped), b = squareToWorld(c.target, scene.flipped);
  scene.pulseTileDip(c.target, dip);
  scene.kickCamera(kick, b.x - a.x, b.z - a.z);
};
/** The victim takes the colour of the blow and breaks up in it. */
function burnUp(c: Cast, p: PixelPowers, look: Look): void {
  if (!c.victim || c.h < 0 || c.h > 390) return;
  // The falling card leaves its square; its drawing stays there. So it keeps the depth of the square.
  p.dress(c.victim, c.h < 70 ? 'white' : look, Math.floor(clamp((c.h - 90) / 300) * 8), undefined, p.square(c.target));
}
const FIRE = ['#fffbe0', '#ffd24a', '#ff8a1e', '#d63a16'], EMBER = '#4a1420';
const ICE = ['#c4fff6', '#44d8e0'], FROST = '#15304a';
const GOLD = ['#fffdeb', '#f5b838'], BRONZE = '#6e3f14';

// ---- covers -----------------------------------------------------------------------------------------------------------
const CRYSTALS: Reel = [[0, 40], [1, 45], [2, 60], [3, 150], [4, HOLD]], WALL: Reel = [[0, 50], [1, 70], [2, 110], [3, HOLD]];
/** A small pawn on a light plate: only a pawn can still capture here. */
const PAWN = ['  ##  ', ' #### ', '  ##  ', '  ##  ', ' #### ', '######'];
function pawnSign(ink: PixelInk, x: number, y: number): void {
  ink.block(x - 5, y, 12, 10, '#3a2618'); ink.block(x - 4, y - 1, 10, 12, '#3a2618');
  ink.block(x - 4, y, 10, 10, '#f6ecd6');
  PAWN.forEach((row, i) => { const from = row.indexOf('#'); ink.block(x - 2 + from, y + 7 - i, row.trim().length, 1, '#3a2618'); });
}
/** Ice, a wall, fire or light round one figure: `ms` since it started, `free` since it ended (or -1). */
export function coverOn(p: PixelPowers, kind: CoverKind, body: Body, ms: number, free: number, pawn = false): void {
  const at = p.foot(body), floor = p.under(body), front = p.layers.near(at, 1), m = free < 0 ? 0 : clamp(free / 300);
  if (kind === 'light') {
    // One quiet ring on the floor. It opens once, then it stands still.
    p.layers.floor(floor).stamp(`fx-light-pool-${free >= 0 ? 5 : ms < 60 ? 1 : ms < 140 ? 2 : 4}`, 0, LIE, false, Math.floor(m * 8));
    if (pawn && free < 0 && ms > 140) pawnSign(p.layers.near(at, 3), 17, -9);
    return;
  }
  if (kind === 'firewall') {
    const flame = ms < 70 ? 0 : ms < 150 ? 1 : 2 + (ms < 700 ? Math.floor(ms / 110) : p.stage.beat + (body.square & 7)) % 3;
    front.stamp(`fx-firewall-${m > .3 ? 5 : m ? 1 : flame}`, 0, 0, false, m > .5 ? Math.floor((m - .5) * 16) : 0);
    if (free < 0 && ms > 60 && ms < 130) p.dress(body, 'gold');
    return;
  }
  p.layers.floor(floor).stamp(`fx-freeze-floor-${m > .3 ? 5 : ms < 40 ? 2 : 3}`, 0, LIE, false, Math.floor(m * 8));
  if (kind === 'ward') {
    front.stamp(`fx-icewall-${m > .5 ? 5 : m ? 4 : frameOf(WALL, ms)}`, 0, 0, false, m > .7 ? Math.floor((m - .7) / .3 * 8) : 0);
    if (free < 0 && ms > 110 && ms < 180) p.dress(body, 'white');
    return;
  }
  // The ice climbs from the feet to the head, and the figure does not breathe in it.
  if (free < 0) body.stepping = 0;
  if (free < 0 && ms < 50) p.dress(body, 'white');
  else if (m < .3) p.dress(body, 'ice', 0, free < 0 ? Math.ceil(tall(body) * clamp((ms - 20) / 150)) : undefined);
  if (m < .3) front.stamp(`fx-freeze-grow-${m ? 5 : frameOf(CRYSTALS, ms)}`);
  else front.stamp(`fx-freeze-burst-${m < .65 ? 5 : 6}`, 0, 31, false, m > .8 ? 4 : 0);
}

// ---- the powers ------------------------------------------------------------------------------------------------------
/** From the caster's hand (or from all sides, for a card) to the body of the target: hard grains of one colour. */
function stream(c: Cast, p: PixelPowers, to: Spot, arrive: number, inks: readonly string[], edge: string): void {
  if (c.t >= arrive) return;
  const hand = c.hand && c.hand !== c.other ? p.foot(c.hand) : undefined, ink = p.layers.air(to), n = c.few ? 8 : 14;
  const way = hand && between(p, to, hand), far = way ? Math.hypot(way.x, way.y) : 0;
  if (way && far > 60) {
    const k = clamp(c.t / arrive), u = k * k * (3 - 2 * k);
    ink.stamp(`fx-freeze-burst-${c.t < 40 ? 0 : 1}`, way.x * (1 - u), mix(way.y + 44, 30, u) + 16 * Math.sin(Math.PI * u), Math.floor(c.t / 50) % 2 > 0);
  }
  for (let i = 0; i < n; i++) {
    if (way && far > 60) {
      const k = clamp((c.t - 8 - i * 6) / arrive), u = k * k * (3 - 2 * k), swing = Math.sin(k * 6 + i * 2.4) * (3 + i * .5) * (1 - u);
      if (k <= 0 || k >= 1) continue;
      grain(ink, way.x * (1 - u) - way.y / far * swing, mix(way.y + 44, 30, u) + way.x / far * swing + 16 * Math.sin(Math.PI * u), i % 3 ? 2 : 4, inks[i % inks.length], edge);
    } else {
      const k = clamp((c.t - i % 5 * 18) / (arrive - 72)), turn = i * 2.4 + 1.7 * k, r = 48 * (1 - k * k) + 4;
      if (k <= 0 || k >= 1) continue;
      grain(ink, Math.cos(turn) * r, Math.max(2, 31 + Math.sin(turn) * r * .8), i % 3 ? 3 : 4, inks[i % inks.length], edge);
    }
  }
}

const freeze: Scene = {
  life: 700, still: [900, 900],
  draw(c, p) {
    const HIT = 250, at = c.other ? p.foot(c.other) : p.square(c.to), ms = c.t - HIT;
    if (ms < 0) {
      lie(p.layers.floor(at), 'freeze-floor', [[0, 90], [1, 90], [2, 90]], c.t - 40);
      stream(c, p, at, HIT, ICE, FROST);
    }
    // One star of ice on the hit; its points fly out and fall.
    play(p.layers.air(at), 'freeze-burst', [[0, 40], [1, 40], [2, 70], [3, 60], [4, 60], [5, 70], [6, 70]], c.t - HIT + 70, 0, 31);
  },
};
const iceWall: Scene = {
  life: 700, still: [900, 900],
  draw(c, p) {
    const at = p.square(c.from);
    if (c.t < 200) lie(p.layers.floor(at), 'freeze-floor', [[0, 60], [1, 60], [2, 80]], c.t - 20);
    c.other = undefined;
    if (c.hand !== c.me) stream(c, p, at, 200, ICE, FROST);
  },
};
/** The army of the king who casts. */
const before = (c: Cast, p: PixelPowers) => [...p.bodies()].filter(b => colorOf(b.pieceCode) === colorOf(c.king!.pieceCode));
const firewall: Scene = {
  life: 700, first: true, still: [900, 900],
  draw(c, p) {
    // The fire starts at the king and runs out along the floor to every piece of his army.
    const king = c.king ?? c.me;
    if (!king) return;
    const at = p.under(king), ink = p.layers.floor(at);
    lie(ink, 'burn-scorch', [[0, 40], [1, 40], [2, 90], [3, 90], [4, 90], [5, 90]], c.t);
    const side = c.king ? before(c, p) : [];
    for (const body of side) {
      const to = p.under(body), way = between(p, at, to), far = Math.max(Math.abs(to.at.x - at.at.x), Math.abs(to.at.z - at.at.z)) / TILE_SIZE;
      if (far < .5) continue;
      for (const [late, name] of [[0, 'burn-column-1'], [55, 'burn-column-0'], [100, 'burn-column-7']] as const) {
        const u = (c.t - 50 - late) / (45 * far);
        if (u > 0 && u < 1) p.layers.near(p.spot(mix(at.at.x, to.at.x, u), mix(at.at.z, to.at.z, u)), -1).stamp(`fx-${name}`, 0, 0, way.x < 0);
      }
    }
  },
};

const strike: Scene = {
  life: 420, gap: .3, still: [600, 90], high: .12, land: thud(.03, .5),
  async fly({ cast, glide, piece, pace, drive }) {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 400 * pace, .1 * TILE_SIZE, 0, STRAIGHT, drive(u => u * u * (2.2 - 1.2 * u)));
  },
  draw(c, p) {
    const from = p.square(c.from);
    lie(p.layers.floor(from), 'burn-scorch', [[1, 60], [2, 90], [3, 90], [4, 90], [5, 90]], c.t);
    // Tufts of fire stand in the way that the figure came, the old ones lower.
    c.trail.forEach((m, i) => play(p.layers.near(p.spot(m.at.x, m.at.z), -1), 'burn-column', [[1, 70], [5, 50], [1, 60], [6, 70], [0, 60], [7, 60]], c.t - m.t, 0, 0, i % 2 > 0));
    if (c.me && c.h < 0 && c.t < 90) p.dress(c.me, 'gold');
    if (c.h < 0) return;
    const at = p.square(c.target);
    burnUp(c, p, 'char');
    lie(p.layers.floor(at), 'burn-scorch', [[2, 90], [3, 110], [4, 110], [5, 100]], c.h);
    play(p.layers.near(at, 2), 'firewall', [[1, 40], [4, 80], [3, 70], [2, 60], [0, 60], [5, 70]], c.h);
  },
};
const haste: Scene = {
  life: 260, gap: .55, dash: .55, still: [120, -1],
  draw(c, p) {
    puffs(p, p.square(c.from), c.t, 14, false);
    echoes(c, p, 'gold');
    const me = c.me;
    if (!me || c.h >= 0 || c.t - (c.trail.at(-1)?.t ?? 0) > 110) return;
    const at = p.foot(me), way = between(p, p.square(c.from), p.square(c.to)), long = Math.hypot(way.x, way.y) || 1, side = Math.abs(way.x) >= Math.abs(way.y) * 1.5 ? Math.sign(way.x) : 0;
    if (c.t < 70) p.dress(me, 'gold');
    const ink = p.layers.near(at, -1);
    if (side) { play(ink, 'speed', [[0, 40], [1, 50], [2, 90], [3, 90], [2, 90], [3, HOLD]], c.t, -side * 10, 22, side < 0); return; }
    // Up and down the board: bars of light along the way that it came.
    const far = Math.min(44, c.t / 4), dx = way.x / long, dy = way.y / long;
    for (let i = -2; i <= 2; i++) for (let k = 4 + Math.abs(i) * 5; k < far; k += 3)
      ink.block(Math.round(i * 8 * Math.abs(dy) - dx * k), Math.round((dy > 0 ? 6 : 30) - dy * k + i * 7 * dx), 2, 3, k < 16 ? '#fff0a0' : k < 30 ? '#ffa02c' : '#a82a2c');
  },
};

/** Loose feathers swing down and lie on the floor for a moment. */
function feathers(p: PixelPowers, at: Spot, ms: number, count: number, high: number): void {
  const ink = p.layers.near(at, 2);
  for (let i = 0; i < count; i++) {
    const k = (ms - i * 14) / (300 + i * 47 % 90);
    if (k <= 0 || k > 1.3) continue;
    const fall = Math.min(k, 1), swing = Math.sin(k * 6 + i * 2) * 6 * (1 - fall);
    ink.stamp(`fx-feather-${fall >= 1 ? i % 2 * 4 : (i + Math.floor(k * 6)) % 8}`, (i - (count - 1) / 2) * 13 + swing, (high - i * 11 % 24) * (1 - fall) + 2, false, k > 1 ? (k - 1) * 26 : 0);
  }
}
const flight: Scene = {
  life: 420, high: .95, still: [900, 60], land: thud(.024, .2),
  async fly({ cast, glide, piece, pace, drive, scene }) {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 660 * pace, Math.min(roof(cast.from, cast.to, scene.flipped), 1.2) * TILE_SIZE, 0, STRAIGHT, drive(ease));
  },
  draw(c, p) {
    const me = c.me, from = p.square(c.from);
    puffs(p, from, c.t, 14, false);
    feathers(p, from, c.t - 60, c.few ? 2 : 4, 34);
    if (me && c.h < 220) {
      // The wings open on the back, beat three times and fold.
      const u = c.h >= 0 ? 1 : c.u, i = c.h >= 0 ? (c.h < 60 ? 1 : 0) : u < .1 ? 0 : u > .88 ? 1 : [1, 3, 2][Math.floor(u * 9) % 3];
      p.layers.near(p.foot(me), -1).stamp(`fx-wing-${i}`, 0, Math.round(tall(me) * .56), false, c.h > 90 ? (c.h - 90) / 15 : c.t < 45 ? 3 : 0);
    }
    if (c.h < 0) return;
    const at = p.square(c.target);
    puffs(p, at, c.h, 20, false);
    feathers(p, at, c.h, c.few ? 3 : 6, 44);
  },
};
/** The top of a high arc that still stays on the picture, in squares. */
function roof(from: number, to: number, flipped: boolean): number {
  const row = (sq: number) => flipped ? 7 - (sq >> 3) : sq >> 3;
  return clamp(.62 + .85 * (7 - Math.max(row(from), row(to))), .62, 1.3);
}
/** Whoever is jumped over ducks. */
function duck(c: Cast, p: PixelPowers): void {
  if (!c.me || c.h >= 0) return;
  const a = c.me.root.position;
  if (a.y - BOARD_Y < .15 * TILE_SIZE) return;
  for (const other of p.bodies()) {
    const b = other.root.position;
    if (other !== c.me && Math.hypot(a.x - b.x, a.z - b.z) < .75 * TILE_SIZE) other.settle = Math.max(other.settle, 60);
  }
}
const leap: Scene = {
  life: 460, high: .9, still: [700, 60], land: thud(.05, .8),
  async fly({ cast, glide, piece, pace, drive, scene }) {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 506 * pace, roof(cast.from, cast.to, scene.flipped) * TILE_SIZE, 0, STRAIGHT, drive(u => mix(u, ease(u), .5)));
  },
  draw(c, p) {
    const from = p.square(c.from);
    duck(c, p);
    // The ground throws it up, and breaks where it comes down.
    play(p.layers.near(from, -1), 'quake-burst', [[0, 30], [1, 50], [2, 80], [3, 70], [4, 60], [5, 60]], c.t);
    play(p.layers.floor(from), 'step-crack', [[0, 40], [1, 260]], c.t, 0, 0, false, clamp((c.t - 160) / 17, 0, 8));
    if (c.h < 0) return;
    const at = p.square(c.target);
    play(p.layers.floor(at), 'step-crack', [[0, 40], [1, 420]], c.h, 0, 0, false, clamp((c.h - 240) / 26, 0, 8));
    puffs(p, at, c.h, 21);
    rubble(p, at, c.h, c.few ? 3 : 6, 1);
  },
};
/** Small stones hop out of a landing and lie still. */
function rubble(p: PixelPowers, at: Spot, ms: number, count: number, strong: number): void {
  for (let i = 0; i < count; i++) {
    const u = ms / (250 + i * 29 % 80);
    if (u <= 0 || u > 1.4) continue;
    const turn = i * 2.4 + .5, fly = Math.min(u, 1), x = Math.cos(turn) * (26 + i * 13 % 16) * strong * fly, y = Math.sin(turn) * 7 * fly + (18 + i * 7 % 12) * strong * 4 * fly * (1 - fly);
    p.layers.near(at, Math.sin(turn) > 0 ? -2 : 3).stamp(`fx-quake-rock-${5 + i % 4}`, x, y + 2, i % 2 > 0, u > 1 ? (u - 1) * 20 : 0);
  }
}
const hop: Scene = {
  life: 260, high: .8, still: [600, 40],
  async fly({ cast, glide, piece, pace, drive, scene }) {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 480 * pace, roof(cast.from, cast.to, scene.flipped) * TILE_SIZE, 0, STRAIGHT, drive(ease));
  },
  draw(c, p) {
    const from = p.square(c.from);
    duck(c, p);
    play(p.layers.near(from, 2), 'cloud', [[1, 60], [4, 80], [5, 80]], c.t, 0, 2);
    // A dotted arc of small clouds shows whom it went over.
    if (c.h < 0) echoesOfAir(c, p);
    if (c.h >= 0) puffs(p, p.square(c.target), c.h, 18, false);
  },
  gap: .5,
};
function echoesOfAir(c: Cast, p: PixelPowers): void {
  c.trail.forEach((m, i) => { if (i) play(p.layers.near(p.spot(m.at.x, m.at.z, m.at.y), -1), 'cloud', [[0, 90], [5, 90]], c.t - m.t, 0, 4); });
}
const skyLift: Scene = {
  life: 200, still: [360, -1],
  async fly({ cast, glide, piece, other, pace, drive }) {
    piece.square = cast.to;
    if (other) other.square = cast.from;
    const slide = (u: number) => ease((u - .18) / .64), a = squareToWorld(cast.from, false), b = squareToWorld(cast.to, false);
    // Both go up first, then change places on two sides of the straight way, then come down.
    const long = Math.hypot(b.x - a.x, b.z - a.z) || 1, side = { x: -(b.z - a.z) / long * .4 * TILE_SIZE, z: (b.x - a.x) / long * .4 * TILE_SIZE };
    await Promise.all([
      glide(piece, cast.from, cast.to, 620 * pace, .7 * TILE_SIZE, 0, side, drive(slide)),
      other && glide(other, cast.to, cast.from, 620 * pace, .5 * TILE_SIZE, 0, { x: -side.x, z: -side.z }, slide),
    ]);
  },
  draw(c, p) {
    for (const body of [c.me, c.other]) if (body) {
      const at = p.foot(body);
      if (c.h < 0) play(p.layers.near(at, 2), 'cloud', [[0, 40], [1, 50], [2, 120], [3, 120], [2, 120], [3, HOLD]], c.t, 0, 3);
      else play(p.layers.near(at, 2), 'cloud', [[4, 90], [5, 90]], c.h, 0, 2);
    }
  },
};

/** Control and Mimic: the spirit of the piece that lends its walk flies into the piece that walks. */
const lend = (look: Look, ring: string, shape: boolean): Scene => ({
  life: 420, gap: .7, still: [150, -1],
  draw(c, p) {
    const JOIN = 240, { me, lender } = c;
    if (lender) {
      const home = p.foot(lender);
      lie(p.layers.floor(home), ring, RING, c.t);
      if (c.t < 150 && Math.floor(c.t / 50) % 2 === 0) p.dress(lender, look);
      if (me && c.t > 40 && c.t < JOIN) {
        const u = ease((c.t - 40) / (JOIN - 40)), way = between(p, home, p.foot(me));
        p.layers.air(home).stamp(lender.frame, way.x * u, way.y * u + 12 * Math.sin(Math.PI * u), lender.foot.w < 0, 3, look);
      }
    }
    if (!me) return;
    echoes(c, p, look);
    if (c.h < 0 && c.t >= JOIN) {
      if (c.t < JOIN + 60) p.dress(me, 'white');
      else if (shape && lender) { p.mask(me); p.layers.near(p.foot(me)).stamp(lender.frame, 0, 0, lender.foot.w < 0, 0, look); }
      else p.dress(me, look);
    }
    if (c.h < 0) return;
    burnUp(c, p, look);
    lie(p.layers.floor(p.square(c.target)), ring, RING, c.h);
    if (c.h < 60) p.dress(me, 'white'); else if (c.h < 130) p.dress(me, look);
  },
});

const march: Scene = {
  life: 420, still: [500, 60], land: thud(.04, .6),
  async fly({ cast, glide, piece, pace, scene, live }) {
    // Two heavy steps. The floor cracks under each one.
    const mid = (cast.from + cast.to) / 2;
    piece.square = cast.to;
    const step = (a: number, b: number) => glide(piece, a, b, 230 * pace, .24 * TILE_SIZE, 0, STRAIGHT, u => u * u * (3 - 2 * u));
    await step(cast.from, mid);
    if (!live()) return;
    cast.u = 1; cast.trail.push({ at: { ...piece.root.position }, t: cast.t, frame: '', left: false });
    scene.pulseTileDip(mid, .03); scene.kickCamera(.35);
    piece.triggerLandingSettle?.(1);
    await glide(piece, mid, mid, 80 * pace, 0, 0, STRAIGHT, () => 1);
    if (live()) await step(mid, cast.to);
  },
  draw(c, p) {
    const stomp = (at: Spot, ms: number) => {
      if (ms < 0) return;
      play(p.layers.floor(at), 'step-crack', [[0, 40], [1, 380]], ms, 0, 0, at.at.z > 0, clamp((ms - 220) / 25, 0, 8));
      puffs(p, at, ms, 19);
    };
    for (const m of c.trail) if (!m.frame) stomp(p.spot(m.at.x, m.at.z), c.t - m.t);
    if (c.h >= 0) { stomp(p.square(c.target), c.h); rubble(p, p.square(c.target), c.h, c.few ? 2 : 4, .8); }
  },
};
/** Motes of light go up round a figure. */
function motes(p: PixelPowers, at: Spot, ms: number, count: number, gap: number): void {
  for (let i = 0; i < count; i++) {
    const k = (ms - i * gap) / 330;
    if (k <= 0 || k >= 1) continue;
    const turn = i * 2.4;
    grain(p.layers.near(at, Math.sin(turn) > 0 ? -2 : 2), Math.cos(turn) * (20 + i % 4 * 4), 4 + ease(k) * (44 + i * 7 % 26), k < .6 ? 3 : 2, GOLD[i % 2], BRONZE);
  }
}
const mercy = (jump: boolean): Scene => ({
  life: 450, gap: .5, still: [700, 170],
  fly: jump ? async ({ cast, glide, piece, pace, drive, scene }) => {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 460 * pace, roof(cast.from, cast.to, scene.flipped) * TILE_SIZE, 0, STRAIGHT, drive(ease));
  } : undefined,
  draw(c, p) {
    if (jump) duck(c, p);
    lie(p.layers.floor(p.square(c.from)), 'light-pool', RING, c.t);
    // His steps leave light on the floor.
    if (!jump) c.trail.forEach((m, i) => { if (i) lie(p.layers.floor(p.spot(m.at.x, m.at.z)), 'light-pool', [[0, 40], [1, 260]], c.t - m.t, clamp((c.t - m.t - 140) / 20, 0, 8)); });
    if (c.h < 0) return;
    const at = p.square(c.target);
    burnUp(c, p, 'gold');
    lie(p.layers.floor(at), 'light-pool', RING, c.h);
    motes(p, at, c.h, c.few ? 4 : 8, 14);
  },
});
const shadowWalk: Scene = {
  life: 430, gap: .6, still: [700, 170],
  draw(c, p) {
    lie(p.layers.floor(p.square(c.from)), 'dark-pool', RING, c.t);
    echoes(c, p, 'violet');
    if (c.h < 0) { if (c.me && c.t < 120) p.dress(c.me, 'violet'); return; }
    burnUp(c, p, 'violet');
    lie(p.layers.floor(p.square(c.target)), 'dark-pool', RING, c.h);
    if (c.me && c.h < 90) p.dress(c.me, 'violet');
  },
};
/** A quiet step of Darkness: down into a pool of shadow, and up out of another one. */
const darkSink: Scene = {
  life: 300, still: [600, 170],
  async fly({ cast, glide, piece, pace, drive }) {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 560 * pace, 0, 0, STRAIGHT, drive(u => u < .5 ? 0 : 1));
  },
  draw(c, p) {
    const from = p.layers.floor(p.square(c.from)), me = c.me, ms = c.h >= 0 ? 560 + c.h : Math.min(c.t, 559);
    pool(from, 'dark-pool', ms, 270);
    pool(p.layers.floor(p.square(c.target)), 'dark-pool', ms - 200, 440);
    if (!me) return;
    if (c.h >= 0) { if (c.h < 80) p.dress(me, 'violet'); return; }
    p.mask(me);
    const deep = tall(me) + 2, down = ms < 280, sunk = Math.round(deep * (down ? ease((ms - 60) / 210) : 1 - ease((ms - 300) / 240)));
    p.layers.near(p.foot(me)).stamp(me.frame, 0, 0, me.foot.w < 0, 0, ms > 30 ? 'violet' : undefined, sunk);
  },
};
const deathTouch: Scene = {
  life: 380, throws: 300, still: [260, 60], land: thud(.04, .3),
  draw(c, p) {
    const at = p.square(c.target), king = p.square(c.from), way = between(p, king, at);
    const floor = p.layers.floor(king), long = Math.hypot(way.x, way.y) || 1, run = clamp(c.t / 190), end = c.h >= 0 ? clamp((c.h - 60) / 160) : 0;
    // The shadow runs along the floor from the king to its prey.
    for (let d = 16, i = 0; d < long - 14; d += 13, i++) {
      const u = d / long;
      if (u > run || u < end) continue;
      const bend = i % 2 ? 7 : -5;
      floor.stamp(`fx-dark-pool-${u > run - .1 || u < end + .1 ? 0 : 1}`, way.x * u - way.y / long * bend, way.y * u + way.x / long * bend + LIE, i % 2 > 0);
    }
    const pit = p.layers.floor(at), hands = p.layers.near(at, 2);
    pool(pit, 'dark-pool', c.t - 120, c.h >= 0 ? c.t - c.h + 60 : HOLD);
    if (c.king && c.t < 200) p.dress(c.king, 'violet', c.t < 120 ? 0 : (c.t - 120) / 10);
    // The hands come up, close on the hit and pull it down.
    if (c.h < 0) play(hands, 'hands', [[0, 40], [1, 50], [2, HOLD]], c.t - 160);
    else play(hands, 'hands', [[3, 150], [1, 60], [0, 60]], c.h);
    burnUp(c, p, 'violet');
  },
};
const COLUMN: Reel = [[0, 30], [2, 50], [3, 60], [4, 60], [2, 60], [5, 60], [6, 60], [7, 60]];
const burn: Scene = {
  life: 520, throws: 530, still: [600, 170], land: thud(.05, .8),
  draw(c, p) {
    const at = p.square(c.target), from = p.square(c.from), way = between(p, from, at), long = Math.hypot(way.x, way.y) || 1, hand = p.layers.air(from), GO = 330, HIT = 530;
    const sx = way.x / long * 22, sy = 34 + way.y / long * 12;
    if (c.h < 0) {
      if (c.t < GO) {
        for (let i = 0; i < 18; i++) {
          const k = clamp((c.t - i * 11) / 110), turn = i * 2.4 + 2 * k, far = 28 * (1 - k) + 4;
          if (k > 0 && k < 1) grain(hand, sx + Math.cos(turn) * far, sy + Math.sin(turn) * far, 3, FIRE[1 + i % 3], EMBER);
        }
        // The ball grows in the hand and starts to turn.
        if (c.t < 170) play(hand, 'burn-ball', [[5, 90], [4, 80]], c.t - 20, sx, sy);
        else hand.stamp(`fx-burn-ball-${Math.floor(c.t / 55) % 4}`, sx, sy);
        return;
      }
      const k = clamp((c.t - GO) / (HIT - GO)), ball = (n: number, frame: number) => {
        const u = clamp(k - n) ** 1.4;
        if (k > n) hand.stamp(`fx-burn-ball-${frame}`, mix(sx, way.x, u), mix(sy, way.y + 24, u) + 14 * Math.sin(Math.PI * clamp(k - n)));
      };
      ball(.4, 5); ball(.22, 4); ball(0, Math.floor(c.t / 40) % 4);
      return;
    }
    burnUp(c, p, 'char');
    lie(p.layers.floor(at), 'burn-scorch', [[2, 90], [3, 200], [4, 120], [5, 110]], c.h, clamp((c.h - 430) / 11, 0, 8));
    play(p.layers.near(at, 2), 'burn-column', COLUMN, c.h);
    if (!c.few) sparks(p, at, c.h, 7);
  },
};
/** Embers jump out of a fire. */
function sparks(p: PixelPowers, at: Spot, ms: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const u = (ms - i * 13) / 300, turn = i * 2.4 + .7;
    if (u <= 0 || u >= 1) continue;
    grain(p.layers.near(at, 3), Math.cos(turn) * (18 + 22 * u), 14 + (30 + i * 9 % 22) * 2 * u * (1.35 - u), u < .5 ? 3 : 2, FIRE[Math.min(3, Math.floor(u * 4))], EMBER);
  }
}
const sacrifice: Scene = {
  life: 520, still: [280, 60], land: thud(.05, .7),
  draw(c, p) {
    const at = p.square(c.target), top = 80, sky = p.layers.air(at), now = p.at(c.target);
    const reel: Reel = c.h < 260 ? [[0, 50], [1, 60], [2, 90], [3, HOLD]] : [[4, 90], [5, 90]];
    play(sky, 'storm', reel, c.h < 260 ? c.t : c.h - 260, c.h < 0 && c.t > 190 ? Math.floor(c.t / 33) % 2 : 0, top);
    if (c.h < 0) { if (c.me && c.t > 170) p.dress(c.me, Math.floor(c.t / 40) % 2 ? 'white' : 'silver'); return; }
    play(p.layers.near(at, 2), 'bolt', [[1, 60], [2, 50], [1, 40], [0, 50]], c.h);
    lie(p.layers.floor(at), 'light-pool', [[2, 60], [3, 80], [4, 90], [5, 90]], c.h);
    if (now && (c.h < 90 || c.h < 220 && Math.floor(c.h / 45) % 2)) p.dress(now, 'white');
  },
};
const salvation: Scene = {
  life: 800, still: [0, 250],
  draw(c, p) {
    const at = p.square(c.target), now = p.at(c.target);
    pool(p.layers.floor(at), 'light-pool', c.h + 60, 560);
    play(p.layers.near(at, -2), 'light-shaft', [[0, 40], [1, 380], [2, 160]], c.h, 0, 0, false, clamp((c.h - 460) / 16, 0, 7));
    motes(p, at, c.h - 30, c.few ? 6 : 12, 30);
    if (!now) return;
    // It comes up out of the light, all gold, and takes its own colours when it stands.
    const deep = tall(now) + 2, sunk = Math.round(deep * (1 - ease(c.h / 300)));
    if (sunk > 0) { p.mask(now); p.layers.near(p.foot(now)).stamp(now.frame, 0, 0, now.foot.w < 0, 0, 'gold', sunk); }
    else if (c.h < 430) p.dress(now, c.h < 340 || c.h > 390 ? 'gold' : 'white');
  },
};

export const SCENES: Partial<Record<string, Scene>> = {
  Freeze: freeze, IceWall: iceWall, Firewall: firewall, Strike: strike, Haste: haste, Flight: flight, Leap: leap, Vault: hop, SkyLift: skyLift,
  Control: lend('teal', 'teal-pool', false), Mimic: lend('silver', 'freeze-ring', true), March: march, Mercy: mercy(false), MercyHop: mercy(true),
  Darkness: shadowWalk, DarkSink: darkSink, DeathTouch: deathTouch, Burn: burn, Sacrifice: sacrifice, Salvation: salvation,
};
