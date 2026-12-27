/** Level 1 can read a promotion set made from the two starting lineups. No number is the November app. */
export const READS = 1;
export function readerLevel(query: URLSearchParams): number {
  const values = query.getAll('reads');
  return values.length === 1 && /^[1-9]\d{0,5}$/.test(values[0]) ? Math.min(Number(values[0]), READS) : 0;
}

/** Only the server stores a proposal. A join or a later setup choice can narrow it, never raise it. */
export function sharedPromotion(offer: 'lineup' | 'standard' | undefined, reads: number): 'lineup' | undefined {
  return offer === 'lineup' && reads >= 1 ? 'lineup' : undefined;
}
