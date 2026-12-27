import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { A, B, G, K, L, M, N, O, P, Q, R, S } from '../../rules/engine';
import { CastPlayer } from '../pixel/cast/clips';
import { Film } from '../pixel/cast/films';
import { blocksOf, castArt } from '../pixel/cast/load';
import { queen } from '../pixel/cast/switch';
import type { CastTextures } from './PixelCast';
import { PixelMeet, type Bout, type MeetFigure, type Role } from './PixelMeet';

const BLACK = 16, arts = new Map<string, CastTextures>();
const art = async (name: string) => { if (!arts.has(name)) arts.set(name, { art: await castArt(new Uint8Array(readFileSync(new URL(`../pixel/cast/sheets/${name}.png`, import.meta.url)))) } as CastTextures); return arts.get(name)!; };
const NAME: Record<number, string> = { [P]: 'pawn', [N]: 'knight', [B]: 'bishop', [R]: 'rook', [Q]: 'queen', [G]: 'guard', [A]: 'archer', [M]: 'maester', [O]: 'ogre', [L]: 'paladin', [S]: 'beast', [K]: 'king-shadow' };
class One implements MeetFigure {
  root; free = true; role?: Role; gone?: () => void; drawn = 0; art; meets; player;
  constructor(readonly pieceCode: number, public square: number) {
    this.castName = NAME[pieceCode & 15]; this.root = { position: new Vector3((square & 7) - 3.5, 0, 3.5 - (square >> 3)), visible: true };
    this.art = arts.get(this.castName)!; this.meets = arts.get(`meet/${this.castName}`)!; this.player = new CastPlayer(this.art.art.sheet);
  }
  readonly castName: string;
  get looks() { return this.art.art.sheet.mirror ? -1 : 1; }
  requestRender() { this.drawn++; }
}
for (const name of Object.values(NAME)) { await art(name); await art(`meet/${name}`); }
for (const name of ['queen', 'pawn', 'bishop', 'paladin', 'guard', 'ogre', 'maester', 'archer', 'rook', 'knight', 'beast']) await art(`painted/${name}`);
for (const name of ['beast', 'beast-2', 'beast-3', 'paladin-2', 'knight', 'bishop', 'pawn', 'rook', 'archer']) await art(`film/${name}`);
/** He has his painted sheet. */
const paint = (one: One) => { one.art = arts.get(`painted/${one.castName}`)!; one.player = new CastPlayer(one.art.art.sheet); };

const at = (name: string) => name.charCodeAt(0) - 97 + (Number(name[1]) - 1) * 8;
let run: ((dt: number) => boolean) | undefined, still = false, breaths = 0;
beforeEach(() => { run = undefined; still = false; });
/** A board with these figures, and the first one meets the second one. */
function table(pieces: [number, string][]) {
  const figures = pieces.map(([code, sq]) => new One(code, at(sq))), board = new Int8Array(64); for (const f of figures) board[f.square] = f.pieceCode;
  const meet = new PixelMeet({ figures: new Set(figures), tick: fn => { run = fn; return () => { run = undefined; }; }, still: () => still, breathe: () => { breaths++; } }), [winner, taken] = figures;
  const open = (more: Partial<Bout> = {}) => meet.open({ winner, taken, push: false, from: winner.square, square: taken.square, board, flipped: false, ply: 4, side: Math.sign((taken.square & 7) - (winner.square & 7)) || 1, lead: 300, pace: 1, home: false, lent: false, combo: 0, many: 1, calm: 165, step: 178, held: 60, ...more });
  return { meet, figures, open };
}
const wait = (ms: number) => { for (let t = 0; t < ms; t += 10) run?.(.01); };

it('takes a captured figure off the board at 700 ms of real time, also when the picture was held', () => {
  const { meet, figures: [, taken], open } = table([[R, 'd4'], [N | BLACK, 'g4']]), play = open()!, gone = vi.fn();
  expect(play.stay).toBe(420); taken.gone = gone; wait(290); expect(taken.role!.act.clip).toBe('see'); wait(50); expect(play.t).toBeLessThan(0); // it waits for the board
  taken.square = -1; play.contact(60); wait(620); expect(gone).not.toHaveBeenCalled(); wait(40); expect(gone).toHaveBeenCalledOnce();
  expect(taken.role).toBeUndefined(); expect(taken.root.visible).toBe(false); wait(1500); expect(meet.now).toBeUndefined(); expect(run).toBeUndefined();
});
it('never makes a turn longer than a quarter of a second', () => {
  for (const [calm, held] of [[165, 0], [140, 55], [60, 100], [245, 60], [392, 90]]) { const { open } = table([[Q, 'd4'], [N | BLACK, 'g4']]); expect(open({ calm, held })!.stay - calm - held).toBeLessThanOrEqual(250); }
  const { open } = table([[Q, 'd4'], [N | BLACK, 'g4']]); expect(3 * (open({ calm: 140, held: 55, many: 3 })!.stay - 195)).toBeLessThanOrEqual(250);
});
it('draws a hat that flies also when nobody is left in the meeting', () => {
  const { meet, open } = table([[R, 'd4'], [B | BLACK, 'g4']]), play = open()!; play.contact(0); wait(800); play.parts = []; expect(play.things.length).toBe(1);
  breaths = 0; wait(100); expect(breaths).toBe(10); wait(400); expect([...meet.flying()]).toEqual([]); expect(run).toBeUndefined();
});
it('shows the white of the hit for one picture at least, and counts a held picture once at every pace', () => {
  const { figures: [, taken], open } = table([[Q, 'd4'], [N | BLACK, 'g4']]), play = open({ pace: .55 })!; play.contact(90); run!(.016); expect(taken.role!.act.white).toBe(true);
  run!(.011); expect(play.t).toBeCloseTo(90 + 20, 6);
});
it('tells a story one time in a match, and again in a replay of the same capture', () => {
  const { meet, open } = table([[Q, 'd4'], [Q | BLACK, 'g4']]);
  expect(open()!.story?.id).toBe('queen queen'); meet.end(); expect(open({ ply: 9 })!.story).toBeUndefined(); meet.end();
  expect(open()!.story?.id).toBe('queen queen'); meet.end(); meet.match(); expect(open({ ply: 9 })!.story?.id).toBe('queen queen');
});
it('tells a story only where it can happen', () => {
  const told = (pieces: [number, string][], more: Partial<Bout> = {}) => table(pieces).open(more)!.story?.id;
  expect(told([[N, 'd3'], [M | BLACK, 'e5']])).toBe('knight maester'); // c5 is empty
  expect(told([[N, 'd3'], [M | BLACK, 'e5'], [P, 'c5']])).toBeUndefined();
  expect(told([[N, 'c3'], [M | BLACK, 'b5']])).toBe('knight maester'); expect(told([[N, 'h3'], [M | BLACK, 'g5']])).toBeUndefined(); // no square there
  expect(told([[R, 'd4'], [P | BLACK, 'g4']])).toBe('rook pawn'); expect(told([[R, 'd4'], [P | BLACK, 'g4'], [P | BLACK, 'a7']])).toBeUndefined();
  expect(told([[L, 'd5'], [R | BLACK, 'e5'], [K, 'c5']])).toBe('paladin rook'); expect(told([[L, 'd5'], [R | BLACK, 'e5'], [K, 'g1']])).toBeUndefined();
  expect(told([[A, 'c4'], [A | BLACK, 'e4']], { home: true })).toBe('archer archer'); expect(told([[A, 'd2'], [A | BLACK, 'd4']], { home: true })).toBeUndefined();
});
it('ends everything but the fall when the player taps', () => {
  const { meet, figures: [winner, taken, friend], open } = table([[Q, 'd4'], [Q | BLACK, 'g4'], [P | BLACK, 'h4']]), play = open()!;
  play.contact(0); wait(400); expect(play.things.length).toBe(1); expect(friend.role).toBeDefined();
  meet.rest(); expect(play.things.length).toBe(0); expect(winner.role).toBeUndefined(); expect(friend.role).toBeUndefined(); expect(taken.role).toBeDefined(); expect([...meet.flying()]).toEqual([]);
  wait(400); expect(taken.role).toBeUndefined(); expect(run).toBeUndefined();
});
it('turns everybody to a Queen who falls, lets her own army bow, and gives them all back', () => {
  const { meet, figures: [, , near, far, foe], open } = table([[R, 'd4'], [Q | BLACK, 'g4'], [P | BLACK, 'h4'], [N | BLACK, 'a8'], [P, 'b2']]), play = open()!;
  expect(play.things).toEqual([]); play.contact(0); wait(700);
  for (const f of [near, far, foe]) expect(f.role!.act.face ?? f.looks).toBe(f === near ? -1 : 1); // who looks at her already need not turn
  expect([near, far, foe].map(f => f.role!.act.clip)).toEqual(['bow', 'bow', undefined]);
  meet.rest(); expect([near, far, foe].some(f => f.role)).toBe(false); wait(800); expect(run).toBeUndefined();
});
it('leaves the figures far away alone when the larger end of a Queen is switched off', () => {
  queen.big = false;
  const { figures: [, , , far, foe], open } = table([[R, 'd4'], [Q | BLACK, 'g4'], [P | BLACK, 'h4'], [N | BLACK, 'a8'], [P, 'b2']]); open()!.contact(0); wait(700);
  queen.big = true;
  expect([far, foe].some(f => f.role)).toBe(false);
});
it('leaves nobody in a meeting when the board is set anew', () => {
  const { meet, figures, open } = table([[R, 'd4'], [R | BLACK, 'g4'], [P | BLACK, 'h4']]); open()!.contact(0); wait(200); meet.end();
  expect(figures.every(f => !f.role)).toBe(true); expect(run).toBeUndefined(); expect(meet.now).toBeUndefined();
});
it('plays nothing without movement, without the pictures, or for a figure that is held', () => {
  const pieces: [number, string][] = [[R, 'd4'], [N | BLACK, 'g4']]; still = true; expect(table(pieces).open()).toBeUndefined(); still = false;
  const cold = table(pieces); cold.figures[1].meets = undefined!; expect(cold.open()).toBeUndefined();
  const ice = table(pieces); ice.figures[1].free = false; expect(ice.open()).toBeUndefined();
});
it('pushes a Guard along his square and keeps him', () => {
  const { figures: [, guard], open } = table([[O, 'd4'], [G | BLACK, 'e4']]), play = open({ push: true })!; play.contact(0);
  expect(play.story?.id).toBe('ogre guard'); expect(play.way).toBe(0); wait(200); expect(play.way).toBeLessThan(.1); wait(420); expect(play.way).toBe(1);
  expect(guard.role!.act.gone).toBe(0); wait(1200); expect(guard.role).toBeUndefined(); expect(guard.root.visible).toBe(true);
});
it('starts and ends a push on the two squares, also when he ducked before it', () => {
  for (const code of [P, S, A, Q]) { const { open } = table([[O, 'd4'], [code | BLACK, 'e4']]), one = open({ push: true })!; one.contact(0); run!(.016); expect(one.way).toBe(0); wait(900); expect(one.way).toBeCloseTo(1, 6); }
});
it('lets the row look at a king in check, and gives him back his friends', () => {
  const { meet, figures: [king, ...row] } = table([[K, 'e1'], [Q, 'd1'], [B, 'f1'], [N, 'g1'], [R, 'a1'], [B, 'c1'], [P, 'e2']]); meet.row(king); wait(60);
  expect(row.filter(f => f.role).length).toBe(4); wait(1700); expect(row.some(f => f.role)).toBe(false);
});

it('lets the medal leave as today when nobody is painted', () => {
  for (const pieces of [[[Q, 'd4'], [P | BLACK, 'e4']], [[R, 'd4'], [Q | BLACK, 'd6']]] as [number, string][][]) expect(table(pieces).open()!.medal(538)).toBeUndefined();
});
it('lets the medal leave beside the painted Queen, when she has her crown again, at each pace and on both sides', () => {
  for (const [to, side] of [['e4', 1], ['c4', -1]] as const) for (const pace of [1, .55]) {
    const { figures, open } = table([[Q, 'd4'], [P | BLACK, to]]); figures.forEach(paint); const medal = open({ pace })!.medal(538 * pace)!;
    expect(medal.wait / pace).toBeGreaterThan(650); expect(medal.wait / pace).toBeLessThan(750); expect(medal.x * side).toBeGreaterThan(.6); expect(medal.x * side).toBeLessThan(1.3);
  }
  const { figures, open } = table([[Q, 'd4'], [R | BLACK, 'e4']]); paint(figures[0]); expect(open()!.medal(538)!.x).toBeGreaterThan(.6); // his fall is the one of today: the medal still waits for her
});
it('lays the painted Pawn before somebody who stands where he falls, and nowhere else', () => {
  const lies = (pieces: [number, string][], more: Partial<Bout> = {}) => { const { figures: [winner, taken], open } = table(pieces); paint(winner); paint(taken); return open(more)!.parts.find(p => p.figure === taken)!.actor.at(500).y; };
  expect(lies([[Q, 'd4'], [P | BLACK, 'e4']])).toBe(0); expect(lies([[Q, 'd4'], [P | BLACK, 'e4'], [N | BLACK, 'f4']])).toBe(-14); expect(lies([[Q, 'h3'], [P | BLACK, 'h4'], [N | BLACK, 'g4']])).toBe(0);
  expect(lies([[Q, 'd3'], [P | BLACK, 'd4'], [N | BLACK, 'c4']], { side: -1 })).toBe(-14); expect(lies([[Q, 'd3'], [P | BLACK, 'd4'], [N | BLACK, 'c4']], { side: -1, flipped: true })).toBe(0);
  const { figures: [, taken], open } = table([[Q, 'd4'], [P | BLACK, 'e4'], [N | BLACK, 'f4']]); expect(open()!.parts.find(p => p.figure === taken)!.actor.at(500).y).toBe(0); // today's fall
});
/** The dots of a drawing round the foot, as places in one number. */
const dots = ({ art }: CastTextures, cell: number, x: number, y: number, face: number) => blocksOf(art, cell, 'white').flatMap(([left, low, wide, high]) =>
  Array.from({ length: wide * high }, (_, i) => { const own = left + i % wide; return (Math.round(x) + (face < 0 ? -own : own)) * 1000 + Math.round(y) + low + Math.floor(i / wide); }));
it.each([[Q, N], [Q, B], [Q, R], [Q, A], [Q, M], [Q, O], [Q, S], [Q, L], [K, R], [K, O], [K, S], [K, L], [O, R], [O, S], [L, R], [L, O], [M, R]])('moves the one who falls out of the way of the one who takes his square: no two figures stand in one place (%i takes %i)', (by, code) => {
  for (const [to, side] of [['e4', 1], ['c4', -1]] as const) for (const [pace, lead] of [[1, by === Q ? 510 : 300], [.55, 187]]) {
    const { figures: [one, taken], open } = table([[by, 'd4'], [code | BLACK, to]]); if (by === Q) paint(one); paint(taken); const play = open({ pace, lead, held: 0 })!, { actor } = play.parts.find(p => p.figure === taken)!, { player } = one, follow = (Math.max(165, play.stay) + 178) * pace;
    player.strike(lead, follow, 0, false, false, play.stay * pace); player.update(lead); player.contact(); let most = 0, there = false;
    for (let t = 0; t < play.script.gone! * pace; t += 1000 / 60) {
      player.update(1000 / 60); if (!there && t >= follow) { there = true; player.settle(); }
      const act = actor.at(t / pace), p = player.pose() ?? { cell: one.art.art.sheet.rest, x: 0, y: 0, on: 1 }, face = side; if (act.cell === undefined) throw new Error('no drawing');
      const own = new Set(dots(one.art, p.cell, there ? p.x * face : (p.x - (player.reach ?? 38) * (1 - p.on)) * side, p.y, face * (one.art.art.sheet.mirror ? 1 : 1)));
      if (t / pace > 340) { most = Math.max(most, dots(act.meet ? taken.meets : taken.art, act.cell, act.x, act.y + act.up, act.face ?? 1).filter(d => own.has(d)).length); expect(act.order).toBe(.5); expect(Math.abs(act.x)).toBeGreaterThan(36); }
    }
    expect(most, `${to} ${pace}`).toBeLessThan(90);
  }
});
it('lets nobody move aside when the winner stays on his own square, or when it was no painted fall', () => {
  const x = (more: Partial<Bout>, painted = true) => { const { figures: [, taken], open } = table([[O, 'd4'], [R | BLACK, 'e4']]); if (painted) paint(taken); return Math.abs(open(more)!.parts.find(p => p.figure === taken)!.actor.at(500).x); };
  expect(x({})).toBeGreaterThan(40); expect(x({ home: true })).toBe(0); expect(x({ lent: true })).toBe(0); expect(x({}, false)).toBeLessThan(40);
});
it('keeps the one who falls inside the window: before the feet of the other one when there is no room beside them', () => {
  for (const [to, side] of [['h4', 1], ['a4', -1]] as const) for (const code of [R, P]) for (const room of [44, 60, 300]) {
    const { figures: [her, taken], open } = table([[Q, side > 0 ? 'g4' : 'b4'], [code | BLACK, to]]); paint(her); paint(taken); const play = open({ room: { left: side < 0 ? room : 400, right: side > 0 ? room : 400 } })!, { sheet } = taken.art.art, act = play.parts.find(p => p.figure === taken)!.actor.at(520);
    const [, , wide, , foot] = sheet.cells[act.cell!], reach = side * act.x + (act.face! === side ? wide - foot : foot); expect(reach, `${to} ${code} ${room}`).toBeLessThanOrEqual(room); expect(act.y, `${to} ${code} ${room}`).toBe(room === 300 ? 0 : room === 44 || code === P ? -26 : act.y); expect(act.order).toBe(act.y ? 1 : code === P ? 1 : .5);
  }
});
it('sends somebody aside for a painted blow, and back', () => {
  const { figures: [winner, taken, who], open } = table([[Q, 'd3'], [P | BLACK, 'd4'], [P | BLACK, 'c4'], [N | BLACK, 'e4']]); paint(winner); paint(taken);
  const part = open({ stand: { side: 1, round: false, aside: 14, low: false, who } })!.parts.find(p => p.figure === who)!;
  expect(part.actor.at(-300).x).toBe(0); expect(part.actor.at(0).x).toBeCloseTo(-14); expect(part.actor.at(240).x).toBeCloseTo(-14); expect(part.actor.at(440).x).toBeCloseTo(0);
});
it('plays a painted fall with the light in it: no white, no wait and no break beside it, he leaves the board with his last dot', () => {
  for (const [code, back] of [[B, true], [L, true], [O, true], [N, true], [S, true], [M, false], [A, false]] as const) for (const [to, side] of [['g4', 1], ['a4', -1]] as const) for (const pace of [1, .55]) {
    const { figures: [, taken], open } = table([[R, 'd4'], [code | BLACK, to]]); paint(taken); const { fall } = taken.art.art.sheet.clips, all = fall.frames.reduce((sum, f) => sum + f[3], 0), play = open({ pace })!, gone = vi.fn(); taken.gone = gone;
    const medal = play.medal(400 * pace)!; expect(medal.wait / pace).toBeCloseTo((taken.art.art.sheet.marks as never as Record<string, { fade: number }>).fall.fade, 0); // the medal comes out of his last dots
    taken.square = -1; play.contact(0); const seen = new Set<number>(), stones = new Set<number>();
    for (let t = 0; t < all * pace - 30; t += 10) { run!(.01); const act = taken.role!.act; seen.add(act.cell!); stones.add(act.stone ?? 0); expect(act.white).toBe(false); expect(act.gone).toBe(0); expect(act.face ?? taken.looks).toBe(back ? side : -side); }
    expect(gone).not.toHaveBeenCalled(); expect(seen.size).toBeGreaterThan(pace === 1 ? fall.frames.length - 5 : fall.frames.length * .7); expect(stones.size > 1).toBe(code === O);
    wait(80); expect(gone).toHaveBeenCalledOnce(); expect(taken.role).toBeUndefined(); expect(taken.root.visible).toBe(false);
  }
});
it('goes on with a painted fall when the player taps, and takes him away in time', () => {
  const { meet, figures: [winner, taken], open } = table([[R, 'd4'], [B | BLACK, 'g4']]); paint(taken); const play = open()!; taken.square = -1; play.contact(0); wait(200); meet.rest(); expect(winner.role).toBeUndefined(); expect(taken.role).toBeDefined(); wait(700); expect(taken.role).toBeUndefined(); expect(run).toBeUndefined();
});
it('stands everybody up again when the move is taken back in the middle of a painted fall', () => {
  const { meet, figures, open } = table([[R, 'd4'], [O | BLACK, 'g4'], [P | BLACK, 'h4']]); paint(figures[1]); open()!.contact(0); wait(250); meet.end(); expect(figures.every(f => !f.role)).toBe(true); expect(run).toBeUndefined();
});

/** An approved film between these two, one square to the side. */
const shot = (name: string, by: string, taken: string, side: number, more = {}): Bout['shot'] => {
  const sheet = arts.get(`film/${name}`)!; return { film: new Film(sheet.art.sheet, { by, taken, side, ...more }), art: sheet, ground: { x: 72 * side, up: 0, square: 72, row: 64 }, from: new Vector3() };
};
it('lets the medal of a film leave where the captured one lies, and never at the face of the winner', () => {
  for (const [name, by, code, victim, taken] of [['beast', 'beast', S, P, 'pawn'], ['beast-2', 'beast', S, M, 'maester'], ['beast-3', 'beast', S, R, 'rook'], ['paladin-2', 'paladin', L, P, 'pawn'], ['knight', 'knight', N, P, 'pawn'], ['bishop', 'bishop', B, P, 'pawn'], ['pawn', 'pawn', P, P, 'pawn'], ['rook', 'rook', R, P, 'pawn']] as const) for (const side of [1, -1]) {
    const { figures: [, one], open } = table([[code, 'd4'], [victim | BLACK, side > 0 ? 'e4' : 'c4']]), film = shot(name, by, taken, side)!, play = open({ side, shot: film })!, medal = play.medal(400)!, what = `${name} ${side}`;
    const at = film.film.taken(film.film.contact + medal.wait, film.ground)!, cell = film.art.art.sheet.cells[at.cell!], middle = (at.x + at.face * (cell[2] / 2 - cell[4])) / 76; expect(play.parts.some(p => p.figure === one)).toBe(true);
    expect(Math.abs(medal.x - medal.by!), what).toBeGreaterThanOrEqual(.61); if (Math.abs(middle - medal.by!) > .1) expect(Math.sign(medal.x - medal.by!), what).toBe(Math.sign(middle - medal.by!)); if (Math.abs(middle - medal.by!) > .62) expect(medal.x, what).toBeCloseTo(middle, 6);
  }
});
it('lays a figure of a film before somebody who stands where he falls, also when he is thrown back', () => {
  for (const [name, taken, code] of [['beast', 'pawn', P], ['beast-3', 'rook', R]] as const) for (const [side, sq] of [[1, 'e4'], [-1, 'c4']] as const) {
    const film = shot(name, 'beast', taken, side)!, falls = Math.sign(film.film.taken(film.film.medal, film.ground)!.x), next = String.fromCharCode(sq.charCodeAt(0) + falls) + '4', down = (more: [number, string][], from = 'd2') => { const { figures: [, one], open } = table([[S, from], [code | BLACK, sq], ...more]); return open({ side, shot: shot(name, 'beast', taken, side) })!.parts.find(p => p.figure === one)!.actor.at(700).film!.y; };
    expect(down([[N | BLACK, next]]) - down([]), `${name} ${side}`).toBe(-14);
  }
});
it('pulls a figure of a film back into the window, and lays him before the other one', () => {
  for (const [name, by, code, taken] of [['beast', 'beast', S, 'pawn'], ['knight', 'knight', N, 'pawn'], ['rook', 'rook', R, 'pawn']] as const) for (const side of [1, -1]) for (const room of [44, 400]) {
    const film = shot(name, by, taken, side)!, { figures: [, one], open } = table([[code, side > 0 ? 'g4' : 'b4'], [P | BLACK, side > 0 ? 'h4' : 'a4']]), act = open({ side, shot: film, room: { left: side < 0 ? room : 400, right: side > 0 ? room : 400 } })!.parts.find(p => p.figure === one)!.actor.at(560), as = act.film!, plain = film.film.taken(560 + film.film.contact, film.ground)!;
    const [, , wide, , foot] = film.art.art.sheet.cells[as.cell!]; expect(side * as.x + (as.face === side ? wide - foot : foot), `${name} ${side} ${room}`).toBeLessThanOrEqual(room);
    if (room > 100) expect(as.x).toBe(plain.x); else if (Math.abs(as.x - plain.x) > 14) { expect(as.y - plain.y).toBe(-26); expect(act.order).toBe(1); }
  }
});
it('keeps the Beast on his side as long as the crown of the Rook lies on his head', () => {
  const { figures: [beast], open } = table([[S, 'd4'], [R | BLACK, 'c4']]), film = shot('beast-3', 'beast', 'rook', -1)!, play = open({ side: -1, shot: film })!, over = film.film.last - film.film.contact;
  expect(play.parts.find(p => p.figure === beast)!.end).toBeCloseTo(over); expect(film.film.flies(film.film.last - 2)).toBeDefined(); expect(film.film.flies(film.film.last + 1)).toBeUndefined();
  expect(new Film(film.art.art.sheet, { by: 'beast', taken: 'rook', side: 1, leaves: true }).rests).toBe(new Film(film.art.art.sheet, { by: 'beast', taken: 'rook', side: 1, leaves: true }).to);
});
it('a painted Queen does not catch the crown of the other Queen: she throws her own', () => {
  const { figures: [one, other], open } = table([[Q, 'd4'], [Q | BLACK, 'e4']]); expect(open()!.story?.id).toBe('queen queen');
  const again = table([[Q, 'd4'], [Q | BLACK, 'e4']]); paint(again.figures[0]); expect(again.open()!.story).toBeUndefined(); expect([one, other].length).toBe(2);
});
it('gives the Archer her painted shot: the move is over when the medal leaves, and nothing flies after the hit', () => {
  for (const side of [1, -1]) for (const pace of [1, .55]) {
    const { figures: [archer, pawn], open, meet } = table([[A, 'd4'], [P | BLACK, side > 0 ? 'f4' : 'b4']]), film = { ...shot('archer', 'archer', 'pawn', side)!, ground: { x: 144 * side, up: 0, square: 72, row: 64 } }, play = open({ side, home: true, pace, step: 178, shot: film })!, medal = play.medal(400)!;
    expect(play.stay).toBeCloseTo(700); expect(medal.wait / pace).toBeCloseTo(700); expect(medal.x * side).toBeGreaterThan(-.4); expect(medal.by! * side).toBeLessThan(-1.5); // she stands two squares away
    const at = (t: number) => { play.t = t; return [...meet.bolts()]; }; expect(at(-100)).toEqual([]); expect(at(-40)).toMatchObject([{ at: film.from, bolt: { of: 'winner', left: side < 0 } }]); expect(at(40)).toMatchObject([{ at: play.at, bolt: { of: 'taken' } }]); expect(at(150)).toEqual([]);
    expect(play.parts.map(p => p.figure)).toEqual(expect.arrayContaining([archer, pawn]));
  }
});
