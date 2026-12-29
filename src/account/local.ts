import type { Save } from '../screen/save';
import { AUTH_KEY, storedUserId } from './session';
import { clearProgress } from './progress-device';
import { replayReserve } from './replay-reserve';

/** The local keys move together. Each tab keeps the owner of the data that it loads. */
type LocalStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'>;
const LOCAL_KEYS = ['kingdown.save', 'kingdown.lessons', 'kingdown.sync'];
/** The shelf, scores and crowns are shared on the device. They do not move with the local game. */
export const MATCHES_KEY = 'kingdown.matches', SCORES_KEY = 'kingdown.rivals', CROWNS_KEY = 'kingdown.crowns';
export const KEPT_KEY = 'kingdown.save.kept', OFFERED_KEY = 'kingdown.save.kept-offered';
export const deletedAccountKey = (userId: string) => `kingdown.deleted-account.${userId}`;
const OWNER = 'kingdown.sync-owner', COPIES = 'kingdown.local.';
type LocalCopy = (string | null)[];
type Owner = { userId: string; restore?: LocalCopy; accounts?: string[] };
type Access = { userId: string | null; blocked: boolean; browser?: boolean; revision?: number };
/** Read only the time stored with this game, never a separate sync record. */
export function gameTime(save: { gameAt?: unknown } | null | undefined): number {
  const at = save?.gameAt;
  return typeof at === 'number' && Number.isFinite(at) && at >= 0 ? at : 0;
}
/** screen/save.ts `Save` fields of the saved game; account/sync.ts sends them as one section. */
export const GAME = ['back', 'fen', 'moves', 'white', 'black', 'link', 'daily', 'resigned', 'rules', 'staged', 'bot', 'edition', 'retry'] satisfies (keyof Save)[];
export const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]]));
/** JSON with sorted keys: the database reorders the keys of what it keeps. */
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);

/**
 * Before the game time moved into the save, only the sync record kept it. Take that time once, when
 * the record holds this exact game, no recovery step and a time above 0. Else the time stays unknown.
 */
function upgradeGameTime(store: LocalStore): void {
  // A storage failure must block writers until retry. Only malformed data leaves the time unknown.
  function read(key: string) {
    const raw = store.getItem(key);
    try { return JSON.parse(raw ?? 'null'); } catch { return null; }
  }
  const save = read(LOCAL_KEYS[0]);
  if (!save || typeof save !== 'object' || !Array.isArray(save.moves) || 'gameAt' in save || 'recovery' in save) return;
  const record = read(LOCAL_KEYS[2]);
  const old = record?.saved_game, at = gameTime({ gameAt: old?.at });
  if (!at || record.recovery !== undefined || canon(pick(save, GAME)) !== old.json) return;
  store.setItem(LOCAL_KEYS[0], JSON.stringify({ ...save, gameAt: at }));
}
const tabs = new WeakMap<LocalStore, Access>();
function checkedCopy(value: unknown): LocalCopy {
  if (!Array.isArray(value) || value.length !== LOCAL_KEYS.length || !value.every(s => s === null || typeof s === 'string')) throw new Error('Unreadable local copy.');
  return value;
}
const ownerOf = (store: Pick<LocalStore, 'getItem'>): Owner | null => {
  const owner = JSON.parse(store.getItem(OWNER) ?? 'null');
  if (owner !== null && (typeof owner.userId !== 'string' || !owner.userId)) throw new Error('Unknown save owner.');
  if (owner?.restore != null) checkedCopy(owner.restore);
  return owner;
};

/** Only the identity is needed here. An unreadable or contradictory session cannot claim the guest slot. */
function browserPlayer(store: LocalStore): string {
  const raw = store.getItem(AUTH_KEY);
  if (raw === null) return 'anonymous';
  const session = JSON.parse(raw), id = session?.user?.id, subject = storedUserId(raw);
  if (typeof id !== 'string' || !id || id === 'anonymous' || typeof session?.access_token !== 'string' || !session.access_token || subject && subject !== id) throw new Error('Unknown player.');
  return id;
}

/** Before either page reads a board, and again on a session change. A stale tab must never reselect its old account. */
export function openLocalPlayer(): boolean {
  let access: Access | undefined, wasOpen = false;
  try {
    const store = localStorage;
    access = localAccess(store);
    wasOpen = !access.blocked;
    access.browser = true;
    if (canWriteLocal(store)) return false;
    return selectLocal(store, browserPlayer(store), () => {});
  } catch {
    if (access) {
      access.blocked = true;
      if (wasOpen) access.revision = (access.revision ?? 0) + 1;
    }
    return wasOpen; // Clear a former player's board even if this player's copy is unavailable.
  }
}

/** A storage event can arrive before the account client loads. The back button may revive a suspended page. */
export function watchLocalPlayer(changed: () => void): void {
  const update = () => { if (openLocalPlayer()) changed(); };
  window.addEventListener('storage', event => { if (event.key === AUTH_KEY || event.key === null) update(); });
  window.addEventListener('pageshow', update);
}

/** A delayed board or Bot reply may finish even after two players switch back to the same account. */
export function playerRevision(): number {
  try { return tabs.get(localStorage)?.revision ?? 0; } catch { return 0; }
}

// Pending device writes belong only to the account that produced them. Let a failed read propagate.
export const deviceOwner = (store: Pick<LocalStore, 'getItem'>) => ownerOf(store)?.userId ?? null;

/** The shelf keeps device totals. Only a replay with this account's profile belongs to it. */
function removeProfileMatches(store: LocalStore, profile: string): void {
  const raw = store.getItem(MATCHES_KEY);
  if (!raw) return;
  let shelf: { matches?: { save?: { archive?: { profile?: string } } }[] };
  try { shelf = JSON.parse(raw); } catch { return; }
  if (!Array.isArray(shelf?.matches)) return;
  const matches = shelf.matches.filter(match => match?.save?.archive?.profile !== profile);
  if (matches.length !== shelf.matches.length && store.getItem(MATCHES_KEY) === raw)
    store.setItem(MATCHES_KEY, JSON.stringify({ ...shelf, matches }));
}

/** Remove only the deleted account's local copy. Anonymous play and other accounts stay. */
export function clearDeletedAccount(store: LocalStore, userId: string): void | Promise<void> {
  const owner = ownerOf(store);
  // A device can record full matches with cloud progress off. Only a positive match
  // to the deleted account's local profile lets us remove that last game.
  const profile = store.getItem('kingdown.replay-profile.' + userId);
  if (profile) removeProfileMatches(store, profile);
  if (profile && (!owner || owner.userId === 'anonymous')) {
    const current = store.getItem(LOCAL_KEYS[0]);
    let linked = false;
    try { linked = JSON.parse(current ?? 'null')?.archive?.profile === profile; }
    catch { /* An unreadable game does not establish ownership. */ }
    if (linked && store.getItem(LOCAL_KEYS[0]) === current) store.removeItem(LOCAL_KEYS[0]);
  }
  if (owner?.userId === userId) {
    for (const key of LOCAL_KEYS) store.removeItem(key);
    // Keep the old deletion rule only for a single-owner store outside the shared browser flow.
    if (!owner.accounts && !tabs.get(store)?.browser)
      for (const key of [MATCHES_KEY, SCORES_KEY, CROWNS_KEY]) store.removeItem(key);
    // Keep the account-switch path, without the deleted identity or its pending restore.
    const restore = JSON.parse(store.getItem(COPIES + 'anonymous') ?? 'null');
    store.setItem(OWNER, JSON.stringify({ userId: 'anonymous', restore, accounts: owner.accounts?.filter(id => id !== userId) }));
    const access = tabs.get(store);
    if (access?.browser) access.blocked = true; else tabs.delete(store);
    recover(store);
  } else if (owner?.accounts?.includes(userId)) {
    store.setItem(OWNER, JSON.stringify({ ...owner, accounts: owner.accounts.filter(id => id !== userId) }));
  }
  // Copies without an owner predate account tracking and stay anonymous.
  for (const key of [KEPT_KEY, OFFERED_KEY]) {
    if (store.getItem(key + '.owner') === userId) {
      store.removeItem(key); store.removeItem(key + '.owner');
    }
  }
  store.removeItem(COPIES + userId);
  clearProgress(store, userId);
  for (const prefix of ['kingdown.account-command.', 'kingdown.account-game.', 'kingdown.replay-profile.', 'kingdown.replay-last.']) store.removeItem(prefix + userId);
  for (let i = store.length - 1; i >= 0; i--) {
    const key = store.key(i);
    if (key && ['kingdown.pending-replay.', 'kingdown.people-draft.', 'kingdown.people-king.', 'kingdown.people-seen.', 'kingdown.invite-seen.'].some(prefix => key.startsWith(prefix + userId + '.'))) store.removeItem(key);
  }
  if (profile) return replayReserve(userId)?.clear();
}

/** Only a cloud receipt for these exact bytes makes a copy safe to remove. */
function confirmed(raw: string): boolean {
  try {
    const copy: LocalCopy = JSON.parse(raw);
    return Array.isArray(copy) && copy.length === LOCAL_KEYS.length
      && JSON.parse(copy[2] ?? 'null')?.confirmed === JSON.stringify(copy.slice(0, 2));
  } catch { return false; }
}

/** Finish a pending key change before the page can read or write any of its data. */
function recover(store: LocalStore): Owner | null {
  let owner = ownerOf(store);
  if (owner?.restore) {
    for (const [i, key] of LOCAL_KEYS.entries()) {
      const raw = owner.restore[i];
      if (raw == null) store.removeItem(key); else store.setItem(key, raw);
    }
    owner = { userId: owner.userId, accounts: owner.accounts };
    store.setItem(OWNER, JSON.stringify(owner));
  }
  return owner;
}

/** Capture once per tab, before its game or lesson list loads. A failed restore or time write keeps writes closed. */
export function localAccess(store: LocalStore): Access {
  let access = tabs.get(store);
  if (!access) {
    access = { userId: null, blocked: true };
    tabs.set(store, access);
    try {
      access.userId = recover(store)?.userId ?? null;
      upgradeGameTime(store);
      access.blocked = false;
    } catch { /* Account selection retries the restore or time write. */ }
  }
  return access;
}

/** Check the shared owner on every write, including writes before an auth event reaches this tab. */
export function canWriteLocal(store: LocalStore): boolean {
  const access = localAccess(store);
  try {
    const owner = ownerOf(store);
    return !access.blocked && !owner?.restore && access.userId === (owner?.userId ?? null)
      && (!access.browser || (access.userId ?? 'anonymous') === browserPlayer(store));
  } catch { return false; }
}

/** Select and upgrade local data before a page read or sync stamp. A failed selection keeps writers closed. */
export function selectLocal(store: LocalStore, userId: string, beforeArchive: () => void): boolean {
  const access = localAccess(store), shown = access.userId, blocked = access.blocked;
  if (access.browser && userId !== browserPlayer(store)) throw new Error('The player changed.');
  access.blocked = true;
  const pending = !!ownerOf(store)?.restore;
  // The current page used to save without an owner. Keep those bytes on this device, never import them into a visitor's account.
  const owner = recover(store) ?? (access.browser && userId !== 'anonymous' ? { userId: 'anonymous' } : null);
  if (owner && owner.userId !== userId) {
    const restore = checkedCopy(JSON.parse(store.getItem(COPIES + userId) ?? '[null,null,null]'));
    upgradeGameTime(store); // Retry a failed startup time write before the archive stamp.
    beforeArchive();
    const copy = JSON.stringify(LOCAL_KEYS.map(key => store.getItem(key)));
    if (access.browser && (userId !== browserPlayer(store) || (deviceOwner(store) ?? 'anonymous') !== owner.userId)) throw new Error('The player changed.');
    store.setItem(COPIES + owner.userId, copy);
    // Unknown or changed copies stay. Only confirmed copies count toward the limit.
    const accounts = [userId, owner.userId, ...(owner.accounts ?? [])].filter((id, i, all) => all.indexOf(id) === i);
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith(COPIES) && !accounts.includes(key.slice(COPIES.length))) accounts.push(key.slice(COPIES.length));
    }
    let count = 0;
    const keep = accounts.filter(id => {
      const raw = store.getItem(COPIES + id);
      if (raw === null) return id === userId;
      if (id === 'anonymous' || !confirmed(raw) || ++count <= 3) return true;
      store.removeItem(COPIES + id);
      return false;
    });
    store.setItem(OWNER, JSON.stringify({ userId, restore, accounts: keep }));
    recover(store);
  } else if (!owner) {
    store.setItem(OWNER, JSON.stringify({ userId }));
  }
  upgradeGameTime(store);
  const switched = pending || blocked || !!owner && shown !== userId;
  if (switched) access.revision = (access.revision ?? 0) + 1;
  access.userId = userId;
  access.blocked = false;
  return switched;
}
