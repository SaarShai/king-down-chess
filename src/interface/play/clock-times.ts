/** The exact times behind the clock of a match, for a drawing of it: `.play-clock` itself says them only in words, once a second. */
export interface ClockTimes {
  /** What is left of a quick turn, and of the match. A match has one of them, both or none. In milliseconds, not below 0. */
  turn?: number; match?: number;
  /** The whole of a quick turn. */
  period: number;
  /** The time runs now. */
  running: boolean;
}
interface Clock { eachTurn: boolean; initialMs: number; running: boolean; leftAt(now: number): number }
const readers = new WeakMap<Element, () => Clock | null>();
/** Ties the clock on the page to the clock that counts. */
export function tellTimes(node: Element, clock: () => Clock | null): void { readers.set(node, clock); }
/** A clock with a quick turn can bring the time of the match in `whole`. */
export function clockTimes(node: Element | null | undefined, now = performance.now()): ClockTimes | undefined {
  const clock = node && readers.get(node)?.(); if (!clock) return undefined;
  const left = (of: Clock) => Math.max(0, of.leftAt(now)), { whole } = clock as { whole?: Clock };
  return { ...clock.eachTurn ? { turn: left(clock), ...whole && { match: left(whole) } } : { match: left(clock) }, period: clock.initialMs, running: clock.running };
}
