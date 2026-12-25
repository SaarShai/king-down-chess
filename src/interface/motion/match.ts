/**
 * What moves in a match because the state changed. main.ts writes the state on the page as it always did; this file sees
 * the change before the next frame is drawn and shows how the page got there. It changes no state and holds nothing back.
 */
import { glide, older, pixel, poses, settleIn, still, unit, type Pose } from './play';
import { watchCards } from './cards';
import { watchKings } from './kings';
import { foldCards } from './fold';
import { past } from './past';
import { watchScrolls } from './rolls';
import { newMatch, plateLocks, plateSinks, verdict, yourTurn } from './turn';
import { onDrama } from '../play/drama';
import './wins';
import './motion.css';

/** A match has just ended on this device. A match that was over when its page opened shows its result at once. */
let ended = false;
onDrama('matchStart', () => { ended = false; newMatch(); });
onDrama('matchEnd', () => { ended = true; });

const words = (page: Element) => [...page.children].map(row => row.textContent ?? '');

/** Every touch, key or wheel ends what moves in the match, before anything else hears it. */
let touched: HTMLElement | undefined;
if (typeof window !== 'undefined') for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, () => { if (touched?.isConnected && !older()) settleIn(touched); }, { capture: true, passive: true });

export function watchMatch(screen: HTMLElement): void {
  let tray = screen.dataset.tray, rows: string[] = [], height = 0, foot = 0;
  let looking = screen.hasAttribute('data-looking'), folded = screen.hasAttribute('data-folded'), plate = false;
  const scrolls = watchScrolls(screen);
  if (!older()) { watchKings(screen); watchCards(screen); touched = screen; }
  const all = <T extends HTMLElement>(css: string) => [...screen.querySelectorAll<T>(css)];

  /** The hand goes down behind the gold, or comes up. End turn and Undo do the opposite. The oak clips both. */
  function changeTray(from: string | undefined, to: string | undefined) {
    if (!pixel() || !from || from === to) return;
    // A match with two sides keeps the hand on the table: only the plate of End turn comes and goes (changePlate).
    if (screen.dataset.log !== undefined && !older()) { if (from === 'wait' && to === 'hand' && screen.dataset.state === 'ready' && screen.dataset.reading !== 'result') yourTurn(screen); return; }
    const hand = all('.play-own > .play-hand');
    if (to === 'hand') for (const part of hand) { part.dataset.rises = ''; poses(part, [{ y: 30 }, { y: 8 }, { y: -1 }], { by: 'translate', done: () => { delete part.dataset.rises; } }); }
    else if (from === 'hand') for (const part of hand) poses(part, [{ y: 10, seen: true }, { y: 34, seen: true }], { by: 'translate' });
    if (to === 'seal') for (const plate of all('.play-turn-buttons > :not(.play-book)')) riseFace(plate, [{ y: 10 }, { y: -1 }]);
  }

  /** End turn stands on the table as soon as the turn can end. */
  function changePlate() {
    const was = plate; plate = screen.dataset.tray === 'seal' && screen.dataset.words !== 'end';
    if (plate === was || tray === undefined || older() || screen.dataset.log === undefined || screen.dataset.reading === 'result') return;
    const all = tray !== screen.dataset.tray;
    if (plate) plateLocks(screen, all); else if (!screen.hasAttribute('data-looking')) plateSinks(screen, screen.dataset.tray === 'wait', all);
  }

  /** The page of the turn comes out from under the beam. A second step folds it open, Undo folds it back. */
  function changePage() {
    const page = screen.querySelector<HTMLElement>('.play-detail .turn-page');
    if (!page) { rows = []; height = foot = 0; delete screen.dataset.pageShut; return; }
    const now = words(page), same = rows.length === now.length && rows.every((row, i) => row === now[i]);
    if (same) return;
    const before = rows.length, was = height, box = page.getBoundingClientRect(), wasFoot = foot;
    rows = now; height = box.height; foot = box.bottom;
    if (still()) return;
    const u = unit();
    if (!before) {
      // The piece lands first, and that shakes the page out. Its words are there already for a screen reader.
      if (screen.querySelector('[data-walks]')) screen.dataset.pageShut = ''; else unfold(page);
      return;
    }
    if (screen.dataset.pageShut !== undefined) return;
    // The page grows or shrinks round its middle: start from where its foot was, so the paper does not jump.
    const gap = box.bottom - wasFoot, part = Math.abs(was - box.height);
    if (part < 2) { const last = page.lastElementChild; if (last) turnRow(last); return; }
    if (now.length > before) {
      const shift = Math.round((gap - part) / u), cut = Math.round(part / u);
      if (pixel()) poses(page, [1, .4].map(k => ({ y: -Math.round(shift * k), cut: [-4, -4, Math.round(cut * k), -4] as Pose['cut'] })));
      const last = page.lastElementChild;
      if (last && !pixel()) turnRow(last);
    }
  }
  function unfold(page: HTMLElement) {
    const tall = Math.ceil(page.getBoundingClientRect().height / unit());
    // One line slides out from under the beam. Two lines unroll, so the first thing that was played shows first.
    const rolls = page.children.length > 1;
    if (pixel()) poses(page, [.6, .15].map(part => { const hidden = Math.round(tall * part); return rolls ? { cut: [-4, -4, hidden, -4] as Pose['cut'] } : { y: -hidden, cut: [hidden, -4, -4, -4] as Pose['cut'] }; }));
    else glide(page, 'page', [{ transform: 'perspective(900px) rotateX(-84deg)', opacity: .4 }, { transform: 'perspective(900px) rotateX(5deg)', opacity: 1, offset: .72 }, { transform: 'perspective(900px) rotateX(0)', opacity: 1 }]);
  }
  function landed() {
    if (screen.dataset.pageShut === undefined) return;
    delete screen.dataset.pageShut;
    const page = screen.querySelector<HTMLElement>('.play-detail .turn-page'); if (page && !still()) unfold(page);
  }
  const turnRow = (row: Element) => {
    if (pixel()) poses(row, [{ y: -4 }, { y: 1 }]);
    else glide(row, 'page', [{ transform: 'perspective(600px) rotateX(-80deg)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
  };

  function changePart(part: HTMLElement, name: string, was: string | null) {
    const now = part.getAttribute(name);
    if (now === was) return;
    if (name === 'data-walks') { if (now === null) landed(); return; }
    if (name === 'data-active' && part.matches('.rival-seat')) { rival(part, now !== null); return; }
    if (name === 'data-check' && now === 'true' && part.matches('.play-seat-ring')) {
      if (pixel()) poses(part, [{ y: -2 }, { y: 1 }]);
      return;
    }
    // A power that can be used again hops. A use that is spent fills its notch (main.ts, markUses): no second sign.
    if (part.matches('.play-power') && name === 'data-not-now' && was === 'true' && now === 'false') {
      const medal = part.querySelector('.play-power-coin') ?? part;
      if (pixel()) poses(medal, [{ y: -2 }, { y: -1 }]);
      else glide(medal, 'power', [{ transform: 'translateY(5px) scale(.94)' }, { transform: 'none' }]);
    }
  }
  function rival(seat: HTMLElement, active: boolean) {
    const bust = seat.querySelector('.rival-bust');
    if (bust && pixel()) poses(bust, active ? [{ y: 3 }, { y: -1 }] : [{ y: -1 }, { y: 1 }]);
  }

  const watch = new MutationObserver(records => {
    if (!screen.isConnected) return;
    const seen = new Set<string>();
    let page = false, rolls = false;
    for (const { type, target, attributeName, oldValue } of records) {
      if (type === 'childList') { const place = target as Element; page ||= place.matches('.play-detail'); rolls ||= place === screen || !!place.closest('.match-scroll, .foe-scroll'); continue; }
      const name = attributeName!, part = target as HTMLElement;
      if (part === screen) continue;
      // The first old value in this batch is the state that the player saw.
      const key = name + (part.dataset.motionKey ??= String(++keys));
      if (seen.has(key)) continue;
      seen.add(key); changePart(part, name, oldValue);
    }
    const looked = looking !== screen.hasAttribute('data-looking');
    if (screen.dataset.log !== undefined && !older()) {
      if (looked) past(screen, !looking);
      if (rolls || looked || seen.size || records.some(({ target }) => target === screen)) scrolls(looked);
    }
    looking = screen.hasAttribute('data-looking');
    if (folded !== screen.hasAttribute('data-folded')) { folded = !folded; if (!older()) foldCards(screen, folded, () => watch.takeRecords()); }
    changePlate();
    if (screen.dataset.tray !== tray) { const from = tray; tray = screen.dataset.tray; changeTray(from, tray); }
    if (page) changePage();
    // The result stands behind the last blow (crown/ending.ts). It makes its entrance when that film gives the screen back.
    const result = ended && !older() && screen.dataset.finale !== 'play' && screen.querySelector<HTMLElement>('.play-detail > .play-result');
    if (result) { ended = false; verdict(screen, result); }
  });
  watch.observe(screen, { subtree: true, childList: true, attributes: true, attributeOldValue: true,
    attributeFilter: ['data-tray', 'data-words', 'data-looking', 'data-folded', 'data-scroll-open', 'data-finale', 'data-active', 'data-check', 'data-not-now', 'data-walks'] });
}
let keys = 0;

/** Move what is drawn on a control: its plate, its words and its icon. Its touch area stays at the final place. */
export function riseFace(control: HTMLElement, list: readonly Pose[]): void {
  poses(control, list, { part: '::before' });
  for (const child of control.children) poses(child, list);
}
