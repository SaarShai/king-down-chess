import { Game } from '../../../game';
import { POWER_NAME } from '../../../powers-ui';
import type { Color, Rules } from '../../../rules/engine';
import { changeDraft, mvpOptions, type NewGameDraft } from '../new-game';
import type { News } from '../progress';
import { PLAY_CONFIG } from '../saved';

/** A result offer is the match just played plus one new thing: king powers, then cards. The familiar rival and the army stay. */
export function nextStep(setup: 'powers' | 'both', next: NewGameDraft, last: Pick<Game, 'backRank'>): NewGameDraft {
  const options = mvpOptions(next.options);
  const draft = changeDraft(next, { setup, sideChoice: 'light',
    options: { ...options, opponentKing: options.opponentKing ?? PLAY_CONFIG.seatKing(1) } });
  // A game from a set position has no army to keep.
  const back = last.backRank || draft.back;
  return back === draft.back ? draft : { ...draft, back, game: new Game(back, draft.rules) };
}
/** The first line of a match that has king powers or cards for the first time: what is new, and the first thing to do. */
export function newsLine(news: News, rules: Rules, player: Color): [title: string, action: string] {
  if (news === 'cards') return ['New: you both have these cards.', 'Tap one to read it.'];
  const power = rules.kings[player]!.power;
  // Two powers work from the first move without a tap: say what they do. The signs of Mercy go after two seconds, so its words name no sign.
  return [`New: your King has ${POWER_NAME[power]}.`, power === 'Mercy' ? 'He walks two squares. Only pawns can capture pieces beside him.'
    : power === 'HolyLight' ? 'A ring: nobody can capture that piece.' : `Tap ${POWER_NAME[power]} to read it.`];
}
