/** How the cards without a king's power move their figures. The drawings and the times are those of the match (render/pixel/powers.ts, PixelBoard.ts), as functions of the time. */
import { K, typeOf, type Move, type Position } from '../../rules/engine';
import type { Actor, Cell, Line, Pen, Scene } from './motion';

type Point = { x: number; y: number };
/** What a plan of motion.ts lends to a card. */
export interface Kit {
  line: Line; hits: number[]; move: Move; before: Position; after: Position; from: Point; to: Point; cell: Cell;
  on(scene: Scene, sq: number): Actor; me(scene: Scene): Actor;
  go(at: number, who: (s: Scene) => Actor, a: Point, b: Point, leap: boolean, ms?: number): number;
  fall(at: number, sq: number, dir: Point, up: number): void;
  patch(at: number, name: string, p: Point, lengths: readonly number[], frames?: readonly number[]): unknown;
  stand(at: number, name: string, p: Point, lengths: readonly number[], frames?: readonly number[], flip?: boolean): unknown;
  act(at: number, over?: boolean): number;
}
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const frameAt = (lengths: readonly number[], ms: number) => { let i = 0; while (i < lengths.length - 1 && ms >= lengths[i]) ms -= lengths[i++]; return i; };
/** A patch on the floor that opens, stays until `close` and goes. */
const pool = (pen: Pen, name: string, p: Point, u: number, close: number) => { const i = u < close ? frameAt([60, 60, 130, 1e9], u) : 4 + frameAt([90, 90, 1], u - close); if (i < 6) pen.fx(`${name}-${i}`, ...pen.foot(p.x, p.y)); };

const PLANS: Partial<Record<string, (k: Kit) => void>> = { salvation, quake, firestarter, rally, morphp: morph, curse, skylift };
/** Play the card of this move. False: motion.ts has its own plan for it. */
export function cardPlan(kit: Kit): boolean {
  const plan = PLANS[kit.before.rage === 3 ? 'rally' : kit.move.power ?? '']; plan?.(kit); return !!plan;
}

/** A pool of light opens on the floor, and the lost figure rises out of it. */
function salvation({ line, hits, move, after, to }: Kit): void {
  const code = after.board[move.to], DEEP = 64; hits.push(480);
  line.then(1120, (_k, u, scene) => {
    const up = ease((u - 240) / 460), a: Actor = { code, sq: move.to, ...to, dx: 0, dy: 0, lift: 0, flip: typeOf(code) === 7 || typeOf(code) === 10, look: u < 760 ? 'gold' : u < 850 ? 'white' : 'plain', gone: 0, hidden: u < 240, crouch: up >= 1 && u < 900, covers: [], sunk: Math.round(DEEP * (1 - up)) }; scene.actors.push(a);
    scene.ground.push(pen => pool(pen, 'light-pool', to, u, 900));
    const i = u < 180 ? -1 : u < 250 ? 0 : u < 820 ? 1 : u < 930 ? 2 : -1; if (i >= 0) scene.props.push({ y: to.y - .01, draw: pen => pen.fx(`light-shaft-${i}`, ...pen.foot(to.x, to.y), i === 2 ? clamp(Math.floor((u - 820) / 14), 0, 7) : 0) });
    scene.sparks.push(pen => { const [x, y] = pen.foot(to.x, to.y); for (let n = 0; n < 12; n++) { const k = (u - 200 - n * 41) / 380; if (k > 0 && k < 1) pen.block(x + Math.round(Math.cos(n * 2.4) * (20 + n % 4 * 4)), y - Math.round(4 + k * (44 + n * 7 % 30)), k < .7 ? 3 : 2, n % 2 ? '#fffdeb' : '#f5b838'); } });
  });
}

/** The floor breaks from the centre, stones fly up, and each pushed figure hops one square out. One that is blocked bumps and stays. */
function quake({ line, hits, move, before, from, cell, on }: Kit): void {
  const HIT = 230, thrown = move.pushes!.map(p => ({ sq: p.from, a: cell(p.from), b: cell(p.to) })); hits.push(HIT + 40);
  const held = [...before.board].flatMap((c, sq) => { const p = cell(sq), dx = p.x - from.x, dy = p.y - from.y; return c && typeOf(c) !== K && (dx || dy) && Math.abs(dx) < 2 && Math.abs(dy) < 2 && !thrown.some(t => t.sq === sq) ? [{ sq, dx, dy }] : []; });
  const rocks = Array.from({ length: 9 }, (_, i) => { const turn = i * 2.4 + .5, far = 52 + i * 31 % 47; return { i, x: Math.cos(turn) * far, y: Math.sin(turn) * far * .2, high: 46 + i * 17 % 34, life: 400 + i * 29 % 90 }; });
  line.then(1080, (_k, u, scene) => {
    const past = u - HIT, force = past < 0 ? (u > 60 ? 1 : 0) : past < 90 ? 3 : past < 200 ? 2 : past < 340 ? 1 : 0, turn = Math.floor(u / 35) % 4;
    scene.shake = { x: [force, -force, 0, force][turn], y: [0, force, -force, -force][turn] };
    const crack = past < 0 ? frameAt([130, 100], u) : 2 + frameAt([50, 330, 1], past), closing = clamp(Math.floor((past - 560) / 35), 0, 8); scene.ground.push(pen => { if (closing < 8) pen.fx(`quake-crack-${crack}`, ...pen.foot(from.x, from.y), closing); });
    const burst = frameAt([35, 45, 120, 80, 80, 90, 1], past); if (past >= 0 && burst < 6) scene.props.push({ y: from.y - .01, draw: pen => pen.fx(`quake-burst-${burst}`, ...pen.foot(from.x, from.y)) });
    const fling = (back: boolean) => (pen: Pen) => { const [cx, cy] = pen.foot(from.x, from.y); for (const { i, x, y, high, life } of rocks) { const v = (past - 20) / life; if (y < 0 !== back || v <= 0 || v >= 1.5) continue; const out = Math.min(v, 1) * .9 + (v > 1 ? (v - 1) * .2 : 0), up = v < 1 ? high * 4 * v * (1 - v) : v < 1.3 ? 24 * (v - 1) / .3 * (1 - (v - 1) / .3) : 0; pen.fx(`quake-rock-${i}`, cx + Math.round(x * out), cy + Math.round(y * out - up - 3), v > 1.2 ? Math.floor((v - 1.2) / .3 * 8) : 0, i % 2 > 0); } };
    scene.props.push({ y: from.y - .005, draw: fling(true) }); scene.sparks.push(fling(false));
    const w = clamp(past / 330), hop = (height: number) => Math.round(height * Math.abs(Math.sin(Math.PI * w * 2)) * (1 - w) ** .8);
    thrown.forEach(({ sq, a, b }, n) => {
      const f = on(scene, sq); f.x = mix(a.x, b.x, ease(w)); f.y = mix(a.y, b.y, ease(w)); f.lift = past > 0 ? hop(20) : 0; f.crouch = past < 0 ? u > 90 : w < 1 ? f.lift < 4 : past < 420 || undefined;
      for (const [p, when] of [[a, 10 + n * 53 % 70], [b, 320 + n * 37 % 60]] as const) { const i = frameAt([40, 50, 60, 60, 70, 70, 1], past - when); if (past >= when && i < 6) scene.props.push({ y: p.y + .02, draw: pen => pen.fx(`quake-dust-${i}`, ...pen.foot(p.x, p.y), 0, n % 2 > 0) }); }
    });
    for (const { sq, dx, dy } of held) { const f = on(scene, sq), bump = past > 0 && past < 200 ? Math.sin(Math.PI * past / 200) : past > 260 && past < 420 ? .5 * Math.sin(Math.PI * (past - 260) / 160) : 0; f.dx = Math.round(dx * 9 * bump); f.dy = Math.round(dy * 7 * bump); f.crouch = past < 0 ? u > 90 : past < 420 || undefined; }
    const mid = scene.actors.find(a => a.sq === move.from); if (mid) { mid.lift = past > 0 ? hop(9) : 0; mid.crouch = u > 90 && past < 380 ? mid.lift < 3 : undefined; }
  });
}

/** The fire runs along the floor to the victim, and the enemy's back row burns to both sides. */
function firestarter({ line, move, from, to, me, on, go, fall, patch, stand }: Kit): void {
  const dx = to.x - from.x, dy = to.y - from.y, long = Math.hypot(dx, dy) || 1, START = 220, HIT = START + 200 + 45 * long, tufts = Math.ceil(long * 2.4), sq = move.captures[0];
  line.at(0, START + 90, (_k, u, scene) => { const f = me(scene); f.lift = u < 130 ? Math.round(9 * Math.sin(Math.PI * u / 130)) : 0; f.crouch = u > 60 || undefined; if (Math.abs(dx) > .05) f.flip = dx < 0; scene.shake = { x: 0, y: u > 130 && u < 190 ? 1 : 0 }; }, true); // a stamp lights the floor
  for (let i = 0; i <= tufts; i++) { const k = i / tufts; stand(START + (HIT - START) * k - 30, 'burn-column', { x: from.x + dx * k, y: from.y + dy * k }, [50, 90, 90, 90, 80], [0, 1, 5, 6, 7], i % 2 > 0); }
  for (const side of [-2, -1, 1, 2]) stand(HIT + 60 + Math.abs(side) * 70, 'burn-column', { x: to.x + side * .42, y: to.y + .01 }, [50, 70, 70, 70, 90, 80, 80], [0, 1, 0, 1, 5, 6, 7], side > 0);
  fall(HIT, sq, { x: 0, y: 0 }, 28); line.at(HIT + 90, 400, (_k, _u, scene) => { const f = on(scene, sq); if (f) f.look = 'char'; }, true);
  stand(HIT, 'burn-column', to, [40, 45, 65, 65, 65, 65, 65, 60, 70, 80], [0, 1, 2, 3, 4, 2, 3, 5, 6, 7]); patch(HIT, 'burn-scorch', to, [50, 60, 260, 190, 200, 400]);
  go(HIT + 480, me, from, to, false); line.at(line.end, 160, () => {});
}

/** A flag beside the figure that it calls: first one, then the other. */
function rally({ line, from, me, patch, act }: Kit): void {
  const side = from.x > 3.4 ? -.4 : .4; patch(0, 'light-pool', from, [50, 60, 80, 80, 90, 90]);
  line.at(0, 330, (_k, u, scene) => { me(scene).lift = u > 130 && u < 290 ? Math.round(7 * Math.sin(Math.PI * (u - 130) / 160)) : 0; });
  const end = act(330); line.at(end, 280, () => {}); const all = line.end;
  line.at(0, all, (_k, u, scene) => scene.props.push({ y: from.y - .01, draw: pen => pen.fx(`banner-${u < 90 ? 0 : u < 180 ? 1 : 2 + Math.floor(u / 130) % 2}`, ...pen.foot(from.x + side, from.y), clamp(Math.floor((u - all + 190) / 22), 0, 8)) }), true);
}

/** Violet smoke winds round the pawn and closes. It opens on another figure. */
function morph({ line, hits, move, after, from, me }: Kit): void {
  const next = after.board[move.to], OPEN = 600; hits.push(OPEN);
  line.then(980, (_k, u, scene) => {
    const f = me(scene), i = u < 80 ? -1 : u < 210 ? 0 : u < OPEN ? 1 : u < OPEN + 170 ? 2 : -1; scene.ground.push(pen => pool(pen, 'dark-pool', from, u, 780));
    if (i >= 0) scene.props.push({ y: from.y + .02, draw: pen => pen.fx(`swirl-${i}`, ...pen.foot(from.x, from.y), i === 2 ? clamp(Math.floor((u - OPEN - 70) / 14), 0, 7) : 0, i < 2 && Math.floor(u / 65) % 2 > 0) });
    f.crouch = u < OPEN || undefined; f.dx = u > 80 && u < 210 ? Math.floor(u / 40) % 2 : 0; if (u > 330) f.code = next; f.hidden = u > 215 && u < OPEN; f.look = u > 120 && u < OPEN + 90 ? 'violet' : 'plain';
  });
}

/** Shadow hands come out of the floor, take the enemy and drag it one square, in four pulls. */
function curse({ line, hits, from, to, me }: Kit): void {
  const PULL = 380, DRAG = 420, LET = PULL + DRAG; hits.push(PULL);
  line.then(LET + 330, (_k, u, scene) => {
    const f = me(scene), w = clamp((u - PULL) / DRAG), jerk = w >= 1 ? 1 : Math.floor(w * 4) / 4 + ease((w * 4) % 1) / 4; f.x = mix(from.x, to.x, jerk); f.y = mix(from.y, to.y, jerk);
    f.look = u > 200 && u < LET + 90 ? 'violet' : 'plain'; f.crouch = u > 260 && u < LET + 160 || undefined; f.dx = u > 200 && u < PULL ? [1, -1][Math.floor(u / 40) % 2] : 0;
    const p = { x: f.x, y: f.y }, i = u < LET + 60 ? frameAt([60, 60, 200, 1e9], u) : 4 + frameAt([110, 110, 1], u - LET - 60); if (i < 6) scene.ground.push(pen => pen.fx(`dark-pool-${u > PULL && u < LET ? 2 + Math.floor(u / 80) % 2 : i}`, ...pen.foot(p.x, p.y)));
    const h = u < 90 ? -1 : u < LET ? frameAt([70, 90, 120, 1e9], u - 90) : [2, 1, 0, -1][frameAt([80, 70, 70, 1e9], u - LET)]; if (h >= 0) scene.props.push({ y: p.y + .02, draw: pen => pen.fx(`hands-${h}`, ...pen.foot(p.x, p.y)) });
  });
}

/** A cloud takes each of the two figures up, and the clouds change places. */
function skylift({ line, hits, move, from, to, me, on }: Kit): void {
  const UP = 330, GO = 560, DOWN = 230, END = UP + GO + DOWN, long = Math.hypot(to.x - from.x, to.y - from.y) || 1, side = { x: -(to.y - from.y) / long, y: (to.x - from.x) / long }; hits.push(UP, UP + GO);
  line.then(END + 190, (_k, u, scene) => {
    const w = ease((u - UP + 60) / GO), high = 26 * ease((u - 140) / (UP - 140)) * (1 - ease((u - UP - GO) / DOWN));
    for (const [f, a, b, way] of [[me(scene), from, to, 1], [on(scene, move.to), to, from, -1]] as const) {
      const bow = Math.sin(Math.PI * w) * .42 * way; f.x = mix(a.x, b.x, w) + side.x * bow; f.y = mix(a.y, b.y, w) + side.y * bow; f.lift = Math.round(high + (high > 20 ? Math.sin(u / 90) * 1.5 : 0)); f.front = high > 1; f.crouch = u < 140 || u > END - 40 && u < END + 90 || undefined;
      const i = u < END ? frameAt([70, 70, 260, 1e9], u) : 4 + frameAt([90, 90, 1], u - END), p = { x: f.x, y: f.y, lift: f.lift }; if (i < 6) scene.props.push({ front: true, y: p.y + .02, draw: pen => { const [x, y] = pen.foot(p.x, p.y); pen.fx(`cloud-${u > 420 && u < END ? 2 + Math.floor(u / 180) % 2 : i}`, x, y - p.lift); } });
    }
  });
}
