import { expect, it } from 'vitest';
import { Game } from '../../game';
import { K, parseSq, sqName } from '../../rules/engine';
import { POWER_READINGS } from '../../rules/readings';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { deathTouchClip } from '../clips/powers';
import { compile } from '../clips/script';
import { diagramFor, learningEntry } from './learning';
import { powerRefusal } from './power-refusal';
import { powerLine } from './texts';
import { DraftTurn } from './turn';

const kings: Rules['kings'] = [{ king: 'Shadow', power: 'DeathTouch' }, null];
const power = { kind: 'power', id: 'DeathTouch' } as const;

it('gives a new match the shorter reach, and keeps the longer one for the matches of before', () => {
  expect(POWERS_BALANCED.deathTouchReach).toBe(false);
  expect(POWER_READINGS.near.deathTouchReach).toBe(false);
  for (const name of ['wall', 'october'] as const) expect(POWER_READINGS[name].deathTouchReach).toBe(true);
});

it.each([true, false])('matches the board, check and refusal to the reach (%s)', reach => {
  const game = new Game(undefined, { ...POWERS_BALANCED, deathTouchReach: reach, kings });
  game.load(game.context.fromFen('7k/8/4r3/8/4K3/8/8/8 w - - 0 1'));
  const draft = new DraftTurn(game), king = parseSq('e4'), rook = parseSq('e6');
  expect(draft.at(king, rook)).toHaveLength(reach ? 1 : 0);
  if (!reach) expect(powerRefusal(draft, king, rook)).toContain('next to');
  expect(game.playLan(['Ke4*e6'])).toBe(reach ? 1 : 0);
  game.load(game.context.fromFen('7k/8/8/4r3/4K3/8/8/8 w - - 0 1'));
  expect(game.playLan(['Ke4*e5'])).toBe(1);
  expect(game.pos.board[king]).toBeTruthy();
  expect(game.pos.board[parseSq('e5')]).toBe(0);
  expect(game.context.inCheck(game.context.fromFen('8/8/4k3/8/4K3/8/8/R7 b - - 0 1'))).toBe(reach);
});

it.each([true, false])('explains the reach (%s) for each player and draws a legal example for either colour', reach => {
  const { context } = new Game(undefined, { ...POWERS_BALANCED, deathTouchReach: reach, kings });
  const entry = learningEntry(power, context);
  for (const words of [entry.short, entry.full, entry.limits, entry.against, learningEntry({ kind: 'piece', type: K }, context).short,
    powerLine('DeathTouch', context.rules, true)]) expect(/2 squares|two.square|2 ahead/i.test(words), words).toBe(reach);
  for (const side of [0, 1] as const) {
    const diagram = diagramFor(power, side, context), { move } = diagram.frames[0];
    expect(move!.to).toBe(move!.from);
    expect(move!.captures.map(sqName)).toEqual([side ? reach ? 'c5' : 'c6' : reach ? 'c4' : 'c3']);
    expect(diagram.marks).toEqual([move!.from, ...move!.captures]);
  }
  const clip = compile(deathTouchClip(reach));
  expect(clip.rules.rules.deathTouchReach).toBe(reach);
  expect(clip.plays.filter(p => p.mine).map(p => p.move.captures.map(sqName))).toEqual([[reach ? 'd5' : 'c4'], ['c2']]);
  if (!reach) expect(clip.taps.some(t => t.spot === 'd5' && t.no !== undefined)).toBe(true);
});
