import { expect, it } from 'vitest';
import { L, M, P } from '../../rules/engine';
import { filmFits } from './clip-window';

it('plays a film only when its words are true for the side of the piece', () => {
  expect(filmFits({ kind: 'piece', type: P }, true)).toBe(true);
  expect(filmFits({ kind: 'piece', type: P }, false, 'Mercy')).toBe(true);
  for (const own of [true, false]) for (const power of ['March', 'Darkness']) expect(filmFits({ kind: 'piece', type: P }, own, power)).toBe(false);
  expect(filmFits({ kind: 'piece', type: M }, true)).toBe(true);
  expect(filmFits({ kind: 'piece', type: M }, false)).toBe(false);
  expect(filmFits({ kind: 'piece', type: L }, false)).toBe(true);
  expect(filmFits({ kind: 'power', id: 'Mercy' }, true, 'Mercy')).toBe(true);
  expect(filmFits({ kind: 'power', id: 'Mercy' }, false, 'Mercy')).toBe(false);
  expect(filmFits({ kind: 'card', id: 'Freeze' }, false)).toBe(true);
});
