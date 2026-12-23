import { dailyNumber, dateOfSet, nextMidnight } from '../../puzzles/daily-calendar';
import { isComplete, loadDailyPuzzles, PUZZLES_PER_SET, readDailySet } from '../../puzzles/daily-save';
import { loadProgress } from '../play/progress';
import { sealsEarned } from '../play/seals';
import { watchDailyDate } from './day-change';

/** Install this small reader with Home. An upgraded save can be read before the offline worker takes control. */
export async function storedDailyProgress(now = new Date()) {
  const number = dailyNumber(now), run = readDailySet(number);
  if (!run) {
    // Opening a set saves it before the first move. The active copy also covers gaps between visits.
    const previous = loadDailyPuzzles();
    if ((previous && previous.activeSetNumber < number) || (number > 1 && readDailySet(number - 1))) return { ready: true };
    // Never opened: say it after the first finished match or exercise, as a reason to come back.
    if (!previous && (loadProgress().games || sealsEarned())) return { ready: true };
    return;
  }
  if (isComplete(run)) return { until: nextMidnight(now) };
  if (run.puzzleIndex > 0 || run.missed) return { label: `Seal ${run.puzzleIndex + 1} of ${PUZZLES_PER_SET}` };
}

/** The days in a row up to this day or the day before, from the saved sets. Opening a set carries the count over. */
export function storedDailyStreak(now = new Date()): number {
  const number = dailyNumber(now), live = [dateOfSet(number), dateOfSet(number - 1)];
  return Math.max(0, ...[loadDailyPuzzles(), readDailySet(number), number > 1 ? readDailySet(number - 1) : null]
    .map(run => run?.completedOnDate && live.includes(run.completedOnDate) ? run.streak : 0));
}

/** Each Home refresh replaces the buttons. Stop the previous reader before attaching the next one. */
export function watchDailyProgress(modes: HTMLElement, button: HTMLButtonElement, description: HTMLElement, label?: string) {
  const original = description.textContent;
  let revision = 0;
  const mark = document.createElement('span'), note = document.createElement('span'), tally = document.createElement('span');
  mark.setAttribute('aria-hidden', 'true');
  note.className = 'home-tomorrow';
  tally.className = 'home-daily-streak';
  tally.setAttribute('aria-hidden', 'true');
  async function refresh() {
    const id = ++revision;
    const progress = label === undefined ? await storedDailyProgress() : { label };
    if (revision !== id) return;
    mark.remove(); note.remove(); tally.remove();
    description.textContent = original;
    button.setAttribute('aria-describedby', description.id);
    // A quiet number beside the name, from the second day in a row.
    const streak = storedDailyStreak();
    if (streak >= 2) {
      tally.textContent = String(streak);
      (button.querySelector('[data-button-label]') ?? button).append(tally);
    }
    if (progress?.ready || progress?.until) {
      mark.className = progress.ready ? 'home-daily-dot' : 'home-daily-tick';
      mark.id = ''; mark.textContent = progress.ready ? '' : '✓';
      note.textContent = progress.ready ? 'Three new puzzles are ready.' : 'New Daily puzzles tomorrow.';
      button.append(mark); modes.append(note);
      description.textContent = progress.ready ? note.textContent : 'Daily puzzles complete. ' + note.textContent;
    } else if (progress?.label) {
      mark.className = mark.id = 'home-daily-progress';
      mark.textContent = progress.label;
      button.append(mark);
      button.setAttribute('aria-describedby', `${description.id} ${mark.id}`);
    }
    if (streak >= 2) description.textContent += ` ${streak} days in a row.`;
  }
  const otherTab = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith('kingdown.dailyPuzzles.')) void refresh();
  };
  const stop = watchDailyDate(() => new Date(), refresh);
  globalThis.addEventListener?.('storage', otherTab);
  void refresh();
  return () => {
    revision++;
    stop();
    globalThis.removeEventListener?.('storage', otherTab);
  };
}
