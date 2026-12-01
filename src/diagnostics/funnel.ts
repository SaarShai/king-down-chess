/**
 * The count beacon of the invite loop (docs/specs/guest-friend-links, "Counts"): `land` from the invite landing, one
 * time for each device in a UTC day. The body holds the event and the source only: no account, game, seat key, path,
 * query or fragment. The device keeps its sent list in `kingdown.funnel.v1`; the list never leaves the device. No
 * beacon in the iOS app (docs/specs/ios-app/store-answers.md). The server stores a count only when its switch is on.
 */
import type { FunnelSource } from '../match/protocol';

export const FUNNEL_STORE = 'kingdown.funnel.v1';
export const FUNNEL_PATH = '/api/f';
/** The sent list keeps the marks of the last few days only. */
const KEPT_MARKS = 16;

export interface BeaconOptions {
  app: boolean;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  /** `navigator.sendBeacon`; a same-origin beacon. */
  send?: (url: string, body: string) => boolean;
  now?: () => number;
}

/** The UTC day, for example `2026-12-01`. */
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Send `land` for `source` one time in this UTC day. True when this call sent it. A device that cannot keep the list sends nothing. */
export function landBeacon(source: FunnelSource, { app, storage, send, now = Date.now }: BeaconOptions): boolean {
  try {
    if (app || !send) return false;
    const mark = `land:${source}:${utcDay(now())}`;
    let marks: string[] = [];
    try { const value = JSON.parse(storage.getItem(FUNNEL_STORE) ?? '[]'); if (Array.isArray(value)) marks = value.filter((item): item is string => typeof item === 'string'); } catch { /* A broken list starts again. */ }
    if (marks.includes(mark)) return false;
    // Write first: a device that cannot keep the list would send on each visit.
    storage.setItem(FUNNEL_STORE, JSON.stringify([mark, ...marks].slice(0, KEPT_MARKS)));
    return send(FUNNEL_PATH, JSON.stringify({ e: 'land', s: source, d: '' }));
  } catch { return false; }
}

/** The page's beacon: the website only, same origin, no credentials beyond the browser's own (the site sets no cookie). */
export function pageBeacon(source: FunnelSource, app: boolean): boolean {
  try {
    return landBeacon(source, { app, storage: localStorage, send: typeof navigator.sendBeacon === 'function' ? (url, body) => navigator.sendBeacon(url, body) : undefined });
  } catch { return false; }
}
