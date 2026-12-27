import type { Doors, Spot } from './hall-guide';
import { paintedSheet, type Sheet } from '../hall/painted';
import { homeStands, phoneFits } from '../hall/asked';
import type { Layers, Page } from '../page/frame';

/** The sections of the Guide that stand on the painted scroll (hall-guide.ts). */
const SECTIONS = ['New pieces', 'The six Kings', 'Live cards', 'The match'];
/** The older sections of text have no painted page, and the last row has none for a phone yet. */
export const LAST_ROW = 'last-row';
/** Every rule of a match in one line each: a page of text. */
export const ALL_RULES = 'all-rules';
export const isPainted = ({ section, entry }: Spot): boolean => (!section || SECTIONS.includes(section)) && !(entry === LAST_ROW && phoneFits());

/** The Guide as a place of the game: painted in the hall and on a phone, plain everywhere else. The painted page stays open from one subject to the next. */
export function guidePlace(root: HTMLElement, plain: (spot: Spot) => HTMLElement, doors: Doors, home: () => void): { show(spot: Spot): void; close(): void } {
  let sheet: Sheet<Spot> | undefined;
  const close = () => { sheet?.dispose(); sheet = undefined; }, simple = (spot: Spot) => root.replaceChildren(plain(spot));
  return {
    close, show(spot) {
      if (!homeStands() || !isPainted(spot)) { close(); simple(spot); return; }
      if (sheet) { sheet.update(spot); return; }
      sheet = paintedSheet<Spot>(import('./hall-guide').then(({ hallGuide }) => hallGuide(spot, doors)), () => ({ element: plain(spot), update: simple, focus() {}, dispose() {} }), () => { sheet = undefined; home(); });
      root.replaceChildren(sheet.element);
    },
  };
}

/** The Guide over a match or a lesson that goes on, with its way back: the whole book, or at once the page of `first`. A page that is not painted yet, or a picture that does not come, opens the Guide of today. */
export async function guideOver(under: HTMLElement, { from, first = {}, back = 'Game', layers, custom, plain }: { from?: HTMLElement; first?: Spot; back?: string; layers: Layers; custom(): boolean; plain(spot: Spot): void }): Promise<void> {
  let page: Page | undefined, next: Spot | undefined;
  try {
    const [{ openPage }, { hallGuide }] = await Promise.all([import('../page/frame'), import('./hall-guide'), import('../page/letters').then(({ ready }) => ready())]);
    const book = hallGuide(first, { back, custom, go(section, entry) { const spot = { section, entry }; if (isPainted(spot)) { book.update!(spot); return; } next = spot; page?.close(); } });
    page = await openPage(book.first(), { name: book.name, from, under, layers, closed: () => { if (next) plain(next); } });
    if (page) { book.open?.(page); return; }
  } catch { /* the Guide of today */ }
  plain(first);
}
