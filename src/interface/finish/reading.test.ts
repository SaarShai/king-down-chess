import { expect, it } from 'vitest';
import { colorOf, typeOf } from '../../rules/engine';
import { createTryPieceDraft } from '../play/try-piece';
import { DraftTurn } from '../play/turn';
import { actors, actionLine } from './reading';
import { SCENES, TRY_PIECES } from './scenes';
import { face } from './end';
import { pixelArt, setPixelArt } from '../play/piece-art';

it('opens each link with the matching portrait after a board style change', () => {
  const initial = pixelArt();
  try {
    for (const pixel of [true, false]) {
      setPixelArt(pixel);
      for (const piece of TRY_PIECES) expect(face(piece)).toBe('/ui/' + (pixel ? 'pixel' : 'pieces') + '/' + piece + '-w.webp');
    }
  } finally { setPixelArt(initial); }
});

const words = {
  archer: 'Archer shoots the Rook.',
  ogre: 'Ogre shoves the Guard.',
  paladin: 'Paladin and Knight both fall.',
  maester: 'Maester swaps with the Rook.',
  guard: 'Guard blocks the check.',
  knight: 'Knight jumps to f7.',
};

it.each(Object.keys(words) as (keyof typeof words)[])('%s names only pieces on the board and leaves the result to End turn', id => {
  const { game } = createTryPieceDraft(id);
  for (const [piece, color] of actors[id]) {
    expect(game.pos.board.some(code => typeOf(code) === piece && colorOf(code) === color)).toBe(true);
  }
  const turn = new DraftTurn(game);
  for (const move of game.legal) {
    turn.stage(move);
    const line = actionLine(turn);
    expect(line).not.toMatch(/mate|win|try again|wrong|king down/i);
    if (game.context.toLan(game.pos, move) === SCENES[id].move) expect(line).toBe(words[id]);
    turn.undo();
    expect(actionLine(turn)).toBeUndefined();
  }
  expect(game.history).toHaveLength(0);
});
