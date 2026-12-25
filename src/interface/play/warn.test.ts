import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq as sq, sqName, type Color, type Rules } from '../../rules/engine';
import { DraftTurn } from './turn';
import { rulesOf } from './saved';
import { turnWarning, warnOn } from './warn';

const plain = rulesOf('pieces', [null, null], [[], []]);
const draftOf = (fen: string, rules: Partial<Rules> = plain) => { const game = new Game(undefined, rules); game.load(game.context.fromFen(fen)); return new DraftTurn(game); };
const go = (draft: DraftTurn, from: string, to: string) => { draft.stage(draft.at(sq(from), sq(to))[0]); return draft; };
const said = (draft: DraftTurn, side: Color = 0) => { const w = turnWarning(draft.game.context, draft, side); return w && [sqName(w.at), w.line, w.from.map(sqName).sort().join()]; };
const hand = ['Freeze', 'Flight', 'Firewall', 'Burn'] as const;
const withCards = rulesOf('cards', [null, null], [[...hand], [...hand]]);

it('is off without the option', () => { expect(warnOn).toBe(false); });
it('names the piece that can capture, or says that the square is safe', () => {
  expect(said(go(draftOf('4k2r/8/8/8/8/8/8/R3K3 w - - 0 1'), 'a1', 'a8'))).toEqual(['a8', 'Safe here.', '']);
  expect(said(go(draftOf('4k2r/8/8/8/8/8/8/3QK3 w - - 0 1'), 'd1', 'h5'))).toEqual(['h5', 'Rook can capture it.', 'h8']);
  expect(said(go(draftOf('r3k2r/8/8/8/8/8/8/3QK3 w - - 0 1'), 'd1', 'd8'))).toEqual(['d8', '2 pieces can capture it.', 'a8,e8']);
});
it('a pinned piece is no danger: the engine knows its legal moves', () => {
  expect(said(go(draftOf('4k3/4r3/8/8/8/8/4R3/K2N4 w - - 0 1'), 'd1', 'c3'))).toEqual(['c3', 'Safe here.', '']);
});
it('an Archer that shoots stays where it is, and can be captured there', () => {
  expect(said(go(draftOf('r3k3/8/8/2n5/8/A7/8/4K3 w - - 0 1'), 'a3', 'c5'))).toEqual(['a3', 'Rook can capture it.', 'a8']);
});
it('a Beast is asked for at the end of its captures so far', () => {
  const draft = draftOf('4k1r1/8/8/8/8/8/6p1/K4S2 w - - 0 1');
  draft.bite(sq('f1'), sq('g2'));
  expect(said(draft)).toEqual(['g2', 'Rook can capture it.', 'g8']);
});
it('a king power counts: Death Touch reaches two squares ahead', () => {
  const rules = rulesOf('powers', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'DeathTouch' }], [[], []]);
  const fen = '4k3/8/8/8/8/8/8/K3R3 w - - 0 1';
  expect(said(go(draftOf(fen, rules), 'e1', 'e6'))).toEqual(['e6', 'King can capture it.', 'e8']);
  expect(said(go(draftOf(fen), 'e1', 'e6'))).toEqual(['e6', 'Safe here.', '']);
});
it('a card that could capture is named when no plain move can', () => {
  expect(said(go(draftOf('4k3/8/3n4/8/8/5N2/8/4K3 w - - 0 1', withCards), 'f3', 'e5'))).toEqual(['e5', 'Burn can capture it.', 'd6']);
});
it('says nothing after a mark alone', () => {
  const draft = draftOf('4k3/8/3n4/8/8/6N1/8/4K3 w - - 0 1', withCards);
  draft.arm('freeze'); draft.stage(draft.armedMoves[0]);
  expect(said(draft)).toBeNull();
});
it('helps against the Bot only, never in a puzzle or a friend match', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main).toMatch(/if \(warnOn\) showWarning\([^;]*!onlineActive && !gauntletActive && !trySpotlight/);
});
