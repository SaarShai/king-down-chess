import type { Game } from '../../../game';
import type { PlayerRecord } from '../../../match/protocol';
import { gameTime } from '../../../account/local';
import { savedGame } from '../../../screen/save';
import type { LookHost } from '../after/look';
import { levelOf, playerOf, savedPlayTime } from '../saved';
import { readClock } from '../solo-clock';
import { kingLabel } from '../texts';
import { DraftTurn } from '../turn';
import { dayOf, keptMatches, resultWords, type PastMatch } from './matches';
import type { AccountSession, AccountShelf, ShelfMatch } from './account-shelf';
import type { Cover, PastHost } from './past-page';
import { courtScores } from './scores';

/** What main.ts needs to open a match of the shelf, and the player's record of this device. */
export type Shown = NonNullable<LookHost['past']>;
/** The match as `start` takes it: over, at rest, with no result card. Undefined when this page cannot read it. */
export function pastMatch({ save, game: known }: PastMatch & { game?: Game }) {
  const player = playerOf(save); if (player === null) return undefined;
  try { const game = known ?? savedGame(save); if (game.history.length !== save.moves.length) return undefined; return { game, draft: new DraftTurn(game), level: levelOf(save.skill), player, playedMs: savedPlayTime(save), finished: { resigned: save.resigned ?? null, at: gameTime(save), past: true as const }, clock: readClock(save.clock) ?? undefined }; } catch { return undefined; }
}
/** With the lands of the trial, the scroll opens only when the King's land and the sword stand below it. No picture is worth more than four seconds. */
export const landStands = (game: HTMLElement) => new Promise<void>(done => {
  const from = performance.now(), look = () => { if (!('lands' in document.documentElement.dataset) || game.dataset.land && game.querySelector('.kd-sword') || !game.isConnected || performance.now() - from > 4000) done(); else requestAnimationFrame(look); }; look();
});
export const shownOf = ({ king, at, end }: Pick<PastMatch, 'king' | 'at' | 'end'>) => ({ name: kingLabel(king, 0), day: dayOf(at), result: resultWords[end].text, tone: resultWords[end].tone });
/** The shelf of this device, and with `account` also the matches that the account keeps. `open` gets a match with its moves; `fault` says that it did not come. */
export function pastHost({ account, soon, open, fault, ...own }: Pick<PastHost, 'play'> & { account(): AccountSession | undefined; soon(): void; open(match: PastMatch, cover: Cover | undefined, hide: (() => Promise<void>) | undefined, current: () => boolean): void; fault(cover?: Cover): void }): PastHost {
  let shelf: AccountShelf | undefined, of: AccountSession | undefined, last = 0;
  // A visible page can outlive the session that supplied its replay links.
  const issued = new WeakMap<ShelfMatch, AccountSession>();
  const mine = () => { const session = account(); return session && session === of ? shelf : undefined; };
  return {
    ...own,
    matches() {
      const from = mine();
      if (!from) return keptMatches().matches.filter(match => !match.hidden && !match.save.archive);
      const rows = from.matches();
      for (const row of rows) if (row.key) issued.set(row, of!);
      return rows;
    },
    soon(match) {
      soon();
      const from = mine();
      if (match && !match.save && from && issued.get(match) === of) void from.open(match).catch(() => {});
    },
    ready(count, fresh) {
      const session = account(); if (!session) return undefined;
      const read = async () => {
        const now = mine(); if (now && !fresh) return now.ready(count);
        const { accountShelf } = await import('./account-shelf');
        if (account() !== session) return;
        const made = accountShelf(session);
        if (!now) { shelf = made; of = session; } // until the account answers: the matches of this device
        await made.ready(count); if (account() === session) { shelf = made; of = session; }
      };
      return Promise.race([read().catch(() => {}), new Promise<void>(done => setTimeout(done, 1500))]);
    },
    open(match, cover, here = () => true) {
      const from = mine(), session = account(), ticket = ++last;
      const current = () => ticket === last && account() === session;
      const stamp = match.save?.archive;
      if (!here() || (stamp && !session?.owns(stamp)) || (match.key && (!from || issued.get(match) !== session))) {
        cover?.close(); return;
      }
      const hide = from && (async () => { if (!current()) throw new Error('The player changed.'); await from.hide(match); });
      const finish = (found?: PastMatch) => {
        if (!current() || !here()) { cover?.close(); return; }
        if (found) open(found, cover, hide, current); else fault(cover);
      };
      if (match.save) finish(match as PastMatch);
      else if (from && match.key) void from.open(match).then(finish, () => finish());
      else finish();
    },
  };
}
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
