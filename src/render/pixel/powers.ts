// The card and king powers on the Pixel board. A power either plays its own scene, or it dresses the figure's real walk and
// attack: `before` winds up, `carry` replaces the last walk, `trail` runs beside the move, and `after` ends it.
// The floor of a square is the line at the figure's feet: what lies, lands or grows there stands on `footOf`.
import { K, P, colorOf, typeOf, type Move, type Position } from '../../rules/engine';
import type { GameRules } from '../../game-rules';
import { cardAction, cardLender, needsPower, walkAction } from '../effects/card-action';
import type { Actor, Prop, Spark } from './PixelBoard';

type Point = { x: number; y: number };
type Pixel = readonly [x: number, y: number];
/** What a power needs from the board. Positions are screen squares; `snap` turns art pixels into canvas pixels. */
export interface Stage {
  rules(): GameRules; actors: () => Actor[]; add(a: Actor): void; rest(code: number, sq: number): Actor;
  cell(sq: number): Point; footOf(x: number, y: number): Pixel; snap(v: number): number; tall(code: number): number;
  ground(draw: Spark): void; prop(prop: Prop): void; spark(draw: Spark): void; shake(x: number, y: number): void;
  fx(name: string, x: number, y: number, gone?: number, flip?: boolean): void;
  ghost(a: Actor, more: Partial<Actor>): void; block(x: number, y: number, size: number, colour: string): void;
  frameAt(lengths: number[], ms: number): number;
  run(ms: number, own: number, draw: (t: number, elapsed: number) => void, until?: { end: boolean }): Promise<boolean>;
  travel(a: Actor, to: Point, own: number, leap: boolean, fast?: number): Promise<boolean>;
  dust(a: Actor, own: number): void; face(a: Actor, side: number): void; contact(sq: number, victim: Actor): void; hold(ms: number): void; sound(): void;
  cover(a: Actor, kind: Cover): { grow: number };
}
export type Cover = 'freeze' | 'ward' | 'firewall';
/** How a power changes an ordinary walk or attack. */
export interface Dress { before?(): Promise<unknown>; carry?(a: Actor, end: Point): Promise<boolean>; after?(): Promise<unknown>; leap?: boolean; fast?: number }

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function pixelPowers(s: Stage) {
  const at = (sq: number) => { const c = s.cell(sq); return s.actors().find(a => !a.hidden && a.x === c.x && a.y === c.y); };
  const footAt = (p: Point) => s.footOf(p.x, p.y);
  /** A patch on the floor that opens, stays and closes: `name` has frames 0 to 3 for the patch and 4 and 5 for its end. */
  const pool = (name: string, p: Point, time: () => number, close: number) => s.ground(() => { const ms = time(); if (ms < 0) return; const i = ms < close ? [0, 1, 2, 3][s.frameAt([60, 60, 130, 1e9], ms)] : 4 + s.frameAt([90, 90, 1], ms - close); if (i < 6) s.fx(`${name}-${i}`, ...footAt(p)); });
  const show = (p: Point, more: number, draw: () => void, front = false) => s.prop({ y: p.y + more, front, draw });

  // ---- scenes of their own --------------------------------------------------------------------------------------
  /** Fire Starter: the fire runs along the floor to the victim, and the enemy's home line burns to both sides. */
  async function fireStarter(a: Actor, victim: Actor, move: Move, own: number): Promise<void> {
    const end = s.cell(move.to), from = { x: a.x, y: a.y }, dx = end.x - a.x, dy = end.y - a.y, long = Math.hypot(dx, dy) || 1, START = 220, RUN = 200 + 45 * long, HIT = START + RUN; let ms = 0, struck = false, walk: Promise<boolean> | undefined;
    if (Math.abs(dx) > .05) s.face(a, dx);
    const tufts = Math.ceil(long * 2.4);
    for (let i = 0; i <= tufts; i++) { const u = i / tufts, p = { x: from.x + dx * u, y: from.y + dy * u }, born = START + RUN * u - 30; show(p, .015, () => { const k = s.frameAt([50, 90, 90, 90, 80, 1], ms - born); if (ms >= born && k < 5) s.fx(`burn-column-${[0, 1, 5, 6, 7][k]}`, ...footAt(p), 0, i % 2 > 0); }); }
    for (const side of [-2, -1, 1, 2]) { const p = { x: end.x + side * .42, y: end.y }, born = HIT + 60 + Math.abs(side) * 70; if (p.x > -.4 && p.x < 7.4) show(p, .03, () => { const k = s.frameAt([50, 70, 70, 70, 90, 80, 80, 1], ms - born); if (ms >= born && k < 7) s.fx(`burn-column-${[0, 1, 0, 1, 5, 6, 7][k]}`, ...footAt(p), 0, side > 0); }); }
    s.ground(() => { if (ms >= HIT) s.fx(`burn-scorch-${s.frameAt([50, 60, 260, 190, 200, 1], ms - HIT)}`, ...footAt(end), clamp(Math.floor((ms - HIT - 620) / 35), 0, 8)); });
    show(end, .02, () => { if (ms < HIT) return; const i = s.frameAt([40, 45, 65, 65, 65, 65, 65, 60, 70, 80, 1], ms - HIT); if (i < 10) s.fx(`burn-column-${[0, 1, 2, 3, 4, 2, 3, 5, 6, 7][i]}`, ...footAt(end)); });
    await s.run(HIT + 900, own, (_t, now) => {
      ms = now; if (!walk) { a.crouch = ms > 60 && ms < START + 90 ? true : undefined; a.lift = ms < 130 ? Math.round(9 * Math.sin(Math.PI * ms / 130)) : 0; } // a stamp lights the floor
      s.shake(0, ms > 130 && ms < 190 ? 1 : 0);
      if (ms >= HIT && !struck) { struck = true; s.contact(move.captures[0], victim); s.hold(45); }
      if (struck) { const past = ms - HIT; victim.look = past < 70 ? 'white' : 'char'; victim.dx = past < 60 ? 0 : Math.floor(past / 40) % 2; victim.crouch = true; victim.gone = clamp(Math.floor((past - 150) / 30), 0, 8); if (past > 390) victim.hidden = true; s.shake(past < 260 ? Math.floor(past / 40) % 2 ? 1 : -1 : 0, 0); }
      if (ms >= HIT + 440 && !walk) { a.crouch = undefined; walk = s.travel(a, end, own, false); }
    });
    if (walk) await walk;
  }
  /** Sacrifice: a storm cloud gathers over the pawn, lightning strikes it to the floor, and the lost piece stands there. */
  async function sacrifice(a: Actor, code: number, own: number): Promise<void> {
    const HIT = 430, p = { x: a.x, y: a.y }; let [x, y] = footAt(p), top = y - s.snap(88), ms = 0, struck = false;
    show(p, .02, () => { const i = s.frameAt([45, 45, 110, 90, 1], ms - HIT); if (ms >= HIT && i < 4) s.fx(`bolt-${[0, 1, 1, 2][i]}`, x, y, 0, i === 2); }, true);
    show(p, .03, () => { const i = ms < HIT + 330 ? [0, 1, 2, 3][s.frameAt([90, 90, 180, 1e9], ms)] : 4 + s.frameAt([90, 90, 1], ms - HIT - 330); if (i < 6) s.fx(`storm-${i}`, x + s.snap(ms > 300 && ms < HIT ? Math.floor(ms / 35) % 2 : 0), top); }, true);
    s.ground(() => { if (ms > HIT + 40) { const i = s.frameAt([60, 90, 90, 90, 1], ms - HIT - 40); if (i < 4) s.fx(`light-pool-${[1, 2, 4, 5][i]}`, x, y); } });
    await s.run(1080, own, (_t, now) => {
      ms = now; [x, y] = footAt(p); top = y - s.snap(88); const past = ms - HIT; a.crouch = past < 0 ? ms > 120 : past < 260 ? true : undefined;
      if (past >= 45 && !struck) { struck = true; s.sound(); s.hold(45); a.code = code; }
      a.look = past < 0 ? 'plain' : past < 190 ? 'white' : past < 300 && Math.floor(past / 40) % 2 ? 'white' : 'plain'; const force = past < 0 ? 0 : past < 110 ? 2 : past < 200 ? 1 : 0; s.shake([force, -force][Math.floor(ms / 35) % 2], 0);
    });
  }
  /** Morph: violet smoke winds round the pawn and closes; it opens on another piece. */
  async function morph(a: Actor, code: number, own: number): Promise<void> {
    const p = { x: a.x, y: a.y }, OPEN = 600; let ms = 0;
    pool('dark-pool', p, () => ms, 780);
    show(p, .02, () => { const i = ms < 80 ? -1 : ms < 210 ? 0 : ms < OPEN ? 1 : ms < OPEN + 170 ? 2 : 3; if (i < 0 || i > 2) return; s.fx(`swirl-${i}`, ...footAt(p), i === 2 ? clamp(Math.floor((ms - OPEN - 70) / 14), 0, 7) : 0, i < 2 && Math.floor(ms / 65) % 2 > 0); });
    await s.run(980, own, (_t, now) => { ms = now; a.crouch = ms < OPEN ? true : undefined; a.dx = ms > 80 && ms < 210 ? Math.floor(ms / 40) % 2 : 0; if (ms > 330 && a.code !== code) { a.code = code; s.sound(); } a.hidden = ms > 215 && ms < OPEN; a.look = ms > OPEN - 60 && ms < OPEN + 90 ? 'violet' : ms < OPEN && ms > 120 ? 'violet' : 'plain'; });
  }
  /** Salvation: a pool of light opens on the floor, and the lost piece rises out of it. */
  async function salvation(code: number, sq: number, own: number): Promise<void> {
    const a = s.rest(code, sq), p = { x: a.x, y: a.y }, deep = s.tall(code) + 4; let [x, y] = footAt(p), ms = 0, heard = false; a.sunk = deep; a.look = 'gold'; s.add(a);
    pool('light-pool', p, () => ms, 900);
    show(p, -.01, () => { const i = ms < 180 ? -1 : ms < 250 ? 0 : ms < 820 ? 1 : ms < 930 ? 2 : -1; if (i >= 0) s.fx(`light-shaft-${i}`, x, y, i === 2 ? clamp(Math.floor((ms - 820) / 14), 0, 7) : 0); });
    show(p, .02, () => { for (let i = 0; i < 12; i++) { const k = (ms - 200 - i * 41) / 380; if (k <= 0 || k >= 1) continue; s.block(x + s.snap(Math.round(Math.cos(i * 2.4) * (20 + i % 4 * 4))), y - s.snap(Math.round(4 + k * (44 + i * 7 % 30))), k < .7 ? 3 : 2, i % 2 ? '#fffdeb' : '#f5b838'); } });
    await s.run(1120, own, (_t, now) => { ms = now; [x, y] = footAt(p); const up = ease((ms - 240) / 460); a.sunk = Math.round(deep * (1 - up)); a.crouch = false; a.look = ms < 760 ? 'gold' : ms < 850 ? 'white' : 'plain'; if (up > .5 && !heard) { heard = true; s.sound(); } if (up >= 1) { a.sunk = 0; a.crouch = ms < 900 ? true : undefined; } });
  }
  /** Curse: shadow hands come out of the floor, take the enemy and drag it one square. */
  async function curse(a: Actor, end: Point, own: number): Promise<void> {
    const from = { x: a.x, y: a.y }, PULL = 380, DRAG = 420, LET = PULL + DRAG; let ms = 0, heard = false;
    s.ground(() => { const i = ms < LET + 60 ? [0, 1, 2, 3][s.frameAt([60, 60, 200, 1e9], ms)] : 4 + s.frameAt([110, 110, 1], ms - LET - 60); if (i < 6) s.fx(`dark-pool-${ms > PULL && ms < LET ? 2 + Math.floor(ms / 80) % 2 : i}`, ...footAt(a)); });
    s.prop({ get y() { return a.y + .02; }, draw: () => { const i = ms < 90 ? -1 : ms < LET ? [0, 1, 2, 3][s.frameAt([70, 90, 120, 1e9], ms - 90)] : [2, 1, 0, -1][s.frameAt([80, 70, 70, 1e9], ms - LET)]; if (i >= 0) s.fx(`hands-${i}`, ...footAt(a)); } });
    await s.run(LET + 330, own, (_t, now) => {
      ms = now; const u = clamp((ms - PULL) / DRAG), jerk = Math.floor(u * 4) / 4 + ease((u * 4) % 1) / 4; // four pulls
      a.x = mix(from.x, end.x, u >= 1 ? 1 : jerk); a.y = mix(from.y, end.y, u >= 1 ? 1 : jerk); a.look = ms > 200 && ms < LET + 90 ? 'violet' : 'plain'; a.crouch = ms > 260 && ms < LET + 160 ? true : undefined; a.dx = ms > 200 && ms < PULL ? [1, -1][Math.floor(ms / 40) % 2] : 0;
      if (u > 0 && !heard) { heard = true; s.sound(); } if (u >= 1) { a.x = end.x; a.y = end.y; }
    });
  }
  /** Sky Lift: a cloud takes each of the two figures up, and the clouds change places. */
  async function skyLift(a: Actor, b: Actor, own: number): Promise<void> {
    const UP = 330, GO = 560, DOWN = 230, pa = { x: a.x, y: a.y }, pb = { x: b.x, y: b.y }, long = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1, side = { x: -(pb.y - pa.y) / long, y: (pb.x - pa.x) / long }; let ms = 0, heard = false;
    const units = [{ a, from: pa, to: pb, way: 1 }, { a: b, from: pb, to: pa, way: -1 }];
    for (const { a: figure } of units) s.prop({ front: true, get y() { return figure.y + .02; }, draw: () => { const end = UP + GO + DOWN, i = ms < end ? [0, 1, 2, 3][s.frameAt([70, 70, 260, 1e9], ms)] : 4 + s.frameAt([90, 90, 1], ms - end), [x, y] = footAt(figure); if (i < 6) s.fx(`cloud-${ms > 420 && ms < end ? 2 + Math.floor(ms / 180) % 2 : i}`, x, y - s.snap(figure.lift)); } });
    for (const { a: figure } of units) s.ground(() => shadow(figure));
    await s.run(UP + GO + DOWN + 190, own, (_t, now) => {
      ms = now; const u = ease((ms - UP + 60) / GO), high = 26 * ease((ms - 140) / (UP - 140)) * (1 - ease((ms - UP - GO) / DOWN));
      for (const { a: figure, from, to, way } of units) { const bow = Math.sin(Math.PI * u) * .42 * way; figure.x = u >= 1 ? to.x : mix(from.x, to.x, u) + side.x * bow; figure.y = u >= 1 ? to.y : mix(from.y, to.y, u) + side.y * bow; figure.lift = Math.round(high + (high > 20 ? Math.sin(ms / 90) * 1.5 : 0)); figure.front = high > 1; figure.crouch = ms < 140 || ms > UP + GO + DOWN - 40 && ms < UP + GO + DOWN + 90 ? true : undefined; if (u >= 1 && high < .5) figure.lift = 0; }
      if (ms > UP && !heard) { heard = true; s.sound(); }
    });
  }
  /** Ice Wall and Firewall: the shield grows round one figure, or runs from the king through the whole army. */
  async function shield(kind: 'ward' | 'firewall', guarded: Actor[], source: Point, own: number): Promise<void> {
    const GROW = kind === 'ward' ? 420 : 330, units = guarded.map(a => ({ a, held: s.cover(a, kind), wait: 120 + 65 * Math.max(Math.abs(a.x - source.x), Math.abs(a.y - source.y)) })), last = Math.max(...units.map(u => u.wait)); let heard = false;
    for (const unit of units) unit.held.grow = 0;
    await s.run(last + GROW + 260, own, (_t, ms) => { for (const { a, held, wait } of units) { const past = ms - wait; held.grow = clamp(past / GROW); a.crouch = past > -80 && past < 90 ? true : undefined; a.look = past > GROW * .45 && past < GROW * .45 + 70 ? 'white' : 'plain'; } if (ms > 120 + GROW * .4 && !heard) { heard = true; s.sound(); } });
    for (const { a, held } of units) { held.grow = 1; a.look = 'plain'; }
  }
  /** A quiet Darkness step: the figure sinks into a pool of shadow and rises out of another one. */
  async function darkSink(a: Actor, end: Point, own: number): Promise<void> {
    const from = { x: a.x, y: a.y }, deep = s.tall(a.code) + 4; let ms = 0, heard = false;
    pool('dark-pool', from, () => ms, 430); pool('dark-pool', end, () => ms - 330, 560);
    await s.run(1080, own, (_t, now) => { ms = now; const down = ease((ms - 130) / 260), up = ease((ms - 510) / 280); if (ms >= 450) { a.x = end.x; a.y = end.y; if (!heard) { heard = true; s.sound(); } } a.sunk = Math.round(deep * (ms < 450 ? down : 1 - up)); a.look = ms > 70 && ms < 830 ? 'violet' : 'plain'; a.crouch = ms < 130 && ms > 40 ? true : up >= 1 && ms < 900 ? true : up > 0 && up < 1 || down > 0 && ms < 450 ? false : undefined; });
    a.sunk = 0;
  }
  /** Mirror: a glass stands up beside the king and breaks, and its light goes to the place of the copied card. */
  async function mirror(king: Actor, target: Point, own: number): Promise<void> {
    const side = king.x > 3.5 ? -1 : 1, p = { x: king.x + side * .62, y: king.y }, BREAK = 430; let ms = 0;
    show(p, .02, () => { const [x, y] = footAt(p), i = ms < 280 ? 0 : ms < 360 ? 1 : ms < BREAK ? 2 : 3; if (ms < BREAK + 150) s.fx(`glass-${i}`, x, y, ms < 110 ? 7 - Math.floor(ms / 16) : i === 3 ? clamp(Math.floor((ms - BREAK - 60) / 12), 0, 7) : 0); });
    s.spark(() => { const u = (ms - BREAK) / 230; if (u <= 0 || u >= 1.25) return; const [ax, y] = footAt(p), [bx, ty] = footAt(target), ay = y - s.snap(36), by = ty - s.snap(26); for (let i = 0; i < 7; i++) { const k = clamp(u - i * .05); if (k <= 0 || k >= 1) continue; const size = 7 - i; s.block(ax + s.snap(Math.round(s.snap(1) ? (bx - ax) * ease(k) / s.snap(1) : 0)), ay + s.snap(Math.round((by - ay) * ease(k) / s.snap(1) - 22 * Math.sin(Math.PI * k))), size, i < 2 ? '#f8fcff' : i < 4 ? '#b8d0ea' : '#5f7fc4'); } });
    await s.run(BREAK + 250, own, (_t, now) => { ms = now; king.crouch = ms > 330 && ms < BREAK ? true : undefined; });
  }

  // ---- dress for a walk or an attack ----------------------------------------------------------------------------
  /** The flat shade under a figure in the air. */
  function shadow(a: Actor): void { if (a.lift < 6 || a.hidden) return; const [x, y] = footAt(a), w = a.lift > 30 ? 11 : 15; for (const [dy, cut] of [[-2, 4], [-1, 1], [0, 0], [1, 1], [2, 4]]) for (let i = -w + cut; i <= w - cut; i++) if ((i + dy) & 1) s.block(x + s.snap(i), y + s.snap(dy), 1, '#241827'); }
  /** Runs beside the move and leaves something behind each time the figure has gone `gap` squares. */
  function trail(a: Actor, own: number, gap: number, leave: (p: Point, n: number, born: number, time: () => number) => void, each?: (ms: number) => void): () => void {
    const until = { end: false }; let last = { x: a.x, y: a.y }, n = 0, ms = 0;
    void s.run(8000, own, (_t, now) => { ms = now; each?.(ms); const far = Math.hypot(a.x - last.x, a.y - last.y); if (far >= gap && !a.hidden) { last = { x: a.x, y: a.y }; leave(last, n++, ms, () => ms); } }, until);
    return () => { until.end = true; };
  }
  /** Copies of the figure that stay behind it and break into pixels. */
  const echoes = (a: Actor, look: Actor['look']) => (p: Point, _n: number, born: number, time: () => number) => { const { code, flip, frame, dx, lift } = a, dy = a.dy; s.prop({ get y() { return Math.min(p.y, a.y) - .02; }, draw: () => { const gone = 2 + Math.floor((time() - born) / 55); if (gone < 8) s.ghost(a, { code, flip, frame, dx, dy, lift, look, gone, ...p, hidden: false }); } }); };
  /** The figures that somebody jumps over duck. */
  const duck = (a: Actor, own: number) => trail(a, own, 9, () => {}, () => { for (const o of s.actors()) if (o !== a && a.lift > 8) o.crouch = Math.hypot(o.x - a.x, o.y - a.y) < .7 ? true : undefined; });
  const late = (own: number, ms: number, draw: (now: number) => void) => s.run(ms, own, (_t, now) => draw(now));
  /** One high arc. */
  function arc(a: Actor, end: Point, own: number, ms: number, high: number, each?: (t: number, now: number) => void): Promise<boolean> {
    const from = { x: a.x, y: a.y }; if (Math.abs(end.x - a.x) > .05) s.face(a, end.x - a.x); a.front = true; s.ground(() => shadow(a));
    return s.run(ms, own, (t, now) => { const u = ease(t); a.x = t >= 1 ? end.x : mix(from.x, end.x, u); a.y = t >= 1 ? end.y : mix(from.y, end.y, u); a.lift = Math.round(high * Math.sin(Math.PI * t) ** .8); a.crouch = false; each?.(t, now); if (t >= 1) { a.lift = 0; a.front = false; a.turn = 0; a.crouch = undefined; } });
  }
  function dress(id: string, a: Actor, move: Move, before: Position, own: number): Dress {
    const start = { x: a.x, y: a.y }, end = s.cell(move.to); let stop = () => {};
    const ring = (name: string, p: Point) => { let ms = 0; s.ground(() => { const i = s.frameAt([50, 60, 80, 80, 90, 90, 1], ms); if (i < 6) s.fx(`${name}-${i}`, ...footAt(p)); }); return late(own, 450, now => { ms = now; }); };
    if (id === 'Strike') return { fast: .62,
      before: async () => { let ms = 0; show(start, .02, () => { const i = s.frameAt([50, 70, 70, 60, 60, 1], ms); if (i < 5) s.fx(`burn-column-${[0, 1, 0, 1, 5][i]}`, ...footAt(start), 0, i > 1); }); void late(own, 330, now => { ms = now; }); await late(own, 210, () => { a.crouch = true; }); a.crouch = undefined;
        stop = trail(a, own, .3, (p, n, born, time) => show(p, -.03, () => { const i = s.frameAt([70, 90, 100, 100, 1], time() - born); if (i < 4) s.fx(`burn-column-${[1, 5, 6, 7][i]}`, ...footAt(p), 0, n % 2 > 0); })); },
      after: async () => { let ms = 0; const p = { x: a.x, y: a.y }; s.ground(() => { const i = s.frameAt([40, 60, 130, 110, 100, 1], ms); s.fx(`burn-scorch-${i}`, ...footAt(p), clamp(Math.floor((ms - 330) / 25), 0, 8)); }); show(p, .02, () => { const i = s.frameAt([50, 60, 70, 70, 70, 90, 1], ms); if (i < 6) s.fx(`firewall-${i}`, ...footAt(p)); }); await late(own, 540, now => { ms = now; a.crouch = ms < 130 ? true : undefined; s.shake(0, ms < 90 ? 1 : 0); }); stop(); } };
    if (id === 'Haste') return { fast: .55,
      before: async () => { await late(own, 110, now => { a.crouch = true; a.dx = -Math.round(Math.sign(end.x - start.x) * 5 * now / 110); }); a.dx = 0; a.crouch = undefined; s.dust(a, own);
        const dx = end.x - start.x, dy = end.y - start.y, side = Math.abs(dx) >= Math.abs(dy) * 1.5 ? Math.sign(dx) : 0, long = Math.hypot(dx, dy) || 1; let run = 0; s.prop({ get y() { return a.y - .015; }, draw: () => { if (run <= 0 || run > 420) return; const [x, y] = footAt(a);
          if (!side) { // up, down or across: lines of light along the way that it came
            const far = Math.min(46, run / 4) * clamp((420 - run) / 160); for (let i = -2; i <= 2; i++) for (let k = 6 + Math.abs(i) * 4; k < far + 6; k += 2) s.block(x + s.snap(Math.round(i * 8 * Math.abs(dy) / long - dx / long * k)), y - s.snap(Math.round(20 + dy / long * k + i * 7 * dx / long)), 2, k < 18 ? '#fff0a0' : k < 32 ? '#ffa02c' : '#a82a2c'); return;
          }
          s.fx(`speed-${s.frameAt([40, 50, 130, 70, 60, 1], run)}`, x - side * s.snap(10), y - s.snap(22), 0, side < 0); } }); const echo = echoes(a, 'gold');
        stop = trail(a, own, .85, echo, ms => { run = ms; }); },
      after: async () => { s.dust(a, own); await late(own, 260, now => { a.crouch = now < 90 ? true : undefined; }); stop(); } };
    if (id === 'Rally') { let ms = 0; const flag = { x: start.x + (start.x > 6.5 ? -.42 : .42), y: start.y }, until = { end: false }; return { fast: .85,
      before: async () => { let first = true; show(flag, -.01, () => { const i = [0, 1, 2, 3][s.frameAt([90, 90, 1, 1e9], ms)]; s.fx(`banner-${ms > 180 ? 2 + Math.floor(ms / 130) % 2 : i}`, ...footAt(flag), leaving); }); void s.run(8000, own, (_t, now) => { ms = now; if (first) { first = false; void ring('light-pool', start); } }, until); await late(own, 330, now => { a.lift = now > 130 && now < 290 ? Math.round(7 * Math.sin(Math.PI * (now - 130) / 160)) : 0; }); a.lift = 0; },
      after: async () => { s.dust(a, own); await late(own, 280, now => { leaving = clamp(Math.floor((now - 90) / 22), 0, 8); }); until.end = true; } }; }
    if (id === 'March') return { carry: async (_a, to) => { // two heavy steps; the floor cracks under each one
      const from = { x: a.x, y: a.y };
      for (const n of [1, 2]) {
        const p = { x: mix(from.x, to.x, n / 2), y: mix(from.y, to.y, n / 2) }, q = { x: a.x, y: a.y };
        if (!await s.run(270, own, t => { const u = ease(t); a.x = t >= 1 ? p.x : mix(q.x, p.x, u); a.y = t >= 1 ? p.y : mix(q.y, p.y, u); a.lift = Math.round(17 * Math.sin(Math.PI * t)); a.crouch = t < .12; })) return false;
        a.lift = 0; let ms = 0; s.ground(() => { if (ms > 0 && ms < 520) s.fx(`step-crack-${ms < 50 ? 0 : 1}`, ...footAt(p), clamp(Math.floor((ms - 250) / 32), 0, 8), n > 1); });
        for (const side of [-1, 1]) show({ x: p.x + side * .3, y: p.y }, .02, () => { const i = s.frameAt([40, 60, 70, 70, 70, 1], ms); if (ms > 0 && i < 5) s.fx(`quake-dust-${[0, 1, 1, 4, 5][i]}`, ...footAt({ x: p.x + side * .3, y: p.y }), 0, side < 0); });
        s.sound(); void late(own, 540, now => { ms = now; }); if (!await late(own, n > 1 ? 300 : 110, now => { a.crouch = now < 110; s.shake(0, now < 40 ? 2 : now < 80 ? -1 : 0); })) return false;
      }
      a.crouch = undefined; return true; } };
    if (id === 'Flight') { const wing = { i: 0, gone: 0 }, high = 46; return {
      before: async () => { s.prop({ get front() { return !!a.front; }, get y() { return a.y - .001; }, draw: () => { if (wing.gone >= 8 || a.hidden) return; const [x, y] = footAt(a); s.fx(`wing-${wing.i}`, x + s.snap(a.dx), y - s.snap(a.lift + Math.round(s.tall(a.code) * .58)), wing.gone); } }); await late(own, 300, now => { wing.i = now < 110 ? 0 : 1; wing.gone = clamp(5 - Math.floor(now / 18), 0, 7); a.crouch = now > 150; }); feathers(a, own, 4); s.dust(a, own); },
      carry: (_a, to) => arc(a, to, own, 420 + 60 * Math.hypot(to.x - a.x, to.y - a.y), high, t => { wing.i = t > .86 ? 1 : [3, 2, 1, 2][Math.floor(t * 9) % 4]; }),
      after: async () => { feathers(a, own, 7); s.dust(a, own); await late(own, 620, now => { wing.i = now < 120 ? 1 : 0; wing.gone = clamp(Math.floor((now - 170) / 28), 0, 8); a.crouch = now < 120 ? true : undefined; }); } }; }
    if (id === 'Leap' || id === 'Vault') { const stone = id === 'Leap'; return { leap: true,
      before: async () => { let ms = 0; if (stone) show(start, .02, () => { const i = s.frameAt([50, 60, 90, 90, 80, 1], ms - 120); if (ms > 120 && i < 5) s.fx(`quake-burst-${[0, 1, 3, 4, 5][i]}`, ...footAt(start)); }); else show(start, .02, () => { const i = s.frameAt([90, 100, 1], ms - 120); if (ms > 120 && i < 2) s.fx(`cloud-${4 + i}`, ...footAt(start)); }); void late(own, 520, now => { ms = now; }); await late(own, 150, now => { a.crouch = true; if (stone) s.shake(0, now > 110 ? 1 : 0); }); s.shake(0, 0); a.crouch = undefined; stop = duck(a, own); },
      carry: (_a, to) => arc(a, to, own, 330 + 55 * Math.hypot(to.x - a.x, to.y - a.y), stone ? 52 : 44, t => { if (!stone) a.turn = t > .12 && t < .88 ? Math.floor((t - .12) / .76 * 5) % 4 * (a.flip ? -1 : 1) : 0; }),
      after: async () => { stop(); for (const o of s.actors()) o.crouch = undefined; let ms = 0; const p = { x: a.x, y: a.y }; if (stone) s.ground(() => { if (ms > 0) s.fx(`step-crack-${ms < 50 ? 0 : 1}`, ...footAt(p), clamp(Math.floor((ms - 220) / 28), 0, 8)); }); for (const side of [-1, 1]) show({ x: p.x + side * .32, y: p.y }, .02, () => { const i = s.frameAt([40, 60, 80, 70, 70, 1], ms); if (i < 5) s.fx(`quake-dust-${[0, 1, 2, 4, 5][i]}`, ...footAt({ x: p.x + side * .32, y: p.y }), 0, side < 0); }); await late(own, 440, now => { ms = now; a.crouch = now < 120 ? true : undefined; s.shake(0, stone && now < 80 ? 2 : 0); }); } }; }
    if (id === 'Control' || id === 'Mimic') {
      const lent = cardLender(s.rules(), before, move), lender = lent === undefined ? undefined : at(lent), look = id === 'Control' ? 'teal' as const : 'silver' as const, mine = a.code, theirs = lender?.code ?? a.code;
      const spirit = (from: Point, to: Actor) => { let u = 0; const flip = lender?.flip ?? false; s.prop({ front: true, get y() { return mix(from.y, to.y, u) + .03; }, draw: () => { if (u > 0 && u < 1) s.ghost(a, { code: theirs, look, flip, x: mix(from.x, to.x, ease(u)), y: mix(from.y, to.y, ease(u)), dx: 0, dy: 0, lift: Math.round(10 * Math.sin(Math.PI * u)), gone: 3, crouch: false, frame: undefined, hidden: false, front: true }); } }); return late(own, 330, now => { u = now / 330; }); };
      return {
        before: async () => { void ring(id === 'Control' ? 'teal-pool' : 'freeze-ring', lender ? { x: lender.x, y: lender.y } : start); if (lender) { await late(own, 170, now => { lender.look = Math.floor(now / 45) % 2 ? look : 'plain'; }); lender.look = 'plain'; await spirit({ x: lender.x, y: lender.y }, a); }
          await late(own, 200, now => { const on = Math.floor(now / 50) % 2 < 1; a.look = on ? look : 'white'; if (id === 'Mimic' && now > 100) a.code = theirs; }); a.look = look; stop = trail(a, own, .85, echoes(a, look)); },
        after: async () => { const p = { x: a.x, y: a.y }; void ring(id === 'Control' ? 'teal-pool' : 'freeze-ring', p); await late(own, 380, now => { a.look = now < 60 || now > 120 && now < 180 ? 'white' : now < 120 ? look : 'plain'; if (now > 60 && colorOf(a.code) === colorOf(mine) && a.code === theirs && id === 'Mimic') a.code = mine; }); a.look = 'plain'; stop(); } };
    }
    if (id === 'MercyHop' || id === 'Mercy') return { leap: id === 'MercyHop', before: async () => { void ring('light-pool', start); await late(own, 160, () => { a.crouch = true; }); a.crouch = undefined; if (id === 'MercyHop') stop = duck(a, own); }, ...(id === 'MercyHop' ? { carry: (_a: Actor, to: Point) => arc(a, to, own, 460, 44) } : {}), after: async () => { stop(); for (const o of s.actors()) o.crouch = undefined; await ring('light-pool', { x: a.x, y: a.y }); } };
    if (id === 'Darkness') return { before: async () => { void ring('dark-pool', start); await late(own, 160, () => { a.crouch = true; }); a.crouch = undefined; }, after: async () => { await ring('dark-pool', { x: a.x, y: a.y }); } };
    return {};
  }
  let leaving = 0;
  /** Loose feathers swing down and lie on the floor for a moment. */
  function feathers(a: Actor, own: number, count: number): void {
    const p = { x: a.x, y: a.y }, high = a.lift + 40; let ms = 0;
    const draw: Spark = () => { const [x, y] = footAt(p); for (let i = 0; i < count; i++) { const k = (ms - i * 23) / (430 + i * 47 % 120); if (k <= 0 || k > 1.25) continue; const fall = Math.min(k, 1), swing = Math.sin(k * 7 + i * 2) * 5 * (1 - fall); s.fx(`feather-${fall >= 1 ? i % 2 * 4 : (i + Math.floor(k * 6)) % 8}`, x + s.snap(Math.round((i - (count - 1) / 2) * 13 + swing)), y - s.snap(Math.round((high - i * 11 % 24) * (1 - fall)) + 2), k > 1 ? Math.floor((k - 1) * 28) : 0); } };
    s.spark(draw); void late(own, 780, now => { ms = now; });
  }

  // ---- which power is this move -----------------------------------------------------------------------------------
  function marches(before: Position, move: Move): boolean {
    const code = before.board[move.from], { kings, marchUses } = s.rules().rules;
    return !!code && typeOf(code) === P && !move.power && !move.captures.length && kings[before.turn]?.power === 'March' && marchUses === 0 && Math.abs((move.to >> 3) - (move.from >> 3)) === 2 && (move.from >> 3) !== (colorOf(code) ? 6 : 1);
  }
  function nameOf(before: Position, move: Move): { id: string; mirror: boolean; index: number } | null {
    const rules = s.rules(), action = cardAction(rules, before, move) ?? walkAction(rules, before, move); if (action) return action;
    if (marches(before, move)) return { id: 'March', mirror: false, index: 0 };
    const code = before.board[move.from], power = code && kingsPower(code); if (move.pass || move.power || move.castle || !code) return null;
    if (power === 'Mercy' && typeOf(code) === K && needsPower(rules, before, move)) return { id: 'Mercy', mirror: false, index: 0 };
    if (power === 'Darkness' && (typeOf(code) === P || typeOf(code) === K) && needsPower(rules, before, move)) return { id: 'Darkness', mirror: false, index: 0 };
    return null;
  }
  const kingsPower = (code: number) => s.rules().rules.kings[colorOf(code)]?.power;
  /** The scene of a power that has no ordinary walk. Undefined: the figures move as always, with `dress`. */
  function scene(id: string, move: Move, before: Position, after: Position, own: number): Promise<void> | undefined {
    const me = at(move.from), king = s.actors().find(a => typeOf(a.code) === K && colorOf(a.code) === before.turn);
    if (id === 'Salvation' && move.drop !== undefined) return salvation(after.board[move.to], move.to, own);
    if (!me) return;
    if (id === 'FireStarter' && move.captures.length === 1) { const victim = at(move.captures[0]); if (victim) return fireStarter(me, victim, move, own); }
    if (id === 'Sacrifice') return sacrifice(me, after.board[move.to], own);
    if (id === 'MorphP') return morph(me, after.board[move.to], own);
    if (id === 'Curse') return curse(me, s.cell(move.to), own);
    if (id === 'SkyLift') { const other = at(move.to); if (other) return skyLift(me, other, own); }
    if (id === 'IceWall') return shield('ward', [me], me, own);
    if (id === 'Firewall' && move.power === 'firewall') return shield('firewall', s.actors().filter(a => !a.hidden && colorOf(a.code) === before.turn), king ?? me, own);
    if (id === 'DarkSink') return darkSink(me, s.cell(move.to), own);
  }
  return { nameOf, scene, dress, mirror: (move: Move, before: Position, own: number) => { const king = s.actors().find(a => typeOf(a.code) === K && colorOf(a.code) === before.turn); return king ? mirror(king, s.cell(move.captures.at(-1) ?? move.to), own) : Promise.resolve(); } };
}
