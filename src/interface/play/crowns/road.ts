import { CROWNS_KEY, deviceOwner } from '../../../account/local';
/**
 * The six crowns: which kings you have beaten in a match with king powers, and which one waits for you. On this device only,
 * under one key of its own. A saved game does not change. No DOM.
 */
import { KINGS, type KingName } from '../../../rules/engine';
import type { KingChoice } from '../../../rules/rules';
import { DEFAULT_OPTIONS, kingChoices } from '../new-game';
import { loadProgress } from '../progress';
import { hasCards, type GameType } from '../saved';
import { kingLabel } from '../texts';

/** The order in which the kings wait, each with the power that he plays first. */
export const ROAD: readonly KingChoice[] = [
  { king: 'Mud', power: 'March' }, { king: 'Stratus', power: 'Flight' }, { king: 'Spirit', power: 'HolyLight' },
  { king: 'Frost', power: 'IceWall' }, { king: 'Flame', power: 'Strike' }, { king: 'Shadow', power: 'Darkness' },
];
/** One crown, with the power that its king had and the time of the match that won it (result-mark.ts). */
export interface Won extends KingChoice { at: number }
interface Count { times: number; at: number }
type Counts = Partial<Record<KingName, Count>>;
export type Award = { king: KingName; ghost: boolean };
interface Crowns {
  won: readonly Won[];
  /** The Bot king that you chose yourself. He stays until a match against him ends. */
  rival?: KingChoice;
  /** True: the crowns gave your King Holy Light. False: you have picked a king or a power since (`ownKing`). */
  holy?: boolean;
  /** How often in a row each king has beaten you while he still wears his crown, and the last time (ease.ts). */
  lost?: Counts;
  /** Repeat wins never add a real crown or change who waits. */
  ghosts?: Counts;
}

/** The crowns are in the game (KD-2026-12-25-SIX-CROWNS). ?crowns=0 shows the game without them, and then nothing is read or saved.
 *  This tab remembers that (the Gauntlet and Sign in open other addresses), until ?crowns=1. */
export function crownsOn(): boolean {
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('crowns');
  try {
    if (asked) globalThis.sessionStorage?.setItem(CROWNS_KEY, asked);
    return (asked ?? globalThis.sessionStorage?.getItem(CROWNS_KEY)) !== '0';
  } catch { return asked !== '0'; }
}
export { CROWNS_KEY };
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };
/** The crowns when the device refused to keep them (no room, or storage is off): they live until the page closes. */
type Change = (now: Crowns) => Crowns;
const pending: Change[] = [];
let unsaved: Crowns | undefined;
let lastStore: Store | undefined, lastOwner: string | null | undefined;
function resetPending() { pending.length = 0; unsaved = undefined; }
export const crownsUnsaved = () => !!unsaved;

const choiceOf = (value: unknown): KingChoice | undefined => {
  const { king, power } = (value ?? {}) as Partial<KingChoice>;
  return king && power && Object.hasOwn(KINGS, king) && KINGS[king].includes(power) ? { king, power } : undefined;
};
function counts(data?: Counts): Counts | undefined {
  const kept: Counts = {};
  for (const { king } of ROAD) {
    const entry = data?.[king];
    if (entry && Number.isSafeInteger(entry.times) && entry.times > 0 && Number.isSafeInteger(entry.at))
      kept[king] = { times: entry.times, at: entry.at };
  }
  return Object.keys(kept).length ? kept : undefined;
}
function parse(raw: string | null): Crowns {
  try {
    const data = JSON.parse(raw ?? 'null') as Partial<Crowns> | null, won: Won[] = [];
    for (const entry of Array.isArray(data?.won) ? data.won : []) {
      const choice = choiceOf(entry);
      if (choice && Number.isSafeInteger(entry.at) && !won.some(w => w.king === choice.king)) won.push({ ...choice, at: entry.at });
    }
    const ghosts = counts(data?.ghosts);
    if (ghosts) for (const { king } of ROAD) {
      if (ghosts[king] && !won.some(w => w.king === king && w.at < ghosts[king]!.at)) delete ghosts[king];
    }
    return { won, rival: choiceOf(data?.rival), lost: counts(data?.lost), ghosts, ...(typeof data?.holy === 'boolean' && { holy: data.holy }) };
  } catch { return { won: [] }; }
}
// Replay only this tab's changes on top of the latest record. Replacing the record with a
// snapshot from before a quota failure would erase awards another tab earned meanwhile.
function current(store: Store | undefined): Crowns | undefined {
  if (lastStore !== store) {
    resetPending();
    lastStore = store;
    lastOwner = undefined;
  }
  if (!store) return;
  let raw: string | null;
  try {
    const owner = deviceOwner(store);
    if (lastOwner !== owner) resetPending();
    lastOwner = owner;
    raw = store.getItem(CROWNS_KEY);
  } catch { return; }
  return pending.reduce((now, apply) => apply(now), parse(raw));
}
function read(store: Store | undefined): Crowns {
  return crownsOn() ? current(store) ?? unsaved ?? { won: [] } : { won: [] };
}
function change(next: Change, store: Store | undefined) {
  const latest = current(store);
  const crowns = next(latest ?? unsaved ?? { won: [] });
  if (latest && store) {
    try {
      store.setItem(CROWNS_KEY, JSON.stringify(crowns));
      resetPending();
      return;
    } catch { /* Retry these changes on the next write. */ }
  }
  pending.push(next);
  unsaved = crowns;
}

export const crownsWon = (store = local()): readonly Won[] => read(store).won;
/** The stored result identifies this match across reloads. The ordinary score also includes battles and games without powers. */
function award({ won, ghosts }: Crowns, at: number): Award | undefined {
  const real = won.find(w => w.at === at);
  if (real) return { king: real.king, ghost: false };
  const repeat = won.find(w => ghosts?.[w.king]?.at === at);
  if (repeat) return { king: repeat.king, ghost: true };
}
export const crownAt = (at: number, store = local()) => award(read(store), at);
export function crownWins(store = local()): Partial<Record<KingName, number>> {
  const { won, ghosts } = read(store);
  return Object.fromEntries(won.map(({ king }) => [king, 1 + (ghosts?.[king]?.times ?? 0)]));
}

/** Keep the first power and time for each king, and only the number and latest time of his ghosts. */
export function endRival({ king, power }: KingChoice, win: boolean, at: number, store = local()): Award | undefined {
  if (!crownsOn()) return;
  const now = read(store), previous = award(now, at);
  if (previous) return previous;
  if (!win && now.rival?.king !== king) return;
  change(now => {
    if (award(now, at)) return now;
    if (now.rival?.king === king) delete now.rival;
    if (!win) return now;
    const real = now.won.find(w => w.king === king), last = now.ghosts?.[king];
    if (!real) return { ...now, won: [...now.won, { king, power, at }] };
    if (at <= (last?.at ?? real.at)) return now;
    return { ...now, ghosts: { ...now.ghosts, [king]: { times: (last?.times ?? 0) + 1, at } } };
  }, store);
  return crownAt(at, store);
}
/** He has beaten you, and he still wears his crown. The same match counts once. */
export function countLoss(king: KingName, at: number, store = local()) {
  if (!crownsOn()) return;
  const { won, lost } = read(store);
  if (won.some(w => w.king === king) || lost?.[king]?.at === at) return;
  change(now => now.won.some(w => w.king === king) || (now.lost?.[king]?.at ?? -1) >= at ? now : ({ ...now, lost: { ...now.lost, [king]: { times: (now.lost?.[king]?.times ?? 0) + 1, at } } }), store);
}
/** Losses in a row to him. None as soon as his crown is yours. */
export const lossesTo = (king: KingName, store = local()): number => { const { won, lost } = read(store); return won.some(w => w.king === king) ? 0 : lost?.[king]?.times ?? 0; };
export function chooseRival({ king, power }: KingChoice, store = local()) { if (crownsOn()) change(now => ({ ...now, rival: { king, power } }), store); }

/** The first king who still wears his crown. `cards`: the first one who can play with cards. */
export function nextKing(cards: boolean, store = local()): KingChoice | undefined {
  if (!crownsOn()) return;
  const { won } = read(store), legal = cards ? kingChoices('both') : ROAD;
  return ROAD.find(({ king, power }) => !won.some(w => w.king === king) && legal.some(c => c.king === king && c.power === power));
}
/** The Bot king of the next match: your own choice, else the next king with a crown. With cards, the kings who can play with
 *  them come first, also before your choice. Nobody: you have all six crowns. */
export function waitingRival(setup: GameType, store = local()): KingChoice | undefined {
  if (!crownsOn()) return;
  const { rival } = read(store), able = rival && (!hasCards(setup) || kingChoices('both').some(c => c.king === rival.king));
  return (able ? rival : undefined) ?? nextKing(hasCards(setup), store) ?? rival ?? nextKing(false, store);
}

/** A newcomer starts with Holy Light until choosing a king or power. This default lives with the crowns. */
export function ownKing(kept: KingChoice | null, store = local()): KingChoice | null {
  const usual = DEFAULT_OPTIONS.king!;
  if (!crownsOn() || kept && (kept.king !== usual.king || kept.power !== usual.power)) return kept;
  const { powers, cards, hasPlayedPowersOrCards } = loadProgress(store, ''), { holy } = read(store); // An older version kept only the last mark.
  if (!(holy ?? !(powers || hasPlayedPowersOrCards && !cards))) return kept;
  if (!holy) change(now => ({ ...now, holy: true }), store);
  return { king: 'Spirit', power: 'HolyLight' };
}
export function ownPicked(store = local()) { if (crownsOn()) change(now => ({ ...now, holy: false }), store); }

/** The line under the two kings on Home. Silence when you have his crown. */
export function rivalWords(king: KingName, store = local()): string {
  const { won } = read(store), name = kingLabel(king, 1);
  if (!crownsOn() || won.some(w => w.king === king)) return '';
  return won.length && nextKing(false, store)?.king === king ? `The ${name} is next.` : `Beat the ${name}. Win his crown.`;
}
