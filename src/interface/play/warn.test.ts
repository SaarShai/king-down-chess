import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq as sq, sqName, type Color, type Rules } from '../../rules/engine';
import { DraftTurn } from './turn';
import { rulesOf } from './saved';
import { turnWarning, warnsHere } from './warn';

const plain = rulesOf('pieces', [null, null], [[], []]);
const draftOf = (fen: string, rules: Partial<Rules> = plain) => { const game = new Game(undefined, rules); game.load(game.context.fromFen(fen)); return new DraftTurn(game); };
const go = (draft: DraftTurn, from: string, to: string) => { draft.stage(draft.at(sq(from), sq(to))[0]); return draft; };
const said = (draft: DraftTurn, side: Color = 0) => { const w = turnWarning(draft.game.context, draft, side); return w && [sqName(w.at), sqName(w.from), w.line]; };
const after = (fen: string, from: string, to: string, rules?: Partial<Rules>) => said(go(draftOf(fen, rules), from, to));
const hand = ['Freeze', 'Flight', 'Firewall', 'Burn'] as const;
const withCards = rulesOf('cards', [null, null], [[...hand], [...hand]]);

it('names the piece that can capture yours, and marks both', () => {
  expect(after('4k2r/8/8/8/8/8/8/3QK3 w - - 0 1', 'd1', 'h5')).toEqual(['h5', 'h8', 'Their Rook can capture it here.']);
});
it('says on which square it stands when two of that kind could be meant', () => {
  expect(after('4k2r/r7/8/8/8/8/8/3QK3 w - - 0 1', 'd1', 'h5')).toEqual(['h5', 'h8', 'Their Rook on h8 can capture it here.']);
});
it('says nothing when nothing falls: no "safe", no mark', () => {
  expect(after('4k2r/8/8/8/8/8/8/R3K3 w - - 0 1', 'a1', 'a8')).toBeNull();
  // The Rook on e7 is pinned: it has no legal capture.
  expect(after('4k3/4r3/8/8/8/8/4R3/K2N4 w - - 0 1', 'd1', 'c3')).toBeNull();
});
it('is silent for an even trade, as on turn 2 of a match', () => {
  // Pawn captures Pawn, and a Rook captures back.
  expect(after('1r2k3/8/8/1p6/P7/8/8/4K3 w - - 0 1', 'a4', 'b5')).toBeNull();
  // Bishop captures Queen, and a Rook captures back.
  expect(after('qr2k3/8/8/8/8/8/6B1/4K3 w - - 0 1', 'g2', 'a8')).toBeNull();
  // Knight captures Bishop, and a pawn captures back.
  expect(after('4k3/8/3p4/4b3/8/5N2/8/4K3 w - - 0 1', 'f3', 'e5')).toBeNull();
});
it('counts the exchange to its end', () => {
  // A pawn covers the Knight on e5, so their Bishop would fall for it. Without the pawn the Knight is lost.
  expect(after('4k3/8/3b4/8/3P4/5N2/8/4K3 w - - 0 1', 'f3', 'e5')).toBeNull();
  expect(after('4k3/8/3b4/8/8/5N2/8/4K3 w - - 0 1', 'f3', 'e5')).toEqual(['e5', 'd6', 'Their Bishop can capture it here.']);
  // Covered or not, a Queen is dearer than a pawn.
  expect(after('4k3/8/3p4/8/3P4/8/4Q3/4K3 w - - 0 1', 'e2', 'e5')).toEqual(['e5', 'd6', 'Their Pawn can capture it here.']);
});
it('sees another piece that would fall, by its name and square', () => {
  expect(after('4k3/8/8/r6N/8/8/P7/4K3 w - - 0 1', 'a2', 'a3')).toEqual(['h5', 'a5', 'Their Rook can capture your Knight on h5.']);
});
it('an Archer that shoots stays where it is, and can be captured there', () => {
  expect(after('r3k3/8/8/2p5/8/A7/8/4K3 w - - 0 1', 'a3', 'c5')).toEqual(['a3', 'a8', 'Their Rook can capture it here.']);
});
it('a Beast is asked for at the end of its captures so far', () => {
  const draft = draftOf('4k1r1/8/8/8/8/8/6p1/K4S2 w - - 0 1');
  draft.bite(sq('f1'), sq('g2'));
  expect(said(draft)).toEqual(['g2', 'g8', 'Their Rook can capture it here.']);
});
it('a king power counts: Death Touch reaches the squares next to him, and two ahead in a match from before', () => {
  const rules = rulesOf('powers', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'DeathTouch' }], [[], []]);
  expect(after('4k3/8/8/8/8/8/8/K3R3 w - - 0 1', 'e1', 'e6', rules)).toBeNull();
  expect(after('4k3/8/8/8/8/8/8/K3R3 w - - 0 1', 'e1', 'e6', { ...rules, deathTouchReach: true })).toEqual(['e6', 'e8', 'Their King can capture it here.']);
  expect(after('4k3/8/8/8/8/8/8/K3R3 w - - 0 1', 'e1', 'e6')).toBeNull();
});
it('names the card when no plain move can capture', () => {
  expect(after('4k3/8/3n4/8/8/5N2/8/4K3 w - - 0 1', 'f3', 'e5', withCards)).toEqual(['e5', 'd6', 'Their Knight can capture it here with Burn.']);
});
it('says nothing after a mark alone: your move is still to come', () => {
  const draft = draftOf('4k3/8/3n4/8/8/6N1/8/4K3 w - - 0 1', withCards);
  draft.arm('freeze'); draft.stage(draft.armedMoves[0]);
  expect(said(draft)).toBeNull();
});
it('helps against the Bot only, never in a puzzle or a friend match, and Danger marks turns it off', () => {
  expect(warnsHere({ online: false, puzzle: false })).toBe(true);
  for (const where of [{ online: true, puzzle: false }, { online: false, puzzle: true }, { online: false, puzzle: false, marks: false }]) expect(warnsHere(where)).toBe(false);
});
it('main.ts asks only in such a match', () => {
  expect(readFileSync(new URL('./main.ts', import.meta.url), 'utf8')).toMatch(/!onlineActive && !gauntletActive && !trySpotlight|warnsHere\(\{ online: onlineActive/);
});
