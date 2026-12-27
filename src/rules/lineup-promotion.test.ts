import { expect, it } from 'vitest';
import { Game } from '../game';
import { G, LETTERS, O, S, parseSq, type Move } from './engine';
import { parseRule, type Rules } from './rules';
import { matchPromotions } from './readings';
import { decodeReplayCode, encodeReplayCode, formatTranscript, parseTranscript, replayTranscript } from './transcript';

const lineup = { backRank: 'ALOGKMSR' };
const white = '7k/P7/8/8/8/8/8/K7 w - - 0 1';
function at(fen = white, override: Partial<Rules> = {}) {
  const game = new Game(lineup.backRank, { ...matchPromotions(lineup, 'lineup'), ...override });
  game.load(game.context.fromFen(fen));
  return game;
}
function choices(game: Game, target = 'a8', power?: Move['power']) {
  return game.legal.filter(m => m.to === parseSq(target) && m.promo && m.power === power).map(m => LETTERS[m.promo!]).join('');
}

it('offers each starting type in file order, even after losses and with a live twin', () => {
  expect(choices(at())).toBe('ALOGMSR');
  const start = { fen: 'rnbakanr/pppppppp/8/8/8/8/PPPPPPPP/BBNAKQRR w - - 0 1' };
  const rules = matchPromotions(start, 'lineup');
  expect(choices(at('7k/P7/8/8/8/8/8/KB6 w - - 0 1', rules))).toBe('BNAQR');
  expect(choices(at('7k/8/8/8/8/8/p7/7K b - - 0 1', rules), 'a1')).toBe('RNBA');
  expect(choices(at(white, { promotionSet: 'standard' }))).toBe('QRBN');
  expect(matchPromotions({ fen: white }, 'lineup')).toEqual({});
  expect(matchPromotions(lineup, 'standard')).toEqual({});
  expect(() => parseRule('promotionSet=lineup:PPPPKPPP:ALOGKMSR')).toThrow();
});

it('promotes through Darkness, both March paths, a capture and the second step of Haste', () => {
  expect(choices(at('r6k/P7/8/8/8/8/8/K7 w - - 0 1', { kings: [{ king: 'Shadow', power: 'Darkness' }, null] }))).toBe('ALOGMSR');
  expect(choices(at('1r5k/P7/8/8/8/8/8/K7 w - - 0 1'), 'b8')).toBe('ALOGMSR');
  const six = '7k/8/P7/8/8/8/8/K7 w - - 0 1';
  expect(choices(at(six, { hands: [['March'], []] }), 'a8', 'march')).toBe('ALOGMSR');
  expect(choices(at(six, { kings: [{ king: 'Mud', power: 'March' }, null], marchUses: 0 }))).toBe('ALOGMSR');
  const haste = at(six, { hands: [['Haste'], []] });
  expect(haste.playLan(['a6-a7!H'])).toBe(1);
  expect(choices(haste)).toBe('ALOGMSR');
  expect(choices(at(white, { hands: [['MorphP'], []] }), 'a7', 'morphp')).toBe('NB');
});

it('gives a fresh Guard, lets a new Beast chain, and records the promoted type for Salvation', () => {
  const guard = at();
  expect(guard.playLan(['a7-a8=G'])).toBe(1);
  expect(guard.pos.board[56]).toBe(G);
  const beast = at('7k/Pp6/2p5/8/8/8/8/K7 w - - 0 1');
  expect(beast.playLan(['a7-a8=S', 'Kh8-h7'])).toBe(2);
  expect(beast.pos.board[56]).toBe(S);
  expect(beast.legal.some(m => m.from === 56 && m.captures.length === 2)).toBe(true);
  for (const promo of [O, G]) {
    const game = at('8/Pk6/8/8/8/8/8/K6R w - - 0 1', { hands: [['Salvation'], []] });
    expect(game.playLan(['a7-a8=' + LETTERS[promo], 'Kb7xa8'])).toBe(2);
    expect(game.legal.some(m => m.power === 'salvation' && m.drop === promo)).toBe(promo === O);
  }
});

it('separates different choices in both keys and preserves repetition across undo', () => {
  const a = at(), b = at(white, { promotionSet: 'standard' });
  expect(a.context.positionKey(a.pos)).not.toBe(b.context.positionKey(b.pos));
  expect(a.context.repetitionIdentity(a.pos)).not.toBe(b.context.repetitionIdentity(b.pos));
  const loop = ['Ka1-b1', 'Kh8-g8', 'Kb1-a1', 'Kg8-h8'];
  expect(a.playLan([...loop, ...loop])).toBe(8);
  expect(a.status).toBe('drawRepetition');
  a.undo();
  expect(a.status).toBe('playing');
  expect(a.playLan(['Kg8-h8'])).toBe(1);
  expect(a.status).toBe('drawRepetition');
});

it('keeps old and new replay codes and text distinct even before promotion', () => {
  for (const game of [at(), at(white, { promotionSet: 'standard' })]) {
    for (const lan of ['', choices(game).includes('O') ? 'a7-a8=O' : 'a7-a8=Q']) {
      if (lan) expect(game.playLan([lan])).toBe(1);
      for (const data of [decodeReplayCode(encodeReplayCode(game)), parseTranscript(formatTranscript(game))]) {
        const copy = replayTranscript(data);
        expect(copy.rules).toEqual(game.rules);
        expect(copy.pos).toEqual(game.pos);
        if (lan) copy.undo();
        expect(copy.playLan([game.rules.promotionSet === 'standard' ? 'a7-a8=O' : 'a7-a8=Q'])).toBe(0);
      }
    }
  }
});

it('ignores pawns on a custom starting row, and accepts castling rights on a full opening FEN', () => {
  expect(choices(at(white, matchPromotions({ backRank: 'PPAGKPAR' }, 'lineup')))).toBe('AGR');
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  expect(matchPromotions({ fen }, 'lineup').promotionSet).toBe('lineup:RNBQKBNR:RNBQKBNR');
});
