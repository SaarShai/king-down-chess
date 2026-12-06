/**
 * Speed Play: the player's clock in a solo game against Bot Brain. No DOM and no storage; the caller passes `now`.
 *
 * Total time plus a Fischer increment, in the shape of `LiveClock` (src/online/deadline.ts): the player gains the
 * increment once per turn that ends (a Haste turn or a Beast chain is one turn). The first turn of each side is free:
 * the clock starts after both sides have played one turn. Only the player's clock exists; Bot Brain never bills the player.
 * The caller says when the clock runs (`setRunning`): only while the board takes the player's input.
 */

/** The panel choices. Off is the default and means no clock. */
export type SpeedPreset = 'off' | 'fast' | 'standard' | 'long';
export const SPEED_PRESETS: readonly SpeedPreset[] = ['off', 'fast', 'standard', 'long'];
export interface ClockTime { initialMs: number; incrementMs: number }
/** The timed presets. The labels avoid "Daily" and "Live": deadline.ts uses both as its speed names. */
export const SPEED_TIMES: Record<Exclude<SpeedPreset, 'off'>, ClockTime & { label: string; words: string }> = {
  fast: { initialMs: 180_000, incrementMs: 3_000, label: 'Fast', words: '3 min + 3 s' },
  standard: { initialMs: 300_000, incrementMs: 5_000, label: 'Standard', words: '5 min + 5 s' },
  long: { initialMs: 900_000, incrementMs: 10_000, label: 'Long', words: '15 min + 10 s' },
};
/** The panel line of a timed preset: "3 min, +3 s each turn. Only your clock runs." */
export const speedSentence = (preset: Exclude<SpeedPreset, 'off'>): string =>
  `${SPEED_TIMES[preset].initialMs / 60_000} min, +${SPEED_TIMES[preset].incrementMs / 1000} s each turn. Only your clock runs.`;
export const isSpeedPreset = (value: unknown): value is SpeedPreset => SPEED_PRESETS.includes(value as SpeedPreset);
/** The stored shape of a running solo clock, written to `kingdown.save`. */
export interface SoloClockState extends ClockTime { leftMs: number; started: boolean }
/** The delay that the clock forgives before it ends the game. */
export const GRACE_MS = 1_000;
/** The low-time threshold: the larger of 10 s and 10% of the initial time (18 s, 30 s and 90 s for the presets). */
export const lowTimeMs = (initialMs: number): number => Math.max(10_000, 0.1 * initialMs);
/** Below this, the display shows tenths. */
export const TENTHS_MS = 10_000;
/** The screen reader hears these two marks, and the timeout. */
export const ANNOUNCE_MS: readonly number[] = [30_000, 10_000];

/** The state of a new game for a preset; null for Off. */
export function newClock(preset: SpeedPreset): SoloClockState | null {
  if (preset === 'off') return null;
  const { initialMs, incrementMs } = SPEED_TIMES[preset];
  return { initialMs, incrementMs, leftMs: initialMs, started: false };
}
/** The preset that a stored clock belongs to, or null for a clock that is no preset. */
export const presetOf = (clock: ClockTime): Exclude<SpeedPreset, 'off'> | null =>
  (Object.keys(SPEED_TIMES) as Exclude<SpeedPreset, 'off'>[]).find(key => SPEED_TIMES[key].initialMs === clock.initialMs && SPEED_TIMES[key].incrementMs === clock.incrementMs) ?? null;
/** A stored clock, each field checked; anything else means no clock. A timed-out clock keeps 0. */
export function readClock(value: unknown): SoloClockState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Partial<Record<keyof SoloClockState, unknown>>;
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (!ok(v.initialMs) || !ok(v.incrementMs) || !ok(v.leftMs) || typeof v.started !== 'boolean') return null;
  if (v.initialMs <= 0 || v.initialMs > 6 * 3_600_000 || v.incrementMs < 0 || v.incrementMs > 600_000) return null;
  return { initialMs: v.initialMs, incrementMs: v.incrementMs, leftMs: Math.min(v.initialMs + 3_600_000, Math.max(0, v.leftMs)), started: v.started };
}
/** The clock face: m:ss, or m:ss.t under 10 s. Time rounds up, so 0:00 shows only at the end. */
export function clockFace(leftMs: number): string {
  const ms = Math.max(0, leftMs);
  if (ms < TENTHS_MS) { const tenths = Math.ceil(ms / 100); return `0:${String(Math.floor(tenths / 10)).padStart(2, '0')}.${tenths % 10}`; }
  const total = Math.ceil(ms / 1000), minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}
/** The words of a time for a screen reader: "1 minute 30 seconds". */
export function clockWords(leftMs: number): string {
  const total = Math.max(0, Math.ceil(leftMs / 1000)), minutes = Math.floor(total / 60), seconds = total % 60;
  const part = (n: number, unit: string) => n ? `${n} ${unit}${n === 1 ? '' : 's'}` : '';
  return [part(minutes, 'minute'), part(seconds, 'second')].filter(Boolean).join(' ') || '0 seconds';
}
/** The flash at a turn end: "+3". */
export const incrementFlash = (incrementMs: number): string => `+${Math.round(incrementMs / 1000)}`;

/** What `tick` reports. `crossed` lists the announce marks that this tick passed. */
export interface ClockTick { leftMs: number; low: boolean; expired: boolean; crossed: number[] }

export class SoloClock {
  private left: number;
  private since: number | null = null;
  /** The time left at the last `tick`: it keeps each announce mark to one time. */
  private reported: number;
  readonly initialMs: number;
  readonly incrementMs: number;
  started: boolean;
  /** `since` is the time of the last bill; null while the clock is paused. */
  constructor(state: SoloClockState) {
    this.initialMs = state.initialMs; this.incrementMs = state.incrementMs; this.left = this.reported = state.leftMs; this.started = state.started;
  }
  get running(): boolean { return this.since !== null; }
  /** The time left at `now`, not below -GRACE_MS. It can read below 0 inside the grace. */
  leftAt(now: number): number { return this.since === null ? this.left : Math.max(-GRACE_MS, this.left - Math.max(0, now - this.since)); }
  /** The stored state at `now`. Time inside the grace saves as 0. */
  state(now: number): SoloClockState { return { initialMs: this.initialMs, incrementMs: this.incrementMs, leftMs: Math.max(0, Math.round(this.leftAt(now))), started: this.started }; }
  /** The clock is out of time: the grace is spent. */
  expired(now: number): boolean { return this.leftAt(now) <= -GRACE_MS; }
  /** Bill the time since the last bill, up to the grace. A paused clock bills nothing. */
  private bill(now: number): void {
    if (this.since === null) return;
    this.left = this.leftAt(now); this.since = now;
  }
  /**
   * Run or pause. The clock never runs before both sides have played one turn (`started`), and never after its end.
   * Returns whether the clock runs now.
   */
  setRunning(on: boolean, now: number): boolean {
    this.bill(now);
    const run = on && this.started && !this.expired(now);
    if (run && this.since === null) this.since = now;
    else if (!run) this.since = null;
    return this.running;
  }
  /** Both sides have played one turn: from now, the player's thinking time counts. */
  start(): void { this.started = true; }
  /**
   * The player's turn ends at `now`: bill, then add the increment once, however many actions the turn held. The first
   * turn earns no increment. The grace is forgiven: a turn that ends inside it starts from 0. Call it only when
   * `expired` is false. The clock pauses; the caller runs it again when the board takes input.
   */
  turnEnd(now: number): { gainedMs: number } {
    this.bill(now);
    this.since = null;
    if (!this.started) return { gainedMs: 0 };
    this.left = Math.max(0, this.left) + this.incrementMs; this.reported = this.left;
    return { gainedMs: this.incrementMs };
  }
  /** Bill and report. The announce marks are those that the time left passed since the last report or turn end. */
  tick(now: number): ClockTick {
    this.bill(now);
    const leftMs = this.left, before = this.reported;
    this.reported = leftMs;
    return { leftMs, low: leftMs <= lowTimeMs(this.initialMs), expired: this.expired(now), crossed: ANNOUNCE_MS.filter(mark => before > mark && leftMs <= mark) };
  }
}
