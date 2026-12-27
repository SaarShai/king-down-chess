import { lookOf } from '../../../render/lands/look';
/** Home as the hall of the King who fell (hall.ts), the website default or `?home=hall`. The match with the sword (`?bar=sword`) brings it along; `&home=plain` leaves it out.
 * The picture is drawn for one window, one dot for one pixel of a figure. Every other window shows it larger or smaller (fitOf). next.html asks the same question before the first paint. */
export const HALL_WINDOW = '(width: 718px) and (height: 937px) and (resolution: 2dppx)';
export function hallAsked(search: string = globalThis.location?.search ?? ''): boolean {
  const asked = lookOf(search), home = asked.get('home');
  return home === 'hall' || home !== 'plain' && asked.get('bar') === 'sword';
}
/** The words of the second stone. It names what stands behind the hall: people and games first, then another match, then the King of the next match. On a first visit New match opens full setup alongside the guided Play button. */
export function lineOf({ invites, rows, waits, first, rival }: { invites: readonly string[]; rows: number; waits: boolean; first: boolean; rival: string }): string {
  if (invites.length) return invites.length > 1 ? `${invites.length} invites` : `${invites[0]} invites you`;
  return rows ? 'Your games' : waits || first ? 'New match' : `vs ${rival}`;
}
/** The seven Homes that Saar approved on 26 December: the hall, and the places a to f (homes.ts). Each opening of the game shows one of them by chance, never the same twice in a row.
 * next.html draws it before the first paint, with the same words, and writes it on the page. `&place=a` names one, for a picture or a test. */
export const HOMES = ['hall', 'a', 'b', 'c', 'd', 'e', 'f'] as const;
export type HomeName = typeof HOMES[number];
export const HOME_KEY = 'kingdown.home-place';
export function drawHome(last: string | null, named: string | null = null, chance = Math.random(), line = globalThis.navigator?.onLine !== false): HomeName {
  const others = HOMES.filter(name => name !== last);
  // Without a line the last one stands again: the device has its pictures (public/sw.js).
  return HOMES.find(name => name === named) ?? (line ? undefined : HOMES.find(name => name === last)) ?? others[Math.floor(chance * others.length)];
}
/** The Home of this opening. It stays until the page loads again. */
export function homeNow(): HomeName {
  const root = document.documentElement, drawn = HOMES.find(name => name === root.dataset.homePlace); if (drawn) return drawn;
  let last: string | null = null; try { last = localStorage.getItem(HOME_KEY); } catch { /* No memory: any of them. */ }
  const home = drawHome(last, new URLSearchParams(globalThis.location?.search ?? '').get('place')); root.dataset.homePlace = home;
  try { localStorage.setItem(HOME_KEY, home); } catch { /* This page remembers. */ }
  return home;
}
/** The painting of this Home did not come: without a line, and never shown on this device. The plain Home and the plain pages stand until the page loads again; the install keeps them. */
let lost = false;
export const loseHall = (): void => { lost = true; };
/** THE SIZE OF THE PAGES. Their pictures are drawn for one window (718 x 937 dots) and one phone (585 x 1266), and there they stand dot for dot. In every other window the same picture stands in the middle, larger or smaller, and around it lies the same picture, dark and soft (hall.css).
 * In a window one dot takes whole pixels of the screen where that costs at most a fifth of the size. A phone shows the picture over its whole width, and what holds no word and no key may go out of sight: 9 dots at each side, 56 above and 36 below.
 * Undefined: the words would be too small, or the phone lies on its side. Then the plain pages stand. next.html does the same sum before the first paint. The match has its own sizes (render/lands), so hallFits and phoneFits do not ask here. */
export interface HallFit { phone: boolean; k: number; x: number; y: number; w: number; h: number; soft: boolean }
export function fitOf(wide: number, high: number, dpr: number): HallFit | undefined {
  const phone = wide < 600, full = phone ? Math.min(Math.max(wide / 585, high / 1266), wide / 567, high / 1174) : Math.min(wide / 718, high / 937), whole = Math.floor(full * dpr + .001);
  const k = !phone && whole >= .8 * full * dpr ? whole / dpr : full, dots = k * dpr, w = wide / k, h = high / k, over = h - (phone ? 1266 : 937), at = (n: number) => Math.round(n * dots) / dots;
  if (phone ? k < .54 || wide > high : k < .68) return undefined;
  return { phone, k, x: at((w - (phone ? 585 : 718)) / 2), y: at(over < 0 ? over * 56 / 92 : over / 2), w, h, soft: Math.abs(dots - Math.round(dots)) > .001 };
}
let fit: HallFit | undefined, heard = false;
function measure(): void {
  const root = globalThis.document?.documentElement; if (!root?.style) return;
  fit = hallFits() || phoneFits() || !globalThis.innerWidth ? undefined : fitOf(innerWidth, innerHeight, globalThis.devicePixelRatio || 1);
  root.toggleAttribute('data-hall-fit', !!fit); root.toggleAttribute('data-hall-soft', !!fit?.soft);
  for (const part of ['k', 'x', 'y', 'w', 'h'] as const) if (fit) root.style.setProperty(`--hall-${part}`, part === 'k' ? String(fit.k) : `${fit[part]}px`); else root.style.removeProperty(`--hall-${part}`);
}
/** It is measured at the first question, and again before anyone else hears of another size. */
export function fitNow(): HallFit | undefined { if (!heard) { heard = true; measure(); globalThis.addEventListener?.('resize', measure); } return fit; }
/** From a place on the screen to the dot of the picture that is seen there. */
export const dotX = (x: number): number => fit ? x / fit.k - fit.x : x;
/** Calls `then` when other pages stand here: those of the window, those of the phone, or the plain ones. Another size of the same page needs no call. */
export function onHall(then: () => void): () => void {
  // Register measurement before the change listener even when the initial desktop size fits exactly.
  fitNow();
  const kind = () => inHall() ? 1 : phoneHall() ? 2 : 0, media = globalThis.matchMedia?.(`${HALL_WINDOW}, ${PHONE_WINDOW}`); let now = kind();
  const ask = () => { const next = kind(); if (next === now) return; now = next; then(); };
  media?.addEventListener?.('change', ask); globalThis.addEventListener?.('resize', ask);
  return () => { media?.removeEventListener?.('change', ask); globalThis.removeEventListener?.('resize', ask); };
}
export const hallFits = (): boolean => !!globalThis.matchMedia?.(HALL_WINDOW).matches;
/** One phone, 390 x 844: two pixels of its screen are one dot of the picture, as in the match on it (render/lands/sword-phone.ts). */
export const PHONE_WINDOW = '(width: 390px) and (height: 844px) and (resolution: 3dppx)';
/** The Home of a phone stands here, and the pages beside it. */
export const phoneHall = (): boolean => !lost && hallAsked() && (phoneFits() || !!fitNow()?.phone);
/** The screen is that phone. */
export const phoneFits = (): boolean => !!globalThis.matchMedia?.(PHONE_WINDOW).matches;
/** The painted end of a match, and the cloth of its menu, stand in the window and on that phone (after/end.ts, after/end-phone.ts, after/cloth.ts). */
export const endFits = (): boolean => hallFits() || phoneFits();
// The review and Share pages follow the same zoom as the hall, including between phone heights.
export const reviewFits = (): boolean => !!fitNow() || endFits();
export const reviewPhone = (): boolean => !!fitNow()?.phone || phoneFits();
/** Home is a painted place here. */
export const homeStands = (): boolean => inHall() || phoneHall();
/** Between two pages the hall stays dark: it lights up only when no other page comes (hall.css). */
export const night = (on: boolean): void => { document.querySelector('.play-home')?.toggleAttribute('data-night', on); };
/** The hall stands here, or a page in its place. */
export const inHall = (): boolean => !lost && hallAsked() && (hallFits() || fitNow()?.phone === false);
/** The hall itself (hall.ts) and your lineup before the castle (lineup.ts). They come before the first Home (platform.ts), and only behind the switch. Without them the plain Home stands. */
let hall: typeof import('./hall') | undefined, lineup: typeof import('./lineup') | undefined;
export const readyHall = async (): Promise<void> => { if (hallAsked()) try { [hall, lineup] = await Promise.all([import('./hall'), import('./lineup')]); } catch { /* the plain Home */ } };
export const theHall = () => homeStands() ? hall : undefined;
export const theLineup = () => lineup;
export function leaveHall(home: HTMLElement): void {
  delete home.dataset.hall; home.removeAttribute('data-bare-step'); home.removeAttribute('data-phone'); for (const part of ['--wide', '--tall']) home.style.removeProperty(part); for (const part of home.querySelectorAll(':scope > :is(.hall-breath, .hall-around)')) part.remove();
}
