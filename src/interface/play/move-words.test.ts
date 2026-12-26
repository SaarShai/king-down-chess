import { expect, it } from 'vitest';
import { Game } from '../../game';
import { DEAL_CARDS } from '../../content/cards';
import { KINGS, POWERS_BALANCED, type CardName, type KingName, type PowerName, type Rules } from '../../rules/rules';
import { sqName, type Move, type Position } from '../../rules/engine';
import { moveWords } from './move-words';

/** The moves of a position under these rules, each with its words. */
function told(fen: string, rules: Partial<Rules> = { kings: [null, null] }) {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, hands: [[], []], ...rules });
  game.load(game.context.fromFen(fen));
  return { pos: game.pos, moves: game.legal, words: (find: (move: Move) => boolean | undefined) => { const move = game.legal.find(find); return move && moveWords(game.pos, move); } };
}
const card = (name: CardName): Partial<Rules> => ({ kings: [null, null], hands: [[name], []] });
const at = (from: string, to: string) => (move: Move) => sqName(move.from) === from && sqName(move.to) === to && !move.power;

it('says a step, a capture and a promotion in plain words', () => {
  const { words } = told('4k3/P7/8/3p4/8/5N2/B7/4K3 w - - 0 1');
  expect(words(at('f3', 'g5'))).toBe('Knight f3 to g5');
  expect(words(at('a2', 'd5'))).toBe('Bishop captures Pawn');
  expect(words(at('a7', 'a8'))).toMatch(/^Pawn a7 to a8, now a (Queen|Rook|Bishop|Knight)$/);
});

it('says what each new piece does: a shot, a chain, a push and a swap', () => {
  const archer = told('4k3/8/8/8/3p4/8/3A4/4K3 w - - 0 1');
  expect(archer.words(move => move.from === move.to && !!move.captures.length)).toBe('Archer shoots Pawn');
  // A Paladin dies with the piece that it captures, but not with a pawn.
  const paladin = told('4k3/8/8/8/3n1p2/4L3/8/K7 w - - 0 1');
  expect(paladin.words(move => !!move.selfRemove)).toBe('Paladin captures Knight and dies');
  expect(paladin.words(at('e3', 'f4'))).toBe('Paladin captures Pawn');
  const beast = told('4k3/8/8/8/5p2/4p3/3S4/K7 w - - 0 1');
  expect(beast.words(move => move.captures.length === 2)).toBe('Beast captures 2');
  const ogre = told('4k3/8/8/8/3p4/3O4/8/K7 w - - 0 1');
  expect(ogre.words(move => !!move.shove)).toBe('Ogre pushes Pawn to d5');
  const maester = told('4k3/8/8/8/3N4/3M4/8/K7 w - - 0 1');
  expect(maester.words(move => !!move.swap)).toBe('Maester swaps with Knight');
});

it('names a power first, and the square or the piece that it touches', () => {
  const quiet = '4k3/7p/8/3n4/8/8/P7/RN2K3 w - - 0 1 lQ';
  expect(told(quiet, card('Freeze')).words(move => move.power === 'freeze')).toBe('Freeze on d5');
  expect(told(quiet, card('IceWall')).words(move => move.power === 'ward' && sqName(move.from) === 'a1')).toBe('Ice Wall on a1');
  expect(told(quiet, card('Firewall')).words(move => move.power === 'firewall')).toBe('Firewall');
  expect(told(quiet, card('Salvation')).words(move => move.power === 'salvation')).toMatch(/^Salvation: Queen back on [a-h]1$/);
  expect(told(quiet, card('Leap')).words(move => move.power === 'leap')).toMatch(/^Leap: (Pawn|Knight|Rook|King) ([a-h][1-8] to [a-h][1-8]|captures [A-Z][a-z]+)/);
});

it('leaves no move of a released card or king power without its piece and its name', () => {
  // The boards hold each piece on both sides, a friend next to an enemy, and lost pieces that can come back.
  // The last one gives March its two steps and Fire Starter its capture on the far rank.
  const fens = ['r1bqk2r/pp3p2/2n2n2/3pp3/3PP3/2N2N2/PP3P2/R1BQK2R w - - 0 1 lQRNqrn', '4k3/2p1o1m1/3a4/1s1P1n2/2A1p3/3O1M2/P1S2P2/R3K2R w - - 0 1 lQRNqrn',
    '1n2k3/8/8/8/1N6/4P3/8/R3K3 w - - 0 1 lQRNqrn'];
  const rules: [string, Partial<Rules>][] = [
    ...DEAL_CARDS.map((name): [string, Partial<Rules>] => [name, { kings: [null, null], hands: [name === 'MirrorB' ? [name, 'Flight'] : [name], ['Freeze', 'March']] }]),
    ...(Object.entries(KINGS) as [KingName, readonly PowerName[]][]).flatMap(([king, powers]) => powers.map((power): [string, Partial<Rules>] => [power, { kings: [{ king, power }, null] }])),
  ];
  const wrong = new Set<string>(), seen = new Set<string>();
  for (const [name, rule] of rules) for (const fen of fens) {
    const { pos, moves }: { pos: Position; moves: readonly Move[] } = told(fen, rule);
    for (const move of moves) {
      if (move.power) seen.add(name);
      if (move.pass) continue;
      const words = moveWords(pos, move);
      if (/\bPiece\b|undefined|\.$/.test(words) || !words) wrong.add(`${name}: ${words}`);
    }
  }
  expect([...wrong]).toEqual([]);
  expect(DEAL_CARDS.filter(name => !seen.has(name))).toEqual([]);
});
