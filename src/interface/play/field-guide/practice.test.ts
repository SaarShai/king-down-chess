import { expect, it } from 'vitest';
import { compileBook } from '../../../../tools/field-guide/compile';
import { practiceOn } from './practice';
import { topicRules } from './position';
import { parseSq, typeOf, LETTERS, colorOf } from '../../../rules/engine';

const entries = compileBook().entries;
it('the Earthquake demo moves the Knight and pawn away and leaves the blocked Bishop in place', () => {
  const quake = entries.find(e => e.id === 'card/EarthQuake')!;
  for (const demo of quake.demos) {
    expect(demo.frames.at(-1)?.lastAction?.pushes).toEqual([{ from: 'c4', to: 'b4' }, { from: 'd5', to: 'd6' }]);
  }
});

it('every practice target makes one legal move on its own example and leaves the original alone', () => {
  const original = JSON.stringify(entries);
  let moves = 0;
  for (const e of entries) {
    const { context } = topicRules(e.id);
    for (const demo of e.demos) for (const frame of demo.frames) {
      const position = context.fromFen(frame.fen), legal = context.legalMoves(position);
      const read = practiceOn(e, frame);
      for (const cell of frame.cells) {
        if (!cell.icon) continue;
        const choice = read(cell.square);
        expect(choice.play('a9')).toBeUndefined();
        for (const to of choice.destinations) {
          const view = choice.play(to)!;
          const move = legal.find(m => context.toLan(position, m) === view.lastAction.lan)!;
          expect(move).toBeTruthy();
          expect(frame.legalTargets[cell.square]).toContain(to);
          expect(view.trace).toEqual([cell.square, to]);
          const after = context.makeMove(position, move);
          for (const target of view.cells) {
            const piece = after.board[parseSq(target.square)];
            expect(target.icon).toBe(piece ? (colorOf(piece) === 1 ? 'black/' : 'white/') + LETTERS[typeOf(piece)] : undefined);
            if (target.icon) expect(view.icons[target.icon]?.image).toBeTruthy();
          }
          expect(view.caption).not.toMatch(/undefined|^$/);
          moves++;
        }
      }
    }
  }
  expect(moves).toBeGreaterThan(500);
  expect(JSON.stringify(entries)).toEqual(original);
});

it('a Knight can try a different jump and a shield never advertises a Rook move', () => {
  const knight = entries.find(e => e.id === 'piece/N')!;
  const first = knight.demos[0].frames[0];
  const jump = practiceOn(knight, first)(first.marker!.square);
  expect(jump.destinations.length).toBeGreaterThan(1);
  const landing = jump.destinations.find(to => to !== first.nextAction?.aim)!;
  expect(jump.play(landing)?.cells.find(cell => cell.square === landing)?.icon).toBe('white/N');
  const wall = entries.find(e => e.id === 'card/IceWall')!;
  const shield = wall.demos[0].frames[0];
  expect(practiceOn(wall, shield)(shield.marker!.square).destinations).toEqual([]);
});

it('shows the correct reach on both the Guide diagram and its practice board', () => {
  const book = compileBook();
  const current = book.entries.find(e => e.id === 'power/DeathTouch')!;
  const [old, near] = book.otherTouch.deathTouchReach ? [book.otherTouch, current] : [current, book.otherTouch];
  expect(practiceOn(old, old.demos[0].frames[0])('d3').play('d5')?.lastAction.lan).toBe('Kd3*d5');
  const demo = near.demos[0].frames[0], blocked = near.demos[1].frames[0];
  expect(practiceOn(near, demo)('d3').play('d4')?.lastAction.lan).toBe('Kd3*d4');
  expect(practiceOn(near, blocked)('d3').play('d5')).toBeUndefined();
  expect(blocked.legalTargets.d3).not.toContain('d5');
  expect(near.facts.map(f => f.text).join(' ')).not.toMatch(/2 squares|two squares/i);
});
