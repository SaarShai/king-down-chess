/**
 * Keep the line boxes of the pixel drawings, with the smooth serif for words players read.
 * Each line drawing gets its name, so that the sheet can show the drawn icon. Each
 * pixel picture gets a size of whole device pixels in the same place. All marks are attributes that Paper ignores.
 */
import { dressWords } from '../play/speech';
import { fitHandle } from '../play/fit-handle';
const TEXT = { regular: [14, 16, 18, 21, 24, 28, 32, 36], bold: [14, 16, 18, 22, 24, 28, 32, 36], italic: [16, 18, 32] }, TITLE = [16, 18, 24, 28, 34];
const ICONS: Record<string, string> = {
  'M6 10h12l': 'lock', 'M2 12Q6 5': 'names', 'M3 6l5 5 4': 'crown', 'M8 5V2m8 ': 'bot', 'M3 7h4m4 0': 'setup', 'M4 3l4 1 1': 'duel',
  'M5 5h14l2 ': 'calendar', 'M3 3c0 8 1': 'learn', 'M12 7c-2.5': 'guide', 'M4 12h16M1': 'back', 'M4 12h16m-': 'next', 'M3 9h11a6 ': 'undo',
  'M7 5v14h3V': 'pause', 'M3 11 12 3': 'home', 'M12 15V2m-': 'share', 'M8 5l11 7-': 'play', 'M5 12l4.5 ': 'check', 'M5 5l14 14': 'close',
  'M20.5 12a8': 'clock', 'M12 2q1 9 ': 'star', 'M12 3a4 4 ': 'you', 'M3 11A9 9 ': 'replay', 'M10 8l6 4-': 'film', 'm9 3 1-1h4': 'settings',
};
const drawn = (path = '') => ICONS[Object.keys(ICONS).find(start => path.startsWith(start)) ?? ''];
const KIT: Record<string, string> = { next: 'chevron', learn: 'guide' };
/** Art pixels in one cell of the file: the figures are saved eight times larger, the portraits and cards as drawn. */
// The larger Gift Ring paintings scale down to their CSS boxes, even on a one-pixel display.
const cellOf = (src: string) => /\/ui\/pixel-art\/card-(giftring|crashlanding)/.test(src) ? 0 : /\/ui\/pixel\/|\/(?:cheer|greet|knee|bare|crown)-/.test(src) ? 8 : /\/ui\/pixel-art\//.test(src) ? 1 : 0;
const FIELD = 'input, textarea, select';
const PAINTED = '.play-card [data-button-label], .card-carried, .play-versus';
const SKIP = '.kd-sr, .play-square, .play-wordmark, [data-pxt=no]';

let observer: MutationObserver | undefined, waiting = 0;
/** A size can be a little larger than its text; the sizes for large text (150%) less so. */
const near = (sizes: number[], px: number) => sizes.reduce((best, size) => size <= px * (size > 24 || size === 21 ? 1.04 : 1.07) ? size : best, sizes[0]);

function letters(root: ParentNode): HTMLElement[] {
  const out: HTMLElement[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let last: Element | null = null;
  while (walk.nextNode()) {
    const text = walk.currentNode as Text, el = text.parentElement;
    if (!el || el === last || !text.data.trim() || el.closest(SKIP) || el.closest('svg, textarea, select')) continue;
    last = el; out.push(el);
  }
  if (root instanceof HTMLElement && root.matches(FIELD) && !root.closest(SKIP)) out.push(root);
  for (const field of root.querySelectorAll<HTMLElement>(FIELD)) if (!field.closest(SKIP)) out.push(field);
  return out;
}
function pick(el: HTMLElement): string {
  const s = getComputedStyle(el), dense = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t')) || 1, px = parseFloat(s.fontSize) / dense;
  if (/mono/i.test(s.fontFamily.split(',')[0])) return 'no';
  if (/title|cinzel|trajan/i.test(s.fontFamily.split(',')[0])) { const n = near(TITLE, px); return px >= 47 ? 'c24x2' : 'c' + n; }
  const bold = parseInt(s.fontWeight) >= 600, italic = s.fontStyle !== 'normal' && !bold;
  return 't' + near(italic ? TEXT.italic : bold ? TEXT.bold : TEXT.regular, px) + (italic ? 'i' : bold ? 'b' : '');
}
/** Every text under this part gets its letters. */
function spell(...roots: HTMLElement[]) {
  const words = roots.flatMap(letters);
  for (const el of words) { delete el.dataset.pxt; delete el.dataset.serif; delete el.dataset.fitText; delete el.dataset.tracked; }
  const sizes = words.map(pick);
  words.forEach((el, i) => { el.dataset.pxt = sizes[i]; });
  read(words.filter(el => el.dataset.pxt !== 'no' && !el.closest(PAINTED)));
  return words;
}

/**
 * The same button can be as wide as its label or fill its row. Keep only the space taken by the
 * label or its icon button. Recompute it with the pixel grid on each resize.
 * Batch reads before writes so a long list of moves needs no layout per line.
 */
function read(words: HTMLElement[]) {
  const plans = words.map(el => {
    const style = getComputedStyle(el), size = parseFloat(style.fontSize), line = style.lineHeight;
    const label = el.matches('[data-button-label], .kd-switch-state, .kd-daily-day, .about-inline a, .people-legal a, .setup-seat-edit > span') && !el.childElementCount;
    const block = el.matches('h1, h2, h3, p, .people-row-copy > *') || el.matches(FIELD);
    // Guide buttons put the words directly beside an icon, without a label span.
    const direct = el.matches('button:has(> svg), .fg-tabs button') ? parseFloat(style.width) : 0;
    const height = block || label ? parseFloat(style.height) : 0;
    const width = label && (height <= parseFloat(line) + 1 || el.matches('a')) && parseFloat(style.width) > 0 ? style.width : '';
    const min = label || el.matches('button, summary, label, .people-row-copy strong, .setup-seat-who, .kd-gauntlet-trail-step, .kd-gauntlet-seed') ? 14 : 16;
    return { el, line, width, height, size, min, block, direct };
  });
  for (const { el, width, line, block, height } of plans) {
    el.dataset.serif = width ? 'label' : '';
    if (width) el.style.setProperty('--text-width', width);
    if (block && height && (line === 'normal' || height > parseFloat(line) + 1)) {
      el.dataset.serif = 'block';
      el.style.setProperty('--text-height', height + 'px');
    }
  }
  // A wider face takes one step down. At the reading minimum, use closer spacing instead.
  const fit = plans.map(({ el, size, min, block, height, width, direct }) => {
    const delta = direct ? parseFloat(getComputedStyle(el).width) - direct : 0;
    const crowded = width && el.scrollWidth > el.clientWidth || block && height && Math.max(el.offsetHeight, el.scrollHeight) > height + 1;
    return { keep: Math.abs(delta) > .1, adjust: size < min || crowded || delta > .1 };
  });
  plans.forEach(({ el, size, min, line, direct }, i) => {
    if (fit[i].keep) {
      el.dataset.serif = 'control';
      el.style.setProperty('--text-width', direct + 'px');
    }
    if (!fit[i].adjust) return;
    el.style.setProperty('--text-size', Math.max(min, size - (direct ? 2 : 1)) + 'px');
    el.style.setProperty('--text-line', line);
    el.dataset.fitText = size <= min ? 'tight' : '';
  });
}
function draw(...roots: HTMLElement[]) {
  for (const root of roots) for (const svg of root.querySelectorAll<SVGElement>('svg.table-icon:not([data-ico]), svg.kd-icon:not([data-ico])')) {
    const name = svg.dataset.icon ? KIT[svg.dataset.icon] ?? svg.dataset.icon : drawn(svg.querySelector('path')?.getAttribute('d') ?? '');
    if (name) svg.dataset.ico = name;
  }
  const words = spell(...roots);
  for (const el of words) {
    if (el.matches('.home-seat-name[title]') && el.firstChild instanceof Text && el.clientWidth) {
      const node = el.firstChild;
      const shown = fitHandle(el.title, name => {
        if (node.data !== name) node.data = name;
        return el.scrollWidth <= el.clientWidth;
      });
      if (node.data !== shown) node.data = shown;
    } else if (el.matches('.play-result h3')) oneLine(el);
    else if (el.matches('.play-daily-rule')) aboveHand(el);
    else if (el.matches('.spell-text > *, .learn-short, .play-goal')) {
      // Keep the reading size above a small hand of cards.
      const room = el.matches('.learn-short') ? 3 : el.matches('.play-goal') ? 1 : 2;
      if (lines(el) > room) el.dataset.tracked = '';
    }
  }
  for (const root of roots) drawPictures(root);
}
function drawPictures(root: HTMLElement) {
  const images = [...root.querySelectorAll<HTMLImageElement>('img')]; if (root instanceof HTMLImageElement) images.push(root);
  fit(images);
  ground();
  for (const bow of root.querySelectorAll<SVGSVGElement>('.first-flight > svg:not([data-ink])')) ink(bow);
  for (const svg of root.querySelectorAll<SVGSVGElement>('.first-trail')) trail(svg);
  tags([...root.querySelectorAll<SVGGElement>('.guide-name')]);
}
/** Pixel letters have no small size. On a small board, where two plates would lie on each other, all names keep the letters and the plates of turn-guides.ts. */
function tags(names: SVGGElement[]) {
  const crowded = names.length > 3 && names.some(name => {
    const plate = name.querySelector('rect'), word = name.querySelector('text'), set = word?.getAttribute('textLength');
    if ('small' in name.dataset) return true; // these letters are small already: they say nothing about the width of the others
    if (!plate || !word) return false;
    word.removeAttribute('textLength'); const wide = word.getComputedTextLength() + 4; if (set) word.setAttribute('textLength', set);
    return wide > plate.width.baseVal.value + 5;
  });
  for (const name of names) if (crowded) name.dataset.small = ''; else tag(name);
}
/** The name of a piece on the board: letters and plate on whole pixels of the page. */
function tag(name: SVGGElement) {
  const [plate, word] = [name.querySelector('rect'), name.querySelector('text')], at = name.transform.baseVal.consolidate()?.matrix, page = name.ownerSVGElement?.getBoundingClientRect();
  if (!plate || !word || !at || !page) return;
  word.removeAttribute('textLength'); word.removeAttribute('lengthAdjust');
  const long = word.getComputedTextLength(), wide = 2 * Math.ceil(long / 2 + 2), high = 18, set = (el: Element, values: Record<string, number | string>) => { for (const key in values) el.setAttribute(key, String(values[key])); };
  set(name, { transform: `translate(${Math.round(page.left + at.e) - page.left} ${Math.round(page.top + at.f) - page.top})` });
  set(plate, { x: -wide / 2, y: -high / 2, width: wide, height: high }); set(word, { x: -Math.round(long / 2), y: 5, 'text-anchor': 'start' });
}
/** A check and the rule of a card stand above the cards: with large text the letters get smaller until they do. */
function aboveHand(rule: HTMLElement) {
  const own = rule.closest('.play-game')?.querySelector('.play-own'), hand = own?.querySelector<HTMLElement>(':scope > .play-hand'), copy = rule.parentElement;
  if (!own || !hand || !copy) return;
  const top = own.getBoundingClientRect().top + hand.offsetTop; // where the hand stands, also while it moves
  if (copy.getBoundingClientRect().top > top) return; // the words stand below the cards
  for (let i = TEXT.regular.indexOf(parseInt(rule.dataset.pxt!.slice(1))) - 1; TEXT.regular[i] >= 16 && copy.getBoundingClientRect().bottom > top - 1; i--) rule.dataset.pxt = 't' + TEXT.regular[i];
}
/** How many lines the words take. */
function lines(el: HTMLElement) {
  const words = document.createRange(); words.selectNodeContents(el);
  return new Set([...words.getClientRects()].map(line => Math.round(line.top))).size;
}
/** The words of the result take the largest letters that keep them on one line. A very long name takes two lines. */
function oneLine(title: HTMLElement) {
  for (const size of TITLE.filter(n => 'c' + n <= title.dataset.pxt!).reverse()) { title.dataset.pxt = 'c' + size; if (lines(title) < 2) return; }
  title.dataset.pxt = 'c18';
}
/** The curved arrow of an exercise, drawn again in squares of the page: dots along the line, then the head. */
function ink(bow: SVGSVGElement) {
  const [line, head] = bow.querySelectorAll('path'), wide = bow.getBoundingClientRect().width, unit = parseFloat(getComputedStyle(bow).getPropertyValue('--u')) || 2;
  if (!line || !head || !wide) return;
  bow.dataset.ink = '';
  const cell = unit * bow.viewBox.baseVal.width / wide, cells = new Set<string>(), length = line.getTotalLength(), box = head.getBBox();
  for (let at = 0; at < length; at += cell / 2) if (Math.floor(at / cell) % 5 < 3) { // three squares, then a gap of two
    const p = line.getPointAtLength(at), x = Math.floor(p.x / cell), y = Math.floor(p.y / cell);
    cells.add(`${x},${y}`).add(`${x},${y + 1}`);
  }
  for (let x = Math.floor(box.x / cell); x * cell < box.x + box.width; x++) for (let y = Math.floor(box.y / cell); y * cell < box.y + box.height; y++) {
    const p = bow.createSVGPoint(); p.x = (x + .5) * cell; p.y = (y + .5) * cell;
    if (head.isPointInFill(p)) cells.add(`${x},${y}`);
  }
  bow.append(squares(new Set([...cells].map(at => { const [x, y] = at.split(',').map(Number); return `${x},${y + 1}`; })), cell, 'px-edge'), squares(cells, cell));
}
const ns = 'http://www.w3.org/2000/svg';
function squares(cells: Iterable<string>, cell: number, kind = '') {
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('class', `px-ink ${kind}`);
  path.setAttribute('d', [...cells].map(at => { const [x, y] = at.split(',').map(Number); return `M${x * cell} ${y * cell}h${cell}v${cell}h${-cell}z`; }).join(''));
  return path;
}
/** The trail of the Beast, a claw to each next piece and its numbered coin, drawn again in squares with one dark edge.
 * The first shapes stay, unseen, because they carry the places. */
function trail(svg: SVGSVGElement) {
  const unit = parseFloat(getComputedStyle(svg).getPropertyValue('--u')) || 2;
  const place = ({ transform: { baseVal: list } }: SVGGraphicsElement) => { let m = svg.createSVGMatrix(); for (let i = 0; i < list.numberOfItems; i++) m = m.multiply(list.getItem(i).matrix); return m; };
  const stamp = (shape: SVGGeometryElement, m: DOMMatrix, cell: number, kind: string) => {
    const { x, y, width, height } = shape.getBBox(), back = m.inverse(), inside = new Set<string>(), edge = new Set<string>();
    const ends = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([a, b]) => ({ x: a * m.a + b * m.c + m.e, y: a * m.b + b * m.d + m.f }));
    const [x0, x1, y0, y1] = [Math.min(...ends.map(p => p.x)), Math.max(...ends.map(p => p.x)), Math.min(...ends.map(p => p.y)), Math.max(...ends.map(p => p.y))].map(v => Math.floor(v / cell));
    for (let c = x0; c <= x1; c++) for (let r = y0; r <= y1; r++) {
      const p = svg.createSVGPoint(); p.x = (c + .5) * cell; p.y = (r + .5) * cell;
      const at = p.matrixTransform(back);
      if (shape.isPointInFill(at) || kind === 'px-claw' && shape.isPointInStroke(at)) inside.add(`${c},${r}`);
    }
    // One dark square round the shape; the coin has a rim of two.
    let last: Iterable<string> = inside;
    for (let ring = kind === 'px-coin' ? 2 : 1; ring; ring--) { const next = new Set<string>(); for (const at of last) { const [c, r] = at.split(',').map(Number); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) next.add(`${c + a},${r + b}`); } for (const at of next) edge.add(at); last = next; }
    return [squares(edge, cell, `px-edge ${kind}`), squares(inside, cell, kind)];
  };
  for (const coin of svg.querySelectorAll<SVGGElement>('g > g:has(> circle)')) {
    const leg = coin.parentElement!, claw = leg.querySelector<SVGPathElement>(':scope > path:not(.px-ink)'), number = document.createElementNS(ns, 'text'), at = place(coin);
    for (const old of leg.querySelectorAll('.px-ink')) old.remove();
    if (!claw || !at.e) continue;
    number.setAttribute('class', 'px-ink'); number.setAttribute('x', String(Math.round(at.e))); number.setAttribute('y', String(Math.round(at.f) + 5)); number.textContent = coin.textContent;
    leg.append(...stamp(claw, place(claw), unit / 2, 'px-claw'), ...stamp(coin.querySelector('circle')!, at, unit / 2, 'px-coin'), number);
    number.setAttribute('x', String(Math.round(at.e - number.getComputedTextLength() / 2))); // a middle anchor can stand between two pixels
  }
}
/** The kings of New game stand on the ground of the painting behind the page, however high the page is. */
let stage: Element | undefined;
const floor = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
  const table = stage?.closest<HTMLElement>('.setup-table'); if (!table) return;
  table.style.setProperty('--floor', Math.round(stage!.getBoundingClientRect().bottom - table.getBoundingClientRect().top) + 'px');
  fit([...stage!.querySelectorAll('img')]);
});
function ground() {
  const next = document.querySelector('.setup-table :is(.rivals, .setup-figure)') ?? undefined;
  if (next === stage) return;
  if (stage) floor?.unobserve(stage);
  stage = next; if (next) floor?.observe(next);
}
/** A figure of half the rows, for the small boards: each cell takes the most common light colour of four. */
const halves = new Map<string, string>();
function half(image: HTMLImageElement): string {
  const src = image.src, known = halves.get(src); if (known) return known;
  if (!image.complete) return ''; // its size is known before its picture: a half made now would stay empty for the whole visit
  const w = image.naturalWidth / 8, h = image.naturalHeight / 8, from = document.createElement('canvas'), to = document.createElement('canvas'), odd = h % 2;
  from.width = w; from.height = h; to.width = Math.ceil(w / 2); to.height = Math.ceil(h / 2);
  const g = from.getContext('2d'), out = to.getContext('2d'); if (!g || !out) return '';
  g.imageSmoothingEnabled = false; g.drawImage(image, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h), small = out.createImageData(to.width, to.height), ink = new Uint32Array(small.data.buffer), cells = new Uint32Array(data.buffer);
  const light = (c: number) => (c & 255) + (c >> 8 & 255) + (c >> 16 & 255) > 120;
  for (let y = 0; y < to.height; y++) for (let x = 0; x < to.width; x++) {
    const four = [[0, 0], [0, 1], [1, 0], [1, 1]].filter(([a, b]) => 2 * x + a < w && 2 * y + b >= odd).map(([a, b]) => cells[(2 * y + b - odd) * w + 2 * x + a]).filter(c => c >>> 24 > 127);
    if (four.length < 2) continue;
    const bright = four.filter(light), of = bright.length > 1 ? bright : four;
    ink[y * to.width + x] = of.reduce((best, c) => of.filter(d => d === c).length > of.filter(d => d === best).length ? c : best);
  }
  out.putImageData(small, 0, 0); const url = `url(${to.toDataURL()})`; halves.set(src, url); return url;
}
/** Whole device pixels for each cell of a picture that is shown whole. The box keeps its place: the margins give back
 * what the size takes. */
function fit(images: HTMLImageElement[]) {
  const seen = images.filter(image => cellOf(image.getAttribute('src') ?? '') && !image.closest('[data-pxi=no]'));
  for (const image of seen) { image.removeAttribute('data-pxi'); if (!image.complete) image.addEventListener('load', () => fit([image]), { once: true }); }
  const plans = seen.map(image => {
    const s = getComputedStyle(image), w = parseFloat(s.width), h = parseFloat(s.height), cell = cellOf(image.getAttribute('src')!);
    if (!image.naturalWidth || !w || !h || s.objectFit === 'none') return;
    // A figure in a small box shows half its rows, so that its pixels are as large as those of the letters beside it.
    const tiny = cell === 8 && (image.classList.contains('mini-glyph') || h < 60 && image.matches('.play-figure, .profile-portrait, .daylight-help-promotions img')), of = tiny ? 16 : cell;
    if (tiny) image.style.setProperty('--half', half(image)); else image.style.removeProperty('--half');
    const across = Math.ceil(image.naturalWidth / of), down = Math.ceil(image.naturalHeight / of), dpr = devicePixelRatio || 1, crop = s.objectFit === 'cover';
    const want = (crop ? Math.max : Math.min)(w / across, h / down) * dpr, step = Math.max(1, Math.round((parseFloat(s.getPropertyValue('--t')) || 1) * dpr));
    // The grid of the letters when that is near enough, else the nearest whole device pixels.
    let k = crop ? Math.ceil(want / step - .04) * step : Math.floor(Math.max(want / step * 1.1, want / step + .2)) * step;
    if (!crop && k < want * .8) { k = Math.max(1, Math.floor(want + .001)); if ((k + 1) / want <= 1.12) k++; }
    // The figures of a small board have one scale: the one that fits a king of 33 rows.
    const set = parseFloat(s.getPropertyValue('--pxk')); if (set) k = set * step; // a row of figures has one scale: the sheet gives it
    if (tiny) { const one = h * dpr / 33; k = one < step * .8 ? Math.max(1, Math.round(one)) : Math.max(1, Math.round(one / step + .15)) * step; }
    const sw = across * k / dpr, sh = down * k / dpr, [x, y] = s.objectPosition.split(' ').map(v => parseFloat(v) / 100);
    const m = [s.marginTop, s.marginRight, s.marginBottom, s.marginLeft].map(v => parseFloat(v) || 0), dx = w - sw, dy = h - sh;
    const whole = (v: number) => Math.round(v * dpr) / dpr, cut = [dy * y, dx * (1 - x), dy * (1 - y), dx * x].map(whole);
    // A picture that is moved by a part of its own size moves less when it is smaller.
    const [slide, drop = 0] = s.translate.split(' ').map(v => v.endsWith('%') ? parseFloat(v) / 100 : 0);
    return { size: [sw, sh], margin: [cut[0] + dy * drop, cut[1] - dx * slide, cut[2] - dy * drop, cut[3] + dx * slide].map((v, i) => whole(v) + m[i]), cut: crop ? `inset(${cut.map(v => Math.max(0, -v) + 'px').join(' ')})` : 'none' };
  });
  seen.forEach((image, i) => {
    const plan = plans[i]; if (!plan) return;
    image.style.setProperty('--pw', plan.size[0] + 'px'); image.style.setProperty('--ph', plan.size[1] + 'px');
    image.style.setProperty('--pm', plan.margin.map(v => v + 'px').join(' ')); image.style.setProperty('--pc', plan.cut); image.dataset.pxi = '';
  });
}
function changed(records: MutationRecord[]) {
  const roots = new Set<HTMLElement>(), trails = new Set<SVGSVGElement>();
  for (const { type, target, addedNodes, attributeName } of records) {
    // The board can switch letter grids after the window has already resized.
    if (target === document.documentElement) { again(); continue; }
    // A sheet that comes later (the match has its own) can change the size and the face of words that stand already.
    if (target === document.head) { for (const node of addedNodes) if (node instanceof HTMLLinkElement) { if (node.rel === 'stylesheet') node.addEventListener('load', again, { once: true }); } else if (node instanceof HTMLStyleElement) again(); continue; }
    // A card that folds or opens changes the size of its picture; nothing else of the match is measured.
    if (type === 'attributes' && attributeName === 'data-folded') { fit([...(target as HTMLElement).querySelectorAll<HTMLImageElement>('.play-hand img')]); continue; }
    if (target instanceof SVGElement) { const svg = type === 'attributes' && target.closest<SVGSVGElement>('.first-trail'); if (svg) trails.add(svg); else if (type === 'childList') tags([...target.querySelectorAll<SVGGElement>('.guide-name')]); continue; }
    if (type === 'childList') { for (const node of addedNodes) { if (node instanceof HTMLElement) roots.add(node); else if (node.nodeType === 3 && target instanceof HTMLElement) roots.add(target); else if (node instanceof SVGElement && node.parentElement) roots.add(node.parentElement); } }
    else if (type === 'characterData') { if (target.parentElement && (!target.parentElement.dataset.pxt || target.parentElement.matches('[data-serif=label], [data-serif=control]'))) roots.add(target.parentElement); }
    else if (target instanceof HTMLElement) roots.add(target);
  }
  // A selection updates several separate labels together. Measure them in one pass
  // instead of forcing a fresh layout for each label.
  const match: HTMLElement[] = [], connected = [...roots].filter(root => root.isConnected);
  for (const root of connected) {
    if (connected.some(other => other !== root && other.contains(root))) continue;
    if (root.closest('.play-game')) match.push(root); else draw(root);
  }
  if (match.length) draw(...match);
  for (const svg of trails) trail(svg);
}
const again = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(() => draw(document.body)); };

export function dress(): void {
  if (observer) return;
  observer = new MutationObserver(changed);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-form', 'data-layout', 'data-reading', 'data-state', 'data-tray', 'data-fit', 'data-table', 'data-folded', 'open', 'transform'] });
  observer.observe(document.head, { childList: true });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-one'] });
  addEventListener('resize', again);
  dressWords(spell);
  draw(document.body);
}
export function undress(): void {
  observer?.disconnect(); observer = undefined; dressWords();
  removeEventListener('resize', again); cancelAnimationFrame(waiting);
  floor?.disconnect(); stage = undefined;
}
