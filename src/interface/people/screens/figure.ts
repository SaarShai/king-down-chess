/** The player's own picture. The sheet holds the figures of the game: one tap chooses, saves and closes. */
import { figureOf, ICONS, type Icon } from '../../../account/profile';
import { kingDisplayName } from '../../../king-label';
import { button } from '../../ui/kit.js';
import { figureText } from './copy';
import { node, peopleSheet, picture, say, statusLine, type PeopleSheet } from './sheet';

export interface FigureHost {
  me(): { handle: string | null; icon: Icon | null } | null;
  /** Keep the figure with the account. */
  saveFigure(icon: Icon): Promise<void>;
  /** Calls `close` when another account, or none, is signed in. Gives back how to stop. */
  onAccountChange?(close: () => void): () => void;
}
/** The name of a figure for a screen reader: "Ogre", "Sky King". */
function nameOf(icon: Icon): string {
  const name = icon[0].toUpperCase() + icon.slice(1);
  return ICONS[icon].includes('/kings/') ? `${kingDisplayName(name)} King` : name;
}
export function chooseFigure(host: FigureHost, source: HTMLElement | null, onClose?: () => void): PeopleSheet {
  let stop: (() => void) | undefined;
  const sheet = peopleSheet(source, () => { stop?.(); onClose?.(); }), status = statusLine(), grid = node('div', 'people-figures'), me = host.me();
  const buttons = new Map<Icon, HTMLButtonElement>();
  let chosen = figureOf(me?.icon, me?.handle), busy = false;
  const mark = (icon: Icon) => { for (const [key, control] of buttons) control.setAttribute('aria-pressed', String(key === icon)); };
  const choose = async (icon: Icon) => {
    if (busy) return;
    if (icon === me?.icon) return sheet.close();
    busy = true; say(status); mark(icon);
    try { await host.saveFigure(icon); chosen = icon; sheet.close(); }
    catch { if (!sheet.isOpen) return; busy = false; mark(chosen); say(status, figureText.failed); }
  };
  for (const icon of Object.keys(ICONS) as Icon[]) {
    const control: HTMLButtonElement = button(nameOf(icon), { onPress: () => void choose(icon) });
    control.setAttribute('aria-label', nameOf(icon));
    control.replaceChildren(picture(icon)); buttons.set(icon, control); grid.append(control);
  }
  mark(chosen);
  sheet.show({ title: figureText.title, body: [grid, status] });
  stop = host.onAccountChange?.(sheet.close);
  return sheet;
}
