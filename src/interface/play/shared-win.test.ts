// The line and the link that go with a shared result picture.
import { describe, expect, it } from 'vitest';
import { Game } from '../../game';
import { fromFen } from '../../rules/setup';
import { captionOf, linkOf, pictureOf } from '../crown/share';
import { SCENES, TRY_PIECES } from '../finish/scenes';
import { summaryOfGame } from './result-share';

const play = (fen: string, move: string) => {
  const game = new Game();
  game.load(fromFen(fen));
  expect(game.playLan([move])).toBe(1);
  return game;
};

it.each(TRY_PIECES)('a mate by the %s opens its own scene', piece => {
  const game = play(SCENES[piece].fen, SCENES[piece].move);
  expect(game.status).toBe('checkmate');
  expect(summaryOfGame(game, 0)!.scene).toBe(piece);
  expect(linkOf(pictureOf(summaryOfGame(game, 1)!, 1, [null, null]))).toBe(`https://kingdown.dev/${piece}.html`);
});

describe('any other ending opens the Beast', () => {
  it('a mate by a rook, a resignation and a draw', () => {
    const mate = play('7k/6pp/8/8/8/R7/8/6MK w - - 0 1', 'Ra3-a8');
    expect(summaryOfGame(mate, 0)).toMatchObject({ outcome: 'win', ending: 'checkmate', scene: 'beast' });
    const game = new Game('RNBQKBNR');
    expect(summaryOfGame(game, 0, { resigned: 0 })!.scene).toBe('beast');
    expect(summaryOfGame({ ...game, pos: game.pos, history: game.history, backRank: game.backRank, status: 'drawMaterial' }, 0)!.scene).toBe('beast');
  });
});

describe('the one line sent with the picture', () => {
  const line = (outcome: 'win' | 'loss' | 'draw', ending: 'checkmate' | 'resign' | 'timeout' | 'stalemate', turns: number) => {
    // The reader may not know the game: every line ends with what it is.
    const [, story, game] = captionOf(pictureOf({ outcome, ending, turns }, 0, [null, null])).match(/^(.*) (Chess with monsters\.)$/)!;
    expect(game).toBe('Chess with monsters.');
    return story;
  };

  it('tells what happened and dares the reader', () => {
    expect(line('win', 'checkmate', 14)).toBe('I brought down the Shadow King in 14 moves. Can you end him in one?');
    expect(line('win', 'resign', 9)).toBe('The Shadow King gave up after 9 moves. Can you end him in one?');
    expect(line('win', 'timeout', 1)).toBe('The Shadow King ran out of time after 1 move. Can you end him in one?');
    expect(line('loss', 'checkmate', 21)).toBe('My King lasted 21 moves. He had such big plans. Can you end a King in one move?');
    expect(line('loss', 'resign', 0)).toBe('I gave up my King before the first move. He is not speaking to me. Can you end a King in one move?');
    expect(line('loss', 'timeout', 27)).toBe('My clock ran out before my ideas did. Can you end a King in one move?');
    expect(line('draw', 'stalemate', 42)).toBe('42 moves and both Kings still stand. Can you end a King in one move?');
  });

  it('is short and keeps moves, squares and addresses out', () => {
    for (const outcome of ['win', 'loss', 'draw'] as const) for (const ending of ['checkmate', 'resign', 'timeout', 'stalemate'] as const) {
      const words = line(outcome, ending, 120);
      expect(words.length).toBeLessThanOrEqual(110);
      expect(words).not.toMatch(/[a-h][1-8]|http|kingdown|\btake\b|Computer/);
    }
  });
});
