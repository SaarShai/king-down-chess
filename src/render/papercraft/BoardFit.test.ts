import { expect, it } from 'vitest';
import { boardFitOf } from './BoardFit';

it('builds the slim-lip phone board (2) by default; only ?boardfit=1 keeps the classic frame', () => {
  expect(['', '?boardfit=1', '?boardfit=2', '?boardfit=3', '?boardfit=x', '?board=paper&boardfit=1'].map(s => boardFitOf(s))).toEqual([2, 1, 2, 2, 2, 1]);
});
