import { afterEach, expect, it, vi } from 'vitest';
import { NOTICE_KEY, startPlatform } from '../../platform';
import { openingAtPlay, rememberPlay } from './visit';
import { saveSeals } from '../seals';

vi.mock('../../ui/kit.js', () => ({ button: () => {} }));
vi.mock('../main', () => ({}));
afterEach(() => vi.unstubAllGlobals());

function device() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  vi.stubGlobal('location', new URL('https://game.test/next.html'));
  vi.stubGlobal('dispatchEvent', vi.fn());
  vi.stubGlobal('navigator', {});
  return async () => {
    const root = { dataset: {}, replaceChildren() {}, hasChildNodes: () => true };
    vi.stubGlobal('document', { querySelector: () => root });
    await startPlatform();
    return openingAtPlay();
  };
}

it('still opens Capture the Queen after Home loads twice, then remembers Play without a save', async () => {
  const load = device();
  expect(await load()).toBe(0);
  expect(localStorage.getItem(NOTICE_KEY)).toBe('1');
  expect(await load()).toBe(0);
  rememberPlay();
  expect(await load()).toBeUndefined();
  expect(localStorage.getItem('kingdown.save')).toBeNull();
  expect(localStorage.getItem('kingdown.three-seals.v1')).toBeNull();
  expect(localStorage.getItem(NOTICE_KEY)).toBe('1');
});

it('resumes the next unfinished exercise and goes straight to the Bot after all three', async () => {
  const load = device();
  await load();
  saveSeals(1);
  expect(await load()).toBe(1);
  saveSeals(2);
  expect(await load()).toBe(2);
  saveSeals(3);
  expect(await load()).toBeUndefined();
});
