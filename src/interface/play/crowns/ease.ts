/**
 * A king who has beaten you twice in a row plays easier in the next match, and the page says so. He plays as before when you
 * have won his crown. Friendly only, with king powers and without cards: that is what was measured. No DOM.
 */
import type { Game } from '../../../game';
import type { Color, KingName } from '../../../rules/engine';
import { secondTry } from '../progress';
import type { Level } from '../saved';
import { kingLabel } from '../texts';
import { countLoss, crownsOn, lossesTo } from './road';

const KEY = 'kingdown.ease';
/** It waits behind ?ease=1 until the owner has seen it. This tab remembers the switch, until ?ease=0. */
export function easeOn(): boolean {
  if (!crownsOn()) return false;
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('ease');
  try {
    if (asked) globalThis.sessionStorage?.setItem(KEY, asked);
    return (asked ?? globalThis.sessionStorage?.getItem(KEY)) === '1';
  } catch { return asked === '1'; }
}

/** The Bot switch of the next match against him, or nothing: he plays as Friendly does. */
export function easeOf(king: KingName | undefined, level: Level): 'ease2' | 'ease3' | undefined {
  const times = king && level === 'casual' && easeOn() ? lossesTo(king) : 0;
  return times >= 3 ? 'ease3' : times === 2 ? 'ease2' : undefined;
}
type Match = Pick<Game, 'rules' | 'backRank'>;
/** The king of this match, when he can play easier in it. */
const easeKing = ({ rules, backRank }: Match, side: Color): KingName | undefined => backRank && !rules.hands.some(hand => hand.length) ? rules.kings[side]?.king : undefined;
export const easeOfMatch = (game: Match, side: Color, level: Level) => easeOf(easeKing(game, side), level);

/** You lost this match to the king of `side`. A match after Retry move does not count. */
export function noteLoss(game: Match & Pick<Game, 'history'>, side: Color, level: Level, at: number) {
  const king = easeKing(game, side);
  if (king && level === 'casual' && easeOn() && !secondTry(game.history)) countLoss(king, at);
}
/** What the player reads, on the page of the loss and on Home. */
export const easeWords = (king: KingName | undefined, level: Level): string => easeOf(king, level) ? `The ${kingLabel(king!, 1)} plays easier now.` : '';
/** Behind the reason, where the page has no room for one line more. */
export const EASE_SHORT = 'He plays easier now.';
export const easeWordsOf = (game: Match, side: Color, level: Level): string => easeWords(easeKing(game, side), level);
