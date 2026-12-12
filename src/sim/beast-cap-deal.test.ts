import { expect, it } from 'vitest';
import { drawDeal, play } from '../../sim/beast-cap-deal';
import { dealArmy, randomKing, rulesFor } from '../interface/play/new-game';
import { mulberry32 } from './rng';

it('uses Play’s default kings and shared hand for prices, and two Play king draws for the field', () => {
  for (let seed = 0; seed < 128; seed++) {
    const odds = drawDeal(mulberry32(seed), 'default-white');
    expect(play.rules('both', odds.pair, [odds.hand, odds.hand])).toEqual(rulesFor('both', mulberry32(seed)));
    const rng = mulberry32(seed), ui = mulberry32(seed);
    const { pair, hand } = drawDeal(rng, 'random');
    expect(pair).toEqual([randomKing('both', ui), randomKing('both', ui)]);
    expect(hand).toEqual(play.dealHand(play.canon.fairBand, { kings: pair }, ui));
    expect(play.drawArmy(rng)).toBe(dealArmy(undefined, ui));
  }
});
