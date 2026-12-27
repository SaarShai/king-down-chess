import { expect, it } from 'vitest';
import { cardArt, setPixelArt } from './piece-art';
import { cardPicture } from './card-picture';
import { Game } from '../../game';
import { boardStates } from '../../render/effects/states';
import { frozenPieces } from '../../render/frost';
import { parseSq } from '../../rules/engine';
import { cardName, offered } from '../../powers-ui';
import { diagramFor, learningEntry } from './learning';
import { costTag, freeCard, sentence } from './texts';
import { castOf } from './cast';

it('shows a free Gift Ring in the hand, the Guide, and a legal example for either seat', () => {
  const subject = { kind: 'card', id: 'GiftRing' } as const;
  expect(cardName(subject.id)).toBe('Gift Ring');
  for (const side of [0, 1] as const) {
    const { rules, frames } = diagramFor(subject, side);
    const { move, before, after } = frames[0];
    expect(learningEntry(subject, rules).full).toMatch(/freeze/i);
    expect(move?.power).toBe('giftring');
    expect(offered(move!, null)).toBe(false);
    expect(offered(move!, 'giftring')).toBe(true);
    expect(freeCard('giftring', rules.rules)).toBe(true);
    expect(costTag([move!], rules.rules)).toBe('free');
    if (!side) expect(sentence(before, move!, false, true)).toBe('You play Gift Ring. The Pawn on c3 changes sides.');
    expect(castOf(move!, before)?.family).toBe('ward');
    expect(boardStates(rules, after).filter(s => s.kind === 'freeze').length).toBeGreaterThan(1);
  }
});

it('covers every frozen piece and clears the gift independently', () => {
  const game = new Game('RNBQKBNR', { hands: [['GiftRing'], []] });
  game.load(game.context.fromFen('7k/8/8/3p1r2/4P3/8/8/4R2K w - - 0 1'));
  const ice = (squares: string[]) => {
    const expected = squares.map(parseSq).sort();
    expect(boardStates(game.context, game.pos).map(s => s.sq).sort()).toEqual(expected);
    expect(frozenPieces(game.context, game.pos).map(s => s.sq).sort()).toEqual(expected);
  };
  expect(game.playLan(['!GR:e4'])).toBe(1);
  ice(['e4', 'd5', 'f5']);
  expect(game.playLan(['Re1xe4'])).toBe(1);
  ice(['d5', 'f5']);
  expect(game.playLan(['Kh8-g8'])).toBe(1);
  ice([]);
});

it('uses Gift Ring A at the two Pixel sizes and restores the fallback picture', () => {
  setPixelArt(true);
  try {
    expect(cardPicture('ui/cards/giftring.webp')).toBe('/ui/pixel-art/card-giftring-small.webp');
    expect(cardArt('/ui/cards/giftring.webp')).toBe('/ui/pixel-art/card-giftring.webp');
  } finally { setPixelArt(false); }
  expect(cardArt('/ui/pixel-art/card-giftring-small.webp')).toBe('/ui/card-faces/giftring.webp');
});
