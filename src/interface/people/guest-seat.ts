/**
 * The guest seat key of this browser (docs/specs/guest-friend-links, "Seat key"). The browser makes the key: 32 random
 * bytes as base64url (43 characters). The key is stored before the first call, so a lost reply loses no seat. The key
 * goes only into the `X-Kingdown-Seat` header (src/online/client.ts): never into a URL, a log or a count.
 *
 * The stored record also holds a local actor ID and the guest's game IDs. The local ID names the per-actor records
 * (receipt, seat king, draft) in place of an account ID, so a reload works offline. It never leaves the device.
 * A storage that throws (a blocked or full storage) keeps the record in memory for this visit.
 */
import { accountLock, browserLocks, type AccountStore, type LockManager } from '../../account/data';
import { SEAT_STORE } from '../../account/session';

export { SEAT_STORE };
export const SEAT_KEY_FORMAT = /^[A-Za-z0-9_-]{43}$/;
/** The most game IDs that the record keeps (the server keeps at most 3 active games for one key). */
const KEPT_GAMES = 20;
const LOCK = 'kingdown.guest-seat';

interface PendingClaim { account: string; receipt: string | null }
export interface GuestSeat { key: string; id: string; games: string[]; claim?: PendingClaim }
/** A seat, or the mark that the server refused this browser's key (claimed elsewhere or expired), with that seat's games. */
type SeatRecord = GuestSeat | { lost: true; id?: string; games: string[] };

/** 32 random bytes as base64url with no padding: 43 characters. */
export function makeSeatKey(random: Pick<Crypto, 'getRandomValues'> = crypto): string {
  const bytes = random.getRandomValues(new Uint8Array(32));
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parse(raw: string | null): SeatRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.lost === true) return { lost: true, ...(typeof value.id === 'string' && { id: value.id }), games: Array.isArray(value.games) ? value.games.filter((id: unknown): id is string => typeof id === 'string').slice(0, KEPT_GAMES) : [] };
    if (typeof value?.key === 'string' && SEAT_KEY_FORMAT.test(value.key) && typeof value.id === 'string' && /^guest-[0-9a-f-]{36}$/.test(value.id) && Array.isArray(value.games)) {
      if (value.claim !== undefined && (typeof value.claim?.account !== 'string' || !(value.claim.receipt === null || typeof value.claim.receipt === 'string'))) return null;
      return { key: value.key, id: value.id, games: value.games.filter((id: unknown): id is string => typeof id === 'string').slice(0, KEPT_GAMES), ...(value.claim && { claim: value.claim }) };
    }
  } catch { /* A record that cannot parse is no seat. */ }
  return null;
}

export interface SeatOptions {
  storage: AccountStore;
  locks?: LockManager;
  random?: Pick<Crypto, 'getRandomValues'>;
  uuid?: () => string;
}

/** The seat record of one storage. Each read goes to the storage, so a change in another tab shows at once. */
export function guestSeats({ storage, locks = browserLocks(), random = crypto, uuid = () => crypto.randomUUID() }: SeatOptions) {
  // A failed write stays in memory until another tab changes the shared record.
  let memory: SeatRecord | null | undefined;
  let lastShared: string | null = null;
  const locked = <T>(run: () => T | Promise<T>) => accountLock(LOCK, locks, run);
  function record(): SeatRecord | null {
    try {
      const shared = storage.getItem(SEAT_STORE);
      if (shared !== lastShared) memory = undefined;
      lastShared = shared;
      return memory === undefined ? parse(shared) : memory;
    } catch { return memory ?? null; }
  }
  /** Write the record; false when the storage refuses it (the record then stays in memory). */
  function write(next: SeatRecord | null): boolean {
    try {
      // A tab with a memory copy must still be able to check the shared record.
      if (memory !== undefined && storage.getItem(SEAT_STORE) !== lastShared) throw new Error('The shared seat changed.');
      if (next) storage.setItem(SEAT_STORE, JSON.stringify(next)); else storage.removeItem(SEAT_STORE);
      if (JSON.stringify(parse(storage.getItem(SEAT_STORE))) !== JSON.stringify(next)) throw new Error('The seat record does not read back.');
      memory = undefined;
      return true;
    } catch { memory = next; return false; }
  }
  const seat = (): GuestSeat | null => { const value = record(); return value && 'key' in value ? value : null; };
  return {
    /** The stored seat, or null. */
    read: seat,
    /** True when the server refused this browser's key for this game and no new key was made since. */
    lost: (gameId: string) => { const value = record(); return !!value && 'lost' in value && value.games.includes(gameId); },
    /** True while the seat lives only in memory (a refused storage). */
    get unsaved() { return memory !== undefined && !!memory && 'key' in memory; },
    /** The seat of this browser. One lock for all tabs: two tabs make one key. `saved` is false when only memory keeps it. */
    ensure: () => locked(() => {
      const kept = seat();
      if (kept) return { seat: kept, saved: memory === undefined };
      const made: GuestSeat = { key: makeSeatKey(random), id: `guest-${uuid()}`, games: [] };
      const saved = write(made);
      return { seat: seat() ?? made, saved };
    }),
    /** Add a game of this seat (first in the list). */
    addGame: (gameId: string, key?: string) => locked(() => {
      const kept = seat();
      if (kept && (!key || kept.key === key) && !kept.games.includes(gameId)) write({ ...kept, games: [gameId, ...kept.games].slice(0, KEPT_GAMES) });
    }),
    beginClaim: (key: string, account: string, receipt: string | null) => locked(() => {
      const kept = seat();
      if (!kept || kept.key !== key || kept.claim && kept.claim.account !== account) return;
      if (kept.claim) return kept.claim;
      const claim = { account, receipt };
      const shared = parse(lastShared);
      const memoryOnly = memory !== undefined && !(shared && 'key' in shared && shared.key === key);
      const previous = memory;
      if (!write({ ...kept, claim }) && !memoryOnly) {
        memory = previous;
        throw new Error('The pending claim cannot save on this device.');
      }
      return claim;
    }),
    cancelClaim: (key: string, account: string) => locked(() => {
      const kept = seat();
      if (kept?.key === key && kept.claim?.account === account) {
        const { claim, ...rest } = kept;
        write(rest);
      }
    }),
    /** The server refused this key: drop it and keep the lost mark. Only the same key goes. A claim whose answer was lost
     *  keeps its key for its account, except with `claimed`: a new guest needs this browser, and the games are in the account. */
    drop: (key: string, claimed = false) => locked(() => {
      const kept = seat();
      if (kept?.key !== key || kept.claim && !claimed) return false;
      write({ lost: true, id: kept.id, games: kept.games });
      return true;
    }),
    /** The key moved to an account: remove the record. Only the same key goes. */
    clear: (key: string, id?: string) => locked(() => {
      const kept = record();
      if (kept && ('key' in kept ? kept.key === key : !!id && kept.id === id)) write(null);
    }),
  };
}
export type GuestSeats = ReturnType<typeof guestSeats>;

/**
 * The guest path's records (receipt, seat king, draft): the storage while it works, else memory for this visit. A
 * refused write must not stop a guest move, because the guest has no account to recover the game with.
 */
export function visitStorage(storage: AccountStore): AccountStore {
  const kept = new Map<string, string>();
  return {
    getItem(key) { if (kept.has(key)) return kept.get(key)!; try { return storage.getItem(key); } catch { return null; } },
    setItem(key, value) { try { storage.setItem(key, value); kept.delete(key); } catch { kept.set(key, value); } },
    removeItem(key) { kept.delete(key); try { storage.removeItem(key); } catch { /* The memory copy is gone. */ } },
  };
}
