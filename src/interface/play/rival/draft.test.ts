import { expect, it, vi } from 'vitest';
import { FIRST_DEAL } from '../../../first-deal';
import { mulberry32 } from '../../../lib/math';
import { wonAtOnce } from '../../../match/first-turn';
import type { KingChoice } from '../../../rules/rules';
import { createDraft, DEFAULT_OPTIONS, startOf } from '../new-game';
import { newsLine, nextStep } from './draft';

const HOLY: KingChoice = { king: 'Spirit', power: 'HolyLight' }, MERCY: KingChoice = { king: 'Spirit', power: 'Mercy' }, SHADOW: KingChoice = { king: 'Shadow', power: 'Darkness' };
const next = (king = HOLY) => createDraft({ setup: 'pieces', sideChoice: 'dark', level: 'casual', options: { ...DEFAULT_OPTIONS, king } });

it('offers the match just played plus king powers, against the Black seat king, without rewriting the next game', () => {
  const plain = next(), draft = nextStep('powers', plain, { backRank: FIRST_DEAL }), game = startOf(draft);
  expect(draft).toMatchObject({ player: 0, setup: 'powers', back: FIRST_DEAL, level: 'casual' });
  expect([game.backRank, draft.game.backRank]).toEqual([FIRST_DEAL, FIRST_DEAL]);
  expect(game.rules.kings).toEqual([HOLY, SHADOW]);
  expect(game.rules.hands).toEqual([[], []]);
  expect(plain.player).toBe(1);
  expect(plain.options.opponentKing).toBeUndefined();
  expect(plain.game.rules.kings).toEqual([null, null]);
});
it('then adds the same four cards for both, with the same army and rival', () => {
  const powers = nextStep('powers', next(), { backRank: FIRST_DEAL }), both = nextStep('both', powers, startOf(powers)), game = startOf(both);
  expect(both).toMatchObject({ player: 0, setup: 'both', back: FIRST_DEAL });
  expect(game.rules.kings).toEqual([HOLY, SHADOW]);
  expect(game.rules.hands[0]).toHaveLength(4);
  expect(game.rules.hands[1]).toEqual(game.rules.hands[0]);
});
it('draws the next army after a game from a set position', () => {
  const plain = next();
  expect(nextStep('powers', plain, { backRank: '' }).back).toBe(plain.back);
});
it('says what is new in plain words, with the name of the king power in play', () => {
  const rules = (king: KingChoice) => nextStep('powers', next(king), { backRank: FIRST_DEAL }).game.rules;
  expect(newsLine('powers', rules(MERCY), 0)).toEqual(['New: your King has Mercy.', 'He walks two squares. Only pawns can capture pieces beside him.']);
  expect(newsLine('powers', rules(HOLY), 0)).toEqual(['New: your King has Holy Light.', 'A ring: nobody can capture that piece.']);
  expect(newsLine('powers', rules(HOLY), 1)[0]).toBe('New: your King has Darkness.');
  expect(newsLine('cards', rules(HOLY), 0)).toEqual(['New: you both have these cards.', 'Tap one to read it.']);
});

it('new cards for the army that stays never let White win on his first turn', () => {
  // Control lets the Knight on g1 move like the Paladin beside it: checkmate on a7. These seeds deal Control.
  for (const seed of [2, 6, 8, 9, 10, 108]) {
    const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed)), draft = nextStep('both', next(), { backRank: 'AGKBBNNL' });
    random.mockRestore();
    expect(draft.back).toBe('AGKBBNNL');
    expect(draft.game.context.rules.hands).toEqual(draft.rules.hands);
    expect(wonAtOnce(draft.back, draft.rules), `${seed} ${draft.rules.hands?.[0]}`).toBe(false);
  }
});
