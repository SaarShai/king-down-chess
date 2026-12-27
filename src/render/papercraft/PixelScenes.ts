// What each power draws, and when. Three stages in each one: a wind-up before the contact, one strong shape on it, and a
// quick clean end. The drawings are the approved `fx-*` cells; loose grains are plain blocks. Sizes are art pixels.
import { LOOKS, type PixelInk, type Look } from './PixelInk';
import type { Body, Cast, PixelPowers, Spot } from './PixelPowers';
import type { Glide } from './PixelStage';
import type { PaperBoardScene } from './PaperBoardScene';
import { cells } from './PixelGrid';
import { fireAsked } from './PixelFire';
import { signArt } from './PixelSigns';
import { colorOf } from '../../rules/engine';
import { FOOT_OFFSET_Z } from './AnimatedPaperPiece';
import { BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle } from './types';

const STRAIGHT = { x: 0, z: 0 };
export type CoverKind = 'freeze' | 'ward' | 'firewall' | 'light' | 'holy';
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
  const reel: Reel = big ? [[1, 40], [2, 90], [4, 80], [5, 60]] : [[1, 60], [4, 70], [5, 60]];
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
/** Light in held steps: full on the hit, then two weaker ones. */
const GLOW: Reel = [[0, 90], [1, 70], [2, 90], [3, 90]];
/** A power lights the squares and the figures round it for a moment. `far` is in art pixels; one square is 65. */
function flash(p: PixelPowers, at: Spot, ms: number, colour: string, look: Look, far: number, strong: number, reel = GLOW): void {
  const i = frameOf(reel, ms);
  if (i < 0) return;
  const part = 1 - i / reel.length;
  p.layers.floor(at).light(0, 8, far, far * .82, colour, strong * part);
  for (const body of p.bodies()) {
    const dx = body.root.position.x - at.at.x, dz = body.root.position.z - at.at.z, long = Math.hypot(dx, dz) / TILE_SIZE;
    if (long < .3 || long > far / 65 + .4) continue;
    const side = Math.abs(dx) < .4 * TILE_SIZE ? 0 : dx < 0 ? 1 : -1;
    // Light on both edges would look like a mark round the figure behind the hit.
    if (!side && dz < 0) continue;
    const ink = p.layers.near(p.foot(body), .6), gone = Math.min(6, i * 2 + (long > 1.7 ? 2 : 0));
    if (body.cardMesh.visible) ink.rim(body.frame, side, body.foot.w < 0, look, gone);
  }
}
/** Light on one square only: nobody else is meant. */
function glow(p: PixelPowers, at: Spot, ms: number, colour: string, strong: number, far = 62): void {
  const i = frameOf(GLOW, ms);
  if (i >= 0) p.layers.floor(at).light(0, 6, far, far * .82, colour, strong * [1, .6, .3, .12][i]);
}
/** The stone round a power goes dark before the hit and gets its light back in three steps. The figures keep theirs.
 * It covers the whole canvas, so a slow device does without it. */
function dusk(p: PixelPowers, at: Spot, c: Cast, colour: string, strong: number, from = 0): void {
  const k = ease((c.t - from) / 220), after = c.h < 90 ? 1 : c.h < 170 ? .6 : c.h < 240 ? .28 : 0;
  if (!c.few) p.layers.floor(at).shade(0, 24, c.h < 0 ? mix(220, 84, k) : 84, colour, strong * (c.h < 0 ? k : after));
}
/** Grains leave a hit in every direction, fall in a bow and die two or three squares away. At first they are streaks.
 * None flies towards a figure in `spare`. */
function fling(p: PixelPowers, at: Spot, ms: number, count: number, far: number, high: number, look: Look, up = 24, spare: [number, number][] = []): void {
  for (let i = 0; i < count; i++) {
    const u = ms / (300 + i * 53 % 160);
    if (u <= 0 || u >= .9) continue;
    const turn = i * 2.39996 + .4;
    if (spare.some(([a, b]) => a * Math.cos(turn) + b * Math.sin(turn) > .75)) continue;
    const run = far * (.55 + .45 * (i * 7 % 10) / 9), rise = high * (.5 + .5 * (i * 3 % 7) / 6);
    const place = (k: number) => { const out = 1 - (1 - k) ** 1.7; return [Math.cos(turn) * mix(24, run, out), Math.sin(turn) * .8 * mix(24, run, out) + up * (1 - k) + 4 * rise * k * (1 - k)] as const; };
    const [x, y] = place(u), [ax, ay] = place(Math.max(0, u - .16 * (1 - u)));
    const ink = Math.sin(turn) > .2 ? p.layers.near(at, -2) : p.layers.air(at), size = i % 3 ? 3 : 4;
    if (u < .5) ink.blade(ax, ay, x - ax, y - ay, size, look);
    else { const [light, , body, dark] = LOOKS[look]; grain(ink, x, y, u < .8 ? size - 1 : 1, u < .7 ? light : body, dark); }
  }
}
/** Whoever stands next to a square, as steps of length 1 on the picture. */
function crowd(p: PixelPowers, at: Spot): [number, number][] {
  const out: [number, number][] = [];
  for (const { root: { position: { x, z } } } of p.bodies()) {
    const dx = x - at.at.x, dy = at.at.z - z, long = Math.hypot(dx, dy);
    if (long > .3 * TILE_SIZE && long < 1.6 * TILE_SIZE) out.push([dx / long, dy / long]);
  }
  return out;
}
/** Tongues of fire from one root. One that would reach a neighbour stays short, so nobody else looks hit. */
function tongue(ink: PixelInk, near: [number, number][], x: number, y: number, dx: number, dy: number, wide: number, bend: number): void {
  const long = Math.hypot(dx, dy) || 1, k = near.some(([a, b]) => (a * dx + b * dy) / long > .8) ? .5 : 1;
  ink.flame(x, y, dx * k, dy * k, wide, bend * k);
}
/** The hit of fire: it runs out over the stone in tongues of different length and draws back into its root.
 * It stays behind the figure in it, so that one sees who burns. */
function blaze(p: PixelPowers, at: Spot, ms: number, far: number, few: boolean): void {
  if (ms < 0 || ms > 220) return;
  const near = crowd(p, at), n = few ? 7 : 11, open = ms < 40 ? .75 : ms < 100 ? 1 : 1 - ease((ms - 100) / 120);
  for (let i = 0; i < n; i++) {
    const turn = (i + .3 * (i % 3)) / n * Math.PI * 2, x = Math.cos(turn), y = Math.sin(turn), long = far * open * (.6 + .4 * (i * 7 % 5) / 4);
    tongue(p.layers.near(at, y > 0 ? -2 : -1), near, x * 12, 5 + y * 8, x * long, y * long * .68, 13 - i % 3 * 2, i % 2 ? 6 : -6);
  }
}
/** The hit of lightning or frost: forks run over the stone. Those of lightning jump. */
function forks(p: PixelPowers, at: Spot, ms: number, far: number, look: Look, count: number, jumps = true): void {
  if (ms < 0 || ms > 130) return;
  const floor = p.layers.floor(at), jump = jumps ? Math.floor(ms / 45) : 0, open = ms < 90 ? 1 : .6;
  for (let i = 0; i < count; i++) {
    const turn = (i + .4) / count * Math.PI * 2 + jump * .35, x = Math.cos(turn), y = Math.sin(turn), long = far * open * (.62 + .38 * (i * 3 % 4) / 3);
    floor.bolt(x * 8, 5 + y * 5, x * long, y * long * .72, 5, look, 13);
    // A thinner branch leaves near the root.
    if (i % 2) floor.bolt(x * 20, 5 + y * 14, Math.cos(turn + .6) * long * .6, Math.sin(turn + .6) * long * .44, 3, look, 8);
  }
}
/** Light from the sky: one broad shaft and thin ones at its sides, which shift in held steps. */
function heaven(ink: PixelInk, wide: number, ms: number): void {
  if (wide <= 0) return;
  ink.beam(0, 2, wide < 10 ? wide : Math.round(wide * .64), 2, 'gold');
  if (wide < 20) return;
  const step = Math.floor(ms / 70) % 2 * 2;
  for (const [x, w, low] of [[-.48, 5, 5], [.5, 5, 7], [-.68, 2, 12], [.72, 2, 9]]) ink.beam(Math.round(x * wide) + (w > 3 ? step : -step), low, w, 2, 'gold');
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
  if (kind === 'light' || kind === 'holy') {
    const stone = p.layers.floor(floor);
    if (kind === 'holy') {
      // Holy Light falls from above on each friend of the king. Then the stone under them stays lit.
      const fall = free < 0 ? frameOf([[1, 60], [2, 200], [1, 60]], ms) : -1;
      stone.light(0, 1, fall > 0 ? 58 : 31, fall > 0 ? 42 : 21, '#ffc93c', (fall > 0 ? .35 + .25 * fall : .55) * (1 - Math.floor(m * 4) / 4));
      // A bundle of rays, each of its own height, so that the light has no cut top. It opens from the middle ones.
      if (fall > 0) for (const [x, wide, high] of [[-15, 2, 44], [14, 2, 52], [-11, 4, 62], [9, 4, 70], [-6, 12, 78], [-3, 2, 100], [2, 2, 90]]) if (fall > 1 || Math.abs(x) < 9) {
        stone.block(x, 0, wide, high, wide > 4 ? '#ffe68c' : '#ffd76a');
        if (wide > 3) stone.block(x + (wide > 4 ? 3 : 1), 0, wide > 4 ? 6 : 2, high - 4, '#fffdeb');
      }
      if (fall > 1) p.dress(body, 'gold', 4);
    }
    // One quiet ring on the floor. It opens once, then it stands still.
    stone.stamp(`fx-light-pool-${free >= 0 ? 5 : ms < 60 ? 1 : ms < 140 ? 2 : 4}`, 0, LIE, false, Math.floor(m * 8));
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
    // A lance of ice. Its point leads, and splinters break off behind it.
    const place = (k: number) => [way.x * (1 - k), mix(way.y + 44, 30, k) + 16 * Math.sin(Math.PI * k)] as const, [x, y] = place(u), [ax, ay] = place(Math.max(0, u - .02));
    const dx = u > .02 ? x - ax : -way.x, dy = u > .02 ? y - ay : -way.y, long = Math.hypot(dx, dy) || 1, size = Math.min(1, c.t / 80);
    for (const [back, side, wide] of [[52, 0, 9], [30, -7, 5], [30, 7, 5]]) ink.blade(x - (dx * back + dy * side) / long * size, y - (dy * back - dx * side) / long * size, dx / long * (back + (side ? -4 : 8)) * size, dy / long * (back + (side ? -4 : 8)) * size, wide, 'frost');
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
    const HIT = 250, at = c.other ? p.foot(c.other) : p.square(c.to), ms = c.t - HIT, floor = p.layers.floor(at);
    if (ms < 0) {
      lie(floor, 'freeze-floor', [[0, 90], [1, 90], [2, 90]], c.t - 40);
      if (!c.few) floor.shade(0, 24, mix(190, 92, ease(c.t / HIT)), '#0a1c3c', .34 * ease(c.t / 140));
      stream(c, p, at, HIT, ICE, FROST);
      return;
    }
    if (!c.few) floor.shade(0, 24, 92, '#0a1c3c', ms < 90 ? .34 : ms < 170 ? .2 : ms < 240 ? .1 : 0);
    flash(p, at, ms, '#5fe0ff', 'ice', 125, .8);
    // Frost shoots along the stone to the next squares. It holds, then it draws back into the ice.
    const long = ms < 40 ? .7 : ms < 150 ? 1 : 1 - ease((ms - 150) / 190), gone = clamp((ms - 230) / 16, 0, 8);
    for (let i = 0; i < 11; i++) {
      const turn = i / 11 * Math.PI * 2 + .22, far = (i % 2 ? 44 : 66) * long, ink = Math.sin(turn) > 0 ? p.layers.near(at, -2) : p.layers.near(at, 2);
      ink.blade(Math.cos(turn) * 14, 6 + Math.sin(turn) * 9, Math.cos(turn) * far, Math.sin(turn) * far * .72 + (Math.sin(turn) > 0 ? 10 : 0), i % 2 ? 7 : 10, 'frost', 0, gone);
    }
    forks(p, at, ms, 80, 'frost', 6, false);
    fling(p, at, ms - 40, c.few ? 7 : 14, 165, 26, 'frost', 30);
  },
};
const iceWall: Scene = {
  life: 700, still: [900, 900],
  draw(c, p) {
    const at = p.square(c.from);
    if (c.t < 200) lie(p.layers.floor(at), 'freeze-floor', [[0, 60], [1, 60], [2, 80]], c.t - 20);
    // A gift from the king: he turns to ice for a moment, and a few flakes go in a high bow to his friend. No lance: that is an attack.
    if (c.hand && c.hand !== c.me && c.t < 190) p.dress(c.hand, 'ice', c.t < 110 ? 0 : (c.t - 110) / 11);
    const way = c.hand && c.hand !== c.me ? between(p, at, p.foot(c.hand)) : undefined;
    if (way) for (let i = 0; i < 7; i++) {
      const k = (c.t - 10 - i * 13) / 130, u = k * k * (3 - 2 * k);
      if (k > 0 && k < 1) p.layers.air(at).stamp(i ? `fx-freeze-burst-0` : 'fx-freeze-burst-1', way.x * (1 - u) + 22 * Math.sin(Math.PI * u), mix(way.y + 44, 26, u) + 34 * Math.sin(Math.PI * u), i % 2 > 0, Math.min(6, i));
    } else if (c.hand !== c.me) stream({ ...c, hand: undefined }, p, at, 200, ICE, FROST);
    // The blocks shoot out of the stone: cold light and splinters to all sides.
    glow(p, at, c.t - 250, '#5fe0ff', .9, 72);
    fling(p, at, c.t - 215, c.few ? 5 : 11, 120, 34, 'frost', 12);
  },
};
/** The army of the king who casts. */
const before = (c: Cast, p: PixelPowers) => [...p.bodies()].filter(b => colorOf(b.pieceCode) === colorOf(c.king!.pieceCode));
const firewall: Scene = {
  life: 700, first: true, still: [900, 900],
  draw(c, p) {
    // The fire starts at the king and runs out along the floor to every piece of his army.
    const king = c.king ?? c.me;
    if (!king || fireAsked() && signArt.ready) return; // the arches of the approved film (PixelFire.ts)
    const at = p.under(king), ink = p.layers.floor(at);
    lie(ink, 'burn-scorch', [[0, 40], [1, 40], [2, 90], [3, 90], [4, 90], [5, 90]], c.t);
    glow(p, at, c.t - 40, '#ff7a1a', .85, 84);
    blaze(p, at, c.t - 40, 62, c.few);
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
  life: 480, gap: .3, still: [600, 100], high: .5, land: thud(.06, .9),
  async fly({ cast, glide, piece, pace, drive, scene }) {
    // One low, long leap that comes down hard. It stays under the heads of the figures behind the square.
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 400 * pace, Math.min(.62, roof(cast.from, cast.to, scene.flipped)) * TILE_SIZE, 0, STRAIGHT, drive(u => ease(u / .9)));
  },
  draw(c, p) {
    const from = p.square(c.from), at = p.square(c.target), { me } = c, way = between(p, from, at), far = Math.hypot(way.x, way.y) || 1;
    dusk(p, at, c, '#1c0d2c', .42);
    lie(p.layers.floor(from), 'burn-scorch', [[1, 50], [2, 90], [3, 90], [4, 90], [5, 90]], c.t);
    const floor = p.layers.floor(at);
    fling(p, from, c.t, c.few ? 3 : 6, 60, 18, 'fire', 6);
    // Small fires on the stone show the way that it came.
    c.trail.forEach((m, i) => { if (i) play(p.layers.near(p.spot(m.at.x, m.at.z), -2), 'burn-column', [[1, 60], [5, 40], [1, 60], [6, 90], [0, 90], [7, 90]], c.t - m.t, 0, 0, i % 2 > 0); });
    if (c.h < 0) {
      // The stone already glows where it will come down.
      const k = ease(c.t / 380), beat = Math.floor(c.t / 45) % 2 ? 4 : -4;
      floor.light(0, 4, mix(16, 64, k), mix(12, 50, k), '#ff7a1a', .3 + .5 * k);
      if (!me) return;
      if (c.t < 60 || c.u > .45) p.dress(me, c.t < 60 ? 'white' : 'gold');
      // A comet: the flames stream back along its way, first down, then level.
      const tail = p.layers.near(p.foot(me), -1), long = 30 + 60 * clamp(c.u * 2), drop = mix(-26, 14, c.u);
      if (c.t > 30) for (const [side, size, wide] of [[-10, .66, 9], [10, .66, 9], [0, 1, 17]]) tail.flame(-way.y / far * side, 20 + way.x / far * side, -way.x / far * long * size, (-way.y / far * long + drop) * size, wide, side ? -beat : beat);
      return;
    }
    flash(p, at, c.h, '#ff8a1e', 'fire', 165, .9);
    if (c.h > 40) play(floor, 'quake-crack', [[1, 40], [2, HOLD]], c.h - 40, 0, -11, false, clamp((c.h - 300) / 20, 0, 8));
    lie(floor, 'burn-scorch', [[2, 120], [3, 110], [4, 110], [5, 100]], c.h);
    // One held picture: fire in every direction over the stone, the figure white in it.
    blaze(p, at, c.h, 104, c.few);
    burnUp(c, p, 'char');
    // Then fire jumps out of the crack to both sides.
    const near = crowd(p, at);
    if (c.h > 40 && c.h < 320) for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1, k = (i >> 1) / 3, up = Math.sin(Math.PI * clamp((c.h - 40 - i * 9) / 210)), a = mix(1.05, .2, k);
      tongue(p.layers.near(at, -1), near, side * (14 + 12 * k), 2, side * Math.cos(a) * 66 * up, Math.sin(a) * 58 * up, 11 - 3 * k, side * -(4 + 3 * Math.sin(c.h / 30 + i)));
    }
    fling(p, at, c.h - 15, c.few ? 8 : 18, 175, 34, 'fire', 14);
    if (me && c.h < 150) p.dress(me, c.h < 90 ? 'white' : 'gold');
  },
};
const haste: Scene = {
  life: 260, gap: .55, dash: .55, still: [120, -1],
  draw(c, p) {
    const start = p.square(c.from);
    puffs(p, start, c.t, 14, false);
    flash(p, start, c.t, '#ff9a2a', 'fire', 84, .7, [[0, 60], [1, 50], [2, 50]]);
    fling(p, start, c.t, c.few ? 3 : 6, 80, 16, 'fire', 6);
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
      // Great wings open on the back and beat in held steps: high, level, low, level. They stand high on the landing and are gone.
      const beat = c.h >= 0 || c.u > .9 ? 0 : [0, .55, 1.05, .5][Math.floor(c.u * 11) % 4];
      wings(p.layers.near(p.foot(me), -1), clamp(c.t / 90), beat * 5, c.h > 90 ? (c.h - 90) / 14 : 0, 'feather', mix(.35, .6, beat), beat > .8 ? .62 : .7, 0, beat);
    }
    if (c.h < 0) return;
    // The wind of the landing runs out over the stone.
    const at = p.square(c.target);
    glow(p, at, c.h, '#fff0cf', .45);
    puffs(p, at, c.h, 24);
    fling(p, at, c.h - 10, c.few ? 4 : 9, 105, 20, 'feather', 10);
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
    play(p.layers.floor(at), 'quake-crack', [[0, 30], [1, 40], [2, HOLD]], c.h, 0, 2, false, clamp((c.h - 260) / 24, 0, 8));
    puffs(p, at, c.h, 24);
    puffs(p, at, c.h - 40, 46, false);
    rubble(p, at, c.h, c.few ? 3 : 6, 1.3);
    // A splinter on the helmet of the friend that it jumped over would look like a hit.
    fling(p, at, c.h, c.few ? 5 : 11, 150, 40, 'stone', 8, crowd(p, at));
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
    if (c.over) {
      const way = between(p, from, p.square(c.target));
      for (const [k, cell] of [[.1, 1], [.3, 2], [.5, 2], [.7, 1]]) p.layers.air(from).stamp(`fx-cloud-${cell}`, way.x * k, way.y * k + 200 * k * (1 - k));
    }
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
    const JOIN = shape ? 190 : 240, { me, lender } = c, end = squareToWorld(c.to, p.stage.scene.flipped);
    // The borrowed shape goes the way, also a little past its square. Then it stands there as itself again.
    if (me && c.t > 380 && Math.hypot(me.root.position.x - end.x, me.root.position.z - FOOT_OFFSET_Z - end.z) < .12 * TILE_SIZE) c.u = 1;
    if (lender) {
      const home = p.foot(lender), light = LOOKS[look][2], glow = c.t < 180 ? .7 : c.t < 260 ? .4 : 0;
      // One light on the two: this one lends, that one borrows.
      p.layers.floor(home).light(0, 6, 54, 44, light, glow);
      if (me && c.h < 0 && !(c.victim && c.t > 330)) p.layers.floor(p.under(me)).light(0, 6, 54, 44, light, c.t < 180 ? .7 : .4);
      lie(p.layers.floor(home), ring, RING, c.t);
      if (c.over || c.t < 150 && Math.floor(c.t / 50) % 2 === 0) p.dress(lender, look);
      const way = me ? between(p, home, p.foot(me)) : undefined, long = way ? Math.hypot(way.x, way.y) : 0;
      // A still picture has no spirit in the air, where it would hide someone: a line of light on the floor joins the two.
      if (way && c.over) for (let d = 26; d < long - 20; d += 13) p.layers.floor(home).block(Math.round(way.x * d / long) - 2, Math.round(way.y * d / long) + 2, 5, 3, light);
      if (way && !c.over && c.t > 40 && c.t < JOIN) {
        for (const [late, gone] of [[36, 5], [18, 3], [0, 0]]) {
          const u = ease((c.t - 40 - late) / (JOIN - 40));
          if (u > 0) p.layers.air(home).stamp(lender.frame, way.x * u, way.y * u + 12 * Math.sin(Math.PI * u), lender.foot.w < 0, gone, look);
        }
      }
    }
    if (!me) return;
    if (c.over) { p.dress(me, look); return; }
    // He leaves copies only after the two are one, so that nobody sees two runners.
    echoes({ ...c, trail: c.trail.filter(m => m.t > JOIN - 60) }, p, look);
    if (c.h < 0 && c.t >= JOIN) {
      if (c.t < JOIN + 60) p.dress(me, 'white');
      else if (shape && lender && !c.u) { p.mask(me); p.layers.near(p.foot(me)).stamp(lender.frame, 0, 0, lender.foot.w < 0, 0, look); }
      else p.dress(me, look);
    }
    if (c.h < 0) return;
    const hit = p.square(c.target);
    if (c.victim) {
      if (c.h < 130) glow(p, hit, c.h, LOOKS[look][2], .8, 74);
      fling(p, hit, c.h - 30, c.few ? 4 : 8, 110, 30, look, 30);
    }
    burnUp(c, p, look);
    if (!c.victim) lie(p.layers.floor(hit), ring, RING, c.h);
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
    const stomp = (at: Spot, ms: number, last: boolean) => {
      if (ms < 0) return;
      play(p.layers.floor(at), 'step-crack', [[0, 40], [1, 380]], ms, 0, 0, at.at.z > 0, clamp((ms - 220) / 25, 0, 8));
      puffs(p, at, ms, last ? 27 : 19, last);
      fling(p, at, ms, c.few ? 3 : last ? 10 : 4, last ? 104 : 60, last ? 34 : 14, 'stone', 6);
    };
    for (const m of c.trail) if (!m.frame) stomp(p.spot(m.at.x, m.at.z), c.t - m.t, false);
    if (c.h >= 0) { stomp(p.square(c.target), c.h, true); rubble(p, p.square(c.target), c.h, c.few ? 3 : 6, 1); }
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
    glow(p, at, c.h, '#ffc23a', .9, 74);
    lie(p.layers.floor(at), 'light-pool', RING, c.h);
    motes(p, at, c.h, c.few ? 4 : 8, 14);
  },
});
const shadowWalk: Scene = {
  life: 430, gap: .6, still: [700, 60],
  draw(c, p) {
    lie(p.layers.floor(p.square(c.from)), 'dark-pool', RING, c.t);
    echoes(c, p, 'violet');
    if (c.h < 0) { if (c.me && c.t < 120) p.dress(c.me, 'violet'); return; }
    const hit = p.square(c.target);
    flash(p, hit, c.h, '#9a3cf0', 'violet', 130, .7);
    // Shadows shoot up behind the prey.
    if (c.h < 130) for (let i = 0; i < 7; i++) p.layers.near(hit, -1).blade((i - 3) * 7, 2, (i - 3) * 11, (c.h < 40 ? 48 : 70) - Math.abs(i - 3) * 9 + i % 2 * 8, 9, 'night', (i - 3) * 3, clamp((c.h - 80) / 7, 0, 8));
    fling(p, hit, c.h - 30, c.few ? 5 : 10, 130, 34, 'night', 34);
    burnUp(c, p, 'violet');
    lie(p.layers.floor(p.square(c.target)), 'dark-pool', RING, c.h);
    if (c.me && c.h < 90) p.dress(c.me, 'violet');
  },
};
/** A quiet step of Darkness: down into a pool of shadow, and up out of another one. */
const darkSink: Scene = {
  life: 300, still: [600, 40],
  async fly({ cast, glide, piece, pace, drive }) {
    piece.square = cast.to;
    await glide(piece, cast.from, cast.to, 560 * pace, 0, 0, STRAIGHT, drive(u => u < .5 ? 0 : 1));
  },
  draw(c, p) {
    const home = p.square(c.from), goal = p.square(c.target), me = c.me, ms = c.h >= 0 ? 560 + c.h : Math.min(c.t, 559);
    // The light leaves the square where he goes down, and comes back where he comes up.
    const dark = Math.sin(Math.PI * clamp(ms / 660));
    p.layers.floor(home).light(0, 4, 56, 44, '#12062a', .7 * clamp(Math.sin(Math.PI * clamp(ms / 330)) * 1.4), 1);
    p.layers.floor(goal).light(0, 4, 56, 44, '#12062a', .7 * clamp(Math.sin(Math.PI * clamp((ms - 200) / 460)) * 1.4) * dark, 1);
    pool(p.layers.floor(home), 'dark-pool', c.over ? 200 : ms, 270);
    pool(p.layers.floor(goal), 'dark-pool', ms - 110, 530);
    if (!me) return;
    if (c.h >= 0) { if (c.h < 80) p.dress(me, 'violet'); return; }
    p.mask(me);
    const deep = tall(me) + 2, down = ms < 280, sunk = Math.round(deep * (down ? ease((ms - 60) / 210) : 1 - ease((ms - 300) / 240)));
    p.layers.near(p.foot(me)).stamp(me.frame, 0, 0, me.foot.w < 0, 0, ms > 30 ? 'violet' : undefined, sunk);
  },
};
/** Big wings: `open` 0 to 1, `wide` how far they reach to the sides, `low` how far they go down, `beat` the turn of a stroke. */
function wings(ink: PixelInk, open: number, low: number, gone: number, look: Look, wide = 1, size = 1, x = 0, beat = 0): void {
  for (const side of [-1, 1]) for (let i = 7; i >= 0; i--) {
    // The long feathers stand high at the outer end, the short ones hang near the body.
    const a = mix(1.45, mix(1.28, mix(.7, -.55, wide), i / 7), open) - beat, long = (92 - i * 6.5) * mix(.35, 1, open) * size, arm = 6 + (7 - i) * 3.4 * open * size;
    ink.blade(x + side * arm, 34 - low + (7 - i) * 2.4 * open * size, side * Math.cos(a) * long, Math.sin(a) * long, (i < 2 ? 7 : 6) * (.4 + .6 * size), look, side * -(6 + 5 * open) * size, gone);
  }
}
/** The shadow stands over its prey: a head with two eyes above it, and wings that come down round it like a cloak. */
function loom(ink: PixelInk, top: number, open: number, gone: number, head: boolean): void {
  for (const side of [-1, 1]) for (let i = 6; i >= 0; i--) {
    // The first feathers reach far out, the last ones hang down close to the prey.
    const a = mix(mix(-1.2, -1.5, i / 6), mix(.62, -1.2, i / 6), open), y = top - i * 1.5, long = Math.min(mix(66, 84 - i * 3, open), a < 0 ? (y + 5) / -Math.sin(a) : 99);
    // No feather goes below the floor.
    if (long > 6) ink.blade(side * mix(17 - i * 2, 9, open), y, side * Math.cos(a) * long, Math.sin(a) * long, 8, 'night', side * mix(-3, 11, open), gone);
  }
  if (!head) return;
  // Its own body, wider than the prey, so that nobody takes the wings for wings of the prey.
  if (top > 8) for (const side of [-1, 1]) ink.blade(side * 21, -5, side * -13, top + 14, 25, 'night', side * 5, gone);
  const neck = Math.max(-5, top - 16);
  ink.blade(0, neck, 0, Math.max(8, top + 24 - neck), 17, 'night', 0, gone);
  if (gone < 3 && top > 0) for (const eye of [-7, 3]) { ink.block(eye, top + 1, 4, 5, '#b04cff'); ink.block(eye + 1, top + 2, 2, 3, '#fff'); }
}
const deathTouch: Scene = {
  life: 480, throws: 300, still: [300, 90], land: thud(.04, .3),
  draw(c, p) {
    const at = p.square(c.target), king = p.square(c.from), way = between(p, king, at);
    const long = Math.hypot(way.x, way.y) || 1, u = ease((c.t - 70) / 200), end = c.h >= 0 ? ease((c.h - 90) / 170) : 0, floor = p.layers.floor(king);
    dusk(p, at, c, '#12062a', .5);
    flash(p, at, c.h, '#b04cff', 'violet', 150, .8);
    // A dark river on the floor joins the king and his prey for as long as the touch lasts.
    p.layers.floor(king);
    if (u > end) {
      const a = end * long, b = Math.max(a + 2, u * long + (c.h < 0 ? 12 : -6));
      for (let d = 16, i = 0; d < long - 14; d += 13, i++) {
        const k = d / long, bend = i % 2 ? 7 : -5;
        if (k <= u && k >= end) floor.stamp(`fx-dark-pool-${k > u - .1 || end && k < end + .1 ? 0 : 1}`, way.x * k - way.y / long * bend, way.y * k + way.x / long * bend + LIE, i % 2 > 0);
      }
      floor.blade(way.x / long * b, way.y / long * b, -way.x / long * (b - a), -way.y / long * (b - a), 13, 'night', 5 * Math.sin(c.t / 45));
    }
    pool(p.layers.floor(at), 'dark-pool', c.t - 170, c.h >= 0 ? c.t - c.h + 230 : HOLD);
    if (c.king && c.t < 200) p.dress(c.king, 'violet', c.t < 100 ? 0 : (c.t - 100) / 12);
    // A shadow with wings leaves the king and flies to its prey.
    const back = p.layers.near(at, -1), top = c.victim ? tall(c.victim) + 18 : 72;
    if (c.h < 0) {
      const beat = Math.sin(c.t / 24), size = mix(.42, .8, u), open = clamp(c.t / 70) * (.72 + .28 * beat) * (1 - .7 * ease((u - .6) / .3));
      const x = way.x * (u - 1), y = way.y * (u - 1) - 8 * u, ink = u < .06 ? p.layers.near(king, -1) : p.layers.air(at), own = u < .06 ? 0 : 1;
      wings(ink, open, 34 - 34 * size - y * own, 0, 'night', 1, size, x * own);
      if (own) {
        ink.blade(x, y + 40, 0, -46, 10, 'night', 5 * beat);
        for (const eye of [-4, 2]) ink.block(Math.round(x) + eye, Math.round(y) + 30, 2, 3, '#f6e6ff');
      }
      return;
    }
    // On the hit it stands over the prey and has it by the feet. Then its wings come down round it, and all of it goes into the pit.
    // The prey stays in sight to the end.
    const shut = ease((c.h - 90) / 90), down = ease((c.h - 170) / 120), low = Math.round(top - down * (top + 6));
    if (c.h < 300) loom(back, c.h < 100 ? top : low, 1 - .8 * shut, clamp((c.h - 230) / 9, 0, 8), true);
    if (c.victim && c.h < 100) p.dress(c.victim, c.h < 60 ? 'white' : 'ghost', 0, undefined, at);
    else if (c.victim && c.h < 390) {
      p.mask(c.victim);
      p.layers.near(at, 2).stamp(c.victim.frame, 0, 0, c.victim.foot.w < 0, 0, 'ghost', (tall(c.victim) + 2) * ease((c.h - 95) / 175) + .5);
    }
    play(p.layers.near(at, 4), 'hands', [[2, 30], [3, 170], [1, 60], [0, 60]], c.h);
    fling(p, at, c.h - 60, c.few ? 7 : 14, 150, 44, 'night', 44);
  },
};
const COLUMN: Reel = [[0, 30], [2, 50], [3, 60], [4, 60], [2, 60], [5, 60], [6, 60], [7, 60]];
const burn: Scene = {
  life: 520, throws: 530, still: [600, 170], land: thud(.05, .8),
  draw(c, p) {
    const at = p.square(c.target), from = p.square(c.from), way = between(p, from, at), long = Math.hypot(way.x, way.y) || 1, hand = p.layers.air(from), GO = 330, HIT = 530;
    const sx = way.x / long * 22, sy = 34 + way.y / long * 12;
    dusk(p, at, c, '#1c0d2c', .4, 200);
    if (c.h < 0) {
      const glow = p.layers.floor(from), size = c.t < GO ? 56 * ease(c.t / 200) : 0;
      glow.light(sx, sy - 24, size, size * .82, '#ff7a1a', .5);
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
      ball(.4, 5); ball(.22, 4);
      // Flames stream back from the ball as it flies.
      const place = (n: number) => { const u = clamp(n) ** 1.4; return [mix(sx, way.x, u), mix(sy, way.y + 24, u) + 14 * Math.sin(Math.PI * clamp(n))] as const; }, [x, y] = place(k), [ax, ay] = place(k - .12), run = Math.hypot(x - ax, y - ay) || 1;
      for (const [side, far, wide] of [[-7, 26, 6], [7, 26, 6], [0, 44, 11]]) hand.flame(x - (y - ay) / run * side, y + (x - ax) / run * side, -(x - ax) / run * far, -(y - ay) / run * far, wide, Math.floor(c.t / 40) % 2 ? 4 : -4);
      ball(0, Math.floor(c.t / 40) % 4);
      return;
    }
    glow(p, at, c.h, '#ff7a1a', .95, 92);
    blaze(p, at, c.h, 76, c.few);
    const near = crowd(p, at);
    // Tongues of fire lean out behind the pillar, each at its own beat.
    if (c.h > 30 && c.h < 330) for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1, k = (i >> 1) / 2, up = Math.sin(Math.PI * clamp((c.h - 30 - i * 12) / 240)), a = mix(1.15, .35, k);
      tongue(p.layers.near(at, -1), near, side * (10 + 12 * k), 3, side * Math.cos(a) * 62 * up, Math.sin(a) * 74 * up, 11 - 3 * k, side * -(4 + 3 * Math.sin(c.h / 30 + i)));
    }
    burnUp(c, p, 'char');
    lie(p.layers.floor(at), 'burn-scorch', [[2, 90], [3, 200], [4, 120], [5, 110]], c.h, clamp((c.h - 430) / 11, 0, 8));
    // First one sees him white in the light, then the pillar closes over him. The sparks go up more than out.
    play(p.layers.near(at, 2), 'burn-column', COLUMN, c.h - 60);
    fling(p, at, c.h - 45, c.few ? 7 : 14, 92, 52, 'fire', 30);
  },
};
const sacrifice: Scene = {
  life: 560, still: [280, 170], land: thud(.05, .7),
  draw(c, p) {
    const at = p.square(c.target), top = 104, sky = p.layers.air(at), now = p.at(c.target), floor = p.layers.floor(at), shake = c.h < 0 && c.t > 190 ? Math.floor(c.t / 33) % 2 : 0;
    // A storm draws in over the square: the middle cloud first, then one on each side.
    dusk(p, at, c, '#0c1030', .5);
    const reel: Reel = c.h < 200 ? [[0, 50], [1, 60], [2, 90], [3, HOLD]] : [[4, 90], [5, 90]];
    for (const [x, y, late] of [[-34, 7, 70], [34, 9, 110], [0, 0, 0]]) play(sky, 'storm', reel, c.h < 200 ? c.t - late : c.h - 200, x + shake, top + y);
    if (c.h < 0) {
      if (c.me && c.t > 170) p.dress(c.me, Math.floor(c.t / 40) % 2 ? 'white' : 'silver');
      // Two thin forks try the way down.
      if (c.t > 150 && Math.floor(c.t / 45) % 2) play(p.layers.near(at, 2), 'bolt', [[0, HOLD]], c.t, c.t < 220 ? -9 : 7, 24);
      return;
    }
    flash(p, at, c.h, '#6f90f0', 'silver', 150, .62);
    // The lightning splits over the stone. The bolt stands behind the new piece, so that one sees at once who comes.
    forks(p, at, c.h, 74, 'silver', 6);
    if (c.h < 110) for (const [x, w] of [[-9, 9], [8, 7], [0, 15]]) p.layers.near(at, -1).bolt(x, top, -x * .4, -top - 3, w, 'silver', 12);
    const bolt: Reel = [[1, 90], [2, 50], [1, 40], [0, 50]], back = p.layers.near(at, -1), i = frameOf(bolt, c.h);
    if (i >= 0) { back.stamp(`fx-bolt-${i}`); back.chip(`fx-bolt-${i}`, 0, 0, cells[`fx-bolt-${i}`][2], 30, 0, 90, true); }
    play(floor, 'step-crack', [[0, 40], [1, HOLD]], c.h, 0, 0, false, clamp((c.h - 260) / 24, 0, 8));
    fling(p, at, c.h - 20, c.few ? 6 : 13, 160, 40, 'silver', 30);
    if (now && c.h < 45) p.dress(now, 'white');
    if (now) crownOf(p, at, c.h - 120, tall(now), c.few ? 5 : 9);
  },
};
/** Gold sparks burst from the head of a new queen and fall to both sides. */
function crownOf(p: PixelPowers, at: Spot, ms: number, high: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const u = ms / (380 + i * 23 % 120);
    if (u <= 0 || u >= 1) continue;
    const a = Math.PI * (i + .5) / count, out = 1 - (1 - u) ** 2;
    grain(p.layers.near(at, 3), Math.cos(a) * 48 * out, high * .7 + Math.sin(a) * 44 * out - 46 * u * u, u < .45 ? 4 : u < .75 ? 3 : 2, GOLD[i % 2], BRONZE);
  }
}
const promotion: Scene = {
  life: 640,
  draw(c, p) {
    // The pawn turns to light from its feet to its head. The light goes up to the sky, and the new piece stands in it.
    const at = p.square(c.target), now = p.at(c.target), floor = p.layers.floor(at);
    dusk(p, at, c, '#141433', .4);
    pool(floor, 'light-pool', c.t, 280 + 360);
    if (c.h < 0) {
      floor.light(0, 6, mix(24, 80, ease(c.t / 280)), mix(20, 66, ease(c.t / 280)), '#ffc23a', .6);
      if (now) p.dress(now, 'gold', 0, Math.ceil(tall(now) * clamp(c.t / 170)));
      motes(p, at, c.t, c.few ? 4 : 8, 16);
      return;
    }
    flash(p, at, c.h, '#ffc23a', 'gold', 165, .9, [[0, 130], [1, 80], [2, 80], [3, 80]]);
    if (c.h < 90) floor.burst(0, 5, 84, 62, 12, .42, 'gold');
    const wide = frameOf([[50, 130], [32, 60], [16, 50], [6, 50]], c.h);
    heaven(floor, wide, c.h);
    if (now) { if (c.h < 90) p.dress(now, 'white'); else if (c.h < 220) p.dress(now, 'gold'); }
    crownOf(p, at, c.h - 60, now ? tall(now) : 60, c.few ? 6 : 12);
    fling(p, at, c.h - 40, c.few ? 5 : 10, 140, 50, 'gold', 40);
  },
};
/** The Paladin gives himself up: he turns to gold from the foot up, wings of light open, and he goes up in the light. */
const ascent: Scene = {
  life: 2400,
  draw(c, p) {
    const at = p.square(c.target), { me, h: ms } = c, floor = p.layers.floor(at);
    if (ms < 0) return;
    // The board takes the card away a little later. Until then it stays out of the picture.
    if (ms > 560) { if (me?.root.parent) p.mask(me, true); else if (ms > 680) c.h = this.life; }
    if (!c.few) floor.shade(0, 24, 90, '#141433', ms < 60 ? .15 : ms < 400 ? .32 : ms < 470 ? .18 : ms < 530 ? .08 : 0);
    if (ms < 480) floor.light(0, 6, mix(30, 120, ease(ms / 180)), mix(24, 98, ease(ms / 180)), '#ffc23a', ms < 400 ? .6 : .3);
    const wide = frameOf([[8, 60], [26, 60], [44, 260], [24, 60], [10, 60], [4, 50]], ms);
    heaven(floor, wide, ms);
    pool(floor, 'light-pool', ms + 50, 480);
    motes(p, at, ms - 60, c.few ? 5 : 12, 24);
    if (!me || ms > 560) return;
    p.mask(me);
    const rise = clamp((ms - 200) / 360), high = Math.round(74 * rise ** 1.7), ink = p.layers.near(at), left = me.foot.w < 0, frame = c.trail[0].frame, gone = clamp((ms - 400) / 20, 0, 8);
    if (ms > 150) wings(p.layers.near(at, -1), ease((ms - 150) / 110), -high, gone, 'gold', .2, .9);
    if (ms < 200) ink.stamp(frame, 0, 0, left);
    ink.stamp(frame, 0, high, left, gone, ms < 60 ? 'white' : 'gold', 0, ms < 200 && ms >= 60 ? Math.ceil((tall(me) + 2) * (ms - 60) / 140) : undefined);
  },
};
const salvation: Scene = {
  life: 640, still: [0, 300],
  draw(c, p) {
    const UP = 250, at = p.square(c.target), now = p.at(c.target), floor = p.layers.floor(at), { h } = c;
    if (h < 0) return;
    if (!c.few) floor.shade(0, 24, 96, '#141433', h < 40 ? .2 : h < 330 ? .4 : h < 390 ? .24 : h < 440 ? .1 : 0);
    // First a thread from the sky finds the square. Then heaven opens, and the lost piece comes up in it.
    // Its light stays on that one square: nobody else is saved.
    if (h < UP) floor.light(0, 6, 62, 50, '#ffc23a', .55 * ease(h / 120));
    else glow(p, at, h - UP, '#ffc23a', .95);
    const wide = frameOf([[6, 30], [24, 30], [56, 270], [34, 50], [20, 50]], h);
    heaven(floor, wide, h);
    pool(floor, 'light-pool', h + 30, 480);
    motes(p, at, h, c.few ? 3 : 7, 26);
    // It stands: the light is at its brightest, held for a moment, and gold flies off. Nothing touches the neighbours.
    fling(p, at, h - UP, c.few ? 6 : 12, 140, 52, 'gold', 40);
    if (!now) return;
    const deep = tall(now) + 2, sunk = Math.round(deep * (1 - ease((h - 40) / (UP - 60))));
    if (sunk > 0) { p.mask(now); p.layers.near(p.foot(now)).stamp(now.frame, 0, 0, now.foot.w < 0, 0, 'gold', sunk); }
    else if (h < 430) p.dress(now, h > UP && h < UP + 80 ? 'white' : 'gold', h > 380 ? 4 : 0);
  },
};

/** A Queen falls, whoever took her: the stones go dark, and one last light stays. Her crown falls beside the square and rocks to rest in it.
 * `index` 1: a living Queen throws a crown in her own drawing. The one that stays drops when she is gone. */
const queenLost: Scene = {
  life: 1500,
  draw(c, p) {
    const { h: ms, u: side, trail: [{ at: stood, frame, left }] } = c, at = p.spot(stood.x, stood.z), floor = p.layers.floor(at), sky = p.layers.air(at);
    const [start, from, up] = c.index ? [470, 30, 0] : [45, 0, .22], high = c.index ? 34 : 56, fall = (up + Math.sqrt(up * up + .0048 * (high + 7))) / .0024;
    // Half time: the board holds its breath.
    const t = Math.max(0, ms - start) * .62, rest = start + fall / .62, rolled = ms - rest, x = side * (from + (33 - from) * Math.min(1, t / fall));
    const y = t < fall ? high + up * t - .0012 * t * t : 9 * clamp(rolled / 145) * (1 - clamp(rolled / 145)) - 7;
    const night = clamp(ms / 70) * clamp((this.life - ms) / 380);
    if (!c.few) { floor.shade(side * 33, 0, 20, '#10141d', .66 * night); sky.shade(side * 33, 0, 20, '#10141d', .22 * night); }
    floor.light(side * 33, -2, 40, 30, '#ffd98a', .8 * clamp((ms - 160) / 260) * clamp((this.life - ms) / 260));
    if (ms < start) return;
    const gone = Math.floor(clamp((ms - this.life + 220) / 220) * 8), dust = rolled / 300;
    if (dust > 0 && dust < 1) for (const way of [-1, 1]) floor.stamp(`fx-quake-dust-${dust < .4 ? 1 : dust < .75 ? 4 : 5}`, x + way * (8 + 11 * ease(dust)), -10, way < 0);
    if (y < 14 && gone < 6) floor.block(Math.round(x) - 9, -9, 19, 3, '#0b1118');
    // Two columns at a time it turns in the air and rocks on the stone.
    const lean = rolled < 220 ? Math.sin(ms / 58) * (rolled < 0 ? 4 : 2.4 * (1 - rolled / 220)) : 0;
    for (let i = 0; i < 20; i += 2) sky.chip(frame, 11 + i, 0, 2, 9, x - 9 + (left ? 18 - i : i), Math.max(y, -7) + 4 + (i - 9) / 9 * lean, left, gone, ms < start + 60 && !c.index ? 'white' : undefined);
    for (const [when, way] of [[280, -6], [500, 5]]) if (rolled > when && rolled < when + 150) { const r = rolled < when + 50 || rolled > when + 100 ? 3 : 7; sky.burst(x + way, 1, r, r, 4, .3, 'white'); }
  },
};

export const SCENES: Partial<Record<string, Scene>> = {
  Freeze: freeze, IceWall: iceWall, Firewall: firewall, Strike: strike, Haste: haste, Flight: flight, Leap: leap, Vault: hop, SkyLift: skyLift,
  Control: lend('teal', 'teal-pool', false), Mimic: lend('silver', 'freeze-ring', true), March: march, Mercy: mercy(false), MercyHop: mercy(true),
  Darkness: shadowWalk, DarkSink: darkSink, DeathTouch: deathTouch, Burn: burn, Sacrifice: sacrifice, Salvation: salvation, Promotion: promotion, Paladin: ascent, QueenLost: queenLost,
};
