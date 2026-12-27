import { expect, it } from 'vitest';
import { changeDraft, createDraft, DEFAULT_OPTIONS, kingChoices, startOf, type GameOptions } from '../new-game';
import { keepSeats, plainSeat } from './setup';

const shadow = { king: 'Shadow', power: 'Darkness' } as const;
const spirit = { king: 'Spirit', power: 'Mercy' } as const;
const frost = { king: 'Frost', power: 'Freeze' } as const;
const newPanel = (options: Partial<GameOptions> = {}) => createDraft({
  setup: 'pieces', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, ...options },
});

it('keeps the fresh pair when opening powers together or after cards', () => {
  const start = newPanel();
  expect(plainSeat(start)).toBe(true);
  for (const from of [start, changeDraft(start, { setup: 'cards' })]) {
    const panel = keepSeats(changeDraft(from, { setup: 'both' }), false, true, true);
    expect(startOf(panel).rules.kings).toEqual([spirit, shadow]);
    expect(panel.back).toBe(start.back);
    expect(keepSeats(panel, false, true, true)).toBe(panel);
    const host = keepSeats(panel, true, true, true);
    expect(host.options.king).toEqual(shadow);
    expect(host.game.rules.kings[host.player]).toEqual(shadow);
    expect(keepSeats(host, false, true, true).game.rules.kings).toEqual([spirit, shadow]);
  }
  expect(start.options.opponentKing).toBeUndefined();
});

it('restores both chosen powers without making a double during the temporary switch', () => {
  for (const king of [frost, spirit, shadow]) for (const opponentKing of [frost, spirit, shadow]) {
    const start = newPanel({ king, opponentKing });
    const panel = keepSeats(changeDraft(start, { setup: 'both' }), false, false, false);
    const [a, b] = startOf(panel).rules.kings;
    expect(a!.king === b!.king).toBe(king === opponentKing && king !== frost);
    if (king !== frost) expect(a).toEqual(king);
    if (opponentKing !== frost) expect(b).toEqual(opponentKing);
    expect(keepSeats(panel, false, false, false)).toBe(panel);
    expect(changeDraft(panel, { setup: 'powers' }).game.rules.kings).toEqual([king, opponentKing]);
  }
});

it('keeps every compatible power and allows a mirror match only by choice', () => {
  for (const setup of ['powers', 'both'] as const) for (const king of kingChoices(setup)) {
    const start = changeDraft(newPanel({ king, opponentKing: king }), { setup });
    for (const draw of [0, .5, .999]) {
      const bot = keepSeats(start, false, false, true, () => draw);
      expect(bot.game.rules.kings[0]).toEqual(king);
      expect(bot.game.rules.kings[1]!.king).not.toBe(king.king);
      expect(kingChoices(setup)).toContainEqual(bot.game.rules.kings[1]);
    }
    expect(keepSeats(start, false, false, false)).toBe(start);
    expect(keepSeats(start, true, false, false)).toBe(start);
  }
  expect(plainSeat(newPanel({ king: frost }))).toBe(false);
});
