/**
 * `/?try=<piece>` (D14): a link that opens a game with one new piece in the spotlight. The parser and the
 * draft builder are pure: no DOM, no storage. main.ts reads the link and starts the draft (INTEGRATION.md).
 *
 * Each spotlight army is a fixed, legal back rank: the new piece stands on the d-file beside the king on e1,
 * the Guard rule (Guard next to the king) holds, and there is one Bishop at most. The hint is one line of
 * plain copy. Each hint states only what the engine does under the default rules (src/rules/engine.ts).
 */
import { A, G, L, LETTERS, M, O, S, sq, type Color, type PieceType } from '../../rules/engine';
import { createDraft, type Choices, type NewGameDraft } from './new-game';

export const TRY_PIECES = ['archer', 'beast', 'ogre', 'maester', 'paladin', 'guard'] as const;
export type TryPiece = typeof TRY_PIECES[number];

/** The piece of a `?try=` link, case-insensitive. Null for a missing, empty or unknown value. */
export function parseTryPiece(search: string = globalThis.location?.search ?? ''): TryPiece | null {
  let value: string | null;
  try { value = new URLSearchParams(search).get('try'); } catch { return null; }
  const piece = value?.trim().toLowerCase() ?? '';
  return (TRY_PIECES as readonly string[]).includes(piece) ? piece as TryPiece : null;
}

interface SpotlightSpec {
  type: PieceType;
  name: string;
  /** The back rank, file a to file h. Both sides use it (src/rules/setup.ts startPosition). */
  back: string;
  /** The first move that opens a square for the piece, when the start position blocks it. White's form. */
  unlock: string | null;
  hint: string;
}

/** Owner vocabulary: "new pieces". Each hint is one line, checked against the engine rules. */
const SPOTLIGHT: Readonly<Record<TryPiece, SpotlightSpec>> = Object.freeze({
  // case A: steps to an empty neighbour; shots `far2` (2 straight, 2 forward-diagonal), the shooter stays (to === from).
  archer: { type: A, name: 'Archer', back: 'RNBAKGNR', unlock: 'e2-e4',
    hint: 'Your Archer shoots two squares straight or diagonally ahead, over pieces, and stays on its square.' },
  // case S: steps one square; `beastChain` lets each later step capture again.
  beast: { type: S, name: 'Beast', back: 'RNBSKGNR', unlock: 'e2-e4',
    hint: 'Your Beast steps one square. After a capture, it can capture again in the same turn.' },
  // case O, ogreMode 'push': the shoved piece moves one square away and the Ogre takes its square. Never a king.
  ogre: { type: O, name: 'Ogre', back: 'RNBOKGNR', unlock: null,
    hint: 'Tap your Ogre. It pushes a piece next to it one square and takes its place.' },
  // case M: a swap with an adjacent own piece (and the long swap with the king on the first rank).
  maester: { type: M, name: 'Maester', back: 'RNBMKGNR', unlock: null,
    hint: 'Tap your Maester. It changes places with one of your pieces next to it.' },
  // case L: queen rays; paladinJumpsFriends, paladinBlockedByEnemies, kamikaze after a non-pawn capture.
  paladin: { type: L, name: 'Paladin', back: 'RNBLKGNR', unlock: null,
    hint: 'Tap your Paladin. It moves like a queen and jumps over your own pieces.' },
  // case G: steps without capture (guardCaptures 'none'); canCapture lets only a king take it.
  guard: { type: G, name: 'Guard', back: 'RNBGKQNR', unlock: 'e2-e4',
    hint: 'Your Guard blocks paths and cannot capture. Only a king can capture it.' },
});

export interface TrySpotlight {
  piece: TryPiece;
  type: PieceType;
  /** The display name, as the piece sheet shows it. */
  name: string;
  /** The start square of the player's spotlight piece (d1 for Light, d8 for Dark). */
  square: number;
  /** The player's first move that frees the piece (LAN), or null when the piece can move at once. */
  unlock: string | null;
  /** One line of plain copy for the first turn. */
  hint: string;
}

export interface TryPieceDraft extends NewGameDraft { spotlight: TrySpotlight }

/** The defaults of a try link: pieces only (no powers, no cards), the Friendly level, the player moves first. */
export const TRY_CHOICES: Readonly<Choices> = Object.freeze({ setup: 'pieces', level: 'casual', sideChoice: 'light' });

/** The White form of a pawn move in the Black form for a player on the Dark side: e2-e4 becomes e7-e5. */
const mirrorLan = (lan: string): string => lan.replace(/([a-h])([1-8])/g, (_, f: string, r: string) => f + String(9 - Number(r)));

/** The spotlight of one piece for one side. */
export function spotlightOf(piece: TryPiece, player: Color = 0): TrySpotlight {
  const spec = SPOTLIGHT[piece];
  const file = spec.back.indexOf(LETTERS[spec.type]);
  return {
    piece, type: spec.type, name: spec.name,
    square: sq(file, player === 0 ? 0 : 7),
    unlock: spec.unlock && (player === 0 ? spec.unlock : mirrorLan(spec.unlock)),
    hint: spec.hint,
  };
}

/** The back rank of a spotlight army (8 letters, one king). */
export const tryBackRank = (piece: TryPiece): string => SPOTLIGHT[piece].back;

/**
 * A legal next game for a try link: the base choices (defaults: TRY_CHOICES) with the spotlight army.
 * The draft is a normal NewGameDraft, so `startOf(draft)` starts it like any other game.
 */
export function createTryPieceDraft(piece: TryPiece, base: Partial<Choices> = {}, random: () => number = Math.random): TryPieceDraft {
  const choices: Choices = { ...TRY_CHOICES, ...base };
  const draft = createDraft(choices, random, SPOTLIGHT[piece].back);
  return { ...draft, spotlight: spotlightOf(piece, draft.player) };
}

/** The draft of the current link, or null when the link has no known `try` piece. */
export function tryDraftFromSearch(search?: string, base: Partial<Choices> = {}, random: () => number = Math.random): TryPieceDraft | null {
  const piece = parseTryPiece(search);
  return piece ? createTryPieceDraft(piece, base, random) : null;
}
