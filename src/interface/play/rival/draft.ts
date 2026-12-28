import { Game } from '../../../game';
import { POWER_NAME } from '../../../powers-ui';
import type { Color, Rules } from '../../../rules/engine';
import { changeDraft, mvpOptions, rulesOn, startingRank, type NewGameDraft } from '../new-game';
import type { News } from '../progress';
import { waitingRival } from '../crowns/road';
import { PLAY_CONFIG } from '../saved';

/** A result offer is the match just played plus one new thing: king powers, then cards. The army stays and the next eligible king waits. */
export function nextStep(setup: 'powers' | 'both', next: NewGameDraft, last: Pick<Game, 'backRank'> & Partial<Pick<Game, 'positionAfter'>>, player = next.player): NewGameDraft {
  const options = mvpOptions(next.options);
  // The offer names the waiting king. New Game keeps its own preference.
  const offered = { ...options, opponentKing: waitingRival(setup) ?? PLAY_CONFIG.seatKing(1) };
  const draft = changeDraft(next, { setup, sideChoice: 'light', options: offered });
  const back = startingRank(last, player) || draft.back;
  if (back === draft.back) return { ...draft, options };
  const rules = rulesOn(back, setup, Math.random, offered, draft.player);
  return { ...draft, options, back, rules, game: new Game(back, rules) };
}
/** What his king's power does to you, in his words on his scroll before the first turn: it costs a piece when nobody says it. */
export const rivalNews = (news: News | undefined, rules: Pick<Rules, 'kings'>, rival: Color): string | undefined =>
  news === 'powers' && rules.kings[rival]?.power === 'Darkness' ? 'My pawns capture straight ahead.' : undefined;
/** The first line of a match that has king powers or cards for the first time: what is new, and the first thing to do. */
export function newsLine(news: News, rules: Rules, player: Color, hint?: string): [title: string, action: string] {
  if (news === 'touch') return ['Death Touch now reaches only 1 square.', 'Matches from before keep the longer reach.'];
  if (news === 'cards') return ['New: you both have these cards.', 'Tap one to read it.'];
  const power = rules.kings[player]!.power;
  // Two powers work from the first move without a tap: say what they do. The signs of Mercy go after two seconds, so its words name no sign.
  return [`New: your King has ${POWER_NAME[power]}.`, power === 'Mercy' ? 'He moves 1 or 2 squares. Only pawns can capture your pieces next to him.'
    : power === 'HolyLight' ? `His light puts a ring on a piece, so nobody can capture it.${hint ? ` ${hint}` : ''}` : `Tap ${POWER_NAME[power]} to read it.`];
}
