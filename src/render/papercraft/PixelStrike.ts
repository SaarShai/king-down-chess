import type { Vector3, Vector4 } from 'three';
import type { PixelInk } from './PixelInk';
import { attacks } from './PixelGrid';
import type { DrawnStrike } from './PixelStage';
import type { Blocks } from '../pixel/cast/load';

const GOLD = '#f2b73d', LIGHT = '#fdf3dc', RIM = '#84481e';
const DUST = '#efe4c8', DUST_MS = 220;
/** How long the contact star shows, and how long an attack keeps its pixels after the contact. */
const STAR_MS = 90, LAST_MS = 420;

/** What an attack needs from a figure: where its foot stands on the screen (x, y, scale, side). */
export interface Fighter {
  readonly foot: Vector4; readonly attack?: string; readonly side: number;
  /** A living figure strikes: what his blow does to the other one, `ms` after the contact, from that one's foot. */
  burst?(ms: number): Blocks | undefined;
}

/** A star of plain blocks. Each arm is one pixel wide, with a thick middle. */
export function star(ink: PixelInk, r: number, colour: string): void {
  const m = Math.floor(r / 2);
  ink.block(-r, 0, 2 * r + 1, 1, colour); ink.block(0, -r, 1, 2 * r + 1, colour);
  ink.block(-m, -1, 2 * m + 1, 3, colour); ink.block(-1, -m, 3, 2 * m + 1, colour);
  for (let i = 1; i <= m; i++) for (const a of [-1, 1]) for (const b of [-1, 1]) ink.block(a * i, b * i, 1, 1, colour);
}

/** The Archer's golden arrow, `d` pixels along its way. The head leads; two loose sparks turn behind the feathers. */
export function goldenArrow(ink: PixelInk, ux: number, uy: number, d: number): void {
  for (let i = 30; i < 62; i += 5) if (d > i) {
    const wave = Math.round(2 * Math.sin(i + d / 6));
    ink.dot(ux * (d - i) - uy * wave, uy * (d - i) + ux * wave, i < 44 ? 2 : 1, i < 44 ? '#fff3a6' : '#d08224');
  }
  for (const rim of [1, 0]) for (let i = 26; i >= 0; i--) {
    const size = (i < 1 ? 1 : i < 3 ? 3 : i < 6 ? 5 : i > 25 ? 3 : i > 20 ? 5 : 1) + 2 * rim;
    ink.dot(ux * (d - i), uy * (d - i), size, rim ? RIM : i < 3 ? '#fffdf0' : i < 6 ? '#fff3a6' : i > 20 ? (i % 2 ? '#d08224' : '#fff3a6') : '#fac43e');
  }
}

/** An attack in drawn pixels. It keeps the shared clock: the same release, contact and hold as the painted one.
 * The drawings of the figures carry the blow, so only what leaves the hand and the spark of the hit come from here. */
export class PixelStrike implements DrawnStrike {
  private ms = -Infinity;
  private side?: number;
  private burst?: Fighter['burst'];
  /** The foot of the one who is hit, on the board. It stays there when he falls. */
  at?: Vector3;

  constructor(private readonly striker: Fighter, private readonly victim: Fighter | undefined, private readonly flight: number,
    private readonly done: (strike: PixelStrike) => void) {}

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
    const body = victim.foot, up = (flight ? 28 : plan?.up ?? 28) * body.z;
    if (flight && ms >= -flight && ms < 0) {
      const { foot } = striker, [reach, high] = attacks.archer.tip!, zoom = foot.z;
      const x = foot.x + (this.side ?? 1) * reach * zoom, y = foot.y + high * zoom;
      const dx = (body.x - x) / zoom, dy = (body.y + up - y) / zoom, long = Math.hypot(dx, dy) || 1;
      ink.at(x, y);
      goldenArrow(ink, dx / long, dy / long, long * (1 + ms / flight));
    }
    if ((flight || plan?.star) && ms >= 0 && ms < STAR_MS) {
      const r = ms < STAR_MS / 2 ? 9 : 6;
      ink.at(body.x, body.y + up);
      star(ink, r + 1, RIM); star(ink, r, GOLD); star(ink, Math.max(1, r - 4), LIGHT);
    }
    const burst = ground && this.burst?.(ms);
    if (burst) {
      ink.at(ground.x, ground.y);
      for (const [x, y, w, h, colour] of burst) ink.block(this.side! < 0 ? -x - w : x, y, w, h, colour);
    }
  }
}

/** Four blocks of dust move apart from a landing foot. */
export class PixelDust implements DrawnStrike {
  private ms = 0;
  constructor(readonly foot: Vector3, private readonly done: (dust: PixelDust) => void) {}
  draws(): boolean { return true; }
  get busy(): boolean { return this.ms < DUST_MS; }
  update(ms: number): void { this.ms = ms; }
  end(): void { this.ms = Infinity; this.done(this); }

  /** The anchor of `ink` already stands on the foot. */
  paint(ink: PixelInk): void {
    const t = this.ms / DUST_MS;
    if (t < 0 || t >= 1) return;
    const size = t < .5 ? 3 : 2;
    for (const side of [-1, 1]) for (const up of [0, 4])
      ink.dot(side * (12 + Math.round(10 * t)), up + Math.round(4 * t) + 1, size, DUST);
  }
}
