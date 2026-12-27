/** A one-turn link uses its own game, independent of the player's saved match and setup. */
import { Game } from '../../game';
import type { PieceType } from '../../rules/engine';
import { toFen } from '../../rules/setup';
import { createDraft, type Choices, type NewGameDraft } from './new-game';
import { SCENES, TRY_PIECES, type TryPiece } from '../finish/scenes';
import { parseTryPiece } from '../finish/route';

export { TRY_PIECES, parseTryPiece, type TryPiece };

export interface TrySpotlight {
  piece: TryPiece;
  type: PieceType;
  /** The display name, as the piece sheet shows it. */
  name: string;
  /** The square of the player's spotlight piece in the scene. */
  square: number;
  /** One line for the first turn, before the signature move. */
  hint: string;
  /** One line after the signature move. */
  cheer: string;
  /** The board part of the FEN after the signature move: the reader cheers when the staged turn reaches it. */
  after: string;
  /** The piece of the "Try another piece" control. */
  next: TryPiece;
}

export interface TryPieceDraft extends NewGameDraft { spotlight: TrySpotlight; fen: string }

// Before links became puzzles, Continue could reopen these matches without the link or spotlight.
// Match the original position exactly, even after the player and Bot have moved.
const tryStarts = new Set([
  ...TRY_PIECES.map(piece => SCENES[piece].fen),
  '6k1/5ppp/8/3q4/3P4/2PAP3/5PPP/6K1 w - - 0 12', // Archer
  '6k1/r4ppp/1b6/2n5/3S4/8/5PPP/6K1 w - - 0 12', // Beast
  '4k3/3p1ppp/8/8/3gO3/8/5PPP/4R1K1 w - - 0 12', // Ogre
  '6k1/5ppp/8/8/3q4/8/2PPPPPP/3L2K1 w - - 0 12', // Paladin
  '2q3k1/5ppp/3pp3/3N4/8/8/5PPP/6K1 w - - 0 12', // Knight
  '4r1k1/5ppp/8/8/8/8/3M1PPP/4K3 w - - 0 12', // Maester
  '4r1k1/5ppp/8/8/8/8/3G1PPP/4K3 w - - 0 12', // Guard
]);
export const isTryScene = (fen: string) => tryStarts.has(fen);

/** The defaults of a try link: pieces only (no powers, no cards), the Friendly level, the player is Light. */
export const TRY_CHOICES: Readonly<Choices> = Object.freeze({ setup: 'pieces', level: 'casual', sideChoice: 'light' });

const board = (fen: string) => fen.split(' ')[0];

/** The scene's signature move (LAN). */
export const trySignature = (piece: TryPiece): string => SCENES[piece].move;

/** The spotlight of one piece. */
export function spotlightOf(piece: TryPiece): TrySpotlight {
  const spec = SCENES[piece], game = tryGame({ fen: spec.fen });
  if (game.playLan([spec.move]) !== 1) throw new Error(`The ${piece} scene has no signature move.`);
  return {
    piece, type: spec.type, name: spec.name, square: game.history[0].move.from,
    hint: spec.prompt, cheer: spec.cheer, after: board(toFen(game.pos)),
    next: TRY_PIECES[(TRY_PIECES.indexOf(piece) + 1) % TRY_PIECES.length],
  };
}

/** True when the staged position is the scene after the signature move. */
export const signatureDone = (spotlight: TrySpotlight, staged: Parameters<typeof toFen>[0]): boolean => board(toFen(staged)) === spotlight.after;

/**
 * A try link's game: the scene, pieces only, the Friendly level and the Light side, whatever the stored choices.
 * The stored piece pool and the manual arrangement do not apply: the scene is fixed.
 */
export function createTryPieceDraft(piece: TryPiece, base: Partial<Choices> = {}, random: () => number = Math.random): TryPieceDraft {
  const choices: Choices = { ...base, ...TRY_CHOICES, ...(base.options && { options: { ...base.options, arrangement: 'random' } }) };
  const draft = createDraft(choices, random);
  const rules = { ...draft.rules, promotionSet: 'standard' as const }, fen = SCENES[piece].fen;
  return { ...draft, rules, game: tryGame({ rules, fen }), fen, spotlight: spotlightOf(piece) };
}

/** The live game of a try draft: the scene with the draft's rules. */
export function tryGame(draft: Pick<TryPieceDraft, 'fen'> & Partial<Pick<TryPieceDraft, 'rules'>>): Game {
  const game = new Game(undefined, draft.rules);
  game.load(game.context.fromFen(draft.fen));
  return game;
}

/** The draft of the current link, or null when the link has no known `try` piece. */
export function tryDraftFromSearch(search?: string, base: Partial<Choices> = {}, random: () => number = Math.random): TryPieceDraft | null {
  const piece = parseTryPiece(search);
  return piece ? createTryPieceDraft(piece, base, random) : null;
}
