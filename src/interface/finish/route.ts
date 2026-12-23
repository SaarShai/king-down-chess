import { TRY_PIECES, type TryPiece } from './scenes';

/** Keep old ?try= links, including mixed case. Only the first value counts. */
export function parseTryPiece(search: string = globalThis.location?.search ?? ''): TryPiece | null {
  const value = new URLSearchParams(search).get('try')?.trim().toLowerCase();
  return TRY_PIECES.find(piece => piece === value) ?? null;
}

export const sceneURL = (piece: TryPiece) => 'https://kingdown.dev/' + piece + '.html';
