/**
 * Speed Play: the player's clock in a solo game against Bot Brain. No DOM and no storage; the caller passes `now`.
 *
 * Total time plus a Fischer increment, in the shape of `LiveClock` (src/online/deadline.ts): the player gains the
 * increment once per turn that ends (a Haste turn or a Beast chain is one turn). The first turn of each side is free:
 * the clock starts after both sides have played one turn. Only the player's clock exists; Bot Brain never bills the player.
 * The caller says when the clock runs (`setRunning`): only while the board takes the player's input.
 *
 * Quick turns (`eachTurn`) use the same clock with one difference: the end of a turn fills it again, and nothing is
 * saved up. What happens at zero is in time-up.ts: the move that stands on the board is played. On the page with the sword
 * they count from the first turn on (`start(false)`).
 *
 * Both at once (`whole`, only behind the switch of the new Home): each of the two runs as it does alone, over the same
 * thinking time. What runs out first counts: at zero of the turn the turn ends, at zero of the match the match is lost.
 */

/** The panel choices. Off is the default and means no clock. */
export type SpeedPreset = 'off' | 'turn30' | 'turn15' | 'fast' | 'standard' | 'long';
export const SPEED_PRESETS: readonly SpeedPreset[] = ['off', 'turn30', 'turn15', 'fast', 'standard', 'long'];
/**
 * `eachTurn`: the whole time comes back at each turn. Its increment equals its time: a version that does not know the
 * field reads a clock that gains that much each turn, so an old page can play the match on. The saved turn itself has only
 * its rest there.
 */
export interface ClockTime { initialMs: number; incrementMs: number; eachTurn?: true }
/** The timed presets. The labels avoid "Daily" and "Live": deadline.ts uses both as its speed names. */
export const SPEED_TIMES: Record<Exclude<SpeedPreset, 'off'>, ClockTime & { label: string; words: string }> = {
  turn30: { initialMs: 30_000, incrementMs: 30_000, eachTurn: true, label: '30 s', words: '30 s each turn' },
  turn15: { initialMs: 15_000, incrementMs: 15_000, eachTurn: true, label: '15 s', words: '15 s each turn' },
  fast: { initialMs: 180_000, incrementMs: 3_000, label: '3 min', words: '3 min + 3 s' },
  standard: { initialMs: 300_000, incrementMs: 5_000, label: '5 min', words: '5 min + 5 s' },
  long: { initialMs: 900_000, incrementMs: 10_000, label: '15 min', words: '15 min + 10 s' },
};
/** The times that can stand beside a quick turn. */
export type WholePreset = 'fast' | 'standard' | 'long';
export const isWholePreset = (value: unknown): value is WholePreset => isSpeedPreset(value) && value !== 'off' && !SPEED_TIMES[value].eachTurn;
/** The two sliders of "Your clock". Alone each is the old choice (`speed`); together the turn is `speed` and the match is `whole`. */
export interface ClockPair { turn: 'off' | 'turn15' | 'turn30'; match: 'off' | WholePreset }
export const pairOf = ({ speed = 'off', whole }: { speed?: SpeedPreset; whole?: WholePreset }): ClockPair =>
  speed === 'turn15' || speed === 'turn30' ? { turn: speed, match: whole ?? 'off' } : { turn: 'off', match: speed };
export const choiceOf = ({ turn, match }: ClockPair): { speed?: SpeedPreset; whole?: WholePreset } =>
  turn === 'off' ? match === 'off' ? {} : { speed: match } : { speed: turn, ...(match !== 'off' && { whole: match }) };
/** The panel line of a timed preset: the time, and what happens at zero. */
export const speedSentence = (preset: Exclude<SpeedPreset, 'off'>): string => {
  const { initialMs, incrementMs, eachTurn } = SPEED_TIMES[preset];
  return eachTurn ? `${initialMs / 1000} seconds for each turn. At zero, your move is played. No move? One second after zero, you lose.`
    : `${initialMs / 60_000} minutes for the match, plus ${incrementMs / 1000} seconds after each turn except your first. One second after zero, you lose.`;
};
/** The short rule under the choices. Off has none, and its line keeps its room. */
export const speedAtZero = (preset: SpeedPreset = 'off'): string =>
  preset === 'off' ? '' : SPEED_TIMES[preset].eachTurn ? 'No move? You lose 1s after zero.' : 'You lose 1s after zero.';
export const isSpeedPreset = (value: unknown): value is SpeedPreset => SPEED_PRESETS.includes(value as SpeedPreset);
/** The stored shape of a running solo clock, written to `kingdown.save`. */
export interface SoloClockState extends ClockTime { leftMs: number; started: boolean; /** The time of the match beside a quick turn. A version that does not know it plays on with the turn alone. */ whole?: SoloClockState }
/** The delay that the clock forgives before it ends the game. */
export const GRACE_MS = 1_000;
/** The low-time threshold: the larger of 10 s and 10% of the initial time (18 s, 30 s and 90 s for the presets). */
export const lowTimeMs = (initialMs: number): number => Math.max(10_000, 0.1 * initialMs);
/** The last seconds of a quick turn. */
export const LAST_SECONDS_MS = 5_000;
/** Below this, the display shows tenths. */
export const TENTHS_MS = 10_000;
/** The screen reader hears these two marks, and the timeout. */
export const ANNOUNCE_MS: readonly number[] = [30_000, 10_000];
/** The two marks of a quick turn. */
export const ANNOUNCE_TURN_MS: readonly number[] = [10_000, 5_000];

/** The state of a new game for a preset; null for Off. */
export function newClock(preset: SpeedPreset, whole?: WholePreset): SoloClockState | null {
  if (preset === 'off') return null;
  const { initialMs, incrementMs, eachTurn } = SPEED_TIMES[preset];
  return { initialMs, incrementMs, leftMs: initialMs, started: false, ...(eachTurn && { eachTurn }), ...(eachTurn && whole && { whole: newClock(whole)! }) };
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
  // An older version drops the field when it saves. No clock for the whole match gains all of its time each turn.
  const eachTurn = v.eachTurn === true || v.incrementMs === v.initialMs;
  return { initialMs: v.initialMs, incrementMs: v.incrementMs, leftMs: Math.min(v.initialMs + (eachTurn ? 0 : 3_600_000), Math.max(0, v.leftMs)), started: v.started, ...(eachTurn && { eachTurn }), ...wholeOf(eachTurn, v.whole) };
}
function wholeOf(eachTurn: boolean, value: unknown): { whole?: SoloClockState } { const whole = eachTurn ? readClock(value) : null; return whole && !whole.eachTurn ? { whole } : {}; }
/** The clock face: m:ss, or m:ss.t under 10 s (`tenths`; a quick turn counts whole seconds). Time rounds up, so 0:00 shows only at the end. */
export function clockFace(leftMs: number, tenths = true): string {
  const ms = Math.max(0, leftMs);
  if (tenths && ms < TENTHS_MS) { const n = Math.ceil(ms / 100); return `0:${String(Math.floor(n / 10)).padStart(2, '0')}.${n % 10}`; }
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
export interface ClockTick { leftMs: number; low: boolean; expired: boolean; crossed: number[]; /** The time of the match, when both run. */ whole?: ClockTick }

export class SoloClock {
  private left: number;
  private since: number | null = null;
  /** The time left at the last `tick`: it keeps each announce mark to one time. */
  private reported: number;
  readonly initialMs: number;
  readonly incrementMs: number;
  /** The time is for one turn, and each turn starts with all of it. */
  readonly eachTurn: boolean;
  /** The time of the match, when it stands beside a quick turn. */
  readonly whole?: SoloClock;
  started: boolean;
  /** `since` is the time of the last bill; null while the clock is paused. */
  constructor(state: SoloClockState) {
    this.initialMs = state.initialMs; this.incrementMs = state.incrementMs; this.left = this.reported = state.leftMs; this.started = state.started;
    this.eachTurn = state.eachTurn === true; if (state.whole) this.whole = new SoloClock(state.whole);
  }
  /** A rematch or retry starts with the full allowance and free opening of the match just played. */
  restart(): SoloClockState {
    return { initialMs: this.initialMs, incrementMs: this.incrementMs, leftMs: this.initialMs, started: false, ...(this.eachTurn && { eachTurn: true as const }), ...(this.whole && { whole: this.whole.restart() }) };
  }
  get running(): boolean { return this.since !== null; }
  /** From here the time is low. */
  get lowMs(): number { return this.eachTurn ? LAST_SECONDS_MS : lowTimeMs(this.initialMs); }
  /** The clock that runs out first at `now`: the one that a player must see. */
  first(now: number): SoloClock { return this.whole && this.whole.leftAt(now) < this.leftAt(now) ? this.whole : this; }
  /** The time of the match is over, and the match with it. A quick turn alone has no such end: its move is played. */
  lost(now: number): boolean { return this.whole ? this.whole.expired(now) : !this.eachTurn && this.expired(now); }
  /** The time left at `now`, not below -GRACE_MS. It can read below 0 inside the grace. */
  leftAt(now: number): number { return this.since === null ? this.left : Math.max(-GRACE_MS, this.left - Math.max(0, now - this.since)); }
  /** The stored state at `now`. Time inside the grace saves as 0. */
  state(now: number): SoloClockState { return { initialMs: this.initialMs, incrementMs: this.incrementMs, leftMs: Math.max(0, Math.round(this.leftAt(now))), started: this.started, ...(this.eachTurn && { eachTurn: true as const }), ...(this.whole && { whole: this.whole.state(now) }) }; }
  /** The clock is out of time: the grace is spent. */
  expired(now: number): boolean { return this.leftAt(now) <= -GRACE_MS; }
  /**
   * Bill the time since the last bill, up to the grace. A paused clock bills nothing. A quick turn stops at zero first:
   * its grace starts when the page has seen zero, so one slow frame on a weak phone never costs the match.
   */
  private bill(now: number): void {
    if (this.since === null) return;
    const left = this.leftAt(now);
    this.left = this.eachTurn && this.left > 0 ? Math.max(0, left) : left; this.since = now;
  }
  /**
   * Run or pause. The clock never runs before both sides have played one turn (`started`), and never after its end.
   * Returns whether the clock runs now.
   */
  setRunning(on: boolean, now: number): boolean {
    this.bill(now); this.whole?.setRunning(on, now);
    const run = on && this.started && !this.expired(now);
    if (run && this.since === null) this.since = now;
    else if (!run) this.since = null;
    return this.running;
  }
  /** From now, the player's thinking time counts. `whole` is false on a first turn: the time of a turn counts, and the time of the match waits until both sides have played one turn. */
  start(whole = true): void { this.started = true; if (whole) this.whole?.start(); }
  /** Another lineup is another first turn: a quick turn starts again with all of its time. */
  refill(now: number): void { if (!this.eachTurn) return; this.left = this.reported = this.initialMs; if (this.since !== null) this.since = now; }
  /**
   * The player's turn ends at `now`: bill, then add the increment once, however many actions the turn held. The first
   * turn earns no increment. The grace is forgiven: a turn that ends inside it starts from 0. Call it only when
   * `expired` is false. The clock pauses; the caller runs it again when the board takes input. A quick turn starts the
   * next one with its whole time: nothing is gained, also after a turn that ended at zero.
   */
  turnEnd(now: number): { gainedMs: number } {
    this.bill(now);
    this.since = null;
    if (this.eachTurn) { this.left = this.reported = this.initialMs; return this.whole?.turnEnd(now) ?? { gainedMs: 0 }; }
    if (!this.started) return { gainedMs: 0 };
    this.left = Math.max(0, this.left) + this.incrementMs; this.reported = this.left;
    return { gainedMs: this.incrementMs };
  }
  /** Bill and report. The announce marks are those that the time left passed since the last report or turn end. */
  tick(now: number): ClockTick {
    this.bill(now);
    const leftMs = this.left, before = this.reported, whole = this.whole?.tick(now);
    this.reported = leftMs;
    return { leftMs, low: leftMs <= this.lowMs, expired: this.expired(now), crossed: (this.eachTurn ? ANNOUNCE_TURN_MS : ANNOUNCE_MS).filter(mark => before > mark && leftMs <= mark), ...(whole && { whole }) };
  }
}
