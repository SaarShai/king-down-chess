import { expect, it } from 'vitest';
import { earlyReturn } from './return';

it('leaves normal opens, blocked storage, player and invite flows with the game', () => {
  const tab = (target: string) => ({ getItem: () => JSON.stringify({ target }) });
  const origin = 'https://kingdown.test', reply = origin + '/next.html?code=example';
  expect(earlyReturn(reply, tab('/early'))).toBe(true);
  expect(earlyReturn(origin + '/next.html#error=denied', tab('/early'))).toBe(true);
  for (const path of ['/', '/play/?code=x', '/next.html', '/next.html#join=game', '/next.html?try=archer']) {
    expect(earlyReturn(origin + path, tab('/early'))).toBe(false);
  }
  for (const target of ['/play/', '/next.html#you', '/early?to=other', '/j']) expect(earlyReturn(reply, tab(target))).toBe(false);
  expect(earlyReturn(reply, { getItem() { throw new Error(); } })).toBe(false);
});
