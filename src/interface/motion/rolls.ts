/**
 * The scrolls of a match (play/scroll.ts) as things of parchment between two rods. The page holds the final state from the
 * first frame, and so does every touch area: only the drawn paper, its lower rod and a copy of the line move.
 */
import { held, onTouch, pixel, poses, settle, still, unit } from './play';
import { STEP } from './times';

/** How much of the way is shown in each step: out with a knock at the end, back in faster. */
const OUT = [.16, .4, .66, .87, 1, 1.012], IN = [.62, .3, .08, 0];
/** A line feeds from the lower rod to the upper one; it stops one art pixel late. */
const FEED = [.12, .42, .74, 1];

const px = (element: Element, name: string) => parseFloat(getComputedStyle(element).getPropertyValue(name)) || 0;

/** The lower rod runs from one height to another, and the paper follows it. `end` is the height that the page has now. */
export function roll(scroll: HTMLElement, from: number, to: number, end = scroll.offsetHeight): void {
  if (!pixel() || still()) return;
  const u = unit(), open = to > from, rod = scroll.querySelector<HTMLElement>(':scope > .scroll-rod:last-of-type'), log = scroll.querySelector<HTMLElement>('.scroll-log');
  const edge = px(scroll, '--rod') || 10, tall = (open ? OUT : IN).map(part => Math.round((from + (to - from) * (open ? part : 1 - part)) / u) * u);
  if (!rod) return;
  const forget = onTouch(() => { for (const part of [scroll, rod, log]) if (part) settle(part); }), beat = STEP;
  held(scroll, tall.map(h => ({ bottom: `${end - h + edge - 2}px` })), { part: '::before', channel: 'roll', beat });
  held(scroll, tall.map(h => ({ visibility: 'visible', translate: `0 ${h - end}px` })), { part: '::after', channel: 'roll', beat });
  // A scroll without a log: its words are not there before the paper is.
  if (!log) held(scroll, tall.map(h => ({ clipPath: `inset(${-2 * u}px ${-4 * u}px ${Math.max(-2 * u, end - h)}px)` })), { channel: 'words', beat });
  // The rod turns: its light side is up in one step and down in the next.
  held(rod, tall.map((h, i) => ({ translate: `0 ${h - end}px`, scale: i % 2 ? '1 -1' : '1 1' })), { channel: 'roll', beat, done: forget });
  // A mask hides a row that is still rolled up. The row takes a press already: a mask does not change what a finger finds.
  if (log && log.offsetHeight) held(log, tall.map(h => ({ visibility: 'visible', maskImage: 'linear-gradient(#000 0 0)', maskRepeat: 'no-repeat', maskSize: `100% ${Math.max(0, h - log.offsetTop - edge)}px` })), { channel: 'roll', beat });
}

interface Line { nodes: Node[]; words: string }
const lineOf = (place: Element): Line => {
  const nodes = [...place.children].filter(node => !node.matches('.scroll-rod, .motion-feed, .motion-gold'));
  return { nodes: nodes.map(node => node.cloneNode(true)), words: nodes.map(node => node.textContent).join('') };
};
const made = (css: string) => { const node = document.createElement('i'); node.className = css; node.setAttribute('aria-hidden', 'true'); return node; };

export function watchScrolls(screen: HTMLElement): (looked: boolean) => void {
  let seen: { mine: Line; foe: Line; gold: 'mine' | 'foe' | ''; open: boolean; last: number; tall: boolean; high: number } | undefined;
  /** Copies that lie on a scroll while they move. The page builds its lines again at each update: they go back on it. */
  const laid = new Map<HTMLElement, HTMLElement>();
  const lay = (scroll: HTMLElement, node: HTMLElement) => { laid.set(node, scroll); scroll.insertBefore(node, scroll.querySelector(':scope > .scroll-rod:last-of-type')); return () => { laid.delete(node); node.remove(); }; };

  function feed(scroll: HTMLElement, place: HTMLElement, old: Line, now: Line) {
    const u = unit(), box = place.getBoundingClientRect(), out = scroll.getBoundingClientRect(), edge = px(scroll, '--rod') || 10;
    const high = Math.round((scroll.offsetHeight - 2 * edge) / u) * u, feeds = made('motion-feed'), track = document.createElement('i');
    const same = place === scroll, left = same ? 2 : box.left - out.left;
    Object.assign(feeds.style, { left: `${left}px`, top: `${edge}px`, width: `${(same ? out.width : box.width) - (same ? 4 : 0)}px`, height: `${high}px`, paddingInline: same ? '12px' : '0' });
    for (const line of [old, now]) { const row = document.createElement('i'); row.append(...line.nodes); track.append(row); }
    feeds.append(track);
    const gone = lay(scroll, feeds); scroll.dataset.feeds = '';
    held(track, FEED.map(part => ({ translate: `0 ${-Math.round((high * part + (part === 1 ? u : 0)) / u) * u}px` })), { beat: STEP, done: () => { gone(); if (![...laid].some(([node, on]) => on === scroll && node.matches('.motion-feed'))) delete scroll.dataset.feeds; } });
  }
  /** The gold runs over the paper from the left, or leaves it to the right. The paper has its final colour already. */
  function gold(scroll: HTMLElement, comes: boolean) {
    const u = unit(), wide = Math.round(scroll.offsetWidth / u), cover = made('motion-gold');
    cover.dataset.pale = String(comes);
    const gone = lay(scroll, cover);
    held(cover, [0, .1, .3, .55, .8, .95].map(part => ({ clipPath: `inset(0 0 0 ${Math.round(wide * part) * u}px)` })), { beat: STEP, delay: comes ? 2 * STEP : 0, done: gone });
  }

  return looked => {
    const mine = screen.querySelector<HTMLElement>('.match-scroll'), foe = screen.querySelector<HTMLElement>('.foe-scroll'), line = mine?.querySelector<HTMLElement>('.scroll-mine');
    if (!mine || !foe || !line) return;
    for (const [node, scroll] of laid) if (node.parentNode !== scroll && scroll.isConnected) scroll.insertBefore(node, scroll.querySelector(':scope > .scroll-rod:last-of-type'));
    const tall = screen.hasAttribute('data-stands'), rows = [...mine.querySelectorAll<HTMLElement>('.scroll-move')], last = rows.length ? Math.max(...rows.map(row => Number(row.dataset.step))) : -1;
    const now = { mine: lineOf(line), foe: lineOf(foe), gold: (mine.hasAttribute('data-new') ? 'mine' : foe.hasAttribute('data-new') ? 'foe' : '') as 'mine' | 'foe' | '', open: mine.hasAttribute('data-open'), last, tall, high: mine.offsetHeight };
    const was = seen; seen = now;
    if (!was || !pixel() || still() || !mine.offsetHeight) return;
    const closed = parseFloat(screen.style.getPropertyValue('--t-shut')) || mine.offsetHeight, open = parseFloat(screen.style.getPropertyValue('--t-open')) || mine.offsetHeight;
    if (now.open !== was.open && !tall) {
      if (now.open) {
        roll(mine, closed, open);
        const hand = screen.querySelector('.play-own > .play-hand'); // the paper rolls over the cards: they go when it lies on them
        if (hand) held(hand, OUT.map(() => ({ visibility: 'visible' })), { channel: 'under', beat: STEP });
      } else roll(mine, open, closed);
      return;
    }
    // The board shows another moment, or comes back from it: the lines follow it, and nothing new is written.
    if (looked || screen.hasAttribute('data-looking')) return;
    const newer = last > was.last;
    if (!newer) return;
    if (tall && was.tall) {
      if (now.high > was.high && was.high) roll(mine, was.high, now.high); // beside the board the paper gets one more line for each turn
      const row = rows.find(button => Number(button.dataset.step) === last), log = row?.parentElement;
      if (!row || !log) return;
      if (foe.offsetHeight && now.foe.words !== was.foe.words) { if (was.foe.words) { feed(foe, foe, was.foe, now.foe); gold(foe, true); } else roll(foe, 2 * (px(foe, '--rod') || 10), foe.offsetHeight); }
      const u = unit(), high = Math.round(row.offsetHeight / u), feeds = log.scrollHeight > log.clientHeight + 4 && getComputedStyle(row).gridColumnStart === '1';
      for (const part of feeds ? rows : [row]) poses(part, [{ y: Math.round(high * .8), cut: [0, 0, part === row ? Math.round(high * .8) : 0, 0] }, { y: Math.round(high * .4), cut: [0, 0, part === row ? Math.round(high * .4) : 0, 0] }, { y: -1 }], { beat: STEP });
      return;
    }
    if (tall || now.open) return;
    if (now.foe.words !== was.foe.words && now.gold === 'foe') {
      if (was.foe.words) feed(foe, foe, was.foe, now.foe); else roll(foe, 2 * (px(foe, '--rod') || 10), foe.offsetHeight);
    }
    if (now.mine.words !== was.mine.words && now.gold === 'mine') feed(mine, line, was.mine, now.mine);
    if (now.gold !== was.gold) {
      if (now.gold && (now.gold === 'mine' || was.foe.words)) gold(now.gold === 'mine' ? mine : foe, true);
      if (was.gold) gold(was.gold === 'mine' ? mine : foe, false);
    }
  };
}
