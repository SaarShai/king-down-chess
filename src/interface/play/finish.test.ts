import { afterEach, expect, it, vi } from 'vitest';
import { GameRules } from '../../game-rules';
import { A, B, G, K, KINGS, L, M, N, O, P, Q, R, S, type PieceType } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { RELEASED_CARDS } from '../../content/cards';
import { diagramFor, learningEntry, type LearnSubject } from './learning';
import { effectEndLines, opponentLines, pieces, resultSheet, resultText } from './texts';
import { Game } from '../../game';
import { DraftTurn } from './turn';
import { refusalForTap } from './refusals';
import { parseSq } from '../../rules/engine';
import { markHintSeen, readHints, resetHints } from './hints';

const context = new GameRules(POWERS_BALANCED);
const pieceLimit: Record<number, RegExp> = {
  [P]: /last rank/, [N]: /jump over pieces/, [B]: /block the path/, [R]: /block the path/, [Q]: /block it/,
  [K]: /safe.*Only a king.*Guard/, [A]: /Step one square.*stay and shoot over pieces.*2 straight.*2 diagonally ahead/,
  [S]: /capture next to it up to 3 times/, [G]: /never capture.*Only a king/, [M]: /Step, capture or swap one square/,
  [O]: /push a neighbour \(not a king\) one square into empty space/, [L]: /even over allies.*Never checks.*Leaves after a non-pawn capture/,
};
const resourceLimit: Record<string, RegExp> = {
  Freeze: /\(not the king\) for one turn\. It still checks/, IceWall: /not the king.*push still works/,
  Strike: /but a pawn or king like a queen.*no capture/, Haste: /neither move captures/, Flight: /but the king to an empty square in (your|its) half/,
  Sacrifice: /pawns into a piece (you|it) lost \(not a Guard\)/, March: /2 squares from any rank.*both must be empty/, Leap: /[Jj]ump a Rook, Bishop or Queen over (your|its) own pawns/,
  HolyLight: /No pawn checks (your|Bot’s) king\..*on its 4 sides cannot be captured/, Mercy: /Only pawns can capture your pieces beside your King|Beside Bot’s King, only pawns can capture its pieces/,
  DeathTouch: /captures without moving.*2 ahead or back if clear/, Darkness: /[Kk]ing moves 1–2\..*also step diagonally; capture only straight/,
  Salvation: /lost piece \(not a pawn or Guard\).*first row/, MirrorB: /that card stays/,
  Firewall: /No enemy capture next turn.*pushes and checkmate still work/, EarthQuake: /Kings and pieces with no room stay/,
  Burn: /like a queen on d4, e4, d5, e5.*no pawn, Guard or king/, FireStarter: /enemy’s first row.*no pawn, Guard or king/,
  Control: /capture like your piece beside it.*no pawn or king/, Rally: /different pieces.*neither move captures/,
  MorphP: /Knight or Bishop.*stays/, Mimic: /like another type.*no capture.*no pawn or king/, Vault: /Rook, Bishop or Queen over exactly one piece/,
  Curse: /one square.*no king, no pawn onto rank 1 or 8/, SkyLift: /two of (your|its) pieces of different types.*no pawn or king/,
};
const subjects: LearnSubject[] = [
  ...Object.keys(pieces).map(type => ({ kind: 'piece' as const, type: +type as PieceType })),
  ...Object.values(KINGS).flat().map(id => ({ kind: 'power' as const, id })),
  ...RELEASED_CARDS.map(card => ({ kind: 'card' as const, id: card.id })),
];
it.each(subjects)('V1: the short rule states the main exception: $kind $id $type', subject => {
  const entry = learningEntry(subject, context);
  const limit = subject.kind === 'card' && subject.id === 'March' ? /off its start rank.*two empty squares/ : subject.kind === 'piece' ? pieceLimit[subject.type] : resourceLimit[subject.id];
  expect(entry.short).toMatch(limit);
  expect(entry.full.length).toBeGreaterThan(20);
});
it.each([0, 1] as const)('V5: the Pawn words and legal example follow Darkness on side %s', side => {
  const kings = [...context.rules.kings] as [typeof context.rules.kings[0], typeof context.rules.kings[1]];
  kings[side] = { king: 'Shadow', power: 'Darkness' };
  const rules = new GameRules({ ...POWERS_BALANCED, kings });
  const subject: LearnSubject = { kind: 'piece', type: P };
  const entry = learningEntry(subject, rules, undefined, side);
  expect(entry.short).toContain('capture only straight ahead');
  expect(entry.full).toContain('Capture only straight ahead.');
  expect(entry.full).not.toMatch(/Capture[s]? .*diagonal/i);
  const demo = diagramFor(subject, side, rules), frame = demo.frames[0];
  expect(demo.text).toContain('captures straight forward');
  expect(frame.move!.captures).toEqual([frame.move!.to]);
  expect(frame.move!.from % 8).toBe(frame.move!.to % 8);
  expect(demo.rules.legalMoves(frame.before)).toContainEqual(frame.move);
});
it('V3: an expired Firewall gives one count for each source', () => {
  const demo = diagramFor({ kind: 'card', id: 'Firewall' }), before = demo.frames[0].after;
  const after = { ...before, marks: undefined }, move = { from: 0, to: 0, captures: [], pass: true as const };
  expect(effectEndLines(demo.rules, before, move, after)).toEqual(['Firewall ends for 3 of your pieces.']);
  expect(effectEndLines(demo.rules, before, move, after, 1)).toEqual(["Firewall ends for 3 of the rival's pieces."]);
});
afterEach(() => vi.unstubAllGlobals());
it('T3: the Symbols hint uses the existing once-only store and Reset hints', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  resetHints(); markHintSeen('view:symbols');
  expect(readHints().has('view:symbols')).toBe(true);
  resetHints(); expect(readHints().has('view:symbols')).toBe(false);
});

it('V5: a refused Pawn tap also uses the active Darkness capture rule', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Shadow', power: 'Darkness' }, null] });
  game.load(game.context.fromFen('7k/7p/8/8/8/8/P7/7K w - - 0 1'));
  expect(refusalForTap(new DraftTurn(game), parseSq('a2'), parseSq('h3'))).toContain('capture straight ahead');
});

it.each(Object.values(KINGS).flat())('the bot preview keeps the limit of %s', power => {
  expect(opponentLines[power]).toMatch(resourceLimit[power]);
  expect(opponentLines[power]).not.toMatch(/\b(your|you)\b/i);
});
it.each([0, 1] as const)('King help and its legal example use the power on side %s', side => {
  for (const power of ['Mercy', 'Darkness', 'DeathTouch'] as const) {
    const kings = [...context.rules.kings] as [typeof context.rules.kings[0], typeof context.rules.kings[1]];
    kings[side] = { king: power === 'Mercy' ? 'Spirit' : 'Shadow', power };
    const rules = new GameRules({ ...POWERS_BALANCED, kings }), subject: LearnSubject = { kind: 'piece', type: K };
    const entry = learningEntry(subject, rules, undefined, side), demo = diagramFor(subject, side, rules), frame = demo.frames[0], move = frame.move!;
    expect(entry.short).not.toBe(pieces[K].short);
    expect(entry.full).toMatch(power === 'Mercy' ? /1–2 squares/ : power === 'Darkness' ? /two squares/ : /without moving/);
    expect(entry.limits).toContain(power === 'Mercy' ? 'except by pawns' : power === 'Darkness' ? 'empty' : 'without moving');
    expect(demo.rules.rules.kings[side]?.power).toBe(power);
    expect(demo.rules.legalMoves(frame.before)).toContainEqual(move);
    if (power === 'DeathTouch') { expect(move.from).toBe(move.to); expect(move.captures).toHaveLength(1); }
    else expect(Math.max(Math.abs(move.from % 8 - move.to % 8), Math.abs((move.from >> 3) - (move.to >> 3)))).toBe(2);
  }
});

it('reads the winning side and the result cause from the final game state', () => {
  expect(resultText('checkmate', false, 1)).toEqual({ title: 'You win', cause: 'Checkmate.' });
  expect(resultText('checkmate', false, 1, 1)).toEqual({ title: 'Bot wins', cause: 'Checkmate.' });
  expect(resultText('playing', true, 0)).toEqual({ title: 'Bot wins', cause: 'You resigned.' });
  expect(resultText('drawMaterial', false, 0)).toEqual({ title: 'Draw', cause: 'Neither side can checkmate.' });
});

it('the result sheet names both players, the next side and three numbers from the saved facts', () => {
  expect(resultSheet({ moves: 7, captures: 1, playedMs: 179_999 }, 0, 'Friendly')).toEqual({
    players: 'You · White / Friendly Bot', next: 'Play Black',
    facts: [['7', 'Moves'], ['1', 'Capture'], ['2', 'Minutes']],
  });
  expect(resultSheet({ moves: 1, captures: 0, playedMs: 5_000 }, 0, 'Friendly').facts).toEqual([['1', 'Move'], ['0', 'Captures'], ['< 1', 'min']]);
  expect(resultSheet({ moves: 0, captures: 0, playedMs: 0 }, 1, 'Fierce')).toMatchObject({ players: 'You · Black / Fierce Bot', next: 'Play White' });
});
