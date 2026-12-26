/**
 * The matches of this browser's guest seat, for Home with no account. The device keeps the last known state of each one,
 * so Home shows them at once and a read that fails removes none. A result stays for a day, as on the Home of an account.
 */
import type { AccountStore } from '../../account/data';
import type { View } from '../../match/protocol';

export const GUEST_GAMES = 'kingdown.guest-games.v1';
const DAY = 86_400_000;
interface Kept { view: View; /** When this browser first saw the end. */ ended?: number }
const over = (view: View) => view.status === 'finished' || view.status === 'aborted';
/** What a player can see change on Home (the server's time in a view changes with each read). */
const face = (rows: Kept[]) => JSON.stringify(rows.map(({ view }) => [view.game_id, view.revision, view.status, view.action, view.opponent?.handle]));

export function guestGames(storage: AccountStore, now: () => number = () => Date.now()) {
  function read(seat: string): Kept[] {
    try {
      const value = JSON.parse(storage.getItem(GUEST_GAMES) ?? 'null');
      if (value?.seat !== seat || !Array.isArray(value.games)) return [];
      return value.games.filter((row: Kept) => typeof row?.view?.game_id === 'string' && typeof row.view.fen === 'string' && typeof row.view.revision === 'number'
        && (row.ended === undefined || now() - row.ended < DAY));
    } catch { return []; }
  }
  /** True when Home shows something else now. */
  function write(seat: string, before: Kept[], games: Kept[]): boolean {
    storage.setItem(GUEST_GAMES, JSON.stringify({ seat, games }));
    return face(before) !== face(games);
  }
  return {
    views: (seat: string) => read(seat).map(row => row.view),
    /** Keep these states. A match that was over before this browser knew it gets no row; an older state changes nothing. */
    keep(seat: string, views: readonly View[]): boolean {
      const before = read(seat), games = [...before];
      for (const view of views) {
        const i = games.findIndex(row => row.view.game_id === view.game_id), old = games[i];
        if (!old) { if (!over(view)) games.push({ view }); continue; }
        if (view.revision < old.view.revision) continue;
        games[i] = { view: { ...old.view, ...view, rules: view.rules ?? old.view.rules, history: view.history ?? old.view.history }, ...(over(view) && { ended: old.ended ?? now() }) };
      }
      return write(seat, before, games);
    },
    /** The server does not know these matches for this seat. */
    remove(seat: string, ids: readonly string[]): boolean {
      const before = read(seat);
      return write(seat, before, before.filter(row => !ids.includes(row.view.game_id)));
    },
    clear() { storage.removeItem(GUEST_GAMES); },
  };
}
