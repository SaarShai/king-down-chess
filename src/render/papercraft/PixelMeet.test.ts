import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { A, B, G, K, L, M, N, O, P, Q, R, S } from '../../rules/engine';
import { CastPlayer } from '../pixel/cast/clips';
import { castArt } from '../pixel/cast/load';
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
