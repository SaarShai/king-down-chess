import { dailyNumber, nextMidnight } from '../../puzzles/daily-calendar';
import { isComplete, PUZZLES_PER_SET, readDailySet } from '../../puzzles/daily-save';
import { watchDailyDate } from './day-change';

/** Install this small reader with Home. An upgraded save can be read before the offline worker takes control. */
export async function storedDailyProgress(now = new Date()) {
  const run = readDailySet(dailyNumber(now));
  if (!run) return;
  if (isComplete(run)) return { until: nextMidnight(now) };
  if (run.puzzleIndex > 0 || run.missed) return { label: `Seal ${run.puzzleIndex + 1} of ${PUZZLES_PER_SET}` };
}

/** Each Home refresh replaces the buttons. Stop the previous reader before attaching the next one. */
export function watchDailyProgress(modes: HTMLElement, button: HTMLButtonElement, description: HTMLElement, label?: string) {
  const original = description.textContent;
  let revision = 0;
  const mark = document.createElement('span'), note = document.createElement('span');
  mark.setAttribute('aria-hidden', 'true');
  note.className = 'home-tomorrow';
  note.textContent = 'New Daily puzzles tomorrow.';
  async function refresh() {
    const id = ++revision;
    const progress = label === undefined ? await storedDailyProgress() : { label };
    if (revision !== id) return;
    mark.remove(); note.remove();
    description.textContent = original;
    button.setAttribute('aria-describedby', description.id);
    if (progress?.until) {
      mark.className = 'home-daily-tick'; mark.id = ''; mark.textContent = '✓';
      button.append(mark); modes.append(note);
      description.textContent = 'Daily puzzles complete. ' + note.textContent;
    } else if (progress?.label) {
      mark.className = mark.id = 'home-daily-progress';
      mark.textContent = progress.label;
      button.append(mark);
      button.setAttribute('aria-describedby', `${description.id} ${mark.id}`);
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
