/**
 * `/?try=<piece>` (D14): a link that opens one scene with one piece in the spotlight. The parser and the
 * draft builder are pure: no DOM, no storage. main.ts reads the link and starts the draft (INTEGRATION.md).
 *
 * Each scene is a legal position (FEN) with Light to move. The player's piece is selected at once, and one
 * signature move shows what the piece does (the 2-second hook). The prompt is one short line before the move,
 * the cheer is one line after it. Each line states only what the engine does under the default rules
 * (src/rules/engine.ts); try-piece.test.ts plays every signature move.
 */
import { Game } from '../../game';
import { A, G, L, M, N, O, S, type PieceType } from '../../rules/engine';
import { toFen } from '../../rules/setup';
import { createDraft, type Choices, type NewGameDraft } from './new-game';

export const TRY_PIECES = ['archer', 'beast', 'ogre', 'paladin', 'knight', 'maester', 'guard'] as const;
export type TryPiece = typeof TRY_PIECES[number];

/** The piece of a `?try=` link, case-insensitive. Null for a missing, empty or unknown value. */
export function parseTryPiece(search: string = globalThis.location?.search ?? ''): TryPiece | null {
  let value: string | null;
  try { value = new URLSearchParams(search).get('try'); } catch { return null; }
  const piece = value?.trim().toLowerCase() ?? '';
  return (TRY_PIECES as readonly string[]).includes(piece) ? piece as TryPiece : null;
}

interface SceneSpec {
  type: PieceType;
  name: string;
  /** The scene: Light to move, a move number above 1 (so the board stands at once, with no start pop-up). */
  fen: string;
  /** The signature move (LAN, the form of `Game.playLan`). */
  move: string;
  /** One line before the move: 10 words at most. */
  prompt: string;
  /** One line after the move: 48 characters at most, so it is one line on a phone. */
  cheer: string;
}

/** Owner vocabulary: "new pieces". Each line is checked against the engine rules (try-piece.test.ts). */
const SCENES: Readonly<Record<TryPiece, SceneSpec>> = Object.freeze({
  // archerShots 'far2': two squares straight or forward-diagonal, through blockers; the shooter stays (to === from).
  archer: { type: A, name: 'Archer', fen: '6k1/5ppp/8/3q4/3P4/2PAP3/5PPP/6K1 w - - 0 12', move: 'Ad3*d5',
    prompt: 'Tap the Queen. Shoot over your pawn.',
    cheer: 'Hit! Your Archer captures the Queen, stays home.' },
  // beastChains: after a capture, the Beast can capture again in the same turn.
  beast: { type: S, name: 'Beast', fen: '6k1/r4ppp/1b6/2n5/3S4/8/5PPP/6K1 w - - 0 12', move: 'Sd4xc5xb6xa7',
    prompt: 'Start with the Knight. Make all 3 captures.',
    cheer: '3 captures in one turn! Knight, Bishop, Rook.' },
  // ogreMode 'push': the shoved piece moves one square away and the Ogre takes its square. Here the e-file opens.
  ogre: { type: O, name: 'Ogre', fen: '4k3/3p1ppp/8/8/3gO3/8/5PPP/4R1K1 w - - 0 12', move: 'Oe4>d4-c4',
    prompt: 'Shove the Guard aside to free your Rook.',
    cheer: 'Shoved! Your Rook now checks the King.' },
  // paladinJumpsFriends; paladinKamikaze 'nonPawn': it leaves the board after it takes a piece that is not a pawn.
  paladin: { type: L, name: 'Paladin', fen: '6k1/5ppp/8/8/3q4/8/2PPPPPP/3L2K1 w - - 0 12', move: 'Ld1xd4',
    prompt: 'Leap over your pawn. Strike the Queen.',
    cheer: 'Queen down! Your Paladin gives its life.' },
  // The classic knight: it jumps over pieces. Here a fork: check, and the Queen is attacked.
  knight: { type: N, name: 'Knight', fen: '2q3k1/5ppp/3pp3/3N4/8/8/5PPP/6K1 w - - 0 12', move: 'Nd5-e7',
    prompt: 'Jump over the pawns. Fork the King and Queen.',
    cheer: 'Fork! Check, and the Queen is next.' },
  // case M: a swap with an adjacent own piece. The King leaves the file of the Rook.
  maester: { type: M, name: 'Maester', fen: '4r1k1/5ppp/8/8/8/8/3M1PPP/4K3 w - - 0 12', move: 'Md2<>e1',
    prompt: 'Check! Swap your Maester with your King.',
    cheer: 'Swapped! Your King is out of check.' },
  // guardImmune: only a king can capture a Guard (canCapture), so the Rook cannot take the block.
  guard: { type: G, name: 'Guard', fen: '4r1k1/5ppp/8/8/8/8/3G1PPP/4K3 w - - 0 12', move: 'Gd2-e2',
    prompt: 'Check! Step your Guard in front of the King.',
    cheer: 'Blocked! Only a king can capture your Guard.' },
});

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

/** Continue restores a try board without the original link or its spotlight. */
export const isTryScene = (fen: string) => TRY_PIECES.some(piece => SCENES[piece].fen === fen);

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
  return { ...draft, game: tryGame({ ...draft, fen: SCENES[piece].fen }), fen: SCENES[piece].fen, spotlight: spotlightOf(piece) };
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
