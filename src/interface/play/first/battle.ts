/**
 * The short battle after the first two exercises: about 8 pieces a side, the Archer and the Beast free from the first
 * turn, the player as White against the Shadow King at the Friendly level. The rules are those of a match with pieces
 * only; older saves may have a battle with powers. No DOM and no storage.
 *
 * A saved battle is an ordinary saved game: `back` is empty and `fen` holds the start (`snapshot`). So its first
 * position is its only name: `battleAt` finds it again after a reload, a sync or a review.
 */
import { Game } from '../../../game';
import type { Color } from '../../../rules/engine';
import type { KingChoice } from '../../../rules/rules';
import { toFen } from '../../../rules/setup';
import { DEFAULT_OPTIONS, type Choices, type NewGameDraft } from '../new-game';
import { rulesOf, type Level } from '../saved';

export interface Battle {
  id: string;
  title: string;
  /** The Shadow King says this once, as text, before the first turn. */
  line: string;
  fen: string;
  /** The kings and their powers, White first. Without them: pieces only. */
  kings?: readonly [KingChoice, KingChoice];
  /** What to try first, after the words about the new power. Beginners who know the rules open with a capture and miss the step. */
  hint?: string;
}

/** The first is the battle that ships; the others are its runners-up. A FEN that has shipped never changes: add a new row. */
export const BATTLES: readonly [Battle, Battle, Battle] = Object.freeze([
  Object.freeze({ id: 'strike-first', title: 'Strike First', line: 'My pawns attack your Archer and your Beast. Say goodbye.', fen: '4k2r/pp5p/2n1b3/3p1p2/2A3S1/8/P4PP1/2QR2K1 w - - 0 1' }),
  Object.freeze({ id: 'open-gate', title: 'The Open Gate', line: 'My gate is open. Do come in. Few come out.', fen: '2r2k2/6pp/2n1p3/5n2/2A1S3/6P1/1P3P2/2Q1R1K1 w - - 0 1' }),
  Object.freeze({ id: 'at-the-door', title: 'At the Door', line: 'A Knight at my door? How rude. I will send mine.', fen: '2r2k2/5pp1/3bp3/2n5/1A2NS2/6P1/1P3P2/2R1Q1K1 w - - 0 1' }),
]) as readonly [Battle, Battle, Battle];
export const FIRST_BATTLE: Battle = BATTLES[0];
/**
 * Legacy save only: king powers with few pieces. A Bishop and a Pawn attack the Archer, another Pawn the
 * Beast. One move of the King (e2-e3) puts both beside him, where nobody can capture them. Both dark Pawns attack straight ahead.
 */
export const KINGS_LIGHT: Battle = Object.freeze({ id: 'kings-light', title: 'The King’s Light', line: 'My pawns capture straight ahead. Yours never learned.', hint: 'In 1 move he can save 2 pieces.', fen: 'br2k3/3n4/8/2p1p3/4Ap2/5SP1/PN1PK3/1Q1R4 w - - 0 1',
  kings: Object.freeze([Object.freeze({ king: 'Spirit', power: 'HolyLight' }), Object.freeze({ king: 'Shadow', power: 'Darkness' })] as const) });
const ALL: readonly Battle[] = [...BATTLES, KINGS_LIGHT];
export const BATTLE_LEVEL: Level = 'casual';
export const BATTLE_SIDE: Color = 0;

/**
 * The battle as an accepted new game: `start(undefined, source, battleDraft(accepted()), { quick: true })` in main.ts
 * plays it. Friendly, White, no cards, no clock and no manual arrangement, whatever the stored choices.
 */
export function battleDraft(base: Partial<Choices> = {}, battle: Battle = FIRST_BATTLE): NewGameDraft & { fen: string } {
  const { speed: _off, ...options } = base.options ?? DEFAULT_OPTIONS;
  const draft = { setup: battle.kings ? 'powers' as const : 'pieces' as const, level: BATTLE_LEVEL, sideChoice: 'light' as const, player: BATTLE_SIDE, options: { ...options, arrangement: 'random' as const },
    back: '', fen: battle.fen, rules: battleRules(battle) };
  // The preview is never the live game (`startOf` makes that), but the first frame reads its figures.
  return { ...draft, game: battleGame(battle) };
}

const battleRules = ({ kings }: Battle) => rulesOf(kings ? 'powers' : 'pieces', kings ? [{ ...kings[0] }, { ...kings[1] }] : [null, null], [[], []]);
/** A new game at the start of `battle`. */
export function battleGame(battle: Battle = FIRST_BATTLE): Game {
  const game = new Game(undefined, battleRules(battle));
  game.load(game.context.fromFen(battle.fen));
  return game;
}

/** The battle with this start. */
export const battleOf = (fen: string): Battle | undefined => ALL.find(battle => battle.fen === fen);
/** The battle that this game began as, also after moves and after a reload; else undefined. */
export function battleAt(game: Pick<Game, 'backRank' | 'history' | 'pos'>): Battle | undefined {
  if (game.backRank) return;
  const fen = toFen(game.history[0]?.pos ?? game.pos);
  return battleOf(fen);
}
