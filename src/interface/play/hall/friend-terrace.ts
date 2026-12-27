import { PHONE, WINDOW } from './friend-page';
import { figureOf, playerArt } from '../../../account/profile';
import { drop, fit, ready, widthOf, write, type Tone } from '../page/letters';
import './friend-terrace.css';

export const cream = '#fff8e6', soft = '#ccd7f4', gold = '#ffdb81', night = '#0c0b22', ground = '#121121';
const faces = ['maester', 'pawn', 'knight', 'queen', 'rook', 'guard', 'ogre'];
const folder = '/ui/friends/';
const scene = (phone: boolean) => (phone ? PHONE : WINDOW).scene;
type Spot = readonly [x: number, y: number, w: number, h: number];
type Key = { name: string; at: Spot; press(button: HTMLButtonElement): void; selected?: boolean; busy?: boolean };
const place = (node: HTMLElement, [x, y, w, h]: Spot) => {
  Object.assign(node.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
};
const source = (url: string) => {
  const picture = new Image(); picture.src = url;
  return picture;
};
const images = new Map<string, HTMLImageElement>();
function load(url: string) {
  let image = images.get(url);
  if (!image) {
    image = source(url);
    images.set(url, image);
    image.onerror = () => { if (images.get(url) === image) images.delete(url); };
  }
  return image;
}

/** The painter used three dot grids. Short phones lose sky above the table, keeping the controls in reach. */
export function terraceSize(width: number, height: number) {
  const phone = width < 600 && height >= width, wide = !phone && width / height >= 1.32;
  const w = phone ? 585 : wide ? 1440 : 718, h = phone ? 1266 : wide ? 900 : 937;
  const zoom = Math.min(width / w, height / (phone ? 1000 : h));
  const trim = phone ? Math.max(0, h - Math.floor(height / zoom)) : 0;
  const cx = w >> 1, blade = (phone ? 1120 : wide ? 792 : 820) - trim;
  return { phone, wide, w, h: h - trim, zoom, trim, cx, blade, target: Math.ceil(45 / zoom) };
}
export type Size = ReturnType<typeof terraceSize>;
export type Terrace = ReturnType<typeof terrace>;
/** Adjacent targets share an edge even when the painting shrinks below the minimum touch size. */
export function navigation({ phone, wide, trim, w, target }: Size, slot: 0 | 1 | 2): Spot {
  const side = Math.max(82, target), y = phone ? Math.max(48, 111 - trim) : wide ? 31 : 42;
  return [w - side * (slot + 1), Math.max(0, y - side / 2), side, side];
}
/** A single canvas and real keyboard controls, shared by the player list, the game boards and the two invitations.
 * The original friend painting supplies the sword and the close mark in all three sizes. */
export function terrace(title: string, close: () => void) {
  const element = document.createElement('section'), page = document.createElement('div'), canvas = document.createElement('canvas');
  const heading = document.createElement('h1'), news = document.createElement('p'), pen = canvas.getContext('2d')!;
  heading.textContent = title; heading.tabIndex = -1; heading.className = news.className = 'kd-sr';
  element.className = 'friend-terrace'; page.className = 'friend-paper'; canvas.ariaHidden = 'true';
  news.setAttribute('role', 'status'); page.append(canvas, heading, news); element.append(page);
  const buttons = new Map<string, HTMLButtonElement>(), pending = new Set<HTMLImageElement>();
  let size = terraceSize(innerWidth, innerHeight), keys = new Map<string, Key>(), draw: ((size: Size) => void) | undefined;
  let base: HTMLImageElement, top: HTMLImageElement, portraits: HTMLImageElement;
  let current = 0, layout = '', compact = false, redraw = 0;
  function picture(url: string): HTMLImageElement | undefined {
    const image = load(url);
    if (image.complete && image.naturalWidth) return image;
    if (!pending.has(image)) {
      pending.add(image);
      void image.decode().then(() => {
        pending.delete(image);
        if (element.isConnected && !redraw) redraw = requestAnimationFrame(() => { redraw = 0; paint(); });
      }, () => {});
    }
  }
  function say(text: string, x: number, baseline: number, n: number, tone: Tone = cream, room = size.w - 28, anchor: 0 | .5 | 1 = .5, lines = 1) {
    const fitted = fit(text, n, room, lines);
    const words = fitted.lines.slice(0, lines);
    let last = words.at(-1) ?? '';
    if (words.length < fitted.lines.length || widthOf(last, fitted.size) > room) {
      while (last && widthOf(last + '…', fitted.size) > room) last = last.slice(0, -1);
      words[words.length - 1] = last + '…';
    }
    write(pen, words, { x, y: baseline - drop(fitted.size), size: fitted.size, tone, edge: night, anchor });
  }
  function face(handle: string, icon: string | null, x: number, y: number, side: number) {
    const name = figureOf(icon, handle), index = faces.indexOf(name), r = side / 2;
    const image = index < 0 ? picture(playerArt(name)) : portraits;
    if (!image) return;
    pen.save();
    // One horizontal strip per row keeps the gilt rim on whole dots.
    pen.beginPath();
    for (let j = 0; j < side; j++) {
      const half = Math.round(Math.sqrt(r * r - (j + .5 - r) ** 2));
      pen.rect(x - half, y - r + j, half * 2, 1);
    }
    pen.clip();
    if (index < 0) pen.drawImage(image, x - r, y - r, side, side);
    else pen.drawImage(image, index * 116, 0, 116, 116, x - r, y - r, side, side);
    pen.restore();
  }
  function key(id: string, data: Key) {
    keys.set(id, data);
    let button = buttons.get(id);
    if (!button) {
      button = document.createElement('button'); button.type = 'button'; button.dataset.key = id;
      button.onclick = () => { const now = keys.get(id); if (now && !now.busy) now.press(button!); };
      buttons.set(id, button); page.append(button);
    }
    place(button, data.at);
    if (button.textContent !== data.name) button.textContent = data.name;
    if (data.selected !== undefined) { button.setAttribute('aria-pressed', String(data.selected)); button.tabIndex = data.selected ? 0 : -1; }
    else { button.removeAttribute('aria-pressed'); button.tabIndex = 0; }
    if (data.busy) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy');
    return button;
  }
  function sword(word: string, press: Key['press'], name = word, busy = false, y = size.blade) {
    const { cx, phone } = size;
    pen.drawImage(base, phone ? 44 : 111, phone ? 1120 : 820, 496, 102, cx - 248, y, 496, 102);
    const type = fit(word, 26, 286);
    write(pen, word, { size: type.size, x: cx + 46, y: y + 44, tone: ['#ffe9a6', '#f0b040'], edge: '#4a1410' });
    const height = Math.max(102, size.target);
    return key('main', { name, at: [cx - 248, Math.min(y, size.h - height), 496, height], press, busy });
  }
  const tell = (message: string) => { if (message !== news.textContent) news.textContent = message; };
  function paint() {
    if (!draw || !base || !top || !portraits) return;
    const { w, h, phone, wide, trim } = size;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    pen.imageSmoothingEnabled = false;
    pen.fillStyle = ground; pen.fillRect(0, 0, w, h);
    const y = phone ? Math.max(48, 111 - trim) : wide ? 31 : 42;
    // The compact lists have their own cut of the same scene and include the heading.
    const height = top === base ? phone ? 606 : 505 : top.naturalHeight;
    pen.drawImage(top, 0, 0, w, height, 0, -trim, w, height);
    const capped = phone && trim > 60;
    if (capped) {
      pen.fillStyle = '#14142a'; pen.fillRect(0, 0, w, 86);
      pen.drawImage(base, 505, 78, 72, 66, 505, y - 33, 72, 66);
    }
    if (wide && title !== 'Play a friend') { pen.fillStyle = '#14142a'; pen.fillRect(35, 8, 260, 46); }
    if (top === base || capped || wide && title !== 'Play a friend') write(pen, title, { size: 34, x: phone ? 26 : wide ? 44 : 42, y: y - 3, anchor: 0, tone: cream });
    keys = new Map();
    key('close', { name: 'Close', at: navigation(size, 0), press: close });
    draw(size);
    for (const [id, button] of buttons) if (!keys.has(id)) { button.remove(); buttons.delete(id); }
  }
  async function resize() {
    const next = terraceSize(innerWidth, innerHeight), { phone, wide, w, h, zoom } = next;
    const name = wide ? 'wide' : compact ? phone ? 'phone-many' : 'many' : phone && title === 'Your games' && layout === 'boards' ? 'phone-three' : '';
    const mark = ++current, still = load(scene(phone)), painting = name ? load(folder + name + '.webp') : still, faces = load(folder + 'portraits.webp');
    await Promise.all([ready(), still.decode(), painting.decode(), faces.decode()]);
    if (mark !== current) return;
    base = still; top = painting; portraits = faces; size = next;
    Object.assign(page.style, { width: w + 'px', height: h + 'px', zoom: String(zoom) });
    paint();
  }
  const refit = () => { void resize().catch(close); };
  function dispose() { current++; cancelAnimationFrame(redraw); draw = undefined; window.removeEventListener('resize', refit); element.remove(); }
  async function open(parent: HTMLElement, render: (s: Size) => void, mode = '', many = false) {
    layout = mode; compact = many; draw = render;
    await resize();
    if (!draw || !parent.isConnected) return;
    window.addEventListener('resize', refit); parent.append(element);
    heading.focus({ preventScroll: true });
  }
  return { element, page, pen, key, sword, say, tell, face, picture, paint, open, dispose, place, button: (id: string) => buttons.get(id) };
}
