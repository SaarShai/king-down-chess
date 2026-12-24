import type { Board } from '../board-api';
import type { BoardStyle } from './saved';

/** Only Painted needs a different table. All other changes keep the mounted board. */
export function nextMatchOnly(current: string, chosen: string) {
  return (current === 'classic') !== (chosen === 'classic');
}

export function boardPicker(active: () => BoardStyle, table: () => Pick<Board, 'setFigures'> | undefined,
    apply: (value: BoardStyle) => void, remember: (value: BoardStyle) => void, prepare?: (value: BoardStyle) => Promise<unknown> | undefined,
    show: (change: () => Promise<boolean>) => Promise<boolean> = change => change()) {
  let pending: BoardStyle | undefined, revision = 0;
  return {
    get choice() { return pending ?? active(); },
    async choose(style: BoardStyle): Promise<boolean> {
      const view = table(), current = active(), request = ++revision;
      const later = view && nextMatchOnly(current, style), dress = prepare?.(style);
      // The board and the interface change in one step, so the files of the new look come first.
      if (dress) { await dress; if (view !== table() || request !== revision) return false; }
      const change = async () => {
        if (view && current !== 'classic') {
          // Asking for the current figures also cancels a slower, superseded load.
          const figures = style === 'classic' ? current : style;
          const ready = await view.setFigures?.(figures).catch(() => false);
          if (view !== table() || request !== revision || (!ready && figures !== current)) return false;
        }
        if (later) {
          pending = style;
          remember(style);
        } else {
          pending = undefined;
          apply(style);
        }
        return true;
      };
      return later || style === current ? change() : show(change);
    },
    /** Called when leaving the table or creating a different match, never while reviewing a move. A style that still
     *  loads goes with its table: a match that keeps the board gets it, and a new board does not. */
    next() {
      if (!pending) return false;
      apply(pending);
      pending = undefined;
      return true;
    },
  };
}
