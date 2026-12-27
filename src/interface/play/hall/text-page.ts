import './text-page.css';
import type { Page, View } from '../page/frame';
import { line, ready, widthOf, write, type Tone } from '../page/letters';
import { diamond, fill } from '../field-guide/draw';
import { phoneHall } from './asked';

/** A PAGE OF TEXT behind Settings: Privacy, Terms, Support and Credits, and all rules in the Guide. The words come from the page itself (public/privacy.html), so there is one text of each. They stand in the letters of the game on the wall
 * under the clockwork, and the page scrolls. A link to another of these pages opens here too; every other link opens beside the game. All places are in dots, one CSS pixel each (on a phone two pixels of the screen). */
const FOLDER = '/ui/lands/rooms/', SNOW: Tone = '#f6fbff', SILVER: Tone = '#d8e6f8', DIM: Tone = '#a6bad6', GOLD: Tone = '#ffe08a', EDGE = '#080c14', RULE = '#364968';
type Run = { text: string; to?: string };
type Kind = 'h2' | 'p' | 'li' | 'small';
interface Block { kind: Kind; runs: Run[]; sign?: string }
/** The title and the parts of a page. */
export function readText(html: string): { title: string; blocks: Block[] } {
  const main = new DOMParser().parseFromString(html, 'text/html').querySelector('main'); if (!main) throw new Error('No text');
  const blocks: Block[] = [], runs = (part: Element): Run[] => {
    const out: Run[] = []; for (const node of part.childNodes) { if (node instanceof Element && /^(UL|OL)$/.test(node.tagName)) continue; const text = (node.textContent ?? '').replace(/\s+/g, ' '); if (text) out.push({ text, ...node instanceof HTMLAnchorElement && { to: node.getAttribute('href') ?? '' } }); }
    const first = out[0], last = out.at(-1); if (first) first.text = first.text.trimStart(); if (last) last.text = last.text.trimEnd(); return out;
  };
  const walk = (parent: Element) => { let n = 0; for (const part of parent.children) {
    if (part.tagName === 'H1') continue;
    if (/^(UL|OL)$/.test(part.tagName)) { walk(part); continue; }
    const kind: Kind = part.tagName === 'H2' ? 'h2' : part.tagName === 'LI' ? 'li' : part.className === 'meta' ? 'small' : 'p', own = runs(part); if (own.length) blocks.push({ kind, runs: own, ...parent.tagName === 'OL' && { sign: `${++n}.` } });
    for (const list of part.querySelectorAll(':scope > ul, :scope > ol')) walk(list);
  } };
  walk(main); return { title: main.querySelector('h1')?.textContent?.trim() ?? '', blocks };
}
/** `link`: the number of its run, when that is a link. */
type Word = { text: string; link?: number };
/** The words of a part in lines of at most `room` dots. A sign after a link belongs to its last word. */
export function setLines(runs: readonly Run[], size: number, room: number, face: 'regular' | 'bold'): Word[][] {
  const words: Word[][] = [[]]; runs.forEach(({ text, to }, n) => text.split(' ').forEach((part, i) => { if (i) words.push([]); if (part) words.at(-1)!.push({ text: part, ...to !== undefined && { link: n } }); }));
  const said = (list: readonly Word[][]) => list.map(word => word.map(({ text }) => text).join('')).join(' '), rows: Word[][][] = [];
  for (const word of words.filter(word => word.length)) { const last = rows.at(-1); if (last && widthOf(said([...last, word]), size, face) <= room) last.push(word); else rows.push([word]); }
  return rows.map(row => { const out: Word[] = []; row.forEach((word, i) => word.forEach((part, n) => { const last = out.at(-1), space = i && !n ? ' ' : ''; if (last && last.link === part.link) last.text += space + part.text; else { if (last && space) last.text += space; out.push({ ...part }); } })); return out; });
}
/** The scroll of a text: the drawn letters, and the real words above them. `open` follows a link. */
function scroll({ blocks, title }: ReturnType<typeof readText>, phone: boolean, open: (to: string) => void): HTMLElement {
  const [left, top, wide, high] = phone ? [40, 176, 505, 1050] : [84, 122, 562, 780], size = phone ? 24 : 18, step = Math.round(size * 1.34), inset = Math.round(size * 1.1), room = wide - 14;
  const box = document.createElement('div'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!; /* off the graphics card: a thousand words on one long picture stop the page for seconds there */ box.className = 'look-text'; box.tabIndex = 0; box.role = 'region'; box.ariaLabel = title; Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${wide}px`, height: `${high}px` });
  const draws: (() => void)[] = [], parts: HTMLElement[] = []; let y = Math.round(size * .6);
  blocks.forEach(({ kind, runs, sign }, n) => {
    const head = kind === 'h2', face = head ? 'bold' as const : 'regular' as const, big = head ? size + (phone ? 4 : 4) : size, from = kind === 'li' ? inset + (sign ? 6 : 0) : 0, rows = setLines(runs, big, room - from, face);
    if (n) y += head ? size : kind === 'li' && blocks[n - 1].kind === 'li' ? 5 : Math.round(size * .6);
    const part = document.createElement(head ? 'h2' : 'p'), first = y; part.className = 'look-text-part'; part.role = kind === 'li' ? 'listitem' : null;
    const links = runs.map(({ text, to }) => { if (to === undefined) { part.append(text); return undefined; } const link = document.createElement('a'); link.href = to; link.textContent = text; part.append(link); return link; }), placed = new Set<number>();
    if (kind === 'li') { const mid = y; draws.push(() => { if (sign) write(pen, sign, { size, face: 'regular', tone: GOLD, x: 0, y: mid, anchor: 0 }); else diamond(pen, '#d9a24c', 5, mid, 3); }); }
    for (const row of rows) {
      const whole = row.map(({ text }) => text).join(''), places = line(whole, big, face).at, mid = y; let before = 0;
      for (const { text, link } of row) {
        const shown = text.trimEnd(), seen = text.replace(/ /g, '').length, x = from + (places[before]?.[0] ?? 0), width = widthOf(shown, big, face); before += seen; if (!seen) continue;
        draws.push(() => { write(pen, shown, { size: big, face, tone: link !== undefined ? GOLD : head ? SNOW : kind === 'small' ? DIM : SILVER, x, y: mid, anchor: 0 }); if (link !== undefined) fill(pen, '#8a6a34', x, mid + Math.round(size * .55), width, 1); });
        if (link === undefined) continue;
        // A link that breaks has one box in each line. The first one is the link itself.
        const own = placed.has(link) ? links[link]!.cloneNode(true) as HTMLAnchorElement : links[link]!; if (placed.has(link)) { own.tabIndex = -1; own.ariaHidden = 'true'; part.append(own); } placed.add(link);
        Object.assign(own.style, { left: `${x}px`, top: `${mid - first}px`, width: `${width}px`, height: `${step}px` }); own.addEventListener('click', event => { event.preventDefault(); open(runs[link].to!); });
      }
      y += step;
    }
    Object.assign(part.style, { top: `${first - step / 2}px`, height: `${y - first}px` }); parts.push(part);
  });
  canvas.width = wide; canvas.height = y + size; canvas.ariaHidden = 'true'; Object.assign(canvas.style, { width: `${wide}px`, height: `${y + size}px` }); for (const draw of draws) draw(); box.prepend(canvas, ...parts); return box;
}
/** The painted page round a text. `close`: the cross in the corner. `follow`: a press on a link. */
export function wordsView(read: ReturnType<typeof readText>, close: () => void, follow: (to: string) => void = () => {}): View {
  const phone = phoneHall(); return {
    phone, scene: `${FOLDER}${phone ? 'phone/' : ''}settings.webp`,
    words: [{ text: read.title, as: 'h1', word: phone ? { size: 36, tone: 'cream', x: 28, y: 112, anchor: 0 } : { size: 34, x: 42, y: 45, anchor: 0, tone: SNOW, edge: EDGE } }],
    keys: [{ id: 'close', at: phone ? [507, 77, 72, 70] : [642, 16, 60, 60], text: 'Close', press: close }], parts: [scroll(read, phone, follow)],
    paint(pen) {
      const [x, y, w, h] = phone ? [18, 158, 549, 1086] : [60, 104, 598, 814]; fill(pen, EDGE, x - 1, y - 1, w + 2, h + 2); fill(pen, RULE, x, y, w, h); fill(pen, '#0b101c', x + 1, y + 1, w - 2, h - 2); fill(pen, '#1a2438', x + 1, y + 1, w - 2, 1);
      for (const at of [y, y + h - 1]) { diamond(pen, EDGE, x + (w >> 1), at, 5); diamond(pen, '#f0c25c', x + (w >> 1), at, 4); }
    },
  };
}
/** `name`: privacy, terms, support, credits or delete-data. `html`: the page. `other`: a link to another of them. */
export function textPage(html: string, other: (name: string) => void): { first(): View; open(page: Page): void } {
  let page: Page | undefined;
  const follow = (to: string) => { const own = /^\.?\/?(privacy|terms|support|credits|delete-data)\.html/.exec(to); if (own) other(own[1]); else if (to.startsWith('mailto:')) location.href = to; else window.open(new URL(to, location.href), '_blank', 'noopener'); };
  const view = wordsView(readText(html), () => page?.back(), follow);
  return { first: () => view, open(opened) { page = opened; } };
}
/** Fetches a page of text, and waits for the letters. */
export async function bringText(href: string): Promise<string> { const [answer] = await Promise.all([fetch(href), ready()]); if (!answer.ok) throw new Error(`${answer.status}`); return answer.text(); }
