import { CRASH_HIT, CRASH_END, crashPose } from '../../render/pixel/crash-landing';
/**
 * How each move of a clip looks at each moment. A plan is a pure function of the time since the move began: it changes a
 * fresh scene, so any frame can be drawn alone and in any order. All lengths are in `TIME`.
 */
import { A, B, K, M, N, P, colorOf, typeOf, type Position } from '../../rules/engine';
import type { GameRules } from '../../game-rules';
import { cardLender } from '../../render/effects/card-action';
import { cardPlan } from './motion-cards';
import atlas from '../../render/pixel/atlas.json';
import type { Play } from './script';
import { light, powerMove } from './motion-powers';
import { afterMove } from './motion-pieces';

export const TIME = {
  stride: 150, square: 125, leap: 330, leapSquare: 70, stepIn: 230,
  flash: 90, fall: 360, arrow: 90, arrowSquare: 45, land: 180,
  shieldWait: 120, shieldGrow: 460, shieldRest: 200, aim: 380, holds: 720, melt: 460,
  ring: 200, spirit: 480, change: 240, changeBack: 420, push: 330, swap: 420, leave: 760,
} as const;

export type Look = 'plain' | 'white' | 'ice' | 'silver' | 'teal' | 'gold' | 'violet' | 'char';
export type Cover = 'ward' | 'firewall' | 'freeze';
export interface Actor { code: number; sq: number; x: number; y: number; dx: number; dy: number; lift: number; flip: boolean; look: Look; gone: number; hidden: boolean; frame?: string; crouch?: boolean; front?: boolean; covers: { kind: Cover; grow: number; melt: number }[]; sunk?: number }
/** What a scene draws with. x and y are squares of the cut-out from its upper left; all sizes are art pixels. */
export interface Pen {
  foot(x: number, y: number): readonly [number, number];
  fx(name: string, x: number, y: number, gone?: number, flip?: boolean): void;
  centred(name: string, x: number, y: number, flip?: boolean): void;
  block(x: number, y: number, size: number, colour: string): void;
  star(x: number, y: number, r: number, colour: string): void;
  ghost(a: Actor): void;
  /** The sign of a move that is refused. */
  cross(x: number, y: number): void;
  /** Blocks along a line of attack, up to the part `to` of its length. */
  ray(a: { x: number; y: number }, b: { x: number; y: number }, colour: string, to: number): void;
}
export type Ink = (pen: Pen) => void;
export interface Scene { actors: Actor[]; ground: Ink[]; props: { y: number; front?: boolean; draw: Ink }[]; sparks: Ink[]; shake: { x: number; y: number } }
export interface Plan { ms: number; melts: number; hits: number[]; draw(u: number, scene: Scene): void }

interface Attack { ms: number[]; hit: number; reach: number; up: number; star: boolean; tip?: [number, number]; shot?: 'arrow' | 'shadow' }
const ATTACKS = atlas.attacks as unknown as Record<string, Attack>;
export const KIND: Record<number, string> = { 1: 'pawn', 2: 'knight', 3: 'bishop', 4: 'rook', 5: 'queen', 7: 'archer', 8: 'paladin', 9: 'guard', 10: 'maester', 11: 'beast', 12: 'ogre' };
const REACH = atlas.square;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The number of the frame that shows after `ms`. The last one stays. */
const frameAt = (lengths: readonly number[], ms: number) => { let i = 0; while (i < lengths.length - 1 && ms >= lengths[i]) ms -= lengths[i++]; return i; };

/** The Archer and the Maester look to the left in their drawings, the others to the right. */
const looksLeft = (code: number) => typeOf(code) === A || typeOf(code) === M;
export const face = (a: { code: number; flip: boolean }, side: number) => { if (side) a.flip = side < 0 !== looksLeft(a.code); };
export const nameOf = (code: number, rules: GameRules) => typeOf(code) === K ? `king-${(rules.rules.kings[colorOf(code)]?.king ?? (colorOf(code) ? 'Shadow' : 'Spirit')).toLowerCase()}` : KIND[typeOf(code)];
export const army = (code: number) => colorOf(code) ? 'black' : 'white';

/** Parts of a plan on one time line. A part that has ended stays at its end, so later parts build on it. */
export class Line {
  end = 0; private parts: { at: number; ms: number; draw: (k: number, u: number, scene: Scene) => void; until: number }[] = [];
  /** The next part, after all the others. */
  then(ms: number, draw: (k: number, u: number, scene: Scene) => void = () => {}): this { return this.at(this.end, ms, draw); }
  /** A part at a time of its own. With `leaves`, it is gone when it ends. */
  at(at: number, ms: number, draw: (k: number, u: number, scene: Scene) => void, leaves = false): this { this.parts.push({ at, ms, draw, until: leaves ? at + ms : Infinity }); this.end = Math.max(this.end, at + ms); return this; }
  draw(u: number, scene: Scene): void { for (const p of this.parts) if (u >= p.at && u < p.until) p.draw(p.ms ? clamp((u - p.at) / p.ms) : 1, u - p.at, scene); }
}

/** Where a square lies on the cut-out: files from the left, ranks from the top. */
export type Cell = (sq: number) => { x: number; y: number };
export const cellOf = (origin: number, ranks = 4): Cell => sq => ({ x: (sq & 7) - (origin & 7), y: ranks - 1 - ((sq >> 3) - (origin >> 3)) });

const straight = (move: { from: number; to: number }) => { const dx = Math.abs((move.to & 7) - (move.from & 7)), dy = Math.abs((move.to >> 3) - (move.from >> 3)); return !dx || !dy || dx === dy; };
/** The way passes over a figure, or it is no straight line. */
function jumps(board: Uint8Array, move: { from: number; to: number }): boolean {
  if (!straight(move)) return true;
  const step = Math.sign((move.to & 7) - (move.from & 7)) + 8 * Math.sign((move.to >> 3) - (move.from >> 3));
  for (let s = move.from + step; s !== move.to; s += step) if (board[s]) return true;
  return false;
}

export function planOf(play: Play, rules: GameRules, cell: Cell): Plan {
  const { move, before, after } = play, line = new Line(), hits: number[] = [];
  if (play.fresh) return { ms: 0, melts: 0, hits, draw: () => {} };
  if (play.back) { // Undo: the figure slides back, and what it captured is there again
    const a = cell(move.to), b = cell(move.from), side = Math.sign(a.x - b.x);
    line.then(300, (k, _u, scene) => { const f = scene.actors.find(x => x.sq === move.to)!; f.x = mix(a.x, b.x, ease(k)); f.y = mix(a.y, b.y, ease(k)); f.crouch = k < 1; if (side) face(f, side); }); return { ms: line.end, melts: 0, hits, draw: (u, scene) => line.draw(u, scene) };
  }
  const from = cell(play.bite?.from ?? move.from), to = cell(play.bite?.to ?? move.to), code = before.board[play.bite?.from ?? move.from];
  const on = (scene: Scene, sq: number) => scene.actors.find(a => a.sq === sq && !a.hidden)!;
  const me = (scene: Scene) => on(scene, play.bite?.from ?? move.from);
  const side = (dx: number) => Math.sign(dx);

  /** Go from one point to another: a low hop for each square, or one high leap. */
  const go = (at: number, who: (s: Scene) => Actor, a: { x: number; y: number }, b: { x: number; y: number }, leap: boolean, ms?: number) => {
    const far = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)), hops = leap ? 1 : Math.max(1, Math.round(far)), time = ms ?? (leap ? TIME.leap + TIME.leapSquare * far : TIME.stride + TIME.square * far);
    line.at(at, time, (k, _u, scene) => {
      const f = who(scene), u = leap ? ease(k) : k; f.x = mix(a.x, b.x, u); f.y = mix(a.y, b.y, u); if (Math.abs(b.x - a.x) > .05) face(f, side(b.x - a.x));
      const hop = Math.abs(Math.sin(Math.PI * u * hops)); f.lift = k < 1 ? Math.round(hop * (leap ? 30 : 6)) : 0; f.crouch = k < 1 ? hop < .3 : undefined; f.front = leap && k < 1;
    });
    // Dust at the feet after a landing.
    line.at(at + time, 240, (k, _u, scene) => scene.sparks.push(pen => { const [x, y] = pen.foot(b.x, b.y); for (const [s, up] of [[-1, 0], [1, 0], [-1, 4], [1, 4]]) pen.block(x + s * (12 + Math.round(10 * k)), y - up - Math.round(4 * k), k < .5 ? 3 : 2, '#efe4c8'); }), true);
    return at + time;
  };
  /** A figure is struck: a white flash, a small push, then it breaks into its pixels. */
  const fall = (at: number, sq: number, dir: { x: number; y: number }, up: number) => {
    hits.push(at);
    line.at(at, TIME.flash + TIME.fall, (_k, u, scene) => {
      const v = on(scene, sq), k = clamp((u - TIME.flash) / TIME.fall); if (!v) return;
      if (u < TIME.flash) { v.look = 'white'; v.dx = Math.round(dir.x * 5 * u / TIME.flash); v.dy = Math.round(dir.y * 3 * u / TIME.flash); scene.sparks.push(pen => { const [x, y] = pen.foot(v.x, v.y), r = u < TIME.flash / 2 ? 10 : 7; pen.star(x, y - up, r, '#f2b73d'); pen.star(x, y - up, r - 5, '#fdf3dc'); }); return; }
      v.crouch = true; v.gone = Math.floor(k * 8); v.dx = Math.round(dir.x * (5 + 4 * k)); v.dy = Math.round(dir.y * 4 - 3 * k); if (k >= 1) v.hidden = true;
    });
  };
  /** A drawn attack. Returns the time of its hit. */
  const swing = (at: number, key: string, who: (s: Scene) => Actor) => {
    const plan = ATTACKS[key], total = plan.ms.reduce((a, b) => a + b, 0), hit = plan.ms.slice(0, plan.hit).reduce((a, b) => a + b, 0);
    line.at(at, total, (_k, u, scene) => { const f = who(scene), i = frameAt(plan.ms, u); f.frame = `${key}-attack-${army(f.code)}-${i}`; f.front = i >= plan.hit - 1; }, true);
    return { hit: at + hit, end: at + total, plan };
  };

  const kind = nameOf(code, rules), tag = move.power;
  /** A drawn effect on the floor under a square, or before it. */
  const patch = (at: number, name: string, p: { x: number; y: number }, lengths: readonly number[], frames?: readonly number[]) => line.at(at, lengths.reduce((a, b) => a + b, 0), (_k, u, scene) => { const i = frameAt(lengths, u); scene.ground.push(pen => pen.fx(`${name}-${frames?.[i] ?? i}`, ...pen.foot(p.x, p.y))); }, true);
  const stand = (at: number, name: string, p: { x: number; y: number }, lengths: readonly number[], frames?: readonly number[], flip = false) => line.at(at, lengths.reduce((a, b) => a + b, 0), (_k, u, scene) => { const i = frameAt(lengths, u); scene.props.push({ y: p.y + .02, draw: pen => pen.fx(`${name}-${frames?.[i] ?? i}`, ...pen.foot(p.x, p.y), 0, flip) }); }, true);

  /** What the engine refuses: a strike on a shield, or a step of a frozen figure. Returns the time at which a legal move can begin. */
  function refuse(at: number, sq: number, one?: number): number {
    if (play.also !== undefined && one === undefined) return refuse(refuse(at, sq, play.striker) + 60, sq, play.also);
    const v = cell(sq);
    if (colorOf(before.board[sq]) === before.turn) { // a frozen figure pulls at its ice; another one moves
      for (const pull of [0, 420]) { hits.push(at + pull); line.at(at + pull, 300, (_k, u, scene) => { const h = on(scene, sq); h.dx = [-3, 3, -2, 2, -1, 1][Math.floor(u / 50) % 6]; scene.sparks.push(pen => { const [x, y] = pen.foot(v.x, v.y); for (let i = 0; i < 6; i++) pen.block(x + (i % 2 ? 1 : -1) * (20 + Math.round(u / 20) + i * 2), y - 8 - i * 7 + Math.round((u / 90) ** 2), 3, i % 3 ? '#c4fff6' : '#ffffff'); }); }, true); }
      return at + 900;
    }
    // The attacker stays where it is: its line of attack breaks on the shield. Then comes a move that is legal.
    const by = one ?? play.striker ?? move.from, start = cell(by), it = (scene: Scene) => on(scene, by), way = side(v.x - start.x) || 1, hit = at + TIME.aim, bare = play.shy; hits.push(hit);
    line.at(at, 0, (_k, _u, scene) => face(it(scene), side(v.x - start.x)));
    line.at(at, TIME.aim, (k, _u, scene) => scene.sparks.push(pen => pen.ray(start, v, '#d23b46', k)), true);
    line.at(hit, TIME.holds, (_k, u, scene) => {
      const h = on(scene, sq), f = it(scene); h.dx = !bare && u < 200 ? [way * 3, 0, way * 2, 0][Math.floor(u / 50) % 4] : 0; f.dx = u > 160 && u < 460 ? [-3, 3, -3, 3, -2, 2][Math.floor((u - 160) / 50)] ?? 0 : 0;
      const [one, two, three] = h.covers[0]?.kind === 'ward' ? ['#8fd3f4', '#c4fff6', '#44d8e0'] : ['#ffa42c', '#fff0a0', '#e2521e'];
      scene.sparks.push(pen => {
        const [x, y] = pen.foot(v.x, v.y), X = x - way * 24, Y = y - 26; if (!bare && u < 120) { pen.star(X, Y, u < 60 ? 11 : 7, one); pen.star(X, Y, 5, '#ffffff'); }
        if (!bare && u < 420) for (let i = 0; i < 9; i++) pen.block(X - way * Math.round(u / 9 * (.4 + i % 3 * .4)), Y - 14 + i * 4 + Math.round((u / 70) ** 2 * (i % 2 ? .6 : 1)), i % 2 ? 3 : 4, i % 3 ? two : three);
        const [ax, ay] = pen.foot(start.x, start.y), jump = u < 60 ? 0 : u < 120 ? 4 : 2; if (!bare) { pen.cross(ax + 18, ay - 50 - jump); return; }
        pen.ray(start, v, '#d23b46', 1); pen.cross((ax + x) / 2, (ay + y) / 2 - 24 - jump); // the cross stands on the line: this way is closed
      });
    }, true);
    return hit + TIME.holds + 120;
  }
  /** The move itself: a shot, a capture, a push, a swap or a walk. It begins at `at`, and the time of its end comes back. */
  function act(at: number, over = jumps(before.board, play.bite ?? move), tried = false): number {
    if (play.refused !== undefined && !tried) return act(refuse(at, play.refused), over, true);
    if (move.captures.length && move.from === move.to) { // a shot: the figure stays
      const sq = move.captures[0], v = cell(sq), dx = v.x - from.x, dy = v.y - from.y, long = Math.hypot(dx, dy), way = Math.abs(dx) > .05 ? side(dx) : from.x > 3.5 ? -1 : from.x < .5 ? 1 : looksLeft(code) ? -1 : 1;
      line.at(at, 0, (_k, _u, scene) => face(me(scene), way));
      const key = ATTACKS[`${kind}-cast`] ? `${kind}-cast` : kind, { hit, end, plan } = swing(at, key, me), tip = plan.tip ?? [0, 34], fly = (TIME.arrow + TIME.arrowSquare * long) * (plan.shot === 'shadow' ? 2.4 : 1); // the smoke is the cause, so it takes its time
      line.at(hit, fly, (k, _u, scene) => scene.sparks.push(pen => plan.shot === 'shadow' ? shadow(pen, from, v, way, tip, k) : arrow(pen, from, v, way, tip, k)), true);
      fall(hit + fly, sq, { x: dx / long, y: dy / long }, 28); return Math.max(end, hit + fly + TIME.flash);
    }
    if (move.captures.length) {
      const slant = play.mine && !tag && (typeOf(code) === P || typeOf(code) === B); // in its own clip it strikes along its diagonal, not from the square beside; the clips of Mercy and Control stay as they were
      if (typeOf(code) === N && !tag) { const end = go(at, me, from, to, true), sq = move.captures[0]; fall(end - 150, sq, { x: side(to.x - from.x), y: side(to.y - from.y) }, 28); return end + 200; } // the Knight lands on the piece
      const sq = play.bite?.to ?? move.captures.at(-1)!, v = cell(sq), reach = ATTACKS[kind].reach / REACH, dx = v.x - from.x;
      const taken = (s: number) => before.board.some((c, q) => c && q !== sq && q !== (play.bite?.from ?? move.from) && cell(q).y === v.y && cell(q).x === v.x - s), inside = (s: number) => v.x - s >= 0 && v.x - s < 5;
      const ways = Math.abs(dx) > .05 ? [side(dx)] : v.x > 2 ? [1, -1] : [-1, 1], way = ways.find(s => inside(s) && !taken(s)) ?? ways.find(inside) ?? ways[0];
      if (Math.abs(dx) < .05 && typeOf(code) === P) { // a pawn that captures straight ahead (Darkness) runs straight into the piece: its drawn thrust goes to the side
        const dir = side(v.y - from.y), hit = at + 250;
        line.at(at, 250, (_k, u, scene) => { const f = me(scene); f.crouch = u < 150; f.y = from.y + dir * (u < 150 ? -.12 * ease(u / 150) : mix(-.12, .5, (u - 150) / 100)); f.front = true; });
        fall(hit, sq, { x: 0, y: dir }, 24); line.at(hit, 200, (_k, _u, scene) => { me(scene).y = from.y + dir * .5; });
        return go(hit + 260, me, { x: from.x, y: from.y + dir * .5 }, to, false, TIME.stepIn);
      }
      // Straight ahead or back, the figure strikes from its own file: from the side it would seem to come from another square.
      const spot = Math.abs(dx) < .05 ? { x: v.x - way * reach * (over ? .95 : .62), y: v.y - (over ? .1 : .55) * side(v.y - from.y) } : { x: v.x - way * reach, y: v.y - (slant && v.y !== from.y ? .38 : taken(way) ? .3 : 0) * side(v.y - from.y) }, near = go(at, me, from, spot, over);
      line.at(near, 0, (_k, _u, scene) => face(me(scene), way));
      const { hit, end, plan } = swing(near, kind, me);
      if (!move.selfRemove) { fall(hit, sq, { x: way, y: 0 }, plan.up); return go(end, me, spot, to, false, TIME.stepIn); }
      // A Paladin leaves with the piece: both break up together in the blow, so that the piece never seems to survive it.
      hits.push(hit); const both = hit + 240;
      line.at(hit, both - hit, (_k, u, scene) => { const v = on(scene, sq); v.dx = u < 200 ? [way * 4, way * 2, way * 3, way][Math.floor(u / 50) % 4] : way; v.look = u < TIME.flash ? 'white' : 'plain'; if (u < 140) scene.sparks.push(pen => { const [x, y] = pen.foot(v.x, v.y); pen.star(x, y - plan.up, u < 70 ? 11 : 7, '#f2b73d'); pen.star(x, y - plan.up, 5, '#fdf3dc'); }); });
      line.at(both, TIME.leave, (_k, u, scene) => { for (const f of [me(scene), on(scene, sq)]) if (f) { f.look = u < 260 && Math.floor(u / 65) % 2 === 0 ? 'white' : 'plain'; f.gone = Math.floor(clamp((u - 200) / (TIME.leave - 230)) * 8); if (u >= TIME.leave - 20) f.hidden = true; } });
      hits.push(both + 330); return both + TIME.leave;
    }
    if (move.shove) { // the Ogre's drawn push; the pushed figure slides one square, and the Ogre steps after it
      const a = cell(move.shove.from), b = cell(move.shove.to), dx = a.x - from.x, key = `ogre-${Math.abs(dx) > .05 ? 'side' : a.y < from.y ? 'up' : 'down'}`;
      line.at(at, 0, (_k, _u, scene) => face(me(scene), side(dx))); const { hit, end } = swing(at, key, me); hits.push(hit);
      line.at(hit, TIME.push, (k, u, scene) => { const f = on(scene, move.shove!.from), e = 1 - (1 - k) ** 3; f.x = mix(a.x, b.x, e); f.y = mix(a.y, b.y, e); f.crouch = k < 1 || undefined; if (u < 70) f.look = 'white'; if (k < 1) for (let i = 0; i < 4; i++) scene.sparks.push(pen => { const [x, y] = pen.foot(f.x, f.y); pen.block(x - side(b.x - a.x) * (10 + i * 5) + (i % 2 ? 4 : -4), y - side(b.y - a.y) * (6 + i * 5) - i % 2 * 3, 4 - Math.floor(k * 3), '#efe4c8'); }); });
      return to.x === from.x && to.y === from.y ? end : go(end - 60, me, from, to, false, TIME.stepIn + 60);
    }
    if (move.swap) { // both go at the same time, each on its own side of the way
      const sq = move.to, far = Math.hypot(to.x - from.x, to.y - from.y), ms = TIME.swap + 90 * far, bow = { x: -(to.y - from.y) / far * .34, y: (to.x - from.x) / far * .34 };
      const row = far > 1.5 && Math.abs(bow.x) < .01; // over a long way on the first row, one goes round the others and one passes behind them
      for (const [who, a, b, s] of [[me, from, to, 1], [(x: Scene) => on(x, sq), to, from, -1]] as const) line.at(at, ms, (k, _u, scene) => { const f = who(scene), u = ease(k), out = Math.sin(Math.PI * u) * s; f.x = mix(a.x, b.x, u) + bow.x * out; f.y = mix(a.y, b.y, u) + (row ? Math.abs(out) * (bow.y * s > 0 ? -.12 : -.95) : bow.y * out); f.lift = k < 1 ? Math.round(9 * Math.abs(Math.sin(Math.PI * u * Math.max(2, Math.round(far * 2))))) : 0; if (Math.abs(b.x - a.x) > .05 && k < 1) face(f, side(b.x - a.x)); });
      return at + ms;
    }
    return from.x === to.x && from.y === to.y ? line.at(at, TIME.land, () => {}).end : go(at, me, from, to, over || typeOf(code) === N);
  }

  if (play.stays) refuse(0, play.refused!); else if (powerMove({ line, play, rules, from, to, cell, me, on, go, fall, stand, patch })) { /* motion-powers.ts */ } else
  if (tag === 'ward' || tag === 'firewall') {
    const cover: Cover = tag, king = from;
    line.at(0, TIME.shieldWait + TIME.shieldGrow + TIME.shieldRest + (tag === 'ward' ? 0 : 200), (_k, u, scene) => {
      for (const a of scene.actors) {
        if (tag === 'ward' ? a.sq !== move.from : colorOf(a.code) !== before.turn) continue;
        const wait = TIME.shieldWait + (tag === 'ward' ? 0 : 65 * Math.max(Math.abs(a.x - king.x), Math.abs(a.y - king.y))), past = u - wait, grow = clamp(past / TIME.shieldGrow);
        a.covers.push({ kind: cover, grow, melt: 0 }); if (past > -80 && past < 90) a.crouch = true; if (grow > .45 && grow < .62) a.look = 'white';
      }
    });  } else if (tag === 'freeze' || tag === 'giftring') { // the cold bursts, and the crystals that stay grow up round the figure
    patch(0, 'freeze-floor', from, [60, 60, 60, 900], [0, 1, 2, 3]); line.at(100, 380, (_k, u, scene) => scene.sparks.push(pen => { const [x, y] = pen.foot(from.x, from.y); pen.fx(`freeze-burst-${frameAt([50, 50, 70, 60, 60, 60, 30], u)}`, x, y - 31); }), true);
    line.at(150, 700, (_k, u, scene) => { const f = me(scene); f.look = u < 70 ? 'white' : 'ice'; f.crouch = false; scene.props.push({ y: f.y + .01, draw: pen => pen.fx(`freeze-grow-${frameAt([50, 60, 80, 400], u)}`, ...pen.foot(f.x, f.y)) }); });
  } else if (tag === 'mimic' || tag === 'control') {
    const lent = cardLender(rules, before, move), tone: Look = tag === 'mimic' ? 'silver' : 'teal', lender = lent === undefined ? undefined : cell(lent), theirs = lent === undefined ? code : before.board[lent];
    const ring = (at: number, p: { x: number; y: number }) => patch(at, tag === 'mimic' ? 'freeze-ring' : 'teal-pool', p, [50, 60, 80, 80, 90, 90]);
    let at = 0;
    if (lender && lent !== undefined) {
      ring(0, lender); line.at(0, TIME.ring, (_k, u, scene) => { on(scene, lent).look = Math.floor(u / 50) % 2 ? 'plain' : tone; }, true); at = TIME.ring;
      line.at(at, TIME.spirit, (k, _u, scene) => { const l = on(scene, lent), p = { ...l, x: mix(lender.x, from.x, ease(k)), y: mix(lender.y, from.y, ease(k)), lift: Math.round(12 * Math.sin(Math.PI * k)), look: tone, gone: 3, covers: [], crouch: false }; scene.props.push({ front: true, y: p.y + .03, draw: pen => pen.ghost(p) }); }, true); at += TIME.spirit;
    }
    line.at(at, TIME.change, (_k, u, scene) => { const f = me(scene); f.look = Math.floor(u / 50) % 2 ? 'white' : tone; if (tag === 'mimic' && u > 110) f.code = theirs; }); ring(at + 60, from); at += TIME.change;
    line.at(at, 0, (_k, _u, scene) => { me(scene).look = tone; });
    const end = act(at);
    line.at(end, TIME.changeBack, (_k, u, scene) => { const f = me(scene); if (!f) return; f.look = u < 70 || u > 140 && u < 210 ? 'white' : u < 140 ? tone : 'plain'; if (u > 70) f.code = code; }); ring(end, to);
  } else if (tag === 'strike') { // fire under the feet, a hot walk, and a trail that burns out
    stand(0, 'burn-column', from, [50, 70, 70, 60, 60], [0, 1, 0, 1, 5]); line.at(0, 230, (_k, _u, scene) => { me(scene).crouch = true; }, true);
    const end = act(230, false), long = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)), steps = Math.round(long / .4);
    for (let i = 1; i < steps; i++) { const k = i / steps, p = { x: mix(from.x, to.x, k), y: mix(from.y, to.y, k) - .03 }; stand(230 + (end - 230) * k, 'burn-column', p, [70, 90, 100, 100], [1, 5, 6, 7], i % 2 > 0); }
    patch(end, 'burn-scorch', to, [40, 60, 130, 110, 120]); line.at(end, 380, () => {});
  } else if (tag === 'burn') { // a ball of fire flies to the victim, a pillar takes it, and the figure walks to the burnt square
    const sq = move.captures[0], v = cell(sq), far = Math.hypot(v.x - from.x, v.y - from.y), fly = 170, hit = fly + 130 + 70 * far;
    line.at(0, 0, (_k, _u, scene) => face(me(scene), side(v.x - from.x))); line.at(0, hit, (_k, u, scene) => scene.sparks.push(pen => {
      const [ax, ay] = pen.foot(from.x, from.y), [bx, by] = pen.foot(v.x, v.y), k = clamp((u - fly) / (hit - fly)), x = mix(ax, bx, k), y = mix(ay - 40, by - 24, k) - 14 * Math.sin(Math.PI * k);
      pen.fx(`burn-ball-${u < 50 ? 5 : u < 110 ? 4 : Math.floor(u / 50) % 4}`, x, y);
    }), true);
    fall(hit, sq, { x: 0, y: 0 }, 28); line.at(hit + TIME.flash, 400, (_k, _u, scene) => { const f = on(scene, sq); if (f) f.look = 'char'; }, true);
    stand(hit, 'burn-column', v, [40, 45, 65, 65, 65, 65, 65, 60, 70, 80], [0, 1, 2, 3, 4, 2, 3, 5, 6, 7]); patch(hit, 'burn-scorch', v, [50, 60, 260, 190, 200, 400]);
    go(hit + 480, me, from, to, false); line.at(line.end, 160, () => {});
  } else if (tag === 'crashlanding') {
    hits.push(CRASH_HIT);
    line.at(0, CRASH_END, (_k, ms, scene) => {
      const actor = me(scene), pose = crashPose(ms), square = pose.overGap ? to : from;
      actor.x = square.x; actor.y = square.y; actor.front = pose.front;
      actor.lift = pose.lift; actor.crouch = pose.crouch;
      actor.look = pose.flash ? 'white' : 'plain';
      if (ms >= CRASH_HIT && ms < CRASH_HIT + 250) scene.sparks.push(pen => {
        const [x, y] = pen.foot(to.x, to.y);
        for (const d of [-1, 1]) pen.block(x + d * (12 + Math.round((ms - CRASH_HIT) / 10)), y - 4, 4, '#efe4c8');
      });
    });
  } else if (tag === 'vault' || tag === 'leap') { const end = act(0, true); if (move.captures.length === 0) line.at(end, 120, () => {}); }
  else if (!cardPlan({ line, hits, move, before, after, from, to, cell, on, me, go, fall, patch, stand, act })) { act(0); afterMove(move, after, { line, me, to }); } // motion-cards.ts

  if (play.shelters && light({ line, play, rules, to, patch })) { /* motion-powers.ts */ } else
  if (play.shelters) { // the king's arrival makes the friends beside him safe
    const end = line.end; for (const sq of play.shelters) patch(end, 'light-pool', cell(sq), [60, 80, 160, 200, 90, 90]);
  }
  // A shield that ends with this move breaks when the move is over.
  const held = shieldsOf(before), left = shieldsOf(after), ending = [...held].filter(([sq]) => !left.has(sq === move.from ? move.to : sq) && !move.captures.includes(sq));
  const melts = ending.length ? TIME.melt : 0;
  if (ending.length) { const at = line.end; line.at(at, TIME.melt, (k, _u, scene) => { for (const [sq] of ending) for (const c of on(scene, sq)?.covers ?? []) c.melt = Math.max(k, .01); }); }
  return { ms: line.end, melts, hits, draw: (u, scene) => line.draw(u, scene) };
}
export const playLength = (play: Play, rules: GameRules) => { const { ms, melts } = planOf(play, rules, cellOf(0)); return { ms, melts }; };

/** What the marks of a position put round its figures. */
export function shieldsOf(pos: Position): Map<number, Cover[]> {
  const out = new Map<number, Cover[]>(), add = (sq: number, kind: Cover) => out.set(sq, [...out.get(sq) ?? [], kind]);
  pos.marks?.forEach((mark, by) => {
    if (!mark || mark.left === 0) return;
    if (mark.all) pos.board.forEach((c, sq) => { if (c && colorOf(c) === by) add(sq, 'firewall'); });
    else if (mark.ring) for (const sq of [mark.sq, ...mark.ring]) add(sq, 'freeze');
    else if (pos.board[mark.sq]) add(mark.sq, colorOf(pos.board[mark.sq]) === by ? 'ward' : 'freeze');
  });
  return out;
}

function arrow(pen: Pen, a: { x: number; y: number }, b: { x: number; y: number }, way: number, tip: readonly number[], k: number): void {
  const [fx, fy] = pen.foot(a.x, a.y), [bx, foot] = pen.foot(b.x, b.y), ax = fx + way * tip[0], ay = fy - tip[1], by = foot - 28, long = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / long, uy = (by - ay) / long, d = long * k;
  for (let i = 30; i < 62; i += 5) if (d > i) { const wave = Math.round(2 * Math.sin(i + d / 6)); pen.block(ax + ux * (d - i) - uy * wave, ay + uy * (d - i) + ux * wave, i < 44 ? 2 : 1, i < 44 ? '#fff3a6' : '#d08224'); }
  for (const more of [1, 0]) for (let i = 26; i >= 0; i--) if (d - i > 0) pen.block(ax + ux * (d - i), ay + uy * (d - i), (i < 1 ? 1 : i < 3 ? 3 : i < 6 ? 5 : i > 25 ? 3 : i > 20 ? 5 : 1) + 2 * more, more ? '#84481e' : i < 3 ? '#fffdf0' : i < 6 ? '#fff3a6' : i > 20 ? i % 2 ? '#d08224' : '#fff3a6' : '#fac43e');
}
/** Death Touch: smoke that runs over the board. */
function shadow(pen: Pen, a: { x: number; y: number }, b: { x: number; y: number }, way: number, tip: readonly number[], k: number): void {
  const [fx, fy] = pen.foot(a.x, a.y), [bx, foot] = pen.foot(b.x, b.y), ax = fx + way * tip[0], ay = fy - tip[1], by = foot - 22, long = Math.hypot(bx - ax, by - ay) || 1, d = long * k;
  for (let at = 20; at < d; at += 20) pen.centred(`shadow-${d - at > 46 ? 5 : d - at > 14 ? 4 : 1}`, ax + (bx - ax) * at / long, ay + (by - ay) * at / long, way < 0);
}
