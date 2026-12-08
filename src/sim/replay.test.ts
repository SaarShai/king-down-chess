/** Recorded LAN replays: a Templar move (`T…`) parses like any other piece move. */
import { expect, it } from 'vitest';
import { setRules } from '../rules/rules';
import { legalMoves } from '../rules/engine';
import { fromFen, toFen, toLan } from '../rules/setup';
import { parseLan, replayRecord } from './replay';

it('replays a plain Templar move from recorded LAN', () => {
  setRules({});
  const { end, plies } = replayRecord({ gameId: 0, startFen: '4k3/8/8/8/8/1T6/8/4K3 w - - 0 1', moves: [{ lan: 'Tb3-c3' }] });
  expect(plies).toBe(1);
  expect(toFen(end)).toBe('4k3/8/8/8/8/2T5/8/4K3 b - - 1 1');
});

it('parses every Templar move and capture back to the same LAN', () => {
  setRules({});
  const pos = fromFen('4k3/8/8/8/8/1T6/2p5/3TK3 w - - 0 1');
  const lans = legalMoves(pos).map(m => toLan(pos, m)).filter(l => l.startsWith('T'));
  expect(lans.some(l => l.includes('x'))).toBe(true);
  for (const lan of lans) expect([lan, toLan(pos, parseLan(pos.board, lan))]).toEqual([lan, lan]);
});
