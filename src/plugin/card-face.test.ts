import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { DEAL_CARDS } from '../match/setup';
import { cardText, powersRules } from '../powers-ui';
import { gameConfig } from '../rules/game-config';
import { DEFAULT_RULES } from '../rules/rules';
import { cardArt } from './card-face';

vi.mock('../account-game/art', () => ({ art: (path: string) => path }));

it('uses a painting for every card', () => {
  for (const card of DEAL_CARDS) {
    const face = cardArt(card);
    expect(face).toContain(`<img src="ui/cards/${card.toLowerCase()}.webp" alt="">`);
    expect(face).not.toContain('back.webp');
  }
});

it('gives a New game tile the lazy thumbnail and the full card the full painting', () => {
  for (const card of DEAL_CARDS) expect(cardArt(card, true)).toContain(`<img src="assets/card-thumbs/${card.toLowerCase()}.webp" alt="" loading="lazy" decoding="async">`);
});

it('describes each card by the rules that a game with cards plays', () => {
  const played = { ...DEFAULT_RULES, ...gameConfig('match').baseRules(undefined, DEAL_CARDS.slice(0, 4)) };
  for (const card of DEAL_CARDS) expect(cardText(card, powersRules())).toBe(cardText(card, played));
  for (const screen of ['setup', 'collection']) {
    const calls = readFileSync(new URL(`./screens/${screen}.ts`, import.meta.url), 'utf8').match(/cardText\([^()]*\)/g);
    expect(calls).toEqual([expect.stringMatching(/, kingRules\)$/)]);
  }
});
