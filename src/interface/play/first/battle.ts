/**
 * The short battle after the first two exercises: about 8 pieces a side, the Archer and the Beast free from the first
 * turn, the player as White against the Shadow King at the Friendly level. The rules are those of a match with pieces
 * only. No DOM and no storage.
 *
 * A saved battle is an ordinary saved game: `back` is empty and `fen` holds the start (`snapshot`). So its first
 * position is its only name: `battleAt` finds it again after a reload, a sync or a review.
 */
import { Game } from '../../../game';
import type { Color } from '../../../rules/engine';
import { toFen } from '../../../rules/setup';
import { DEFAULT_OPTIONS, type Choices, type NewGameDraft } from '../new-game';
import { rulesOf, type Level } from '../saved';

export interface Battle {
  id: string;
  title: string;
  /** The Shadow King says this once, as text, before the first turn. */
  line: string;
  fen: string;
}

/** The first is the battle that ships; the others are its runners-up. A FEN that has shipped never changes: add a new row. */
export const BATTLES: readonly [Battle, Battle, Battle] = Object.freeze([
  Object.freeze({ id: 'strike-first', title: 'Strike First', line: 'My pawns attack your Archer and your Beast. Say goodbye.', fen: '4k2r/pp5p/2n1b3/3p1p2/2A3S1/8/P4PP1/2QR2K1 w - - 0 1' }),
  Object.freeze({ id: 'open-gate', title: 'The Open Gate', line: 'My gate is open. Do come in. Few come out.', fen: '2r2k2/6pp/2n1p3/5n2/2A1S3/6P1/1P3P2/2Q1R1K1 w - - 0 1' }),
  Object.freeze({ id: 'at-the-door', title: 'At the Door', line: 'A Knight at my door? How rude. I will send mine.', fen: '2r2k2/5pp1/3bp3/2n5/1A2NS2/6P1/1P3P2/2R1Q1K1 w - - 0 1' }),
]) as readonly [Battle, Battle, Battle];
export const FIRST_BATTLE: Battle = BATTLES[0];
export const BATTLE_LEVEL: Level = 'casual';
export const BATTLE_SIDE: Color = 0;

/**
 * The battle as an accepted new game: `start(undefined, source, battleDraft(accepted()), { quick: true })` in main.ts
 * plays it. Friendly, White, pieces only, no clock and no manual arrangement, whatever the stored choices.
 */
export function battleDraft(base: Partial<Choices> = {}, battle: Battle = FIRST_BATTLE): NewGameDraft & { fen: string } {
  const { speed: _off, ...options } = base.options ?? DEFAULT_OPTIONS;
  const draft = { setup: 'pieces' as const, level: BATTLE_LEVEL, sideChoice: 'light' as const, player: BATTLE_SIDE, options: { ...options, arrangement: 'random' as const },
    back: '', fen: battle.fen, rules: rulesOf('pieces', [null, null], [[], []]) };
  // The preview is never the live game (`startOf` makes that), but the first frame reads its figures.
  return { ...draft, game: battleGame(battle) };
}

/** A new game at the start of `battle`. */
export function battleGame(battle: Battle = FIRST_BATTLE): Game {
  const game = new Game(undefined, rulesOf('pieces', [null, null], [[], []]));
  game.load(game.context.fromFen(battle.fen));
  return game;
}

/** The battle that this game began as, also after moves and after a reload; else undefined. */
export function battleAt(game: Pick<Game, 'backRank' | 'history' | 'pos'>): Battle | undefined {
  if (game.backRank) return;
  const fen = toFen(game.history[0]?.pos ?? game.pos);
  return BATTLES.find(battle => battle.fen === fen);
}
