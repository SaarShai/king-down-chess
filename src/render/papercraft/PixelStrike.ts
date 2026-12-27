import type { Vector3, Vector4 } from 'three';
import type { PixelInk } from './PixelInk';
import { attacks } from './PixelGrid';
import type { DrawnStrike } from './PixelStage';
import type { Blocks } from '../pixel/cast/load';

const RIM = '#84481e';
const DUST_MS = 240;
/** How long the contact star and its sparks show, and how long an attack keeps its pixels after the contact. */
const STAR_MS = 90, SPARK_MS = 210, LAST_MS = 220;

/** What an attack needs from a figure: where its foot stands on the screen (x, y, scale, side). */
export interface Fighter {
  readonly foot: Vector4; readonly attack?: string; readonly side: number;
  /** A living figure strikes: what his blow does to the other one, `ms` after the contact, from that one's foot. */
  burst?(ms: number): Blocks | undefined;
}

/** The Archer's golden arrow, `d` pixels along its way. Every part is a row of whole pixels across the way, so the head
 * stays a head on a slanted way. Two loose sparks turn behind the feathers. */
export function goldenArrow(ink: PixelInk, ux: number, uy: number, d: number): void {
  for (let i = 30; i < 62; i += 5) if (d > i) {
    const wave = Math.round(2 * Math.sin(i + d / 6));
    ink.dot(ux * (d - i) - uy * wave, uy * (d - i) + ux * wave, i < 44 ? 2 : 1, i < 44 ? '#fff3a6' : '#d08224');
  }
  // Half the width of the arrow, `i` pixels behind its point: a head of nine, a thin shaft and feathers of six.
  const half = (i: number) => i < 9 ? i * .5 : i > 20 ? 1.6 + (i - 20) * .45 : .5;
  for (const rim of [1, 0]) for (let i = 26; i >= 0; i--) for (let j = -Math.floor(half(i)); j <= half(i); j++) {
    if (i > 20 && !rim && !j && i % 2) continue;
    ink.dot(ux * (d - i) - uy * j, uy * (d - i) + ux * j, rim ? 3 : i > 8 && i < 21 ? 2 : 1,
      rim ? RIM : i < 3 ? '#fffdf0' : i < 9 ? j < 0 ? '#fac43e' : '#fff3a6' : i > 20 ? i % 2 ? '#d08224' : '#fff3a6' : '#fac43e');
  }
}

/** The marks of a claw: three cuts along the blow, white at the heart. They open fast and close from their start. */
function claws(ink: PixelInk, side: number, ms: number): void {
  if (ms < 0 || ms > 150) return;
  const to = Math.min(1, .4 + ms / 60), from = Math.max(0, (ms - 70) / 80);
  for (const row of [-10, 0, 10]) ink.blade(side * (from * 34 - 17), 13 - from * 26 + row, side * 34 * (to - from), -26 * (to - from), 4, 'fire', side * -4);
}

/** An attack in drawn pixels. It keeps the shared clock: the same release, contact and hold as the painted one.
 * The drawings of the figures carry the blow. What leaves the hand and the spark of the hit come from here. */
export class PixelStrike implements DrawnStrike {
  private ms = -Infinity;
  private side?: number;
  private burst?: Fighter['burst'];
  /** The foot of the one who is hit, on the board. It stays there when he falls. */
  at?: Vector3;
  /** No star and no effect of the blow: nobody is hit here. */
  quiet = false;
  /** The light of this blow is painted in the one who falls: no star, no light round it and no splinters. What the blow itself is (claws, thorns, an arrow) stays. */
  lit = false;
  /** A film shows this shot, with what flies in it. */
  filmed = false;

  /** `bite` counts the bites of a Beast in one chain. */
  constructor(private readonly striker: Fighter, readonly victim: Fighter | undefined, private readonly flight: number,
    private readonly done: (strike: PixelStrike) => void, private readonly bite = 1, private readonly few = false) {}

  /** Every painted track of this attack stays away. */
  draws(): boolean { return true; }
  get busy(): boolean { return this.ms < LAST_MS; }
  update(ms: number): void { this.ms = ms; }
  end(): void { this.ms = Infinity; this.done(this); }

  /** `ground`: the place of `at` on the screen. */
  paint(ink: PixelInk, ground?: { x: number; y: number }): void {
    const { striker, victim, flight, ms } = this, key = striker.attack;
    if (key) { this.side ??= striker.side; this.burst ??= striker.burst; }
    const plan = key ? attacks[key] : undefined;
    if (!victim) return;
    const body = victim.foot, up = (flight ? 28 : plan?.up ?? 28) * body.z, way = flight ? Math.sign(body.x - striker.foot.x) : this.side ?? 1;
    if (flight && !this.filmed && ms >= -flight && ms < 0) {
      const { foot } = striker, [reach, high] = attacks.archer.tip!, zoom = foot.z;
      const x = foot.x + (this.side ?? 1) * reach * zoom, y = foot.y + high * zoom;
      const dx = (body.x - x) / zoom, dy = (body.y + up - y) / zoom, long = Math.hypot(dx, dy) || 1;
      ink.at(x, y);
      goldenArrow(ink, dx / long, dy / long, long * (1 + ms / flight));
    }
    if (ms < 0 || this.quiet) return;
    const burst = ground && this.burst?.(ms);
    if (burst) {
      ink.at(ground.x, ground.y);
      for (const [x, y, w, h, colour] of burst) ink.block(this.side! < 0 ? -x - w : x, y, w, h, colour);
    }
    ink.at(body.x, body.y + up);
    if (this.bite > 1) { claws(ink, way, ms); if (this.bite > 2) claws(ink, -way, ms - 40); }
    if (this.lit || !flight && !plan?.star) return;
    // The spark of the hit stands still for a moment and lights both fighters. Then its splinters go on with the blow.
    if (ms < STAR_MS) {
      const first = ms < STAR_MS / 2, size = first ? 21 : 15;
      ink.light(0, 0, 58, 50, '#ffb43a', first ? .6 : .3);
      ink.burst(0, 0, size, size, 8, .36, 'gold');
    }
    if (ms > 20 && ms < SPARK_MS) for (let i = 0; i < (this.few ? 3 : 7); i++) {
      const u = (ms - 20) / (SPARK_MS - 20 - i * 9), a = (i - 3) * .36, far = 12 + (30 + i * 13 % 17) * (1 - (1 - u) ** 2), long = 11 * (1 - u);
      if (u < 1) ink.blade(way * Math.cos(a) * far, Math.sin(a) * far - 9 * u * u, way * Math.cos(a) * long, Math.sin(a) * long, 2, 'gold');
    }
  }
}

/** Two small puffs run out from a landing foot. */
export class PixelDust implements DrawnStrike {
  private ms = 0;
  constructor(readonly foot: Vector3, private readonly done: (dust: PixelDust) => void) {}
  draws(): boolean { return true; }
  get busy(): boolean { return this.ms < DUST_MS; }
  update(ms: number): void { this.ms = ms; }
  end(): void { this.ms = Infinity; this.done(this); }

  /** The anchor of `ink` already stands on the foot. */
  paint(ink: PixelInk): void {
    const { ms } = this, t = ms / DUST_MS;
    if (t < 0 || t >= 1) return;
    const far = 15 + Math.round(11 * (1 - (1 - t) ** 2)), key = `fx-quake-dust-${t < .4 ? 1 : t < .75 ? 4 : 5}`;
    for (const side of [-1, 1]) ink.stamp(key, side * far, -1, side < 0);
  }
}
