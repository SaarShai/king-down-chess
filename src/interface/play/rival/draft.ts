import { changeDraft, mvpOptions, type NewGameDraft } from '../new-game';
import { PLAY_CONFIG } from '../saved';

/** The one-time result offer keeps the familiar opponent when both powers and cards unlock. */
export function powersIntro(next: NewGameDraft) {
  const options = mvpOptions(next.options);
  return changeDraft(next, { setup: 'both', sideChoice: 'light',
    options: { ...options, opponentKing: options.opponentKing ?? PLAY_CONFIG.seatKing(1) } });
}
