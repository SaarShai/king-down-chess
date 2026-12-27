import { readLineup, SET_LINEUPS, type BotLineup } from './lineups';

/** Device only. Older clients replace the account settings with just the fields they know. */
export const LINEUPS_KEY = 'kingdown.lineups.v1';
export const LINEUP_LIMIT = 4;
export interface KeptLineup { slot: number; choice: BotLineup; name?: string }
export interface KeptLineups { rows: KeptLineup[]; start?: string }
export const lineupName = (row: KeptLineup, count: number) => row.name ?? (count > 1 ? `Your lineup ${row.slot}` : 'Your lineup');
export const NAME_LIMIT = 20;
const clean = (value: unknown) => typeof value === 'string'
  ? Array.from(value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim()).slice(0, NAME_LIMIT).join('').trim() : '';
export const isSet = (order: string) => SET_LINEUPS.some(item => item.order === order);

export function readLineups(raw: string | null): KeptLineups {
  const rows: KeptLineup[] = [];
  try {
    const value = JSON.parse(raw ?? 'null');
    if (!Array.isArray(value?.rows)) return { rows };
    for (const item of value.rows) {
      const slot = item?.slot, choice = readLineup(item?.choice);
      if (!Number.isInteger(slot) || slot < 1 || slot > LINEUP_LIMIT || !choice || isSet(choice.order)) continue;
      if (rows.some(row => row.slot === slot || row.choice.order === choice.order)) continue;
      const name = clean(item.name);
      rows.push({ slot, choice, ...name && { name } });
      if (rows.length === LINEUP_LIMIT) break;
    }
    const start = rows.some(row => row.choice.order === value.start) || isSet(value.start) ? value.start : undefined;
    return { rows, start };
  } catch { return { rows }; }
}

export function keptLineups(): KeptLineups {
  try { return readLineups(localStorage.getItem(LINEUPS_KEY)); }
  catch { return { rows: [] }; }
}

export type Edit =
  | { kind: 'save'; choice: BotLineup; restore?: KeptLineup; wasStart?: boolean }
  | { kind: 'rename'; order: string; name: string }
  | { kind: 'remove'; order: string }
  | { kind: 'start'; order?: string };
const unavailable = 'Storage unavailable';
/** Use the order the player saw. A stale Save in another tab must never turn into Remove. */
export function writeLineups(store: Pick<Storage, 'getItem' | 'setItem'>, edit: Edit): string {
  try {
    const book = readLineups(store.getItem(LINEUPS_KEY));
    const { rows } = book;
    if (edit.kind === 'save') {
      const choice = readLineup(edit.choice);
      if (!choice || isSet(choice.order)) return 'Invalid lineup';
      if (rows.some(row => row.choice.order === choice.order)) return '';
      if (rows.length === LINEUP_LIMIT) return 'Lineups full';
      let slot = edit.restore?.slot ?? 1;
      if (rows.some(row => row.slot === slot)) {
        slot = 1;
        while (rows.some(row => row.slot === slot)) slot++;
      }
      const name = clean(edit.restore?.name);
      rows.push({ slot, choice, ...name && { name } });
      rows.sort((a, b) => a.slot - b.slot);
      if (edit.wasStart && !book.start) book.start = choice.order;
    } else if (edit.kind === 'rename') {
      const row = rows.find(row => row.choice.order === edit.order);
      if (!row) return 'Lineup removed';
      const name = clean(edit.name);
      if (!name || row.name === name) return '';
      row.name = name;
    } else if (edit.kind === 'remove') {
      book.rows = rows.filter(row => row.choice.order !== edit.order);
      if (book.start === edit.order) delete book.start;
    } else {
      if (edit.order && !isSet(edit.order) && !rows.some(row => row.choice.order === edit.order)) return 'Lineup removed';
      book.start = edit.order;
    }
    store.setItem(LINEUPS_KEY, JSON.stringify(book));
    return '';
  } catch { return unavailable; }
}

/** Serialize simultaneous edits where supported. No match ever waits on storage. */
export async function editLineups(edit: Edit): Promise<string> {
  const apply = () => writeLineups(localStorage, edit);
  try {
    return await (navigator.locks ? navigator.locks.request(LINEUPS_KEY, apply) : apply());
  } catch { return unavailable; }
}

export function startingLineup(book = keptLineups()) {
  const order = book.start;
  return order && isSet(order) ? readLineup({ base: order, order }) : book.rows.find(row => row.choice.order === order)?.choice;
}
