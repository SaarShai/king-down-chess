import { SEAL_NUMERALS, setDateLabel, type DailyPuzzleState } from '../../puzzles/daily';
import type { dailyHistory } from '../../puzzles/daily-history';
import { el, viewId, type GauntletView } from '../gauntlet/view-types';
import { puzzleSheet } from '../play/journey';
import { button, closeX } from '../ui/kit.js';
import { sheetKeys } from './screens';
import './earlier.css';

function progress(state: DailyPuzzleState) {
  const group = el('span', 'kd-daily-small-seals');
  group.setAttribute('aria-hidden', 'true');
  SEAL_NUMERALS.forEach((numeral, index) => {
    const seal = el('span', 'kd-daily-small-seal', numeral);
    seal.dataset.status = state.results[index] ? 'solved' : state.puzzleIndex === index ? 'current' : 'next';
    group.append(seal);
  });
  return group;
}

/** One short list, newest first. From an earlier day it begins with today, so the way back is there. Only read more than a month of saves on request. */
export function renderEarlierSets(history: ReturnType<typeof dailyHistory>, current: number, selected: number | undefined,
  actions: { onPick(n: number): void; onBack(): void }): GauntletView<never> {
  const scrim = el('dialog', 'kd-gauntlet-scrim kd-daily-scrim');
  const root = el('section', 'kd-gauntlet-folio kd-daily-earlier');
  const title = el('h2', 'kd-gauntlet-title', 'Earlier sets');
  title.id = viewId('kd-earlier-title');
  const list = el('ol', 'kd-daily-dates');
  const back = closeX('Back to Daily', actions.onBack);
  const controls: HTMLButtonElement[] = [];
  const newest = selected === undefined ? current - 1 : current; let next = newest;
  const moreRow = el('li');
  const more = button('Show more', { onPress: () => {
    const index = controls.length;
    moreRow.remove();
    appendDates();
    controls[index].focus();
  } });
  moreRow.append(more);
  function appendDates(through = next) {
    const last = Math.max(1, Math.min(next - 30, through));
    for (; next >= last; next--) {
      const n = next, date = n === current ? 'Today' : setDateLabel(n), state = history.read(n);
      const solved = history.solved(n, state);
      const begun = state && (state.puzzleIndex || state.missed);
      const row = el('button', 'kd-daily-date');
      row.type = 'button';
      row.dataset.number = String(n);
      const detail = solved ? ', solved' : begun ? `, continue puzzle ${state.puzzleIndex + 1}` : '';
      row.setAttribute('aria-label', `Daily #${n}, ${date}${detail}`);
      row.append(el('b', '', '#' + n), el('span', '', date));
      if (solved) row.append(el('span', 'kd-daily-tick', '✓'));
      else if (begun) row.append(progress(state));
      row.addEventListener('click', () => actions.onPick(n));
      const item = el('li');
      item.append(row); list.append(item); controls.push(row);
    }
    if (next > 0) list.append(moreRow);
  }
  appendDates(selected);
  root.append(title, back, list);
  scrim.append(root);
  const stop = sheetKeys(scrim, () => next > 0 ? [...controls, more, back] : [...controls, back], actions.onBack);
  const target = controls[newest - (selected ?? 0)] ?? controls[0];
  const sheet = puzzleSheet(scrim, title.id, actions.onBack, () => target, stop);
  return { ...sheet, update() {}, focus() {
    sheet.focus();
    target?.scrollIntoView?.({ block: 'nearest' });
  } };
}
