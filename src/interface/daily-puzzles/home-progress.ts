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
  if (run.puzzleIndex > 0 || run.missed) return { label: `${run.puzzleIndex}/${PUZZLES_PER_SET}` };
}

/** The player has opened the Daily on this device: opening a set saves it. */
export const dailyOpened = () => loadDailyPuzzles() !== null;

/** The days in a row up to this day or the day before, from the saved sets. Opening a set carries the count over. */
export function storedDailyStreak(now = new Date()): number {
  const number = dailyNumber(now), live = [dateOfSet(number), dateOfSet(number - 1)];
  return Math.max(0, ...[loadDailyPuzzles(), readDailySet(number), number > 1 ? readDailySet(number - 1) : null]
    .map(run => run?.completedOnDate && live.includes(run.completedOnDate) ? run.streak : 0));
}

/**
 * The line under the mode buttons: the streak first, then the puzzles. A streak starts on the second day in a row,
 * and a set that is not finished yet asks the player to keep it. Without a streak the line is only about the puzzles.
 */
export function dailyLine(streak: number, progress: Awaited<ReturnType<typeof storedDailyProgress>>): { streak: string; puzzles: string } {
  const puzzles = progress?.until ? 'New Daily puzzles tomorrow.' : progress?.ready ? 'Three new puzzles are ready.' : '';
  if (streak < 2) return { streak: '', puzzles };
  return progress?.until ? { streak: `${streak}-day streak.`, puzzles }
    : { streak: `Keep your ${streak}-day streak.`, puzzles: progress?.ready ? 'Three new puzzles.' : '' };
}

/** Each Home refresh replaces the buttons. Stop the previous reader before attaching the next one. */
export function watchDailyProgress(modes: HTMLElement, button: HTMLButtonElement, description: HTMLElement, label?: string) {
  const original = description.textContent;
  let revision = 0;
  const mark = document.createElement('span'), note = document.createElement('span'), tally = document.createElement('b');
  mark.setAttribute('aria-hidden', 'true');
  note.className = 'home-tomorrow';
  async function refresh() {
    const id = ++revision;
    const progress = label === undefined ? await storedDailyProgress() : { label };
    if (revision !== id) return;
    mark.remove(); note.remove();
    description.textContent = original;
    const line = dailyLine(storedDailyStreak(), progress);
    tally.textContent = line.streak;
    note.replaceChildren(...[line.streak && tally, line.streak && line.puzzles && ' ', line.puzzles].filter(Boolean));
    if (note.childNodes.length) {
      // The dot says that puzzles wait; words under the buttons are for a streak and for tomorrow.
      if (line.streak || progress?.until) modes.append(note);
      description.textContent = [progress?.until ? 'Daily puzzles complete.' : progress?.ready ? '' : original?.replace(/\.?$/, '.'), note.textContent].filter(Boolean).join(' ');
    }
    if (progress?.ready || progress?.until) {
      mark.className = progress.ready ? 'home-daily-dot' : 'home-daily-tick';
      mark.id = ''; mark.textContent = progress.ready ? '' : '✓';
      button.append(mark);
    } else if (progress?.label) {
      // The tally stands beside the drawing, as on Learn, so the names under the drawings stay on one line.
      const score = button.querySelector('.home-learn-count') ?? Object.assign(document.createElement('span'), { className: 'home-learn-count' });
      mark.className = 'home-daily-progress'; mark.id = '';
      mark.textContent = progress.label;
      score.append(...button.querySelectorAll('svg'), mark);
      button.prepend(score);
      description.textContent = `${original?.replace(/\.?$/, '.')} ${progress.label.replace('/', ' of ')} solved.`;
    }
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
