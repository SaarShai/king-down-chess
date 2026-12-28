import { placePaperGrid } from '../../interface/play/board-cursor';
import { mini } from './mini';
import { iconCoverage, SAMPLES } from './icon-coverage';
import './letters.css';
import { bar, beam, brokenCrown, chevron, crown, disc, dots, ENAMEL, frame, glint, grow, medal, oak, plate, tinyCrown, type Cells } from './paint';
import { lower, raise } from './standard';

/** Puts the interface of a match in the pixels of a character. A trial: only with `?pixels=one`, and only in the Pixel look.
 * Every part keeps its place and its size; a drawing gets as many pixels as the screen needs. A part whose size is no whole number of pixels
 * is drawn at the nearest whole number and stands in the middle of its old place: a drawing is never stretched.
 * The rules here only change pictures. Places, sizes and words belong to the sheets of the interface. */
const ROOT = ':root:not(#_#_#_#_)[data-gui=pixel][data-one]';
/** The letters of the Pixel look (`data-pxt`, see interface/pixel/skin.css): size in CSS pixels, face, and the height of a line. A name that ends in b is bold, in i italic. */
const LETTERS: Record<string, [css: number, face: 'Text' | 'Title', high: number]> = {
  t14: [14, 'Text', 1.14], t14b: [14, 'Text', 1.14], t16: [16, 'Text', 1.1875], t16b: [16, 'Text', 1.1875], t16i: [16, 'Text', 1.1875], t18: [18, 'Text', 1.1667], t18b: [18, 'Text', 1.1667], t18i: [18, 'Text', 1.1667],
  t21: [21, 'Text', 1.1429], t22b: [22, 'Text', 1.1819], t24: [24, 'Text', 1.1667], t24b: [24, 'Text', 1.1667], t28: [28, 'Text', 1.14], t28b: [28, 'Text', 1.14],
  c16: [16, 'Title', 1.125], c18: [18, 'Title', 1.1112], c24: [24, 'Title', 1.1667], c28: [28, 'Title', 1.1429], c34: [34, 'Title', 1.1177],
};
/** The rule for one kind of letters: the drawing whose pixels are the pixels of a character here. A line is a whole number of pixels high, so that the next line stands on the grid too.
 * Without such a drawing (letters.css) the old letters stay. */
function letter(mark: string, one: number, has: (family: string, weight: string, style: string) => boolean): string {
  const [css, face, high] = LETTERS[mark], n = Math.round(css / one), family = `KD One ${face} ${n}`, weight = face === 'Title' || mark.endsWith('b') ? '700' : '400', style = mark.endsWith('i') ? 'italic' : 'normal';
  return has(family, weight, style) ? `& [data-pxt=${mark}]:not(.play-versus *) { font: ${style} ${weight} ${+(n * one).toFixed(4)}px/${+(Math.round(css * high / one - .01) * one).toFixed(4)}px '${family}', ${face === 'Title' ? "'Cinzel', serif" : "'Alegreya Sans', sans-serif"} !important; }` : '';
}
/** The two scrolls of a match that is over. */
const RESULT = '& .play-game[data-log][data-reading=result] .play-result :is(.play-result-body, .result-tools)';
/** Signs that the result draws without a line drawing of its own: the same lines as `interface/play/insignia.ts`. */
const SIGNS: Record<string, string> = {
  share: 'M12 15V2m-5 5 5-5 5 5M5 10H3v11h18V10h-2', star: 'M12 2q1 9 10 10-9 1-10 10Q11 13 2 12q9-1 10-10Z', learn: 'M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3zM12 6v15', rewind: 'M11 5L2 12l9 7zM22 5l-9 7 9 7z',
};

let worn = '', turn = 0, sheet: HTMLStyleElement | undefined, extra: HTMLStyleElement | undefined, watch: MutationObserver | undefined;

/** `willReadFrequently`: these small pictures never go to the graphics card. Reading one back there waits until the whole board is drawn. */
function picture(cells: Cells): string {
  const canvas = document.createElement('canvas'); canvas.width = cells.w; canvas.height = cells.h;
  canvas.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(cells.data, cells.w, cells.h), 0, 0); return `url(${canvas.toDataURL()})`;
}
const loaded = (src: string) => new Promise<HTMLImageElement>((done, fail) => { const image = new Image(); image.onload = () => done(image); image.onerror = fail; image.src = src; });
/** How much of each cell a drawing covers, from samples eight times as fine. */
function cover(image: CanvasImageSource, w: number, h: number, box: [x: number, y: number, w: number, h: number], counts: (r: number, g: number, b: number, a: number) => boolean): Float32Array {
  const F = 8, canvas = document.createElement('canvas'); canvas.width = w * F; canvas.height = h * F;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!; pen.drawImage(image, box[0] * F, box[1] * F, box[2] * F, box[3] * F);
  const { data } = pen.getImageData(0, 0, w * F, h * F), out = new Float32Array(w * h);
  for (let y = 0; y < h * F; y++) for (let x = 0; x < w * F; x++) { const i = (y * w * F + x) * 4; if (counts(data[i], data[i + 1], data[i + 2], data[i + 3])) out[Math.floor(y / F) * w + Math.floor(x / F)] += 1 / (F * F); }
  return out;
}
/** The sign of a power, taken from its painted disc and put on the cells. The painted disc fills its picture; the drawn ring is wider, so the sign takes seven tenths. */
async function signOf(power: string, n: number, r: number): Promise<(x: number, y: number) => boolean> {
  const image = await loaded(`/ui/powers/${power}.webp`), inner = n - 2 * (Math.max(1, Math.round(r * .75)) + grow(2, r) + Math.max(1, Math.round(r * .5))), size = Math.round(inner * 1.02), at = (n - size) / 2;
  const share = cover(image, n, n, [at, at, size, size], (red, green, blue, a) => a > 128 && Math.min(red, green, blue) > 150);
  const ink = share.map((v, i) => Number(v >= .5 && Math.hypot(i % n + .5 - n / 2, Math.floor(i / n) + .5 - n / 2) < inner / 2 - .5));
  // The painted disc has a small shine on its rim. It is bright too, but it is no part of the sign.
  for (let from = 0; from < ink.length; from++) {
    if (ink[from] !== 1) continue; const group = [from]; ink[from] = 2;
    for (const at of group) for (const to of [at - 1, at + 1, at - n, at + n, at - n - 1, at - n + 1, at + n - 1, at + n + 1]) if (ink[to] === 1) { ink[to] = 2; group.push(to); }
    const shine = group.every(at => at % n + Math.floor(at / n) < n * .72) && group.length < n * n * .005; if (shine) for (const at of group) ink[at] = 0;
  }
  // The Pawn of Sacrifice is only eight cells wide: drawn by hand, the same on both sides.
  if (power === 'sacrifice') {
    const rows = ['...##...', '..####..', '..####..', '...##...', '..####..', '...##...', '...##...', '..####..', '.######.', '.######.'], cell = n / 44;
    for (let y = Math.floor(16 * cell); y < 27.5 * cell; y++) for (let x = Math.floor(17 * cell); x < 27 * cell; x++) ink[y * n + x] = rows[Math.floor((y + .5) / cell - 17)]?.[Math.floor((x + .5) / cell - 18)] === '#' ? 2 : 0;
  }
  return (x, y) => x >= 0 && y >= 0 && x < n && y < n && ink[y * n + x] === 2;
}
/** A line drawing of the interface on the cells: the lines are as strong as the letters beside them, two cells wide or on a phone three, and the drawing stands where its edges are sharpest. */
async function iconOf(svg: SVGElement, n: number, look: Pick<CSSStyleDeclaration, 'fill' | 'stroke' | 'strokeWidth' | 'strokeLinecap' | 'strokeLinejoin'> = getComputedStyle(svg)): Promise<string> {
  const copy = svg.cloneNode(true) as SVGElement, view = (svg.getAttribute('viewBox') ?? '0 0 24 24').split(/[\s,]+/).map(Number), F = 4;
  copy.removeAttribute('class'); copy.removeAttribute('style'); copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', String(n * F)); copy.setAttribute('height', String(n * F));
  const fill = look.fill !== 'none' && !/^rgba\(.*, 0\)$/.test(look.fill), line = look.stroke !== 'none';
  copy.setAttribute('fill', fill ? '#000' : 'none'); if (line) copy.setAttribute('stroke', '#000');
  copy.setAttribute('stroke-width', String(Math.max((parseFloat(look.strokeWidth) || 1.8) * 1.45, (one < .8 ? 3.1 : 2.1) * view[2] / n))); copy.setAttribute('stroke-linecap', look.strokeLinecap); copy.setAttribute('stroke-linejoin', look.strokeLinejoin); copy.setAttribute('color', '#000');
  const text = new XMLSerializer().serializeToString(copy), key = `${n} ${text}`, had = icons.get(key); if (had) return had;
  const made = drawIcon(text, n); icons.set(key, made); made.catch(() => icons.delete(key)); return made;
}
/** Each match dresses the page again: a drawing that was made once serves again. */
const icons = new Map<string, Promise<string>>(), medals = new Map<string, string>();
async function drawIcon(text: string, n: number): Promise<string> {
  const image = await loaded('data:image/svg+xml,' + encodeURIComponent(text));
  const source = document.createElement('canvas'); source.width = source.height = n * SAMPLES;
  const raster = source.getContext('2d', { willReadFrequently: true })!;
  raster.drawImage(image, 0, 0, source.width, source.height);
  const best = iconCoverage(raster.getImageData(0, 0, source.width, source.height).data, n);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = n; const pen = canvas.getContext('2d', { willReadFrequently: true })!, out = pen.createImageData(n, n);
  best?.forEach((v, i) => { out.data[i * 4 + 3] = v >= .5 ? 255 : 0; }); pen.putImageData(out, 0, 0); return `url(${canvas.toDataURL()})`;
}

/** The rules for the parts that are only pictures. `one` is a character's pixel in CSS pixels, `r` how many of them stand along a pixel of the old drawing. */
function rules(one: number, r: number): string {
  const px = (n: number) => `${+(n * one).toFixed(4)}px`, nine = ({ cells, slice }: { cells: Cells; slice: number }, fill = ' fill') => `${picture(cells)} ${slice}${fill} / ${px(slice)} repeat`;
  const spot = (cells: Cells, place = '50%') => `${picture(cells)} ${place} / ${px(cells.w)} ${px(cells.h)} no-repeat`, wood = oak(r), wall = beam(r), arrow = chevron(r), k = Math.max(1, Math.round(r * .5)), cap = grow(4, r);
  const stops = (tones: string[]) => tones.map((c, i) => `${c} ${i ? `calc(var(--k) + round(calc((var(--rod) - 2 * var(--k)) * ${i} / ${tones.length}), var(--one)))` : '0'} ${i < tones.length - 1 ? `calc(var(--k) + round(calc((var(--rod) - 2 * var(--k)) * ${i + 1} / ${tones.length}), var(--one)))` : '100%'}`).join(', ');
  const beads = `mask: linear-gradient(#000 0 0) 50% 0 / calc(100% - ${px(2 * k)}) 100% no-repeat, linear-gradient(#000 0 0) 0 50% / 100% calc(100% - ${px(2 * k)}) no-repeat;`;
  const faces = new Set([...document.fonts].map(({ family, weight, style }) => `${family.replace(/["']/g, '')} ${weight} ${style}`)), letters = Object.keys(LETTERS).map(mark => letter(mark, one, (...face) => faces.has(face.join(' ')))).filter(Boolean).join('\n  ');
  // The crown that shows where a King stands. The small drawing of 13 pixels serves where its pixels are large enough.
  const small = tinyCrown(), tiny = one < .8 ? `& .play-square .opening-crown { width: ${px(small.w)} !important; height: ${px(small.h)} !important; background-image: ${picture(small)}; }`
    : `& .play-square .opening-crown.opening-crown { width: ${px(13)} !important; height: ${px(9)} !important; background-image: url('${new URL('../../interface/pixel/parts/crown-tiny.webp', import.meta.url).href}'); }`;
  // Your King: his feet stay on the scroll. Where the pixels of this drawing would make him smaller (a phone) he keeps his size and his old pixels, until a finer drawing of 168 rows is there.
  const king = one >= 1 && 112 * one <= 130 ? `& .play-own > .own-bust { --pxk: ${one}; object-position: 50% 100% !important; }` : '';
  return `${ROOT} {
  --one: ${+one.toFixed(6)}px;
  & [data-one-at=flow] { position: relative; left: var(--one-x); top: var(--one-y); }
  & [data-one-at=free][data-one-at]:not(img:not([data-pxi])) { margin: var(--one-m) !important; }
  & [data-one-more] { border-image-outset: 0 var(--one-r) var(--one-b) 0 !important; }
  & .rival-seat::after { margin: var(--seat-y, 0) 0 0 var(--seat-x, 0); }
  & [data-one-sign]::before { position: relative; left: var(--sign-x); top: var(--sign-y); }
  --px-plate: ${nine(plate(r))}; --px-plate-down: ${nine(plate(r, 'down'))}; --px-plate-off: ${nine(plate(r, 'off'))};
  --px-bar: ${nine(bar(r))}; --px-bar-down: ${nine(bar(r, true))}; --px-frame: ${nine(frame(r), '')};
  --px-disc: ${spot(disc(r))}; --px-disc-down: ${spot(disc(r, true))};
  --px-beam: ${picture(wall)} var(--one-beam, 50%) 0 / ${px(wall.w)} ${px(wall.h)} repeat-x; --px-oak: ${picture(wood)} var(--one-oak, 50%) 0 / ${px(wood.w)} ${px(wood.h)} #7b3c1c; --g-beam: ${picture(wall)};
  & .play-game[data-layout=portrait]::after { --one-beam: calc(var(--one-in, 0px) + round(down, (100vw - ${px(wall.w)}) / 2, var(--one))); --one-oak: calc(var(--one-in, 0px) + round(down, (100vw - ${px(wood.w)}) / 2, var(--one))); background-position: var(--one-beam) 0, var(--one-oak) ${px(wall.h)}; }
  & .play-game[data-layout=portrait] .play-board-host { clip-path: inset(-600px -600px calc(.02px - var(--one) - var(--drop) + var(--one-y, 0px))); }
  & .play-game[data-land]:not([data-layout=wide]) { --bust-wall: round(var(--board-y) + var(--board) * .0535, var(--one)) !important; @media (max-width: 500px) { --bust-wall: round(var(--board-y) + var(--board) * .038, var(--one)) !important; } }
  & .scroll-rod, ${RESULT}::before, ${RESULT}::after { --k: ${px(k)}; border: 0; clip-path: polygon(var(--k) 0, calc(100% - var(--k)) 0, calc(100% - var(--k)) var(--k), 100% var(--k), 100% calc(100% - var(--k)), calc(100% - var(--k)) calc(100% - var(--k)), calc(100% - var(--k)) 100%, var(--k) 100%, var(--k) calc(100% - var(--k)), 0 calc(100% - var(--k)), 0 var(--k), var(--k) var(--k)); background:
    linear-gradient(#1c131c 0 var(--k), #0000 0 calc(100% - var(--k)), #1c131c 0),
    linear-gradient(90deg, #1c131c 0 var(--k), #0000 0 ${px(cap)}, #1c131c 0 ${px(cap + k)}, #0000 0 calc(100% - ${px(cap + k)}), #1c131c 0 calc(100% - ${px(cap)}), #0000 0 calc(100% - var(--k)), #1c131c 0),
    linear-gradient(${stops(['#fff3a6', '#facd61', '#facd61', '#eea930', '#d08224', '#a8641e', '#784013'])}) 0 0 / ${px(cap)} 100% no-repeat, linear-gradient(${stops(['#fff3a6', '#facd61', '#facd61', '#eea930', '#d08224', '#a8641e', '#784013'])}) 100% 0 / ${px(cap)} 100% no-repeat,
    linear-gradient(${stops(['#fffaf0', '#fff6e6', '#fbe6c8', '#f1d6b0', '#dcb487', '#c18f62', '#a06d45'])}); }
  & .play-game[data-bar='718x937-hand'] > .match-scroll:not([data-open]) > .scroll-rod { left: 0; right: auto; top: 0; bottom: 0; width: var(--rod); height: auto; &:last-child { left: auto; right: 0; } background:
    linear-gradient(90deg, #1c131c 0 var(--k), #0000 0 calc(100% - var(--k)), #1c131c 0),
    linear-gradient(#1c131c 0 var(--k), #0000 0 ${px(cap)}, #1c131c 0 ${px(cap + k)}, #0000 0 calc(100% - ${px(cap + k)}), #1c131c 0 calc(100% - ${px(cap)}), #0000 0 calc(100% - var(--k)), #1c131c 0),
    linear-gradient(90deg, ${stops(['#fff3a6', '#facd61', '#facd61', '#eea930', '#d08224', '#a8641e', '#784013'])}) 0 0 / 100% ${px(cap)} no-repeat, linear-gradient(90deg, ${stops(['#fff3a6', '#facd61', '#facd61', '#eea930', '#d08224', '#a8641e', '#784013'])}) 0 100% / 100% ${px(cap)} no-repeat,
    linear-gradient(90deg, ${stops(['#fffaf0', '#fff6e6', '#fbe6c8', '#f1d6b0', '#dcb487', '#c18f62', '#a06d45'])}); }
  ${RESULT} { background: linear-gradient(90deg, #33170e ${px(Math.max(1, Math.round(r)))}, var(--scroll-paper) 0 calc(100% - ${px(Math.max(1, Math.round(r)))}), #33170e 0) 50% / 100% calc(100% - 2 * var(--rod) + 2 * var(--u)) no-repeat; }
  & .motion-crown, & .play-game .play-result:not([data-outcome=loss], [data-outcome=draw]) .kd-paper-diorama::before { background: ${spot(crown(r), '50% 100%')} !important; }
  & :is(.motion-glint, .crown-glint) { background: ${spot(glint(r), '0 0')}; }
  & .play-game .play-result[data-outcome=loss] .kd-paper-diorama::before { background: ${spot(brokenCrown(r), '0 0')} !important; }
  & img[data-one-mini][data-pxi] { content: var(--one-mini) !important; width: var(--mini-w) !important; height: var(--mini-h) !important; }
  & .motion-trail { outline: 0; box-shadow: inset 0 0 0 ${px(k)} #33170e; ${beads} }
  & .motion-spark:not(.motion-trail) { ${beads} }
  & :is(.match-scroll, .foe-scroll)::before { border-width: 0 ${px(Math.max(1, Math.round(r)))}; }
  & .scroll-toggle::before { right: 12px; top: calc(50% - ${px(Math.round(arrow.h / 2))}); width: ${px(arrow.w)}; height: ${px(arrow.h)}; background: ${picture(arrow)} 0 0 / 100% 100% no-repeat; }
  & .play-game[data-log][data-reading=result] .play-result { & .play-result-body.play-result-body.play-result-body { height: round(var(--t-verdict-h), var(--one)); } & .result-tools { height: round(var(--ah), var(--one)); } }
  & .play-game img[src*="/ui/pixel/"] { --pxk: ${one} !important; } /* a figure in the interface is as large as on the board */
  & :is(.match-scroll, .foe-scroll, .play-narrator) img { object-position: 50% 100% !important; }
  & .kd-standard:has(> .one-standard) { background: none; box-shadow: none; &::before, &::after, & > .kd-silk { display: none; } & > .one-standard { position: absolute; image-rendering: pixelated; mask: none; } }
  ${tiny}
  ${letters}
  ${king}
}`;
}
/** The parts that need another picture first: the signs of the powers and the line drawings that are on the page. Without a line a sign can be lost: its coin stays as it is. */
async function later(one: number, r: number, mine: number): Promise<void> {
  const px = (n: number) => `${+(n * one).toFixed(4)}px`, n = grow(22, r), small = grow(11, r), out: string[] = [], signs: Record<string, string> = {}, seen = new Set<string>();
  await Promise.all(Object.keys(ENAMEL).map(async power => { const key = `${power} ${n} ${r}`; let art = medals.get(key); if (!art) { const sign = await signOf(power, n, r).catch(() => null); if (!sign) return; medals.set(key, art = picture(medal(r, power, sign))); } out.push(`& .play-power-coin img[src$="/medal-${power}.webp"] { content: ${art}; width: ${px(n)} !important; height: ${px(n)} !important; }`); }));
  await Promise.all(Object.entries(SIGNS).map(async ([name, d]) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')); svg.setAttribute('viewBox', '0 0 24 24'); path.setAttribute('d', d);
    signs[name] = await iconOf(svg, small, { fill: 'none', stroke: '#000', strokeWidth: '1.8', strokeLinecap: 'square', strokeLinejoin: 'miter' });
  }));
  const mask = (name: string) => `mask: ${signs[name]} 50% / ${px(small)} ${px(small)} no-repeat !important;`, tools = '& .play-game[data-log][data-reading=result] .play-result';
  out.push(`${tools} .play-result-body.play-result-body.play-result-body button.crown-print > [data-button-label]::before { ${mask('share')} }`,
    ...[['try', 'star'], ['puzzle', 'learn'], ['turn', 'rewind']].map(([part, sign]) => `${tools} .result-tools > .kd-button.play-result-${part}[data-place=paper]:not(:has(.table-icon))::before { ${mask(sign)} }`));
  const write = () => { if (mine === turn && extra) extra.textContent = `${ROOT} {\n  ${out.join('\n  ')}\n}`; };
  const icons = async () => {
    const fresh = [...document.querySelectorAll<SVGElement>('svg[data-ico]')].filter(svg => { const name = svg.dataset.ico!; return svg.childElementCount && !seen.has(name) && seen.add(name); }); if (!fresh.length) return;
    await Promise.all(fresh.map(async svg => { out.push(`& svg[data-ico=${svg.dataset.ico}] { --ico: ${svg.dataset.ico === 'more' ? picture(dots(r)) : await iconOf(svg, small)}; --ico-w: ${px(small)}; }`); })); write();
  };
  await icons(); write(); if (mine !== turn) return;
  watch?.disconnect(); watch = new MutationObserver(changes => {
    void icons(); soon();
    if (changes.some(c => [...c.addedNodes].some(n => n instanceof Element && n.matches('.motion-king, .motion-glint, .crown-glint')))) settle(); // before he is painted for the first time
  }); watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-ico', 'data-pxt', 'data-pxi', 'hidden', 'data-open'] }); soon();
}

/** A part that was moving when it was measured is measured again when it stands. */
const awaited = new WeakSet<Animation>();
function whenStill(game: Element): void {
  for (const move of game.getAnimations({ subtree: true })) {
    if (awaited.has(move) || move.playState !== 'running' || move.effect?.getComputedTiming().endTime === Infinity) continue;
    awaited.add(move); move.finished.then(soon, soon);
  }
}
/** Writes only what is new: each write makes the browser measure the page again before the next part. */
const say = (part: HTMLElement | SVGElement, name: string, value: string): void => { if (part.style.getPropertyValue(name) !== value) part.style.setProperty(name, value); };
/** The margin that moves a part by `--one-x` and `--one-y`, on top of its own four. */
export const moved = (own: string[]): string => own.map((v, i) => `calc(${v} ${i === 0 || i === 3 ? '+' : '-'} var(--one-${i % 2 ? 'x' : 'y'}))`).join(' ');
/** Puts every part that is not on the common grid on it, by less than one pixel. The grid starts at the corner of the page.
 * A part that moves by itself (`translate`) is left alone until it stands. A King who stands taller on his turn stands still, so he is put on the grid. Outer parts go first, because their contents move with them. */
let one = 1, stand = 1, queued = 0;
const PARTS = '.play-board-host, .rival-seat, .motion-king, .motion-glint, .crown-glint, .match-scroll, .foe-scroll, .play-power, .play-seat-ring, .play-result-body, .result-tools, .kd-paper-diorama, .kd-button, .opening-crown, [data-pxt], img[data-pxi], svg[data-ico]';
/** The squares that take a tap were placed over the board before it moved here, and no size changes: they follow it now.
 * While the board itself changes size, its picture still has the old one: the new fit places them then (main.ts). */
const follow = (part: HTMLElement | SVGElement): void => {
  if (!part.matches('.play-board-host')) return;
  const canvas = part.querySelector('canvas'), grid = part.parentElement?.querySelector<HTMLElement>(':scope > .play-grid');
  if (grid && canvas && Math.abs(canvas.clientHeight - part.clientHeight) <= 1) placePaperGrid(grid);
};
function settle(): void {
  queued = 0; const game = document.querySelector('.play-game'); if (!game || !worn) return; whenStill(game);
  // The wood of a tall window can start a little outside the glass.
  say(game as HTMLElement, '--one-in', `${-(parseFloat(getComputedStyle(game, '::after').left) || 0)}px`);
  for (const part of game.querySelectorAll<HTMLElement | SVGElement>(PARTS)) {
    if (part.closest('.play-versus')) continue; // the camera of that scene keeps its own grid (lands/meeting.ts)
    const old = [part.style.getPropertyValue('--one-x'), part.style.getPropertyValue('--one-y')].map(v => parseFloat(v) || 0), look = getComputedStyle(part); if (!part.dataset.oneAt && !/^(none|0px)$/.test(look.translate) && part.getAnimations().length) continue;
    // A picture gets a new margin each time that it is fitted into its box (`fit` in interface/pixel/dress.ts). It takes its own size off first, and for that moment the rule above lets go of it.
    if (part.dataset.oneAt === 'free' && part.matches('img[data-pxi]')) say(part, '--one-m', moved(part.style.getPropertyValue('--pm').split(' ')));
    let box: DOMRect | undefined;
    if (part.matches('[data-pxt]')) { const range = document.createRange(); range.selectNodeContents(part); box = range.getClientRects()[0]; } else box = (part.matches('.play-board-host') && part.querySelector('canvas') || part).getBoundingClientRect();
    if (!box?.width) continue;
    // The squares are drawn from the lower left corner of their canvas, so that corner goes on the grid. Everything else starts at the upper left.
    // Safari puts the layer of a canvas on a whole CSS pixel, the other browsers on a pixel of the screen. The board stands where both are right (`stand`).
    const grid = part.matches('.play-board-host') ? stand : one, [x, y] = [box.x - old[0], (part.matches('.play-board-host') ? box.bottom : box.y) - old[1]].map((at, i) => +(Math.round(at / (i ? grid : one)) * (i ? grid : one) - at).toFixed(4));
    // It stands well already. The browser keeps places in parts of 1/64 px, so the last figures of these two never come to rest: written again and again, they made it measure the page forty times in one frame.
    if (part.dataset.oneAt && Math.abs(x - old[0]) < .02 && Math.abs(y - old[1]) < .02) continue;
    if (Math.abs(x) < .01 && Math.abs(y) < .01) { if (part.dataset.oneAt) { loose(part); follow(part); } continue; }
    // The part moves in the layout, so that the browser rounds the letters and pictures inside from the new place.
    const flow = look.position === 'static' || look.position === 'relative' && look.left === 'auto' && look.top === 'auto';
    if (!flow && !part.dataset.oneAt) say(part, '--one-m', moved([look.marginTop, look.marginRight, look.marginBottom, look.marginLeft]));
    say(part, '--one-x', `${x}px`); say(part, '--one-y', `${y}px`); part.dataset.oneAt ||= flow ? 'flow' : 'free'; follow(part);
  }
  fill(game); raise(game, one, soon);
}
/** What a part needs besides its place. A plate that is a part of a pixel too small is drawn up to the next whole one. A sign without an element of its own (`::before`)
 * stands over the middle of its word or beside it, so it can lie on half a pixel. */
function fill(game: Element): void {
  for (const image of game.querySelectorAll<HTMLImageElement>('img[data-pxi][style*="--half"]')) {
    const high = parseFloat(image.style.getPropertyValue('--ph')), h = Math.round(high / one); if (!image.complete || !image.naturalHeight || !high || h <= 33) { delete image.dataset.oneMini; continue; }
    const w = Math.round(h * image.naturalWidth / image.naturalHeight), look = mini(image, w, h); if (image.style.getPropertyValue('--one-mini') !== look) image.style.setProperty('--one-mini', look);
    say(image, '--mini-w', `${+(w * one).toFixed(4)}px`); say(image, '--mini-h', `${+(h * one).toFixed(4)}px`); image.dataset.oneMini ??= '';
  }
  for (const part of game.querySelectorAll<HTMLElement>('.kd-button')) {
    const box = part.getBoundingClientRect(), [r, b] = [box.width, box.height].map(v => +((Math.ceil(v / one - .03) - v / one) * one).toFixed(4)); if (!box.width) continue;
    if (Math.max(r, b) < .01) { delete part.dataset.oneMore; continue; }
    say(part, '--one-r', `${Math.max(0, r)}px`); say(part, '--one-b', `${Math.max(0, b)}px`); part.dataset.oneMore ??= '';
  }
  for (const seat of game.querySelectorAll<HTMLElement>('.rival-seat')) { // his ledge hangs on the inner edge of the seat's border
    const box = seat.getBoundingClientRect(), own = getComputedStyle(seat), ledge = getComputedStyle(seat, '::after'); if (!box.width || !(parseFloat(ledge.width) > 0)) continue;
    const [x, y] = [box.x + parseFloat(own.borderLeftWidth) + parseFloat(ledge.left), box.y + parseFloat(own.borderTopWidth) + parseFloat(ledge.top)].map(at => +(Math.round(at / one) * one - at).toFixed(4));
    say(seat, '--seat-x', `${x}px`); say(seat, '--seat-y', `${y}px`);
  }
  for (const word of game.querySelectorAll<HTMLElement>('.crown-print > [data-button-label]')) {
    const box = word.getBoundingClientRect(), sign = getComputedStyle(word, '::before'), wide = parseFloat(sign.width); if (!box.width || !wide) continue;
    const over = getComputedStyle(word).flexDirection.startsWith('column'), [x, y] = [box.x + (over ? (box.width - wide) / 2 : 0), box.y + (over ? 0 : (box.height - wide) / 2)].map(at => +(Math.round(at / one) * one - at).toFixed(4));
    say(word, '--sign-x', `${x}px`); say(word, '--sign-y', `${y}px`); word.dataset.oneSign ??= '';
  }
}
const loose = (part: HTMLElement | SVGElement): void => { delete part.dataset.oneAt; part.style.removeProperty('--one-x'); part.style.removeProperty('--one-y'); part.style.removeProperty('--one-m'); };
const soon = (): void => { queued ||= requestAnimationFrame(settle); };

/** The rules of the last size: the next match on the same screen has the same. */
let ruled: { key: string; text: string } | undefined;
/** `unit` is one pixel of a character on this screen, in device pixels. */
export function wear(unit: number): void {
  const root = document.documentElement, dpr = devicePixelRatio || 1, u = parseFloat(getComputedStyle(root).getPropertyValue('--u')) || 2, name = `${unit / dpr} ${u}`; soon(); if (name === worn) return;
  one = unit / dpr; stand = one; worn = name; if (Number.isInteger(unit) && Number.isInteger(dpr)) for (let n = unit; ; n += unit) if (n % dpr === 0) { stand = n / dpr; break; }
  const mine = ++turn, r = u / one;
  sheet ??= document.head.appendChild(document.createElement('style')); extra ??= document.head.appendChild(document.createElement('style'));
  const key = `${one} ${r} ${document.fonts.size}`; if (ruled?.key !== key) ruled = { key, text: rules(one, r) }; sheet.textContent = ruled.text; root.dataset.one = ''; void later(one, r, mine);
}
export function takeOff(): void {
  turn++; worn = ''; lower(); watch?.disconnect(); watch = undefined; cancelAnimationFrame(queued); queued = 0; for (const part of document.querySelectorAll<HTMLElement | SVGElement>('[data-one-at]')) loose(part); for (const part of document.querySelectorAll<HTMLElement>('[data-one-more], [data-one-sign], [data-one-mini]')) { delete part.dataset.oneMore; delete part.dataset.oneSign; delete part.dataset.oneMini; } sheet?.remove(); extra?.remove(); sheet = extra = undefined; delete document.documentElement.dataset.one;
}
