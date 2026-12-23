/** A chess rule that the reader can expect on this page and King Down does not have. A Classic match has both. */
export function missingChessRule(id: string, classic = false): string {
  if (classic) return '';
  return id === 'piece/K' ? 'No castling in King Down.' : id === 'piece/P' ? 'No en passant in King Down.' : '';
}
