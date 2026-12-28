import { isLineup } from '../../../rules/rules';
import { ideasEnabled } from '../../../ideas/feature';
import type { Doors, Spot } from './hall-guide';
import { paintedSheet, type Sheet } from '../hall/painted';
import { homeStands } from '../hall/asked';
import type { Layers, Page } from '../page/frame';

/** The sections of the Guide that stand on the painted scroll (hall-guide.ts). */
const SECTIONS = ['New pieces', 'The six Kings', 'Live cards', 'The match'];
/** The illustration of promotion fits both sizes of the scroll. */
export const LAST_ROW = 'last-row';
/** Every rule of a match in one line each: a page of text. */
export const ALL_RULES = 'all-rules';
export const isPainted = ({ section }: Spot): boolean => !section || SECTIONS.includes(section);

/** With its switch off no page asks for this code, and the offline install leaves it out. The Guide opens also when it does not come. */
const ideaPlaces = async (): Promise<Doors['ideas']> => {
  try {
    const [{ emptyPlace }, { ideaForm }] = await Promise.all([import('../ideas/place'), import('../ideas/scroll')]);
    return { place: emptyPlace, form: ideaForm };
  } catch { return undefined; }
};
/** The Guide as a place of the game: painted in the hall and on a phone, plain everywhere else. The painted page stays open from one subject to the next. */
export function guidePlace(root: HTMLElement, plain: (spot: Spot) => HTMLElement, doors: Doors, home: () => void): { show(spot: Spot): void; close(): void } {
  let sheet: Sheet<Spot> | undefined;
  const close = () => { sheet?.dispose(); sheet = undefined; }, simple = (spot: Spot) => root.replaceChildren(plain(spot));
  return {
    close, show(spot) {
      if (!homeStands() || !isPainted(spot)) { close(); simple(spot); return; }
      if (sheet) { sheet.update(spot); return; }
      sheet = paintedSheet<Spot>(Promise.all([import('./hall-guide'), ideasEnabled ? ideaPlaces() : undefined]).then(([{ hallGuide }, ideas]) => hallGuide(spot, { ...doors, ideas })), () => ({ element: plain(spot), update: simple, focus() {}, dispose() {} }), () => { sheet = undefined; home(); });
      root.replaceChildren(sheet.element);
    },
  };
}

/** The Guide over a match or a lesson that goes on, with its way back: the whole book, or at once the page of `first`. A page that is not painted yet, or a picture that does not come, opens the Guide of today. */
export async function guideOver(under: HTMLElement, { from, first = {}, back = 'Game', layers, custom, rules, special, plain }: { from?: HTMLElement; first?: Spot; back?: string; layers: Layers; rules: NonNullable<Doors['rules']>; special(id: string): boolean; custom(): boolean; plain(spot: Spot): void }): Promise<void> {
  // A static board cannot show a different pawn capture or a different promotion tray.
  const painted = (spot: Spot) => isPainted(spot) && (!spot.entry || !special(spot.entry))
    && !(spot.entry === LAST_ROW && !isLineup(rules.promotionSet));
  if (!painted(first)) { plain(first); return; }
  let page: Page | undefined, next: Spot | undefined;
  try {
    const [{ openPage }, { hallGuide }] = await Promise.all([import('../page/frame'), import('./hall-guide'), import('../page/letters').then(({ ready }) => ready())]);
    const book = hallGuide(first, { back, custom, rules, go(section, entry) {
      const spot = { section, entry };
      if (painted(spot)) {
        book.update!(spot); return;
      }
      next = spot; page?.close();
    } });
    page = await openPage(book.first(), { name: book.name, from, under, layers, closed: () => { if (next) plain(next); } });
    if (page) { book.open?.(page); return; }
  } catch { /* the Guide of today */ }
  plain(first);
}
