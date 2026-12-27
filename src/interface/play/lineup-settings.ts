import { editLineups, keptLineups, lineupName, LINEUP_LIMIT, startingLineup, type Edit, type KeptLineup } from './kept-lineups';
import { SET_LINEUPS, type BotLineup } from './lineups';

export const PIECES: Record<string, string> = { A: 'Archer', B: 'Bishop', G: 'Guard', K: 'King', L: 'Paladin', M: 'Maester', N: 'Knight', O: 'Ogre', Q: 'Queen', R: 'Rook', S: 'Beast' };
export const figureName = (letter: string) => letter === 'K' ? 'king-spirit' : PIECES[letter].toLowerCase();
const pieces = (order: string) => [...order].map(letter => PIECES[letter]).join(', ');
export const START = 'Start new Bot matches with';
export const EMPTY = 'Shuffle or swap pieces to save a lineup.';
export type LineupChanged = (start: BotLineup | undefined, different: boolean) => void;
export interface Action { id: string; text: string; name?: string; press(): void }
interface Row { title: string; order?: string; on?: boolean; choose?: Action; remove?: Action; rename?(name: string): void }

/** Both Settings menus keep one Undo in the removed row. It cannot replace a newer starting choice. */
export function lineupSettings(candidate: BotLineup | undefined, changed: LineupChanged, report: (message: string) => void, pick?: { order: string; load(order: string): void }) {
  let undo: { row: KeptLineup; wasStart: boolean } | undefined, error = '';
  async function apply(edit: Edit, message: string, removed?: KeptLineup) {
    const before = keptLineups();
    error = await editLineups(edit);
    if (!error) {
      const book = keptLineups();
      if (removed) undo = { row: removed, wasStart: before.start === removed.choice.order };
      else if (edit.kind === 'save') undo = undefined;
      changed(startingLineup(book), book.start !== before.start);
    }
    report(error || message);
  }
  return () => {
    const { rows, start } = keptLineups();
    const removed = undo && !rows.some(row => row.slot === undo!.row.slot) ? undo : undefined;
    const slots = [...rows];
    if (removed) slots.push(removed.row);
    slots.sort((a, b) => a.slot - b.slot);
    const action = (order: string, title: string, id: string) => ({
      id, text: title, name: `${title}, ${pieces(order)}. ${pick ? 'Load lineup' : 'Start new Bot matches with this lineup'}`,
      press: () => pick ? pick.load(order) : void apply({ kind: 'start', order }, `${title} selected`),
    });
    const last = !pick && (slots.length || start) ? { id: 'last', text: 'Last choice', press: () => void apply({ kind: 'start' }, 'Using the last choice') } : undefined;
    const items: Row[] = slots.map(row => {
      const { choice, slot } = row, { order } = choice, title = lineupName(row, slots.length), id = 'remove-' + slot;
      if (removed?.row === row) return {
        title: `${title} removed`,
        remove: { id, text: 'Undo', name: `Undo removal of ${title}`,
          press: () => void apply({ kind: 'save', choice, restore: row, wasStart: removed.wasStart }, `${title} restored`) },
      };
      return {
        title, order, on: order === (pick?.order ?? start), choose: action(order, title, 'start-' + slot),
        rename: (name: string) => void apply({ kind: 'rename', order, name }, 'Lineup renamed'),
        remove: { id, text: `Remove ${title}`, press: () => void apply({ kind: 'remove', order }, `${title} removed. Undo available`, row) },
      };
    });
    if (candidate && !removed && rows.length < LINEUP_LIMIT && !rows.some(row => row.choice.order === candidate.order)) {
      const title = 'Save this lineup';
      items.push({ title, order: candidate.order, choose: { id: 'save', text: title, name: `${title}, ${pieces(candidate.order)}`,
        press: () => void apply({ kind: 'save', choice: candidate }, 'Lineup saved') } });
    }
    const presets = SET_LINEUPS.map(({ name, order }, i): Row => ({
      order, title: name, on: order === (pick?.order ?? start), choose: action(order, name, 'set-' + i),
    }));
    return { items, last, start, error, presets };
  };
}
