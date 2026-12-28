import { refusalReason } from './help/reasons';
import { checkLines, targetCue } from './texts';
import type { PowerName } from '../../rules/engine';

import { expect, it } from 'vitest';
import { Game } from '../../game';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { parseSq } from '../../rules/engine';
import { DraftTurn } from './turn';
import { refusalForTap } from './refusals';
import { powerRefusal } from './power-refusal';
const fixture = (fen: string) => { const game = new Game('RNBQKBNR', { kings: [null, null] }); game.load(game.context.fromFen(fen)); return new DraftTurn(game); };
it.each([
 ['7k/7p/8/8/8/8/8/KR6 w - - 0 1', null, 'c4', 'Choose one of your pieces first.'],
 ['7k/7p/8/8/8/8/1g6/KR6 w - - 0 1', 'b1', 'b2', 'Only a King can capture a Guard.'],
 ['7k/7p/8/8/8/8/1n6/KG6 w - - 0 1', 'b1', 'b2', 'The Guard never captures. Choose an empty square.'],
 ['7k/7p/8/8/8/8/1n6/KA6 w - - 0 1', 'b1', 'b2', 'The Archer captures only with a shot: 2 straight, 2 diagonally ahead.'],
 ['7k/7p/8/8/8/8/1O6/Kg6 w - - 0 1', 'b2', 'b1', 'The Ogre cannot push a piece off the board.'],
 ['7k/6O1/8/8/8/8/7P/K7 w - - 0 1', 'g7', 'h8', 'The Ogre cannot push a King.'],
 ['7k/7p/8/8/8/8/8/KL6 w - - 0 1', 'b1', 'h8', 'The Paladin never captures a King.'],
] as const)('copy-table refusals keep one true cause: %s %s %s', (fen, from, to, reason) => {
 const draft = fixture(fen); expect(refusalForTap(draft, from ? parseSq(from) : null, parseSq(to))).toBe(reason);
});
it('king safety appears only for an unsafe candidate', () => {
 const pinned = fixture('1r5k/7p/8/8/8/8/1R6/1K6 w - - 0 1');
 expect(refusalForTap(pinned, parseSq('b2'), parseSq('c2'))).toBe('That leaves your King in check. Choose another move.');
 for(let square=0;square<64;square++)expect(refusalForTap(pinned,null,square)).toBe('Choose one of your pieces first.');
 const blocked = fixture('7k/7p/8/8/8/8/1P6/KR6 w - - 0 1');
 expect(refusalForTap(blocked, parseSq('b1'), parseSq('b4'))).toBe('The Rook cannot move there: its row or column must be clear.');
 expect(refusalForTap(blocked, parseSq('b1'), parseSq('b4'))).not.toMatch(/king.*safe/);
});
it('armed and frozen refusals use the current action role', () => {
 const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] });
 const draft = new DraftTurn(game); draft.arm('freeze');
 expect(refusalForTap(draft, null, parseSq('e8'))).toContain('Freeze does not work on a King');
 expect(refusalForTap(draft, null, parseSq('a2'))).toContain('Tap an enemy piece to freeze.');
 const frozen = fixture('7k/7p/8/8/8/8/8/KN6 w - - 0 1');
 frozen.game.load({ ...frozen.now, marks: [undefined, { sq: parseSq('b1') }] });
 const marked = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }] }); marked.load(frozen.now);
 expect(refusalForTap(new DraftTurn(marked), parseSq('b1'), parseSq('c3'))).toBe('The Knight is frozen this turn.');
});
it('closed turns and quiet follow-ups give a safe next step', () => {
 const draft=fixture('7k/7p/8/8/8/8/P7/K7 w - - 0 1');draft.stage(draft.at(parseSq('a2'),parseSq('a3'))[0]);
 expect(refusalForTap(draft,parseSq('a2'),parseSq('a4'))).toBe('Your move is ready. Tap End turn, or Undo to change it.');
 const game=new Game('RNBQKBNR',{...POWERS_BALANCED,kings:[{king:'Flame',power:'Haste'},null]});game.load(game.context.fromFen('7k/7p/8/8/3p4/8/8/KN6 w - - 0 1'));
 const haste=new DraftTurn(game);haste.arm('haste');
 expect(refusalForTap(haste,parseSq('b1'),parseSq('d4'))).toBe('Haste cannot capture. Tap a marked square.');
 haste.stage(haste.at(parseSq('b1'),parseSq('c3'))[0]);
 expect(refusalForTap(haste,parseSq('c3'),parseSq('d4'))).toBe('This move cannot capture. Tap a marked square, or End turn.');
});
it('Burn and Mirror do not use an Archer shooting refusal', () => {
 const game=new Game('RNBQKBNR',{...POWERS_BALANCED,kings:[null,null],hands:[['Burn','MirrorB'],[]]});game.load(game.context.fromFen('7k/7p/8/8/3p4/8/1A6/K7 w - - 0 1'));
 const draft=new DraftTurn(game);draft.arm('burn');expect(refusalForTap(draft,parseSq('b2'),parseSq('c3'))).toBe('Burn cannot capture there. Tap a marked enemy.');
 draft.arm('mirrorb');expect(refusalForTap(draft,parseSq('b2'),parseSq('c3'))).toBe('Mirror cannot capture there. Tap a marked enemy.');
 expect(draft.armed).toBe('mirrorb');
 const ogre=new Game('RNBQKBNR',{...POWERS_BALANCED,kings:[null,null],hands:[['Burn'],[]]});ogre.load(ogre.context.fromFen('7k/6O1/8/4p3/8/8/5P2/K7 w - - 0 1'));const armed=new DraftTurn(ogre);armed.arm('burn');
 expect(refusalForTap(armed,parseSq('g7'),parseSq('h8'))).toBe('Burn cannot capture there. Tap a marked enemy.');
});
it('a wrong next bite keeps the chain and its legal continuation', () => {
 const draft=fixture('7k/7p/5p2/4p3/3S4/8/8/K7 w - - 0 1');draft.bite(parseSq('d4'),parseSq('e5'));
 const before=structuredClone(draft.position);expect(refusalForTap(draft,parseSq('d4'),parseSq('g5'))).toBe('Tap a marked enemy next to the Beast. Up to 3 captures per turn.');expect(draft.position).toEqual(before);expect(draft.targets(parseSq('d4'))).toContain(parseSq('f6'));
});

/** A match from before the first update: Death Touch reaches 2 squares. */
const before: Partial<Rules> = { deathTouchReach: true };
function powered(fen: string, white: PowerName, black: PowerName, rules: Partial<Rules> = {}) {
  const seat = (power: PowerName) => ({ king: power === 'Mercy' || power === 'HolyLight' ? 'Spirit' as const : 'Shadow' as const, power });
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, ...rules, kings: [seat(white), seat(black)] });
  game.load(game.context.fromFen(fen + ' w - - 0 1'));
  return new DraftTurn(game);
}

it.each([
  ['8/8/8/8/8/8/4k3/R3K3', 'Mercy', 'Darkness', 'e1', 'e2', 'With Mercy, your King captures only pawns and Guards.'],
  ['7k/8/8/8/8/8/4r3/R3K3', 'Mercy', 'Darkness', 'e1', 'e2', 'With Mercy, your King captures only pawns and Guards.'],
  ['4k3/4n3/8/8/8/8/8/K3R3', 'Darkness', 'HolyLight', 'e1', 'e7', 'Holy Light protects that piece from capture.'],
  ['8/8/8/8/8/4k3/3P4/K7', 'Mercy', 'HolyLight', 'd2', 'e3', 'Holy Light protects the enemy King from pawns.'],
  ['7k/8/8/8/8/4n3/3P4/K7', 'Darkness', 'Mercy', 'd2', 'e3', 'With Darkness, your pawns capture only straight ahead.'],
  ['7k/8/8/8/8/4n3/8/R3K3', 'Darkness', 'Mercy', 'e1', 'e3', 'To go 2 squares, your King needs both of them empty.'],
  ['7k/8/8/8/8/4n3/4P3/R3K3', 'DeathTouch', 'Mercy', 'e1', 'e3', 'Death Touch needs an empty square between your King and the piece.', before],
  ['7k/8/8/8/8/8/8/R3K1n1', 'DeathTouch', 'Mercy', 'e1', 'g1', 'Death Touch reaches 2 squares only straight ahead or back.', before],
  ['7k/8/8/8/8/4n3/8/R3K3', 'DeathTouch', 'Mercy', 'e1', 'e3', 'Death Touch reaches only the squares next to your King.'],
  ['7k/8/8/8/8/8/8/R3K1n1', 'DeathTouch', 'Mercy', 'e1', 'g1', 'Death Touch reaches only the squares next to your King.'],
] as const)('names the power on an illegal tap %s', (fen, white, black, from, to, line, rules: Partial<Rules> = {}) => {
  const draft = powered(fen, white, black, rules), source = parseSq(from), square = parseSq(to);
  expect(draft.at(source, square)).toEqual([]);
  expect(refusalForTap(draft, source, square)).toBe(line);
  expect(refusalReason({ draft, player: 0 }, { kind: 'board', source, square })).toEqual({ code: 'power', line });
});

it.each<[string, PowerName, string, string, string?]>([
  ['3qk3/8/8/8/8/8/P7/4K3', 'HolyLight', 'a2', 'd8'],
  ['3qk3/8/8/8/8/8/P7/4K3', 'Mercy', 'a2', 'd8'],
  ['3qk3/8/8/8/8/8/8/3RK3', 'HolyLight', 'd1', 'd8', 'Holy Light protects that piece from capture.'],
  ['3qk3/8/8/8/8/8/8/3RK3', 'Mercy', 'd1', 'd8', 'With Mercy, only a pawn can capture it.'],
  ['3qk3/8/8/8/3P4/8/8/3RK3', 'HolyLight', 'd1', 'd8'],
])('blames a shelter only when the piece could capture there without it: %s %s %s', (fen, shelter, from, to, line = '') => {
  const draft = powered(fen, 'DeathTouch', shelter);
  expect(powerRefusal(draft, parseSq(from), parseSq(to))).toBe(line);
  // With a source selected, a blocked path explains the refusal. An enemy piece alone is not selectable.
  expect(refusalReason({ draft, player: 0 }, { kind: 'board', source: parseSq(from), square: parseSq(to) })?.code).toBe(line ? 'power' : 'path');
  expect(refusalReason({ draft, player: 0 }, { kind: 'board', source: null, square: parseSq(to) })?.code).toBe('not-yours');
});

it('explains adjacent Mercy checks and two-square Death Touch, and leaves pawn captures legal', () => {
  const lines = (d: DraftTurn) => checkLines(d.game.context, d.position).lines.join(' ');
  expect(lines(powered('8/8/8/8/8/8/4k3/R3K3', 'Mercy', 'Darkness'))).toBe('Check from the King on e2. With Mercy, your King cannot capture it.');
  expect(lines(powered('8/8/8/8/8/4k3/8/R3K3', 'Mercy', 'DeathTouch', before))).toContain('Death Touch');
  expect(lines(powered('8/8/8/8/8/4k3/8/R3K3', 'Mercy', 'DeathTouch'))).toBe('');
  const pawn = powered('7k/8/8/8/8/8/4p3/R3K3', 'Mercy', 'Darkness');
  expect(lines(pawn)).toContain('Darkness');
  expect(lines(pawn)).not.toContain('Mercy');
  expect(pawn.at(parseSq('e1'), parseSq('e2'))).toHaveLength(1);
});

it.each(['Mercy', 'HolyLight'] as const)('a pinned Ogre cannot push a Knight next to a %s King', power => {
  const draft = powered('4r3/8/3k4/3n4/4O3/8/8/4K3', 'Darkness', power);
  const source = parseSq('e4'), square = parseSq('d5');
  expect(draft.at(source, square)).toHaveLength(0);
  expect(refusalReason({ draft, player: 0 }, { kind: 'board', source, square })).toEqual({
    code: 'in-check', line: 'Choose a move that keeps your King safe.',
  });
  expect(refusalForTap(draft, source, square)).toContain('That leaves your King in check');
});

it.each(['card', 'power'])('Flight as a %s explains a bad landing and keeps legal destinations', kind => {
  const game = new Game('QRNAKBBS', { ...POWERS_BALANCED, kings: [kind === 'power' ? { king: 'Stratus', power: 'Flight' } : null, null], hands: [kind === 'card' ? ['Flight'] : [], []] });
  const draft = new DraftTurn(game), source = parseSq('h1');
  draft.arm('flight');
  const tap = (square: string) => refusalReason({ draft, player: 0 }, { kind: 'board', source, square: parseSq(square) });
  expect(tap('e5')?.line).toBe('Choose an empty square in your half.');
  expect(tap('e4')).toBeNull();
});

it.each(['card', 'power'])('keeps a pawn in Flight after a bad first-row landing with a %s', kind => {
  for (const player of [0, 1] as const) {
    const king = kind === 'power' ? { king: 'Stratus', power: 'Flight' } as const : null;
    const game = new Game('QRNAKBBS', {
      ...POWERS_BALANCED, kings: [king, king], hands: kind === 'card' ? [['Flight'], ['Flight']] : [[], []],
    });
    game.load(game.context.fromFen(`4k3/1p6/8/8/8/8/1P6/4K3 ${player ? 'b' : 'w'} - - 0 1`));
    const draft = new DraftTurn(game), source = parseSq(player ? 'b7' : 'b2');
    draft.arm('flight');
    const tap = (square: string) => refusalReason({ draft, player }, { kind: 'board', source, square: parseSq(square) });
    expect(targetCue('Flight', draft.armedMoves, draft.now, source, player)).toContain('past your first row');
    expect(tap(player ? 'c8' : 'c1')?.line).toBe('A pawn cannot land on your first row.');
    expect(tap(player ? 'c6' : 'c3')).toBeNull();
    expect(draft.at(source, parseSq(player ? 'c6' : 'c3'))).not.toHaveLength(0);
  }
});
