// A cut travels through the target. The wind-up, planted contact and spray all use the same direction
// and the same scene clock, including the held frame. No timers or separate animation loop.
import * as THREE from 'three';
import { TILE_SIZE, type PaperPieceHandle } from '../types';
import type { PaperPrimitiveBuilder, PaperVfxEnv, PaperVfxInstance } from './PaperVfx';
import type { Brush } from './StrikeInk';
import { drawSabre } from './Sabre';

const clamp = (v: number) => Math.max(0, Math.min(v, 1));
const smooth = (v: number) => { const t = clamp(v); return t*t*(3-2*t); };
const rand = (i: number) => { const n = Math.sin(i * 71.734 + 2.45) * 43758.5453; return n - Math.floor(n); };
const GOLD = 0xffb02d, WHITE = 0xfff9c9, FIRE = 0xff561a;
const chips = Array.from({ length: 64 }, (_, i) => ({
  angle: rand(i) * 2 - 1, speed: 0.55 + rand(i+74) * 1.15, delay: rand(i+190) * 0.09,
  twist: rand(i+123) * 13 - 6.5, width: 0.5 + rand(i+317), heat: rand(i+403),
}));

/** Times relative to impact. Return to neutral before the mover takes its new square. */
export function pressure(ms: number, lead: number) {
  const f = clamp(1 + ms / Math.max(1, lead));
  const load = smooth(f / 0.41) * (1 - smooth((f - 0.63) / 0.3));
  const hit = smooth((f - 0.67) / 0.33) * (1 - smooth((ms - 55) / 125));
  return { load, hit };
}

// Anchor to the painted body's inclined plane, including its fold at the foot.
export function chest(piece: PaperPieceHandle, height = 0.53): THREE.Vector3 {
  return piece.hingeGroup.localToWorld(new THREE.Vector3(0, piece.height * height, 0));
}

export class Strike {
  private readonly x: number;
  private readonly y: number;
  private readonly tier: number;
  private readonly beast: boolean;
  private readonly heavy: boolean;
  private readonly bow: boolean;
  private readonly queen: boolean;
  private readonly power: number;
  private readonly side: number;
  private readonly wrist = new THREE.Vector3();
  private readonly grip = new THREE.Vector2();
  private readonly neighbours: { piece: PaperPieceHandle; amount: number }[] = [];
  private posed = true;
  private lit = true;

  constructor(private readonly env: PaperVfxEnv, private readonly inst: PaperVfxInstance, private readonly striker: PaperPieceHandle,
              private readonly lead: number, from: number, to: number, flank?: number) {
    const sign = env.host.flipped ? -1 : 1;
    const dx = sign * ((to & 7) - (from & 7)), dy = sign * ((to >> 3) - (from >> 3));
    const len = Math.hypot(dx, dy) || 1;
    this.x = dx / len; this.y = dy / len;
    this.side = Math.sign(flank ?? 0) || (dx < 0 ? -1 : 1);
    const id = inst.timeline.id;
    this.beast = id.startsWith('beast-maul');
    this.tier = id === 'beast-maul-3' ? 2 : id === 'beast-maul-2' ? 1 : 0;
    this.heavy = id === 'ogre-slam' || id === 'rook-ram' || id === 'guard-bash';
    this.bow = id === 'paper-shot';
    this.queen = id === 'queen-sweep';
    this.power = this.beast ? 0.84 + this.tier * 0.25 : this.heavy ? 1.14 : id === 'paper-lunge' ? 0.65 : 1;
    for (const p of env.host.allPieces()) {
      if (p === inst.victim || p === striker || p.square < 0) continue;
      const distance = Math.hypot((to & 7) - (p.square & 7), (to >> 3) - (p.square >> 3));
      if (distance < 1.9) this.neighbours.push({ piece: p, amount: 0.18 * (1.9 - distance) });
    }
  }

  private pose(ms: number): void {
    if (!this.posed) return;
    if (ms >= 180) { this.relax(); return; }
    const { load, hit } = pressure(ms, this.lead);
    const g = this.striker.hingeGroup, side = this.side;
    const across = this.x * (this.queen ? 0.44 : 0.31) + side * Math.abs(this.y) * (this.queen ? -0.49 : this.heavy ? -0.26 : 0.29);
    const lunge = this.bow ? -0.08 * load : -(this.queen ? 0.21 : 0.14) * load + (this.beast ? 0.38 + 0.045 * this.tier : 0.14) * hit;
    // Only the hinge moves. Tile, shadow root and input coordinates stay put.
    g.position.x = TILE_SIZE * (lunge * this.x + side * load * (this.queen ? 0.08 : -0.055));
    g.position.z = -TILE_SIZE * lunge * this.y;
    g.position.y = TILE_SIZE * (this.beast ? hit * 0.17 : hit * 0.05);
    g.rotation.z = across * (load - hit * (this.bow ? 0.28 : 0.85));
    const crouch = (this.beast ? 0.15 : this.heavy ? 0.21 : this.queen ? 0.15 : 0.10) * load;
    g.scale.set(1 + crouch*0.45 - hit * 0.04, 1 - crouch + hit * 0.085, 1);
  }

  private relax(): void {
    if (!this.posed) return;
    this.posed = false;
    const g = this.striker.hingeGroup;
    g.position.set(0, 0, 0); g.scale.set(1, 1, 1); g.rotation.z = 0;
  }

  private light(ms: number): void {
    if (!this.lit) return;
    const k = clamp(1 - Math.abs(ms) / (ms < 0 ? 70 : 210)) ** 2;
    const cool = this.queen && ms < -70 ? 0.055 * pressure(ms, this.lead).load : 0;
    this.striker.setFlash((0.15 * k + cool) * this.power, cool ? '#76c7ff' : '#ff9b31');
    for (const n of this.neighbours) n.piece.setFlash(n.amount * k * this.power, '#ff9e39');
    if (ms >= 210) this.lit = false;
  }

  update(ms: number): void {
    if (ms < -this.lead) return;
    this.pose(ms); this.light(ms);
    const { air, floor } = this.env.ink, { victimFoot: foot, impact, foot: start } = this.inst.anchors;
    if (this.queen || this.heavy || this.tier > 0) {
      const intensity = smooth((ms+this.lead) / (this.lead*0.72)) * (1 - smooth((ms-25)/355));
      floor.shade(foot.x * 0.65 + start.x * 0.35, foot.z * 0.65 + start.z * 0.35, intensity * (this.queen ? 0.49 : 0.32));
    }
    if (this.queen && ms < 320) {
      const h = this.striker.hingeGroup;
      this.wrist.set(this.side*0.17*TILE_SIZE, this.striker.height*0.58, 0);
      this.env.layer.worldToLocal(h.localToWorld(this.wrist));
      air.at(impact.x, impact.y, impact.z).project(this.wrist, this.grip);
      drawSabre(air, ms, this.lead, this.x, this.y, this.side, this.grip);
    }
    if (ms < 0) {
      const { load, hit } = pressure(ms, this.lead);
      const k = (load + hit * 0.7);
      floor.tile(start.x, start.z).spot(0, 0.25, 1.65, 1.6, 0x152546, k * 0.4, 1);
      floor.spot(0, 0.25, 1.2, 0.88, this.beast ? 0xe9490c : this.heavy ? 0xf47510 : 0x357dcc, k * 0.65);
      if (this.queen) return;
      const side = this.x < 0 ? -1 : 1;
      const a = this.inst.anchors.bow;
      air.at(a.x, a.y, a.z);
      const x = -side * (0.42 + 0.24 * load), y = 0.03 + 0.12 * load;
      const ink = this.beast ? 0xff410e : this.heavy ? 0xf9861d : 0x65caff;
      air.spot(x, y, 0.59, 0.54, ink, k * 0.51);
      if (this.beast || this.heavy) return;
      air.streak(x-0.24, y, 0.43, 0, 0.016, WHITE, load);
      air.streak(x, y-0.11, 0, 0.34, 0.022, WHITE, load);
      return;
    }
    if (ms > 620) return;
    const t = ms * 0.001, power = this.power;
    const hot = (1 - clamp(t / 0.14)) ** 2 * (this.heavy ? 0.69 : 1);
    const light = (1 - clamp(t / 0.44)) ** 2;
    const size = power * (1.8 + 0.45 * (1 - hot));
    floor.tile(foot.x, foot.z);
    floor.spot(0, 0.26, size, size, this.beast ? 0xff3708 : 0xff710e, light * 0.64);
    floor.spot(0, 0.18, size*0.55, size*0.42, GOLD, (light + hot)*0.43);
    floor.spot(0, -0.05, size * 0.25, size*0.7, 0xff9c37, light * 0.29);
    const inset = this.heavy ? 0.09 * TILE_SIZE : 0;
    air.at(impact.x - this.x*inset, impact.y, impact.z + this.y*inset);
    air.spot(0, 0, 0.95*power, 0.86*power, FIRE, hot * 0.35);
    air.spot(0, 0, 0.39*power, 0.34*power, GOLD, hot * 0.67);
    air.spot(0, 0, 0.149, 0.136, WHITE, hot * 1.42);
    // A fan with a leading spray and a few flecks that come back against the blade.
    const angle = Math.atan2(this.y, this.x) + (this.queen || this.heavy ? this.side * Math.sign(this.y || 1) * 0.92 : 0);
    for (let i = 0; i < Math.floor((this.heavy ? 30 : 44) * power); i++) {
      const p = chips[i], dt = t + 0.036 - p.delay * (i % 3 ? 0.4 : 1);
      if (dt <= 0) continue;
      const a = angle + p.angle * (i % 4 ? 0.74 : 3.3);
      const f = 1 - clamp(dt / (0.24 + 0.32 * p.heat));
      if (!f) continue;
      const d = (0.19 + 1.08 * (1 - Math.exp(-dt * 7.1))) * power * p.speed;
      const vx = Math.cos(a), vy = Math.sin(a), x = vx*d, y = vy*d + dt * (1.08 - 3.95*dt);
      if (i % 5 === 0 && t > 0.035) {
        scrap(air, x, y, p.twist * dt * 2, 0.128 * p.width * Math.sqrt(f), f, this.beast);
      } else {
        const length = (0.07 + 0.21*hot + 0.145*light) * p.width * f * (this.heavy ? 0.75 : 1);
        air.spot(x, y, 0.135 * f, 0.135 * f, FIRE, f * 0.63);
        air.streak(x-vx*length, y-vy*length, vx*length, vy*length, (0.012 + 0.014*hot) * p.width, p.heat > 0.45 ? WHITE : GOLD, f);
      }
    }
  }

  end(): void { this.relax(); this.light(211); }
}

function scrap(b: Brush, x: number, y: number, a: number, length: number, f: number, beast: boolean) {
  const u = length * Math.cos(a), v = length * Math.sin(a), w = Math.sin(a*2) * 0.46;
  b.quad(x-u, y-v, x+v*w, y-u*w, x+u, y+v, x-0.22*v, y+0.22*u, beast ? 0x841c17 : 0x462131, clamp(2*f));
  b.quad(x-u*0.87, y-v*0.87, x+v*w, y-u*w, x+u, y+v, x+u*0.32, y+v*0.32, w > 0 ? 0xffdf91 : 0xcb6c28, clamp(2*f));
}

// The edge runs from the attacker's side through the breast, widening in the middle.
// Three nested strokes form a dark cut, the hot bevel and a fine white edge.
function blade(b: Brush, a: number, lo: number, hi: number, bend: number, width: number, shift: number, alpha: number, edge: number) {
  const dx = Math.cos(a), dy = Math.sin(a);
  for (let pass = 0; pass < 3; pass++) {
    const w = width * (pass === 0 ? 1.26 : pass === 1 ? 1 : 0.35), color = pass === 0 ? edge : pass === 1 ? 0xff972e : 0xffffdb;
    let ax = 0, ay = 0, bx = 0, by = 0;
    for (let i = 0; i <= 18; i++) {
      const k = i/18, t = lo+(hi-lo)*k;
      const x = t*dx - (t*t*bend + shift)*dy, y = t*dy + (t*t*bend + shift)*dx;
      const z = Math.sin(k*Math.PI) * w;
      const cx = x + dy*z, cy = y - dx*z, ex = x-dy*z*0.48, ey = y+dx*z*0.48;
      if (i) b.quad(ax, ay, bx, by, ex, ey, cx, cy, color, alpha, pass === 0 ? 1 : 0.45);
      ax = cx; ay = cy; bx = ex; by = ey;
    }
  }
}

export const drawCut: PaperPrimitiveBuilder = (track, { ink }) => {
  const secondary = track.id === 'slash2';
  const width = track.width ?? 0.6;
  const reach = (typeof track.radius === 'number' ? track.radius : 2.3) / 2.3;
  return {
    update({ inst, u, done }) {
      if (done) return;
      const { impact: p, foot: a, victimFoot: b } = inst.anchors;
      const dx = a ? b.x - a.x : 0, dy = a ? a.z - b.z : 1;
      const sign = dx < 0 ? -1 : 1, id = inst.timeline.id;
      const beast = id.startsWith('beast-maul'), queen = id === 'queen-sweep';
      if (queen && inst.shared.strike) return; // The live cut follows the fighter's moving wrist.
      const heavy = id === 'rook-ram' || id === 'ogre-slam' || id === 'guard-bash';
      const dir = Math.atan2(dy, dx), alpha = smooth(u / 0.14) * (1 - smooth((u - 0.29) / 0.45));
      if (!alpha) return;
      const air = ink.air.at(p.x, p.y, p.z);
      const head = (smooth(u / (secondary ? 0.22 : 0.33)) * 2.35 - 1) * reach;
      const tail = (-0.94 + 2.24 * smooth((u - 0.16) / 0.7)) * reach;
      if (head <= tail) return;
      if (heavy) {
        const x = Math.cos(dir), y = Math.sin(dir);
        for (const j of [-1, 1]) {
          const d = 0.28 + 0.48*u, len = 0.6 * (head - tail);
          air.streak(-0.2*x-y*j*d, -0.2*y+x*j*d, -y*j*len, x*j*len, 0.035, GOLD, alpha*0.81);
        }
      } else if (beast) {
        for (const j of [-1, 0, 1]) blade(air, dir + (secondary ? -0.75 : 0.39), tail*0.76, head*(0.71-0.09*j), -0.24, 0.047*width, j*0.13, alpha, 0x8a0f12);
      } else {
        const a = dir - (queen ? 0.71 : 0.23) * sign;
        blade(air, a, tail, head, sign * (queen ? 0.34 : 0.11), 0.096*width, 0, alpha, queen ? 0x751834 : 0x552719);
        if (queen) blade(air, a, tail, head*0.87, sign*0.39, 0.012, sign*0.14, alpha*0.84, 0x940d22);
      }
    },
    release() {}, dispose() {},
  };
};

// A broken low wave, with gaps left at the fighter's feet. No card texture or tessellation on landing.
export const drawWave: PaperPrimitiveBuilder = (t, { ink }) => {
  const [r0, r1] = Array.isArray(t.radius) ? t.radius : [0.5, 2.4];
  return {
    update({ inst, done, u }) {
      if (done || !t.anchor) return;
      const p = inst.anchors[t.anchor], b = ink.floor.tile(p.x, p.z);
      const r = (r0 + (r1-r0) * (1-(1-u)**3)) / 4, w = 0.048*(1-u);
      for (let i = 0; i < 36; i++) {
        const a = i*Math.PI/18, h = Math.sin(3*a + 1.3);
        if (h <= -0.42) continue;
        const x = Math.cos(a), y = Math.sin(a), v = Math.cos(a + 0.18), z = Math.sin(a + 0.18);
        b.quad(x*r,y*r,v*r,z*r,v*(r-w),z*(r-w),x*(r-w),y*(r-w), 0xffcc83, (0.27 + 0.31*h)*(1-u), 0.5);
      }
    },
    release() {}, dispose() {},
  };
};

/** Small curls of dust stay on the stone. Heavier fragments hop, turn over, skid and lose their shadow
 * as they come to rest. The position follows the same ballistic arc on a short or a long frame. */
export const drawDebris: PaperPrimitiveBuilder = (track, { ink }) => {
  const dust = track.type === 'puffs', n = Math.min(track.count ?? 10, chips.length);
  const colors = Array.isArray(track.colours) ? track.colours.map(c => parseInt(c.slice(1), 16)) : [0xffd983];
  const life = Math.min(dust ? 0.34 : 0.54, track.life?.[1] ?? 0.45);
  const reach = (track.speed?.[1] ?? 0.8) * (dust ? 0.72 : 0.9);
  let active = false;
  return {
    update({ inst, since }) {
      active = since < life;
      if (!active || !track.anchor) return;
      const p = inst.anchors[track.anchor], f = inst.anchors.victimFoot;
      const foot = f ?? p, b = ink.floor.tile(foot.x, foot.z);
      for (let i = 0; i < n; i++) {
        const c = chips[i], t = clamp(since / (life * (0.64 + 0.36 * c.heat)));
        if (t >= 1) continue;
        const angle = c.angle * Math.PI, travel = 1 - (1-t)**3;
        const d = (dust ? 0.13 : 0.06) + reach * (0.24 + c.speed * 0.4) * travel;
        const x = d * Math.cos(angle), y = d * Math.sin(angle);
        if (dust) {
          const radius = (0.05 + 0.18*t) * c.width;
          b.spot(x, y, radius*1.38, radius, colors[i % colors.length], 0.38*(1-t), 1, 1.6);
        } else {
          const lift = t < 0.69 ? 4*t*(0.69-t) : (t-0.69)*(1-t)*3;
          const altitude = (p.y / TILE_SIZE) * clamp(1-t/0.69) + (track.upBoost ?? 0.7) * lift;
          const w = (track.size?.[1] ?? 0.12) * (0.36 + c.heat*0.23) * Math.sqrt(1-t);
          b.spot(x, y, w*1.1, w*0.52, 0x2d1423, 0.38*(1-t), 1);
          const u = Math.cos(c.twist*travel)*w, v = Math.sin(c.twist*travel)*w, s = 0.42*Math.sin(t*c.twist*3);
          const a = ink.air.at(foot.x + x*TILE_SIZE, foot.y + altitude*TILE_SIZE, foot.z - y*TILE_SIZE);
          a.quad(-u, -v, s*v, -s*u, u, v, -0.1*v, 0.1*u, s > 0 ? colors[i%colors.length] : 0x634131, clamp(3*(1-t)));
        }
      }
    },
    busy: () => active,
    release() { active = false; }, dispose() {},
  };
};
