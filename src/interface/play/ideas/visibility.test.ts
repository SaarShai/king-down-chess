import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as dots from '../page/dots';
import { open } from '../page/letters';
import { hallGuide } from '../field-guide/hall-guide';
import { settingsPage } from '../hall/settings-page';
import type { Settings } from '../menus';
import { emptyPlace } from './place';
import { ideaForm } from './scroll';

vi.mock('../../../ideas/feature', async importOriginal => ({
  ...await importOriginal<typeof import('../../../ideas/feature')>(), ideasEnabled: true,
}));

beforeAll(() => open(dots));
afterEach(() => vi.unstubAllGlobals());

it('only offers places in a standalone Guide, never on the first page or in a match', () => {
  const go = () => {};
  const keys = (section: string | undefined, ideas = false) =>
    hallGuide({ section }, { go, ...ideas && { ideas: { place: emptyPlace, form: ideaForm } } }).first().keys.map(key => key.text);
  expect(keys(undefined, true)).not.toContain('Your piece');
  for (const [section, kind] of [['New pieces', 'piece'], ['The six Kings', 'king'], ['Live cards', 'card'], ['The match', 'rule']]) {
    // The last place of the row, after every real page of it.
    const last = keys(section, true), plain = keys(section);
    expect(last).toContain('Your ' + kind);
    expect(plain).not.toContain('Your ' + kind);
    expect(last.filter(text => text !== 'Your ' + kind)).toEqual(plain);
  }
});

it('offers the same button beside Guest and Account and leaves match Settings alone', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }));
  const keys = (word?: string) => settingsPage(
    () => ({ pieceView: 'figures', coords: true, sound: true, music: true } as Settings),
    () => word ? { name: 'Account', word, press() {} } : undefined, () => {},
  ).first().keys.map(key => key.text);
  expect(keys('Sign in')).toContain('Ideas & feedback');
  expect(keys('Account')).toContain('Ideas & feedback');
  expect(keys()).not.toContain('Ideas & feedback');
});
