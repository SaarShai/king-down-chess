import type { PlayerRecord } from '../../../match/protocol';
import { gameTime } from '../../../account/local';
import { savedGame } from '../../../screen/save';
import type { LookHost } from '../after/look';
import { levelOf, playerOf, savedPlayTime } from '../saved';
import { readClock } from '../solo-clock';
import { kingLabel } from '../texts';
import { DraftTurn } from '../turn';
import { dayOf, keptMatches, resultWords, type PastMatch } from './matches';
import type { PastHost } from './past-page';
import { courtScores } from './scores';

/** What main.ts needs to open a match of the shelf, and the player's record of this device. */
export type Shown = NonNullable<LookHost['past']>;
/** The match as `start` takes it: over, at rest, with no result card. Undefined when this page cannot read it. */
export function pastMatch({ save }: PastMatch) {
  const player = playerOf(save); if (player === null) return undefined;
  try { const game = savedGame(save); if (game.history.length !== save.moves.length) return undefined; return { game, draft: new DraftTurn(game), level: levelOf(save.skill), player, playedMs: savedPlayTime(save), finished: { resigned: save.resigned ?? null, at: gameTime(save), past: true as const }, clock: readClock(save.clock) ?? undefined }; } catch { return undefined; }
}
/** With the lands of the trial, the scroll opens only when the King's land and the sword stand below it. No picture is worth more than four seconds. */
export const landStands = (game: HTMLElement) => new Promise<void>(done => {
  const from = performance.now(), look = () => { if (!('lands' in document.documentElement.dataset) || game.dataset.land && game.querySelector('.kd-sword') || !game.isConnected || performance.now() - from > 4000) done(); else requestAnimationFrame(look); }; look();
});
export const shownOf = ({ king, at, end }: PastMatch) => ({ name: kingLabel(king, 0), day: dayOf(at), result: resultWords[end].text, tone: resultWords[end].tone });
export const pastHost = (own: Pick<PastHost, 'soon' | 'open' | 'play'>): PastHost => ({ matches: () => keptMatches().matches, ...own });
type Record_ = Pick<PlayerRecord, 'totals' | 'badges'>;
/** Without an account: the results against each King that this device has counted, and the badges it has seen. */
export function ownRecord(): Record_ {
  const { badges } = keptMatches(), totals = { played: 0, won: 0, drawn: 0, lost: 0 };
  for (const score of courtScores()) { totals.won += score.you; totals.lost += score.king; totals.drawn += score.draws; }
  totals.played = totals.won + totals.drawn + totals.lost;
  return { totals, badges: Object.entries(badges).map(([badge, at]) => ({ badge, earned_at: new Date(at).toISOString() })) as Record_['badges'] };
}
/** The account counts first; a badge that only this device knows stands beside its badges. */
export const withOwnBadges = (record: Record_, own: Record_): Record_ => ({ ...record, badges: [...record.badges, ...own.badges.filter(({ badge }) => !record.badges.some(one => one.badge === badge))] });
