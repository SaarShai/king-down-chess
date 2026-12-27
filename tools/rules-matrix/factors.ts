/**
 * The factors of the coverage universe (SPEC 3.1, 3.2): 18 hooks, 12 powers, 36 cards, and the
 * 1,296 pairs H x C, H x P and C x P. Powers and cards come from the bundle's registry.
 */
import type { PieceHook } from '../../src/rules/registry';
import type { Api, ItemRef } from './types';

/** The `PieceHook` tags of src/rules/registry.ts, in declaration order. */
export const HOOKS = [
  'royal', 'promotes', 'firstDoubleStep', 'shot', 'jumpsFriends', 'selfRemove', 'noKingCapture', 'immune', 'noCapture',
  'swap', 'kingSwap', 'chain', 'shove', 'lob', 'afterCaptureStep', 'zoneMode', 'onePerArmy', 'nextToKing',
] as const satisfies readonly PieceHook[];

/** True only when `HOOKS` names every tag of the `PieceHook` type: a new tag breaks the type check here. */
export const HOOKS_COMPLETE: [Exclude<PieceHook, (typeof HOOKS)[number]>] extends [never] ? true : false = true;

export const powers = (api: Pick<Api, 'POWERS_LIST'>): string[] => api.POWERS_LIST.map(p => p.id);
// The frozen reports include the original lab cards. Study hands for the two later trials
// have their own witnesses. Turning either on in a deal requires extending the matrix.
export const matrixCards = (api: Pick<Api, 'CARDS_LIST'>) => api.CARDS_LIST.filter(c =>
  c.released || (c.id !== 'GiftRing' && c.id !== 'CrashLanding'));
export const cards = (api: Pick<Api, 'CARDS_LIST'>): string[] => matrixCards(api).map(c => c.id);

export const itemId = (item: ItemRef): string => `${item.factor}:${item.id}`;

export interface Pair {
  /** Stable id, such as "hook:shot|card:Strike": hook before card before power. */
  id: string;
  kind: 'HxC' | 'HxP' | 'CxP';
  items: [ItemRef, ItemRef];
}

/** The 2-wise universe over hooks, cards and powers: 648 + 216 + 432 = 1,296 pairs. */
export function pairUniverse(api: Pick<Api, 'POWERS_LIST' | 'CARDS_LIST'>): Pair[] {
  const h: ItemRef[] = HOOKS.map(id => ({ factor: 'hook', id }));
  const c: ItemRef[] = cards(api).map(id => ({ factor: 'card', id }));
  const p: ItemRef[] = powers(api).map(id => ({ factor: 'power', id }));
  const out: Pair[] = [];
  const add = (kind: Pair['kind'], xs: ItemRef[], ys: ItemRef[]) => {
    for (const x of xs) for (const y of ys) out.push({ id: `${itemId(x)}|${itemId(y)}`, kind, items: [x, y] });
  };
  add('HxC', h, c);
  add('HxP', h, p);
  add('CxP', c, p);
  return out;
}
