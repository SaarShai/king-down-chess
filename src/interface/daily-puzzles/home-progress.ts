import { dailyNumber, nextMidnight } from '../../puzzles/daily-calendar';
import { isComplete, loadDailyPuzzles, PUZZLES_PER_SET, readDailySet } from '../../puzzles/daily-save';
import { watchDailyDate } from './day-change';

/** Install this small reader with Home. An upgraded save can be read before the offline worker takes control. */
export async function storedDailyProgress(now = new Date()) {
  const number = dailyNumber(now), run = readDailySet(number);
  if (!run) {
    // Opening a set saves it before the first move. The active copy also covers gaps between visits.
    const previous = loadDailyPuzzles();
    if ((previous && previous.activeSetNumber < number) || (number > 1 && readDailySet(number - 1))) return { ready: true };
    return;
  }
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
  async function refresh() {
    const id = ++revision;
    const progress = label === undefined ? await storedDailyProgress() : { label };
    if (revision !== id) return;
    mark.remove(); note.remove();
    description.textContent = original;
    button.setAttribute('aria-describedby', description.id);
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
