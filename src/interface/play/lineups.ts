/** Files a to h for both colours. The names and list positions are never used as save keys. */
import { FIRST_DEAL } from '../../first-deal';
import { DEFAULT_OPTIONS, validateChoice } from '../../match/setup';
import { POOL } from '../../rules/setup';

export const SET_LINEUPS = [
  { name: 'First match', order: FIRST_DEAL },
  { name: 'Twin Rooks', order: 'BQRGKRNL' },
  { name: 'All six', order: 'MKGOLQAS' },
  { name: 'One of each', order: 'QNLBKROM' },
  { name: "King's Guard", order: 'QRNGKABS' },
  { name: 'Paladin', order: 'QRLAKBBS' },
  { name: 'Ogre', order: 'QROAKBBS' },
  { name: 'Maester', order: 'QRMAKBBS' },
] as const;

/** No choice means Random, even if the draw happens to match a set. */
export interface BotLineup { readonly base: string; readonly order: string; readonly fromRandom?: true }
export const orderError = (base: string, order: string) =>
  validateChoice(DEFAULT_OPTIONS, { army: base, hand: [] }, { order, king: null });

export function quickOrder(base: unknown): base is string {
  if (typeof base !== 'string' || base.length !== 8 || !base.includes('K')) return false;
  if (new Set(base.match(/[ALGMSO]/g)).size < 2) return false;
  let pool = POOL + 'K';
  for (const letter of base) {
    if (!pool.includes(letter)) return false;
    pool = pool.replace(letter, '');
  }
  return !orderError(base, base);
}

/** Swapping is the only edit. Check that the source itself could have come from a quick deal. */
export function readLineup(value: unknown): BotLineup | undefined {
  if (!value || typeof value !== 'object') return;
  const { base, order, fromRandom } = value as Partial<BotLineup>;
  if (!quickOrder(base) || typeof order !== 'string' || order.length !== 8 || orderError(base, order)) return;
  // A player can keep an entire Shuffle without first swapping two pieces.
  if (fromRandom === true) return { base, order, fromRandom };
  if (fromRandom !== undefined || !SET_LINEUPS.some(item => item.order === base)) return;
  return { base, order };
}
