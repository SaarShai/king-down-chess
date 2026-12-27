import type { Game } from '../../../game';
import type { Color } from '../../../rules/engine';
import { matchPromotions } from '../../../rules/readings';
import { toFen } from '../../../rules/setup';
import { changeDraft, mvpOptions, type NewGameDraft } from '../new-game';
import { secondTry } from '../progress';
import { gameType, hasCards, type Level } from '../saved';
import { kingLabel, playKing } from '../texts';
import { crownsOn, crownsUnsaved, crownsWon, endRival, nextKing, ROAD, waitingRival, type Award } from './road';

type Match = Pick<Game, 'rules' | 'backRank' | 'history'> & Partial<Pick<Game, 'pos'>>;

/** Ready stores two separately arranged armies as a position. Only their full starting rows count. */
function opponent(game: Match, side: Color) {
  if (!crownsOn() || secondTry(game.history)) return null;
  const start = game.history[0]?.pos ?? game.pos;
  if (!game.backRank && !(start && matchPromotions({ fen: toFen(start) }, 'lineup').promotionSet)) return null;
  return game.rules.kings[side];
}

/** A king offering to resign only offers his crown if accepting would win a new one. */
export function crownWaits(game: Match, side: Color): boolean {
  const rival = opponent(game, side);
  return !!rival && !crownsWon().some(w => w.king === rival.king);
}

export function crownEarned(game: Match, player: Color, won: boolean, at: number): Award | undefined {
  const rival = opponent(game, (player ^ 1) as Color);
  return rival ? endRival(rival, won, at) : undefined;
}

/** Switch sides as Play again does. Keep the player's actual power even when a saved match had different settings. */
export function nextMatch(next: NewGameDraft, game: Pick<Game, 'rules'>, player: Color, level: Level) {
  const setup = gameType(game.rules), king = nextKing(hasCards(setup));
  if (!king) return;
  const options = { ...mvpOptions(next.options), king: game.rules.kings[player] ?? next.options.king, opponentKing: king };
  const draft = changeDraft(next, { setup, level, sideChoice: player ? 'light' : 'dark', options });
  // The other side is for this match only.
  return { label: playKing(kingLabel(king.king, 1)), draft: { ...draft, sideChoice: 'light' as const } };
}

export function firstKing() {
  const rival = waitingRival('powers');
  return rival && `Beat the ${kingLabel(rival.king, 1)}`;
}

export function crownWords({ king, ghost }: Award): string {
  if (crownsUnsaved()) return 'This device cannot save your crown.';
  if (!ghost && crownsWon().length === ROAD.length) return 'All six crowns are yours.';
  return `The ${kingLabel(king, 1)}’s ${ghost ? 'ghost ' : ''}crown is yours.`;
}
