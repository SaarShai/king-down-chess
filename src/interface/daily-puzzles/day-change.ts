import { dailyNumber, nextMidnight } from '../../puzzles/daily-calendar';

/** One alarm at local midnight. Recheck the clock when a page returns from sleep or travel. */
export function watchDailyDate(now: () => Date, changed: () => void) {
  let number = dailyNumber(now()), timer: ReturnType<typeof setTimeout> | undefined;
  function check() {
    clearTimeout(timer);
    if (document.hidden) return;
    const date = now(), current = dailyNumber(date);
    timer = setTimeout(check, Math.max(1, nextMidnight(date) - date.getTime()));
    if (current === number) return;
    number = current;
    changed();
  }
  document.addEventListener('visibilitychange', check);
  globalThis.addEventListener?.('focus', check);
  globalThis.addEventListener?.('pageshow', check);
  check();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
    globalThis.removeEventListener?.('focus', check);
    globalThis.removeEventListener?.('pageshow', check);
  };
}
