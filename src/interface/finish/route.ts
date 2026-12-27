import { TRY_PIECES, type TryPiece } from './scenes';

/** Keep old ?try= links, including mixed case. Only the first value counts. */
export function parseTryPiece(search: string = globalThis.location?.search ?? ''): TryPiece | null {
  const value = new URLSearchParams(search).get('try')?.trim().toLowerCase();
  return TRY_PIECES.find(piece => piece === value) ?? null;
}

/** The address of an open scene names its piece, so a reload opens the same scene. */
export function noteTry(piece: TryPiece) {
  if (!globalThis.location || parseTryPiece() === piece) return;
  const url = new URL(location.href);
  url.searchParams.set('try', piece);
  history.replaceState(history.state, '', url);
}
export function clearTry() {
  const url = new URL(location.href);
  if (!url.searchParams.has('try')) return;
  url.searchParams.delete('try');
  history.replaceState(history.state, '', url);
}

export const sceneURL = (piece: TryPiece) => 'https://kingdown.dev/' + piece + '.html';
