import { afterEach, describe, expect, it, vi } from 'vitest';
import { RELEASED_CARDS } from '../../../content/cards';
import { Game } from '../../../game';
import { GameRules } from '../../../game-rules';
import { ALWAYS_ON } from '../../../match/setup';
import { B, BUILT, N, POWERS_BALANCED, Q, R, S, parseSq, type PieceType, type Rules } from '../../../rules/engine';
import { diagramFor } from '../learning-diagrams';
import { learningEntry, type LearnSubject } from '../learning';
import { cardLine, pieces, powerLines, text } from '../texts';
import { DraftTurn } from '../turn';
import { alwaysOnLabel, helpTopic } from './content';
import { hintLines, resetHints, startHints, type Hint } from './hints';
import { promotionChoices } from './promotion';
import { refusalReason } from './reasons';

const subjects: LearnSubject[] = [
  ...Object.keys(pieces).map(type => ({ kind: 'piece' as const, type: Number(type) as PieceType })),
  ...RELEASED_CARDS.map(card => ({ kind: 'card' as const, id: card.id })),
  ...BUILT.map(id => ({ kind: 'power' as const, id })),
];
describe('Daylight topics', () => {
  const rules = new GameRules();
  it.each(subjects)('uses the game line and has a legal example for %j', subject => {
    const entry = learningEntry(subject, rules);
    const expected = subject.kind === 'piece' ? pieces[subject.type].short : subject.kind === 'card' ? cardLine(subject.id) : powerLines[subject.id];
    expect(expected).toBeTruthy();
    expect(helpTopic(subject, rules)).toMatchObject({ name: entry.name, line: expected, detail: subject.kind === 'piece' ? entry.full : `${entry.full} ${entry.limits}` });
    for (const side of [0, 1] as const) expect(diagramFor(subject, side).frames.length).toBeGreaterThan(0);
  });

  it('names the finish control of the game in the Beast chain rule', () => {
    const beast = { kind: 'piece' as const, type: S as PieceType };
    expect(pieces[S].name).toBe('Beast');
    expect(helpTopic(beast, rules).detail).toContain(`If your king is safe, tap ${text.finish} to stop.`);
    const online = helpTopic(beast, rules, 0, text.send).detail;
    expect(online).toContain(`If your king is safe, tap ${text.send} to stop.`);
    expect(online.replace(`If your king is safe, tap ${text.send} to stop.`, `If your king is safe, tap ${text.finish} to stop.`)).toBe(helpTopic(beast, rules).detail);
  });

  it('reads the live game text when a power changes a piece', () => {
    const rules = new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Shadow', power: 'Darkness' }, null] });
    const subject: LearnSubject = { kind: 'piece', type: 1 };
    expect(helpTopic(subject, rules).line).toBe(learningEntry(subject, rules).short);
    expect(helpTopic(subject, rules).line).not.toBe(pieces[1].short);
  });

  it('uses the setup list for the always-on badge', () => {
    for (const id of BUILT) {
      const label = ALWAYS_ON.includes(id) ? text.alwaysOnShort : '';
      expect(alwaysOnLabel(id)).toBe(label);
      expect(helpTopic({ kind: 'power', id }).badge).toBe(label);
    }
    expect(helpTopic({ kind: 'card', id: 'March' }).badge).toBe('');
  });
});

const sq = parseSq;
function draftAt(fen: string, rules?: Partial<Rules>) {
  const game = new Game('RNBQKBNR', rules);
  game.load(game.context.fromFen(fen));
  return new DraftTurn(game);
}

describe('Refused taps', () => {
  const board = (draft: DraftTurn, target: string, source?: string) => refusalReason({ draft, player: 0 }, {
    kind: 'board', square: sq(target), source: source ? sq(source) : null,
  });
  const card = (draft: DraftTurn, index = 0, key = 'freeze') => refusalReason({ draft, player: 0 }, { kind: 'card', index, key });

  it('explains why March is unavailable with a pawn on its start rank', () => {
    const rules: Partial<Rules> = { ...POWERS_BALANCED, hands: [['March'], ['March']] };
    expect(card(draftAt('4k3/8/8/8/8/8/P7/4K3 w - - 0 5', rules), 0, 'march')?.line).toBe('March is for a pawn that left its start row.');
    expect(card(draftAt('4k3/8/8/8/8/P7/8/4K3 w - - 0 5', rules), 0, 'march')).toBeNull();
  });

  it('names the always-on March king when the March card has no move of its own', () => {
    const rules: Partial<Rules> = { ...POWERS_BALANCED, kings: [{ king: 'Mud', power: 'March' }, null], hands: [['March'], ['March']] };
    for (const fen of ['4k3/8/8/8/8/P7/8/4K3 w - - 0 5', '4k3/8/8/8/8/8/P7/4K3 w - - 0 5']) {
      expect(card(draftAt(fen, rules), 0, 'march')?.line, fen).toBe('Your King’s March already makes this move.');
    }
  });

  it('checks the turn and the preview before a move', () => {
    const draft = draftAt('4k3/8/8/8/8/8/P7/4K3 w - - 0 5');
    const tap = { kind: 'board', square: sq('a2'), source: null } as const;
    expect(refusalReason({ draft, player: 1 }, tap)?.code).toBe('not-your-turn');
    expect(refusalReason({ draft, player: 0, inputLocked: true }, tap)?.code).toBe('not-your-turn');
    // Ticket 16, point 4: after the own move time ran out, a tap gives the turn line, not "Wait for your turn.".
    expect(refusalReason({ draft, player: 0, inputLocked: true, lockedLine: 'Your time is up.' }, tap)).toEqual({ code: 'not-your-turn', line: 'Your time is up.' });
    expect(refusalReason({ draft, player: 0, inputLocked: true, lockedLine: undefined }, tap)?.line).toBe('Wait for your turn.');
    expect(refusalReason({ draft, player: 0, previewBlocked: true }, tap)?.code).toBe('not-in-preview');
    expect(refusalReason({ draft, player: 0 }, tap)).toBeNull();
  });

  it('recognizes a frozen piece and follows the legal Freeze targets', () => {
    const draft = draftAt('4k3/7r/8/8/8/8/R7/4K3 b - - 0 5', { ...POWERS_BALANCED, hands: [['Freeze'], ['Freeze']] });
    draft.stage(draft.legal.find(m => m.power === 'freeze' && m.from === sq('a2'))!);
    draft.commit();
    expect(draft.options(sq('a2'))).toHaveLength(0);
    expect(board(draft, 'a2')?.code).toBe('frozen');
    draft.arm('freeze');
    expect(board(draft, 'e8')?.line).toBe('Not the King.');
    expect(board(draft, 'e1')?.line).toBe('Choose an enemy piece.');
    expect(board(draft, 'h7')).toBeNull();
    const mark = draft.game.context.makeMove(draft.now, draft.armedMoves.find(m => m.from === sq('h7'))!);
    draft.game.load({ ...draft.now, marks: mark.marks });
    expect(draft.armedMoves.some(move => move.from === sq('h7'))).toBe(true);
    expect(board(draft, 'h7')).toBeNull();
  });

  it('tells a blocked piece from a legal move or an enemy selection', () => {
    const draft = draftAt('4k3/8/p7/P7/8/8/8/4K3 w - - 0 5');
    expect(board(draft, 'a5')?.code).toBe('no-moves');
    expect(board(draft, 'a6')?.code).toBe('not-yours');
    expect(board(draft, 'e2', 'e1')).toBeNull();
    expect(refusalReason({ draft, player: 0 }, { kind: 'end' })).toEqual({ code: 'no-moves', line: 'Move first.' });
    draft.stage(draft.at(sq('e1'), sq('e2'))[0]);
    expect(refusalReason({ draft, player: 0 }, { kind: 'end' })).toBeNull();
    // A move waits on the board: that is why another piece or square does nothing.
    for (const square of ['a5', 'c4']) expect(board(draft, square)?.line).toBe('Your move is ready. Tap End turn, or Undo to change it.');
  });

  it('names the first blocker on a refused line and keeps the other moves available', () => {
    const game = draftAt('2n1k1bs/p2pap1p/8/4p1P1/8/3PPK2/2r3SP/5B2 w - - 1 21');
    expect(board(game, 'h3', 'f1')).toEqual({ code: 'path', line: 'Your Beast on g2 blocks the path.' });
    expect(board(game, 'e2', 'f1')).toBeNull();
    expect(board(game, 'f2', 'f1')?.line).toBe('The Bishop moves diagonally.');
    const file = draftAt('4k3/8/8/8/n7/P7/8/R3K3 w - - 0 1', {
      ...POWERS_BALANCED, kings: [{ king: 'Mud', power: 'Leap' }, null], leapUses: 0,
    });
    expect(board(file, 'a4', 'a1')).toBeNull();
    expect(board(file, 'a5', 'a1')?.line).toBe('Their Knight on a4 blocks the path.');
    const rank = draftAt('3k4/8/8/8/8/8/2p1Q3/7K w - - 0 1');
    expect(board(rank, 'a2', 'e2')?.line).toBe('Their Pawn on c2 blocks the path.');
  });

  it('names an enemy that blocks a Paladin or a two-step Mercy King', () => {
    const paladin = draftAt('7k/8/8/8/3n4/8/1P6/L5K1 w - - 0 5');
    expect(board(paladin, 'e5', 'a1')).toEqual({ code: 'path', line: 'Their Knight on d4 blocks the path.' });
    expect(board(paladin, 'c3', 'a1')).toBeNull();
    const mercy: Partial<Rules> = { ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'Mercy' }, null] };
    expect(board(draftAt('7k/8/8/8/4K3/4p3/8/8 w - - 0 5', mercy), 'e2', 'e4')?.line).toBe('Their Pawn on e3 blocks the path.');
    expect(board(draftAt('7k/8/8/8/4K3/4P3/8/8 w - - 0 5', mercy), 'e2', 'e4')).toBeNull();
  });

  it('names the Leap or the Hop that passes the blocker, only while it is legal', () => {
    const fen = '7k/7p/8/8/8/8/P7/R6K w - - 0 5', leap: Partial<Rules> = { ...POWERS_BALANCED, kings: [{ king: 'Mud', power: 'Leap' }, null] };
    expect(board(draftAt(fen, leap), 'a4', 'a1')?.line).toBe('Use Leap to jump over your Pawn on a2.');
    expect(board(draftAt(fen, { ...POWERS_BALANCED, hands: [['Vault'], []] }), 'a4', 'a1')?.line).toBe('Use Hop to jump over your Pawn on a2.');
    expect(board(draftAt(fen), 'a4', 'a1')?.line).toBe('Your Pawn on a2 blocks the path.');
  });

  it('tells a chess player that King Down has no castling and no en passant', () => {
    const castle = draftAt('7k/7p/8/8/8/8/8/R3K2R w - - 0 5');
    for (const to of ['g1', 'c1']) expect(board(castle, to, 'e1')).toEqual({ code: 'path', line: 'No castling in King Down.' });
    expect(board(castle, 'e3', 'e1')?.line).toBe('Not there. Tap a marked square.');
    expect(board(draftAt('7k/7p/8/8/8/8/8/R3K3 w - - 0 5'), 'g1', 'e1')?.line).toBe('Not there. Tap a marked square.');
    const game = new Game('RNBQKBNR');
    game.load(game.context.fromFen('7k/3p4/8/4P3/8/8/8/K7 b - - 0 5'));
    game.playLan(['d7-d5']);
    expect(board(new DraftTurn(game), 'd6', 'e5')).toEqual({ code: 'path', line: 'No en passant in King Down.' });
    expect(board(new DraftTurn(game), 'f6', 'e5')?.line).toBe('Not there. Tap a marked square.');
  });

  it('points to the marked squares when the second Haste move cannot reach a square', () => {
    const draft = draftAt('7k/7p/8/8/8/8/8/KN6 w - - 0 5', { ...POWERS_BALANCED, kings: [{ king: 'Flame', power: 'Haste' }, null] });
    draft.arm('haste'); draft.stage(draft.at(sq('b1'), sq('c3'))[0]);
    expect(board(draft, 'c4', 'c3')).toEqual({ code: 'no-moves', line: 'Tap a marked square.' });
    expect(board(draft, 'd5', 'c3')).toBeNull();
    const chain = draftAt('7k/7p/5p2/4p3/3S4/8/8/K7 w - - 0 5');
    chain.bite(sq('d4'), sq('e5'));
    for (const at of ['g5', 'a1']) expect(board(chain, at, 'd4'), at).toEqual({ code: 'no-moves', line: 'Tap a marked square.' });
    expect(board(chain, 'f6', 'd4')).toBeNull();
    // The Beast has captured the piece that gave check: the chain may end, so the king is no longer the cause.
    const saved = draftAt('7k/8/8/8/8/5n2/6S1/R3K3 w - - 0 5');
    saved.bite(sq('g2'), sq('f3'));
    for (const at of ['a1', 'a5']) expect(board(saved, at, 'g2')?.line, at).toBe('Your move is ready. Tap End turn, or Undo to change it.');
    const full = draftAt('7k/8/8/4p3/4p3/4p3/4p3/3S3K w - - 0 5');
    for (const bite of ['e2', 'e3', 'e4']) full.bite(sq('d1'), sq(bite));
    for (const at of ['a5', 'e5']) expect(board(full, at, 'd1')?.line, at).toBe('Your move is ready. Tap End turn, or Undo to change it.');
  });

  it('leaves a legal check reply alone and refuses Freeze and unsafe moves', () => {
    const draft = draftAt('k3r3/8/8/8/8/8/P7/4K3 w - - 0 5', { ...POWERS_BALANCED, hands: [['Freeze'], []] });
    expect(draft.game.inCheck).toBe(true);
    expect(board(draft, 'a2')).toMatchObject({ code: 'in-check', line: 'Your King is in check. This piece cannot stop the check.' });
    expect(board(draft, 'd1', 'e1')).toBeNull();
    expect(card(draft)).toMatchObject({ code: 'in-check', line: 'Freeze cannot stop a check.' });
    const wall = draftAt('k3r3/8/8/8/8/8/P7/4K3 w - - 0 5', { ...POWERS_BALANCED, hands: [['Firewall', 'Mimic'], []] });
    expect(card(wall, 0, 'firewall')).toEqual({ code: 'in-check', line: 'Not while you are in check.' });
    expect(card(wall, 1, 'mimic')).toEqual({ code: 'in-check', line: 'This card cannot stop the check.' });
    const boxedKing = draftAt('k3r3/3r1r2/8/8/8/8/1R6/4K3 w - - 0 5');
    expect(board(boxedKing, 'e1')).toMatchObject({ code: 'in-check', line: 'Your King has no safe square. Another piece must stop the check.' });
    const pinned = draftAt('k3r3/8/8/8/8/8/4R3/4K3 w - - 0 5');
    expect(pinned.game.inCheck).toBe(false);
    expect(board(pinned, 'd2', 'e2')).toMatchObject({ code: 'in-check', line: 'Choose a move that keeps your King safe.' });
  });

  it('an armed card says who can use it, how to make the ordinary move, or its first step again', () => {
    const armed = (key: string, fen: string, id: string) => {
      const draft = draftAt(fen, { ...POWERS_BALANCED, hands: [[id], [id]] as never });
      draft.arm(key as never); expect(draft.armed, key).toBe(key);
      return draft;
    };
    const wall = armed('firewall', '4k3/8/8/8/8/8/P7/R3K3 w - - 0 5', 'Firewall');
    for (const square of ['a1', 'a2', 'e8', 'd4']) expect(board(wall, square)).toEqual({ code: 'armed', line: 'Tap your King to use Firewall.' });
    expect(board(wall, 'e1')).toBeNull();
    // Burn: the enemy that the player wants to capture asks for the piece that captures.
    const burn = armed('burn', '4k3/8/8/3q4/8/8/PG6/3NK3 w - - 0 5', 'Burn');
    expect(board(burn, 'd5')?.line).toBe('Choose the piece that captures.');
    expect(board(burn, 'e8')?.line).toBe('Choose the piece that captures.');
    expect(board(burn, 'a2')?.line).toBe('This piece cannot use Burn.');
    expect(board(burn, 'b2')?.line).toBe('This piece cannot use Burn.');
    expect(board(burn, 'b2', 'd1')?.line).toBe('This piece cannot use Burn.');
    expect(board(burn, 'c3', 'd1')?.line).toBe('Cancel the card to move here.');
    expect(board(burn, 'h8', 'd1')?.line).toBe('Tap an enemy on a centre square.');
    expect(board(burn, 'd5', 'd1')).toBeNull();
    const mimic = armed('mimic', '4k3/8/8/8/8/8/P7/R1N1K3 w - - 0 5', 'Mimic');
    expect(board(mimic, 'a2')?.line).toBe('This piece cannot use Mimic.');
    expect(board(mimic, 'h8')?.line).toBe('Move a piece like another of yours. No capture.');
    // A shut piece can use the card on a later turn, so its line says "now".
    const rally = armed('rally', 'qabnrbka/pppppppp/8/8/8/8/PPPPPPPP/QABNRBKA w - - 0 5', 'Rally');
    expect(board(rally, 'c1')?.line).toBe('It cannot use Rally now.');
    // A chosen piece that the card cannot move is no first step.
    expect(board(mimic, 'h8', 'a2')?.line).toBe('Move a piece like another of yours. No capture.');
  });

  it('refuses a Guard capture by a Rook and allows a King capture', () => {
    const draft = draftAt('4k3/8/8/8/g7/8/R7/1K6 w - - 0 5');
    expect(draft.at(sq('a2'), sq('a4'))).toHaveLength(0);
    expect(board(draft, 'a4', 'a2')?.code).toBe('guard');
    const king = draftAt('4k3/8/8/8/g7/1K6/R7/8 w - - 0 5');
    expect(board(king, 'a4', 'b3')).toBeNull();
  });

  it('reads a spent card and the staged card slot, and recovers on Undo', () => {
    const draft = draftAt('4k3/7r/8/8/8/8/R7/4K3 w - - 0 5', { ...POWERS_BALANCED, hands: [['Freeze', 'IceWall'], []] });
    expect(card(draft)).toBeNull();
    draft.stage(draft.legal.find(m => m.power === 'freeze')!);
    expect(card(draft, 1, 'ward')).toMatchObject({ code: 'card-used', line: 'You played Freeze. Undo to play a card.' });
    draft.undo();
    expect(card(draft, 1, 'ward')).toBeNull();
    draft.stage(draft.at(sq('a2'), sq('a3'))[0]);
    expect(card(draft)).toMatchObject({ code: 'card-used', line: 'You moved. Undo to play a card.' });
    draft.undo();
    const spent = draft.game.context.makeMove(draft.now, draft.legal.find(m => m.power === 'freeze')!);
    draft.game.load({ ...draft.now, used: spent.used });
    expect(card(draft)).toMatchObject({ code: 'card-used', line: 'You used this card.' });
  });
});

describe('First-game hints', () => {
  afterEach(() => { resetHints(); vi.unstubAllGlobals(); });
  it('shows each hint once, saves the flag, and allows a reset', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
    expect(startHints(false).take('piece')).toBeNull();
    const hints = startHints(true);
    expect(data.get('daylight.hints')).toBe('1');
    expect(startHints(true).take('piece')).toBeNull();
    for (const hint of Object.keys(hintLines) as Hint[]) {
      expect(hints.take(hint)).toBe(hintLines[hint]);
      expect(hints.take(hint)).toBeNull();
    }
    expect(resetHints()).toBe(true);
    expect(startHints(true).take('piece')).toBe(hintLines.piece);
  });

  it('honors an existing flag and works for the visit when storage fails', () => {
    vi.stubGlobal('localStorage', { getItem: () => '1' });
    expect(startHints(true).take('piece')).toBeNull();
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('Blocked'); } });
    expect(startHints(true).take('piece')).toBe(hintLines.piece);
    expect(startHints(true).take('ring')).toBeNull();
    expect(resetHints()).toBe(false);
    expect(startHints(true).take('ring')).toBe(hintLines.ring);
  });
});

it('passes the four legal promotion moves through in engine order', () => {
  const draft = draftAt('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 5');
  for (const target of ['a8', 'b8']) {
    const moves = draft.at(sq('a7'), sq(target));
    const choices = promotionChoices(moves);
    expect(choices.map(choice => choice.type)).toEqual([Q, R, B, N]);
    expect(choices.map(choice => choice.name)).toEqual(['Queen', 'Rook', 'Bishop', 'Knight']);
    choices.forEach((choice, index) => expect(choice.move).toBe(moves[index]));
  }
  expect(promotionChoices(draft.at(sq('e1'), sq('e2')))).toEqual([]);
});

it('keeps all seven named promotion controls in lineup order', () => {
  const draft = draftAt('7k/P7/8/8/8/8/8/K7 w - - 0 1', { promotionSet: 'lineup:MKGOLQAS:MKGOLQAS' });
  const choices = promotionChoices(draft.at(sq('a7'), sq('a8')));
  expect(choices.map(c => c.name)).toEqual(['Maester', 'Guard', 'Ogre', 'Paladin', 'Queen', 'Archer', 'Beast']);
});
