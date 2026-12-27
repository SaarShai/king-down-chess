import { describe, expect, it } from 'vitest';
import { TRY_PIECES, SCENES } from './scenes';
import { createTryPieceDraft } from '../play/try-piece';
import { verdict } from './run';

describe('a single checkmating turn in every piece link', () => {
  it.each(TRY_PIECES)('%s has exactly one finish, under the current rules', piece => {
    const { game } = createTryPieceDraft(piece);
    const answers: string[] = [];
    expect(verdict(game)).toBe('idle');
    for (const move of game.legal) {
      const lan = game.context.toLan(game.pos, move);
      game.play(move);
      if (game.status === 'checkmate') {
        expect(verdict(game)).toBe('mate');
        answers.push(lan);
      } else expect(verdict(game)).toBe('retry');
      game.undo();
    }
    expect(answers).toEqual([SCENES[piece].move]);
  });

  it('lets a short chain end without awarding a win', () => {
    const { game } = createTryPieceDraft('beast');
    for (const lan of ['Sd4xe5', 'Sd4xe5xf6']) {
      expect(game.playLan([lan])).toBe(1);
      expect(verdict(game)).toBe('retry');
      game.undo();
    }
    expect(game.history).toHaveLength(0);
  });
});
