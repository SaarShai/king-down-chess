import type { Layers, Page, View } from '../page/frame';
import { holdPicture } from '../page/held';
import { homeStands, night } from './asked';

/** A sheet of the plain game (gauntlet/view-types.ts, learn/screens.ts), which a painted page takes the place of in the hall. */
export interface Sheet<M> { element: HTMLElement; update(model: M): void; focus(): void; dispose(): void }
/** What a painted page brings of its own. The frame (page/frame.ts) does the rest. */
export interface Painted<M = never> {
  name: string;
  /** The stone of the hall that opens it: it has the focus again after the page. */
  stone: string;
  first(): View;
  /** The page stands. */
  open?(page: Page): void;
  update?(model: M): void;
}
/** Painted pages that are on their way. When one comes, the page before it leaves the hall dark. */
let coming = 0;
/** Opens a painted page in the place of a sheet, for a caller that needs an answer at once. `leave` hears of the last step out.
 * `layers`: the page has a place of its own in the history, so Back of the browser takes one step.
 * `further`: the last step out leads to another page and not into the hall, so the hall stays dark.
 * If the page cannot stand (its code or a picture did not come, or the window has changed), the plain sheet opens. */
export function paintedSheet<M>(made: Promise<Painted<M>>, plain: () => Sheet<M>, leave: () => void, layers?: Layers, further = false): Sheet<M> {
  const element = document.createElement('div'); element.hidden = true; coming++; let waits = true; const came = () => { if (waits) { waits = false; coming--; } };
  let gone = false, page: Page | undefined, instead: Sheet<M> | undefined, painted: Painted<M> | undefined, news: { model: M } | undefined;
  const plainly = () => { came(); if (gone || instead) return; night(false); page = undefined; instead = plain(); if (!instead.element.isConnected) (element.parentElement ?? document.body).append(instead.element); if (news) instead.update(news.model); instead.focus(); };
  const run = async () => {
    const [frame, own] = await Promise.all([import('../page/frame'), made, import('../page/letters').then(({ ready }) => ready())]); // a view may measure its words
    // The page or the sheet before this one may still be on its way out.
    while (!gone && document.querySelector('dialog[open][inert]')) await new Promise(next => requestAnimationFrame(next));
    if (gone) return;
    const opened = await frame.openPage(own.first(), { name: own.name, layers, from: document.querySelector<HTMLElement>(`[data-stone="${own.stone}"]`), leaving: () => { if (!gone && further) night(true); }, closed: () => { if (!gone) { if (homeStands()) leave(); else plainly(); } } });
    came(); if (gone) { opened?.close(); return; }
    if (!opened) { plainly(); return; }
    page = opened; painted = own; own.open?.(opened); if (news) own.update?.(news.model);
  };
  void run().catch(error => { if (import.meta.env?.DEV) console.error('The painted page did not open.', error); plainly(); });
  return {
    element, focus() { instead?.focus(); }, update(model) { news = { model }; if (instead) instead.update(model); else painted?.update?.(model); },
    dispose() { gone = true; if (waits) { came(); if (!coming) night(false); } instead?.dispose(); if (page && coming) night(true); else if (page && homeStands()) holdPicture(page.element); page?.close(); element.remove(); },
  };
}
