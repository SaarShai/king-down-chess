// No imports: the match service uses this without loading the rules engine.

/**
 * The FEN sent to clients. Old clients (iOS 1.0 (8)) throw on an unknown field-7 token, so drop the
 * `p<N>` action count; drop field 7 when `p<N>` was its only token. The stored state keeps the full FEN.
 */
export function wireFen(fen: string): string {
  const fields = fen.split(' ');
  if (fields.length < 7) return fen;
  const kept = fields[6].split('/').filter(token => !/^p\d+$/.test(token));
  if (kept.length) fields[6] = kept.join('/');
  else fields.length = 6;
  return fields.join(' ');
}
