import type { Options } from '../../match/setup';

/** Use the same mode names on the invitation and on Home. */
export function rulesWords(options: Options | null) {
  return options?.kingPowers ? options.cards ? 'With powers and cards' : 'With powers' : options?.cards ? 'With cards' : 'Pieces only';
}

/**
 * The time words of a game against a person (runs/people/people-spec.md section 4, "Time words", in the design
 * project). The controller gives milliseconds; the screens say them with these words.
 */
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The time that is left: "{n} days {h} hours" from 2 days ("{n} days" when the hours are 0), "1 day", "{n} hours" under 24 hours,
 * "less than 1 hour". It rounds down. `short` (the Home rows, the invite line and the game header) gives the nearest whole day from 2 days:
 * at most 12 hours over the true time.
 */
export function timeWords(ms: number, short = false): string {
  if (ms >= 2 * DAY && short) return `${Math.round(ms / DAY)} days`;
  if (ms >= 2 * DAY) { const hours = Math.floor(ms % DAY / HOUR); return `${Math.floor(ms / DAY)} days${hours ? ' ' + count(hours, 'hour', 'hours') : ''}`; }
  if (ms >= DAY) return '1 day';
  if (ms >= HOUR) return count(Math.floor(ms / HOUR), 'hour', 'hours');
  return 'less than 1 hour';
}
/**
 * The exact time left on the game screen: days and hours, then hours and minutes, then minutes. It rounds down.
 * `short` is for the eye ("2d 14h"), `full` for a screen reader, and `next` is the time until these words change.
 */
export function timeLeft(ms: number): { short: string; full: string; next: number } {
  const days = Math.floor(ms / DAY), hours = Math.floor(ms / HOUR), minutes = Math.floor(ms / MINUTE);
  const parts = (days ? [[days, 'day'], [hours % 24, 'hour']] : hours ? [[hours, 'hour'], [minutes % 60, 'minute']] : [[minutes, 'minute']]) as [number, string][];
  const shown = parts.filter(([n]) => n > 0);
  return { short: shown.map(([n, unit]) => n + unit[0]).join(' ') || '<1m',
    full: shown.map(([n, unit]) => count(n, unit, unit + 's')).join(' ') || 'less than 1 minute',
    next: ms % (days ? HOUR : MINUTE) + 1 };
}
/** The time since a move, for "Moved {time} ago": minutes, hours or days. */
export function agoWords(ms: number): string {
  if (ms >= DAY) return count(Math.floor(ms / DAY), 'day', 'days');
  if (ms >= HOUR) return count(Math.floor(ms / HOUR), 'hour', 'hours');
  return count(Math.max(1, Math.floor(ms / MINUTE)), 'minute', 'minutes');
}
/** The last 24 hours of a move show in rust. */
export const urgent = (ms: number) => ms < DAY;
