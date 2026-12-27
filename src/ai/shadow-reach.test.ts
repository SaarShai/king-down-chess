import { expect, it } from 'vitest';
import { RULES, setRules, POWERS_BALANCED, legalMoves, parseSq } from '../rules/engine';
import { fromFen } from '../rules/setup';
import { signsOf } from './tempers';

it.each([false, true])('Shadow pursues only pieces in this match’s reach (%s)', deathTouchReach => {
  const prior = { ...RULES };
  try {
    setRules({ ...POWERS_BALANCED, deathTouchReach, kings: [{ king: 'Shadow', power: 'DeathTouch' }, null] });
    const stalks = (fen: string) => {
      const pos = fromFen(fen);
      const step = legalMoves(pos).find(m => m.to === parseSq('e4'))!;
      return signsOf(pos, sign => sign === 'stalk')(step).includes('stalk');
    };
    expect(stalks('7k/8/4b3/8/8/4K3/8/8 w - - 0 1')).toBe(deathTouchReach);
    expect(stalks('7k/8/8/4n3/8/3K4/8/8 w - - 0 1')).toBe(true);
  } finally { Object.assign(RULES, prior); }
});
