import './frame.css';
import { LIGHT } from '../../motion/door';
import { held, onTouch, settle, still } from '../../motion/play';
import { inHall, night, onHall, phoneHall } from '../hall/asked';
import { PHONE_TALL, PHONE_WIDE } from '../hall/homes';
import { around } from './around';
import { PHONE_BOOK, TALL, turnLeaf, WIDE, type Book } from './leaf';
import { fit, ready, write, type Look, type Place } from './letters';

/** THE FRAME OF A PAGE beside the hall: one painted scene, one canvas with everything that is seen, and above it real headings and real buttons for a finger, a key and a screen reader.
 * A page is a list of views. The first one opens out of the dark hall. `go` steps into the next one, and Back of the browser, Escape and `back` each take one step out: to the view before, and from the first one to the place that opened the page.
 * All places are in dots of the picture, one dot for one CSS pixel; another window shows the whole page larger or smaller (fitOf). It stands only where the hall stands (hall/asked.ts), so without the trial switch nothing here runs.
 * On a phone a page has another picture, 585 x 1266 dots with two pixels of the screen for one dot: its views say `phone`, and such a page stands only on that phone. */
export type Box = readonly [x: number, y: number, w: number, h: number];
/** How words are set. Without `x` and `y` they stand in the middle of their key. `room` makes them smaller or breaks them, in at most `most` lines. */
export type Words = Look & Partial<Place> & { room?: number; most?: number };
export interface Key {
  id: string; at: Box;
  /** The real text of the button, from the text files of the game. */
  text: string;
  /** What a screen reader says, when it needs more than the text. */
  name?: string;
  /** Left out: the scene shows a sign here (Back, Home, Close), and only a screen reader hears the text. */
  word?: Words;
  /** aria-pressed, aria-checked, aria-disabled and so on. A key with aria-disabled does nothing. */
  marks?: Readonly<Record<string, string>>;
  press(): void;
}
export interface Line { text: string; as?: 'h1' | 'h2' | 'p'; word: Words & Place }
export interface View {
  /** The painted scene, 718 x 937 dots. */
  scene: string;
  /** The scene of the phone, 585 x 1266 dots. All steps of one page are alike. */
  phone?: boolean;
  /** Other pictures that `paint` needs: the view waits for them. */
  pictures?: readonly string[];
  words?: readonly Line[]; keys: readonly Key[];
  /** Draws what changes on the scene, below the words: pressed stones, a portrait, a flame. `pressed` is the key under the finger. */
  paint?(pen: CanvasRenderingContext2D, pressed: string, picture: (src: string) => HTMLImageElement): void;
  /** Group related keys after placing them and before restoring keyboard focus. */
  lay?(ground: HTMLElement): void;
  /** What moves in the scene while the page rests (before/halls). A step to another scene ends it. */
  life?(art: HTMLCanvasElement): Life;
  /** Controls that are no simple key (a slider): they bring their own places. */
  parts?: readonly HTMLElement[];
}
/** `drawn`: the page has drawn on the scene again. `end`: the last drawing stays on the page until its next one. */
export interface Life { drawn(): void; end(): void }
/** light: the page goes dark, and the new one lights up. leaf: a leaf of the book turns. cut: at once. */
export type Way = 'light' | 'leaf' | 'cut';
/** The history of the browser. In the game this is the shell: { open: shell.openLayer, view: shell.openLayerView, back: shell.backLayerViews, close: shell.closeLayer }. */
export interface Layers { open(close: () => void, dialog?: HTMLDialogElement, back?: () => boolean): void; view(show: () => void): void; back(): boolean; close(): Promise<void> }
export interface Page {
  readonly element: HTMLDialogElement;
  /** The view of the step that stands now. */
  readonly view: View;
  /** One step further. `way` is also the way back, in the other direction. */
  go(view: View, way?: Way): void;
  /** The same step with other content: another lesson, another King. It adds no step to the way back. `back` turns the leaf the other way. */
  swap(view: View, way?: Way, back?: boolean): Promise<void>;
  /** One step out. */
  back(): void;
  /** All the way out. */
  close(): void;
  /** The view has changed what it shows: draw it again. */
  draw(): void;
}
const pictures = new Map<string, HTMLImageElement>();
const picture = (src: string) => { let image = pictures.get(src); if (!image) { image = new Image(); image.src = src; pictures.set(src, image); } return image; };
/** Asks for all that a view shows. Call it early, for the page that a player is likely to open next. */
export const bring = (view: Pick<View, 'scene' | 'pictures'>): Promise<unknown> => Promise.all([ready(), ...[view.scene, ...view.pictures ?? []].map(src => picture(src).decode().catch(error => { pictures.delete(src); throw error; }))]);

/** Opens a page over the hall (or over `under`, a match that is over). `from` is the key that was pressed: it stays down until the page is there, and has the focus again after it.
 * Undefined: the hall does not stand here or a picture did not come. Then the caller opens the page of today. */
export async function openPage(first: View, { name, from, under = document.querySelector<HTMLElement>('.play-home[data-hall]'), over, layers, book, leaving, closed }: {
  name: string; from?: HTMLElement | null; under?: HTMLElement | null; /** The dialog that stays open below this page: Play a friend. When it goes, the page goes too. */ over?: HTMLDialogElement | null; layers?: Layers; book?: Book; /** The last step out begins. */ leaving?(): void; closed?(): void;
}): Promise<Page | undefined> {
  const phone = !!first.phone, stands = phone ? phoneHall : inHall, wide = phone ? PHONE_WIDE : WIDE, tall = phone ? PHONE_TALL : TALL;
  if (!stands()) return undefined;
  from?.setAttribute('aria-busy', 'true');
  try { await bring(first); } catch { return undefined; } finally { from?.removeAttribute('aria-busy'); }
  if (!stands() || from && !from.isConnected || [...document.querySelectorAll('dialog[open]')].some(one => one !== over) || over && !over.open) return undefined;

  const element = document.createElement('dialog'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!, ground = document.createElement('div');
  element.className = 'look-page'; element.setAttribute('aria-label', name); canvas.className = 'look-art'; canvas.ariaHidden = 'true'; canvas.width = wide; canvas.height = tall; element.toggleAttribute('data-phone', phone); pen.imageSmoothingEnabled = false; ground.className = 'look-ground'; element.append(canvas, ground);
  const steps: { view: View; way: Way }[] = [{ view: first, way: 'light' }]; let at = 0, pressed = '', lies = '', gone = false, way: AbortController | undefined;

  let life: Life | undefined, lives = '';
  const calm = () => { life?.end(); life = undefined; lives = ''; }, wake = () => { const { view } = steps[at]; if (gone || lives === view.scene) return; calm(); life = view.life?.(canvas); lives = view.scene; };
  const set = (text: string, word: Words, box?: Box, dip = 0) => {
    const { room, most = 1, ...look } = word, x = word.x ?? box![0] + box![2] / 2, y = word.y ?? box![1] + box![3] / 2, made = room ? fit(text, look.size, room, most, look.face) : { size: look.size, lines: text.split('\n') };
    const step = look.step ?? Math.round(made.size * 1.15), up = word.y === undefined ? Math.round((made.lines.length - 1) * step / 2) : 0;
    write(pen, made.lines, { ...look, size: made.size, step, x: Math.round(x), y: Math.round(y) - up + dip });
  };
  const draw = () => {
    const { view } = steps[at]; if (view.scene !== lies) { lies = view.scene; element.style.setProperty('--around', around(picture(lies))); } pen.clearRect(0, 0, wide, tall); pen.drawImage(picture(view.scene), 0, 0); view.paint?.(pen, pressed, picture);
    for (const line of view.words ?? []) set(line.text, line.word);
    for (const key of view.keys) if (key.word) set(key.text, key.word, key.at, pressed === key.id ? 2 : 0);
    if (lives === view.scene) life?.drawn();
  };
  /** The real headings and buttons of the view. The focus stays on the key with the same name; else it goes to the heading. */
  const lay = () => {
    const { view } = steps[at], held = (document.activeElement as HTMLElement | null)?.dataset.key, lines = (view.words ?? []).map(({ text, as = 'p' }) => { const part = document.createElement(as); part.textContent = text.replace(/\n/g, ' '); if (as === 'h1') part.tabIndex = -1; return part; });
    const keys = view.keys.map(key => {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.key = key.id; button.textContent = key.text.replace(/\n/g, ' '); if (key.name) button.ariaLabel = key.name;
      for (const [mark, value] of Object.entries(key.marks ?? {})) button.setAttribute(mark, value);
      const [x, y, w, h] = key.at; Object.assign(button.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      button.addEventListener('click', () => { if (!gone && button.ariaDisabled !== 'true') key.press(); });
      const down = (id: string) => { if (pressed !== id) { pressed = id; if (!way) draw(); } };
      button.addEventListener('pointerdown', () => { if (button.ariaDisabled !== 'true') down(key.id); }); for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, () => down(''));
      return button;
    });
    ground.replaceChildren(...lines, ...keys, ...view.parts ?? []); view.lay?.(ground); pressed = '';
    if (element.open) (keys.find(key => held && key.dataset.key === held) ?? lines.find(line => line.tagName === 'H1') ?? element).focus({ preventScroll: true });
  };
  /** From the canvas as it is to the view that counts now. The buttons change at once, and a touch ends the way. */
  const change = async (kind: Way, back: boolean) => {
    if (kind !== 'cut' || steps[at].view.scene !== lives) calm();
    way?.abort(); const mine = way = new AbortController(), { signal } = mine, leaf = phone ? PHONE_BOOK : [0, 0] as const, cut = () => pen.getImageData(leaf[0], leaf[1], WIDE, TALL), before = kind === 'leaf' ? cut() : undefined; lay();
    if (before) { draw(); await turnLeaf(pen, before, cut(), { back, book, signal, at: leaf }); }
    else if (kind === 'light' && !still()) {
      const forget = onTouch(() => mine.abort()); signal.addEventListener('abort', () => settle(canvas)); await dim(canvas, LIGHT);
      if (!signal.aborted) { draw(); await dim(canvas, [...LIGHT].reverse()); } forget();
    }
    if (way === mine) { way = undefined; if (!gone) { draw(); wake(); } }
  };
  /** Shows a step that is known already: the shell calls this for Back and for Forward. */
  const land = async (to: number) => {
    if (gone || to === at || !steps[to]) return; const back = to < at, kind = steps[Math.max(to, at)].way;
    try { await bring(steps[to].view); } catch { return; }
    if (gone) return; at = to; await change(kind, back);
  };
  const leave = () => {
    if (gone) return; gone = true; leaving?.(); way?.abort(); calm(); fits(); element.inert = true; element.dataset.leaving = '';
    const end = () => { settle(element); element.close(); element.remove(); if (under) settle(under); over?.removeEventListener('close', leave); closed?.(); if (![...document.querySelectorAll('dialog[open]')].some(one => one !== over)) opener()?.focus({ preventScroll: true }); };
    void layers?.close(); if (!stands()) { end(); return; }
    light(element, under, false, end);
  };
  /** The hall may have made its keys new while the page stood: the one on the same stone. */
  const opener = () => from?.isConnected ? from : from?.dataset.stone ? document.querySelector<HTMLElement>(`[data-stone="${from.dataset.stone}"]`) : null;
  // A late picture for an earlier choice must not replace a newer choice on the same step.
  let swapId = 0;
  const page: Page = {
    element, get view() { return steps[at].view; }, draw() { if (!way && !gone) draw(); },
    go(view, kind = 'light') { const to = at + 1; steps.length = to; steps.push({ view, way: kind }); if (layers) layers.view(() => { void land(to); }); else void land(to); },
    async swap(view, kind = 'cut', back = false) {
      const step = at, id = ++swapId;
      try { await bring(view); } catch { return; }
      if (gone || step !== at || id !== swapId) return;
      steps[at] = { ...steps[at], view };
      await change(kind, back);
    },
    back() { if (gone) return; if (!at) leave(); else if (!layers?.back()) void land(at - 1); },
    close: leave,
  };
  const fits = onHall(leave); over?.addEventListener('close', leave); // a phone that turns, or a very small window, has no hall: the page of today takes over
  // One press of Escape is one step. The dialog itself never closes on it.
  element.addEventListener('keydown', event => { if (event.key !== 'Escape' || event.defaultPrevented) return; event.preventDefault(); event.stopPropagation(); if (!event.repeat) page.back(); });
  element.addEventListener('cancel', event => { event.preventDefault(); if (event.target === element) page.back(); });

  draw(); lay(); document.body.append(element); element.showModal(); (ground.querySelector<HTMLElement>('h1') ?? element).focus({ preventScroll: true });
  layers?.open(leave, element, () => { if (!at) return false; void land(0); return true; });
  light(element, under, true); wake();
  return page;
}
const dim = (part: Element, light: readonly number[]) => new Promise<void>(done => held(part, light.map(part => ({ filter: `brightness(${part})` })), { channel: 'light', done: () => done() }));
/** The hall goes dark, as before a match, and the page lights up out of the dark; on the way home the other way round. The buttons of the page work from the first moment. */
function light(page: HTMLElement, under: HTMLElement | null | undefined, open: boolean, done?: () => void): void {
  const on = [...LIGHT].reverse(), away = LIGHT.map(() => 0), shine = (list: readonly number[]) => list.map(part => ({ filter: `brightness(${part})` }));
  if (under) held(under, shine(open ? [...LIGHT, ...away] : [...away, ...on]), { channel: 'light' });
  // In the night between two pages nothing waits for the light of the hall.
  const unseen = under?.hasAttribute('data-night') ? [] : LIGHT.map(() => ({ opacity: 0, filter: 'none' })), seen = shine(open ? on : LIGHT).map(frame => ({ ...frame, opacity: 1 }));
  const forget = onTouch(() => { settle(page); if (under) settle(under); }); held(page, open ? [...unseen, ...seen] : [...seen, ...unseen], { channel: 'light', done: () => { forget(); if (open) night(false); done?.(); } });
}
