/**
 * How the powers of the kings look in a clip: Leap, March, Haste, Flight, Sacrifice, and the Darkness king's two squares.
 * The scenes and the drawings are the match's own (render/pixel/powers.ts), as pure functions of the time. Each also serves the card of the same name.
 */
import { K, P, typeOf } from '../../rules/engine';
import type { GameRules } from '../../game-rules';
import atlas from '../../render/pixel/atlas.json';
import { army, face, nameOf, type Actor, type Cell, type Line, type Scene } from './motion';
import type { Play } from './script';

type Point = { x: number; y: number };
/** What a power needs from the plan of a move. */
export interface Kit {
  line: Line; play: Play; rules: GameRules; from: Point; to: Point; cell: Cell;
  me(scene: Scene): Actor; on(scene: Scene, sq: number): Actor;
  go(at: number, who: (s: Scene) => Actor, a: Point, b: Point, leap: boolean, ms?: number): number;
  /** A figure is struck and breaks into its pixels. */
  fall(at: number, sq: number, dir: Point, up: number): void;
  /** A drawn effect that stands on a square, or lies on its floor. */
  stand(at: number, name: string, p: Point, lengths: readonly number[], frames?: readonly number[], flip?: boolean): void;
  patch(at: number, name: string, p: Point, lengths: readonly number[], frames?: readonly number[]): void;
}
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const frameAt = (lengths: readonly number[], ms: number) => { let i = 0; while (i < lengths.length - 1 && ms >= lengths[i]) ms -= lengths[i++]; return i; };
/** The lost piece flies this long, and then the lightning strikes. */
export const STRUCK = 520;

/** Plan the move if it is one of these powers. */
export function powerMove(k: Kit): boolean {
  const { play: { move, before }, rules } = k, code = before.board[move.from], king = rules.rules.kings[before.turn]?.power, rows = Math.abs((move.to >> 3) - (move.from >> 3)), files = Math.abs((move.to & 7) - (move.from & 7)), quiet = !move.power && !move.captures.length && !move.swap && !move.shove;
  if (move.power === 'leap') leap(k);
  else if (move.power === 'flight') flight(k);
  else if (move.power === 'sacrifice') sacrifice(k);
  else if (move.power === 'haste' || before.haste !== undefined && before.rage === undefined) haste(k);
  else if (move.power === 'march' || quiet && king === 'March' && typeOf(code) === P && rows === 2 && move.from >> 3 !== (before.turn ? 6 : 1)) march(k);
  else if (quiet && king === 'Darkness' && typeOf(code) === K && Math.max(rows, files) === 2) sink(k);
  else return false;
  return true;
}

/** Stone breaks under the figure, it flies high over its pawns, and they duck. */
function leap({ line, play, from, to, me, go, fall, stand, patch }: Kit): void {
  stand(40, 'quake-burst', from, [50, 60, 90, 90, 80], [0, 1, 3, 4, 5]); line.at(0, 150, (_k, _u, s) => { me(s).crouch = true; }, true);
  // Straight along its line, over every pawn: from the side, as in an ordinary capture, the way over them would not show.
  const far = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)), end = go(150, me, from, to, true, 330 + 90 * far);
  line.at(150, end - 150, (_k, _u, s) => { const f = me(s); if (!f || f.lift < 8) return; f.lift = Math.round(f.lift * 1.5); for (const o of s.actors) if (o !== f && Math.hypot(o.x - f.x, o.y - f.y) < .8) { o.crouch = true; o.dy = 3; } }, true);
  if (play.move.captures.length) fall(end - 60, play.move.captures[0], { x: 0, y: 0 }, 24);
  patch(end, 'step-crack', to, [50, 400], [0, 1]); line.at(end, 450, () => {}); line.at(end, 130, (_k, _u, s) => { me(s).crouch = true; }, true); line.at(end, 400, (_k, _u, s) => { me(s).front = true; }, true);
}

/** Two heavy steps. The floor cracks under each one. */
function march({ line, from, to, me, stand, patch }: Kit): void {
  for (const n of [1, 2]) {
    const at = (n - 1) * 380, a = { x: mix(from.x, to.x, (n - 1) / 2), y: mix(from.y, to.y, (n - 1) / 2) }, b = { x: mix(from.x, to.x, n / 2), y: mix(from.y, to.y, n / 2) };
    line.at(at, 270, (k, _u, s) => { const f = me(s), u = ease(k); f.x = mix(a.x, b.x, u); f.y = mix(a.y, b.y, u); f.lift = k < 1 ? Math.round(17 * Math.sin(Math.PI * k)) : 0; f.crouch = k < .12 || undefined; });
    line.at(at + 270, 110, (_k, _u, s) => { me(s).crouch = true; }, true);
    patch(at + 270, 'step-crack', b, [50, 420], [0, 1]);
    for (const side of [-1, 1]) stand(at + 270, 'quake-dust', { x: b.x + side * .3, y: b.y }, [40, 60, 70, 70, 70], [0, 1, 1, 4, 5], side < 0);
  }
}

/** Holy Light: when the king arrives, the four squares that he protects shine. The diagonal ones stay dark. */
export function light({ line, play, rules, to, patch }: Pick<Kit, 'line' | 'play' | 'rules' | 'to' | 'patch'>): boolean {
  if (rules.rules.kings[play.before.turn]?.power !== 'HolyLight') return false; const at = line.end;
  for (const [x, y] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) patch(at, 'light-pool', { x: to.x + x, y: to.y + y }, [60, 80, 160, 700, 90, 90]);
  return true;
}

/** A short pull back, then a dash: golden copies stay behind, with lines of speed. */
function haste({ line, play, from, to, me, go }: Kit): void {
  const side = Math.sign(to.x - from.x), far = Math.hypot(to.x - from.x, to.y - from.y), leaps = typeOf(play.before.board[play.move.from]) === 2, ms = 170 + 65 * far;
  line.at(0, 110, (k, _u, s) => { const f = me(s); f.crouch = true; f.dx = -Math.round(side * 5 * k); }, true);
  const end = go(110, me, from, to, leaps, ms), steps = Math.max(2, Math.round(far * 1.6));
  for (let i = 0; i < steps; i++) {
    const k = i / steps, p = { x: mix(from.x, to.x, k), y: mix(from.y, to.y, k) };
    line.at(110 + ms * k + 30, 330, (_k, u, s) => { const f = me(s); if (!f) return; const copy: Actor = { ...f, ...p, lift: 0, dx: 0, dy: 0, look: 'gold', gone: 2 + Math.floor(u / 55), covers: [], crouch: true }; s.props.push({ y: p.y - .02, draw: pen => pen.ghost(copy) }); }, true);
  }
  line.at(110, ms + 90, (_k, u, s) => { const f = me(s); if (!f) return;
    s.props.push({ front: f.front, y: f.y - .015, draw: pen => { const [x, y] = pen.foot(f.x, f.y);
      if (side) { pen.fx(`speed-${frameAt([40, 50, 130, 70, 60], u)}`, x - side * 12, y - 22 - f.lift, 0, side < 0); return; }
      const dir = Math.sign(to.y - from.y), long = Math.min(46, u / 4); for (let i = -2; i <= 2; i++) for (let n = 6 + Math.abs(i) * 4; n < long; n += 3) pen.block(x + i * 8, y - 20 - dir * n, 3, n < 18 ? '#fff0a0' : n < 32 ? '#ffa02c' : '#a82a2c');
    } }); }, true);
  line.at(end, 150, (_k, u, s) => { me(s).crouch = u < 90 || undefined; }, true);
}

const FRAMES = atlas.frames as unknown as Record<string, readonly number[]>;
/** Wings open, the figure flies over everything in one arc, and feathers fall where it lands. */
function flight({ line, play, rules, from, to, me }: Kit): void {
  const code = play.before.board[play.move.from], up = Math.round(FRAMES[`${nameOf(code, rules)}-${army(code)}-0`][3] * .58), far = Math.hypot(to.x - from.x, to.y - from.y), OPEN = 300, GO = 420 + 60 * far, LAND = OPEN + GO, SHUT = 360;
  line.at(0, OPEN, (_k, u, s) => { me(s).crouch = u > 150; }, true);
  line.at(OPEN, GO, (k, _u, s) => { const f = me(s), u = ease(k); f.x = mix(from.x, to.x, u); f.y = mix(from.y, to.y, u); if (Math.abs(to.x - from.x) > .05) face(f, Math.sign(to.x - from.x)); f.lift = k < 1 ? Math.round(46 * Math.sin(Math.PI * k) ** .8) : 0; f.crouch = k < 1 ? false : undefined; f.front = k < 1; });
  line.at(0, LAND + SHUT, (_k, u, s) => { // the wings are behind the figure
    const f = me(s), t = (u - OPEN) / GO, i = u < 110 ? 0 : u < OPEN ? 1 : t < 1 ? t > .86 ? 1 : [3, 2, 1, 2][Math.floor(t * 9) % 4] : u < LAND + 120 ? 1 : 0, gone = u < OPEN ? clamp(5 - Math.floor(u / 18), 0, 7) : clamp(Math.floor((u - LAND - 170) / 24), 0, 8);
    s.props.push({ front: f.front, y: f.y - .001, draw: pen => { const [x, y] = pen.foot(f.x, f.y); pen.fx(`wing-${i}`, x, y - f.lift - up, gone); } });
  }, true);
  line.at(LAND, 120, (_k, _u, s) => { me(s).crouch = true; }, true);
  for (const [at, p, count] of [[OPEN, from, 4], [LAND - 40, to, 7]] as const) line.at(at, 620, (_k, u, s) => s.sparks.push(pen => {
    const [x, y] = pen.foot(p.x, p.y); for (let i = 0; i < count; i++) { const k = (u - i * 23) / (380 + i * 47 % 120); if (k <= 0 || k > 1.2) continue; const fall = Math.min(k, 1), swing = Math.sin(k * 7 + i * 2) * 5 * (1 - fall); pen.fx(`feather-${fall >= 1 ? i % 2 * 4 : (i + Math.floor(k * 6)) % 8}`, Math.round(x + (i - (count - 1) / 2) * 13 + swing), Math.round(y - (40 - i * 11 % 24) * (1 - fall)), k > 1 ? Math.floor((k - 1) * 40) : 0); }
  }), true);
}

/** The lost piece flies to the pawn (draw-powers.ts) while a storm gathers. Lightning strikes the pawn, and the piece stands there. */
function sacrifice({ line, play, from, me, patch }: Kit): void {
  const code = play.after.board[play.move.to];
  line.at(0, STRUCK + 540, (_k, u, s) => { const i = u < STRUCK + 330 ? frameAt([90, 90, 180, 1e9], u) : 4 + frameAt([90, 90], u - STRUCK - 330); s.props.push({ front: true, y: from.y + .03, draw: pen => { const [x, y] = pen.foot(from.x, from.y); pen.fx(`storm-${i}`, x + (u > 300 && u < STRUCK ? Math.floor(u / 40) % 2 : 0), y - 83); } }); }, true);
  line.at(STRUCK, 290, (_k, u, s) => { const i = frameAt([45, 45, 110, 90], u); s.props.push({ front: true, y: from.y + .02, draw: pen => pen.fx(`bolt-${[0, 1, 1, 2][i]}`, ...pen.foot(from.x, from.y), 0, i === 2) }); }, true);
  patch(STRUCK + 40, 'light-pool', from, [60, 90, 90, 90], [1, 2, 4, 5]);
  line.at(120, STRUCK - 120, (_k, _u, s) => { me(s).crouch = true; }, true);
  line.at(STRUCK, 300, (_k, u, s) => { const f = me(s); f.look = u < 190 || Math.floor(u / 40) % 2 ? 'white' : 'plain'; f.crouch = u < 260 || undefined; }, true);
  line.at(STRUCK + 45, 0, (_k, _u, s) => { me(s).code = code; }); line.at(line.end, 160, () => {});
}

/** The king sinks into a pool of shadow and rises out of another one. */
function sink({ line, play, rules, from, to, me, patch }: Kit): void {
  const code = play.before.board[play.move.from], deep = FRAMES[`${nameOf(code, rules)}-${army(code)}-0`][3] + 4, DEEP = 420;
  patch(0, 'dark-pool', from, [60, 60, 130, 190, 90, 90]); patch(DEEP - 110, 'dark-pool', to, [60, 60, 130, 300, 90, 90]);
  line.at(0, DEEP + 470, (_k, u, s) => { const f = me(s), up = ease((u - DEEP - 60) / 280); if (u >= DEEP) { f.x = to.x; f.y = to.y; } f.sunk = Math.round(deep * (u < DEEP ? ease((u - 110) / 260) : 1 - up)); f.look = u > 70 && u < DEEP + 380 ? 'violet' : 'plain'; f.crouch = u < 110 || up >= 1 && u < DEEP + 420 || undefined; });
}
