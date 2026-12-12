import { gameConfig } from '../src/rules/game-config';
import type { KingChoice } from '../src/rules/rules';

export const play = gameConfig('play');
export const choices = play.kingChoices('both');
const kings = [...new Set(choices.map(c => c.king))];

export function drawDeal(rng: () => number, seats: 'random' | 'default-white') {
  const pick = <T>(list: T[]) => list[Math.floor(rng() * list.length)];
  const bot = () => {
    const king = pick(kings);
    return pick(choices.filter(c => c.king === king));
  };
  const pair: [KingChoice, KingChoice] = [bot(), bot()];
  if (seats === 'default-white') pair[0] = play.seatKing(0);
  const hand = play.dealHand(play.canon.fairBand, { kings: pair }, rng);
  return { pair, hand };
}
