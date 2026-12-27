import { mini } from '../onepixel/mini';

/** The last two moves on your scroll, his and yours, the newest at the right or below. They are read from the list of all moves (scroll.ts), so both always say the same.
 * A figure stands for the word that names it: "Pawn e2 to e4" is a Pawn and "e2 to e4". */
const FIGURE = /^[A-Z][a-z]+ (?=[a-h][1-8] to |captures |shoots |pushes |swaps )/;

export function shorten(words: string, figure: boolean): string { return figure ? words.replace(FIGURE, '') : words; }
/** The move that the board shows, and the one before it. */
export function pair<T>(rows: readonly T[], now: number): readonly T[] { const last = now < 0 ? rows.length - 1 : now; return rows.slice(Math.max(0, last - 1), last + 1); }

/** speech.ts remembers which size of letters a text needs, by the window and not by the paper. This paper is another one, so a text that is still too high here takes the next step down. */
function tight(game: HTMLElement): void {
  const reader = game.querySelector<HTMLElement>(':scope > .play-reader'), copy = reader?.querySelector<HTMLElement>('.play-narr-copy'); if (!reader || !copy || game.dataset.says !== 'words') return;
  for (let fit = +(reader.dataset.fit ?? 4); fit < 4 && copy.scrollHeight > reader.clientHeight - 2 * parseFloat(getComputedStyle(reader).paddingTop) + 1; ) reader.dataset.fit = String(++fit);
}
let watch: MutationObserver | undefined, seen: Element | undefined;
export function arrange(game: HTMLElement): void {
  const scroll = game.dataset.bar === undefined ? null : game.querySelector<HTMLElement>(':scope > .match-scroll');
  if (!scroll) { watch?.disconnect(); watch = seen = undefined; for (const old of game.querySelectorAll('.kd-moves')) old.remove(); return; }
  if (seen !== scroll) {
    watch?.disconnect(); seen = scroll; watch = new MutationObserver(() => { write(scroll); spread(game); tight(game); });
    const mine = scroll.querySelector('.scroll-mine'), log = scroll.querySelector('.scroll-log'); if (mine) watch.observe(mine, { childList: true }); if (log) watch.observe(log, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
    watch.observe(game, { attributes: true, attributeFilter: ['data-folded', 'data-tray', 'data-notice', 'data-watching', 'data-says'] });
    const reader = game.querySelector(':scope > .play-reader'); if (reader) watch.observe(reader, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-fit'] });
  }
  write(scroll); spread(game); tight(game);
}
function write(scroll: HTMLElement): void {
  const rows = [...scroll.querySelectorAll<HTMLElement>('.scroll-log > .scroll-move')], two = pair(rows, rows.findIndex(row => row.getAttribute('aria-current') === 'step'));
  let place = scroll.querySelector<HTMLElement>(':scope > .kd-moves'); if (!place) { place = document.createElement('div'); place.className = 'kd-moves'; place.ariaHidden = 'true'; scroll.insertBefore(place, scroll.querySelector(':scope > .scroll-rod:last-of-type')); }
  const key = two.map(row => `${row.dataset.step} ${row.textContent}`).join('|') || 'none'; if (place.dataset.key === key) return; place.dataset.key = key;
  if (!two.length) { place.textContent = 'No move yet'; return; }
  place.replaceChildren(...two.map((row, i) => {
    const line = document.createElement('span'), old = row.querySelector('img'), words = row.querySelector('.scroll-words'), text = document.createElement('span'); line.dataset.side = row.dataset.side; if (i === two.length - 1) line.dataset.new = '';
    if (old?.getAttribute('src')) { const figure = new Image(); figure.alt = ''; figure.draggable = false; figure.className = 'play-figure'; figure.src = old.getAttribute('src')!; line.append(figure); }
    text.textContent = shorten(words?.textContent ?? '', !!old); if (text.textContent.length > 11) text.dataset.long = text.textContent.length > 22 ? 'very' : ''; line.append(text); return line;
  }));
}
/** The buttons stand where the cards lie, so the cards fold away while a move waits, and only then: they stay open while a piece is chosen and while the rival plays. pile.ts folds them there too. Beside the sword they have their own place and never fold. */
const acts = (game: HTMLElement) => game.dataset.sword === undefined && (game.dataset.tray === 'seal' || (game.dataset.notice ?? '0') !== '0' || game.dataset.watching !== undefined);
/** In the pile each card shows its whole picture at half the size, drawn again for that size: a slice of the large one says nothing. */
function pile(game: HTMLElement): void {
  if (game.dataset.folded !== undefined) for (const image of game.querySelectorAll<HTMLImageElement>('.play-hand > .play-card > img')) if (image.complete && image.naturalWidth) { const small = mini(image, 64, 36, 1); if (image.style.getPropertyValue('--small') !== small) image.style.setProperty('--small', small); }
}
function spread(game: HTMLElement): void { pile(game); if (game.dataset.folded !== undefined && !acts(game)) { delete game.dataset.folded; game.querySelector('.play-hand')?.setAttribute('aria-expanded', 'true'); } }
