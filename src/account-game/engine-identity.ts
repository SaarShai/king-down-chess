import type { Position } from '../rules/engine';
import { toFen, toFenWithImplicitPly } from '../rules/setup';

/** The existing compiled worker hash, injected into each account page by its build. */
declare const __KINGDOWN_PAGE_ENGINE__: string;
export const PAGE_ENGINE = typeof __KINGDOWN_PAGE_ENGINE__ === 'undefined' ? undefined : __KINGDOWN_PAGE_ENGINE__;
export const needsServerPreview = (engine: string | null | undefined, pageEngine = PAGE_ENGINE): boolean => !engine || !pageEngine || engine !== pageEngine;
/**
 * Compare a position after replaying the actions of a server view with the view's FEN. The server strips the
 * `p<N>` action count from every wire FEN (`wireFen`), and archived engines never wrote it, so also accept the
 * FEN with the implicit count. The count changes no rule, so both forms name the same game state.
 */
export function matchesReplayedFen(pos: Position, fen: string | null | undefined): boolean {
  return !!fen && (toFen(pos) === fen || toFenWithImplicitPly(pos) === fen);
}
