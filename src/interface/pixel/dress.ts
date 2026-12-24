/**
 * Three things a style sheet cannot do alone. Each text gets the letter drawing that is nearest to its size, because a
 * pixel letter has no sizes in between. Each line drawing gets its name, so that the sheet can show the drawn icon. Each
 * pixel picture gets a size of whole device pixels in the same place. All marks are attributes that Paper ignores.
 */
const TEXT = { regular: [14, 16, 18], bold: [14, 16, 18, 22, 24], italic: [16, 18] }, TITLE = [16, 18, 24, 28, 34];
const ICONS: Record<string, string> = {
  'M6 10h12l': 'lock', 'M2 12Q6 5': 'names', 'M3 6l5 5 4': 'crown', 'M8 5V2m8 ': 'bot', 'M3 7h4m4 0': 'setup', 'M4 3l4 1 1': 'duel',
  'M5 5h14l2 ': 'calendar', 'M3 3c0 8 1': 'learn', 'M12 7c-2.5': 'guide', 'M4 12h16M1': 'back', 'M4 12h16m-': 'next', 'M3 9h11a6 ': 'undo',
  'M7 5v14h3V': 'pause', 'M3 11 12 3': 'home', 'M12 15V2m-': 'share', 'M8 5l11 7-': 'play', 'M5 12l4.5 ': 'check', 'M5 5l14 14': 'close',
  'M20.5 12a8': 'clock', 'M12 2q1 9 ': 'star', 'M12 3a4 4 ': 'you', 'M3 11A9 9 ': 'replay', 'M10 8l6 4-': 'film', 'm9 3 1-1h4': 'settings',
};
const KIT: Record<string, string> = { next: 'chevron', learn: 'guide' };
/** Art pixels in one cell of the file: the figures are saved eight times larger, the portraits and cards as drawn. */
const cellOf = (src: string) => /\/ui\/pixel\/|\/(?:cheer|greet|knee|bare|crown)-/.test(src) ? 8 : /\/ui\/pixel-art\//.test(src) ? 1 : 0;
const SKIP = '.kd-sr, .play-square, [data-pxt=no]';

let observer: MutationObserver | undefined, waiting = 0;
const near = (sizes: number[], px: number) => sizes.reduce((best, size) => size <= px * 1.07 ? size : best, sizes[0]);

function letters(root: ParentNode): HTMLElement[] {
  const out: HTMLElement[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let last: Element | null = null;
  while (walk.nextNode()) {
    const text = walk.currentNode as Text, el = text.parentElement;
    if (!el || el === last || !text.data.trim() || el.closest(SKIP) || el.closest('svg')) continue;
    last = el; out.push(el);
  }
  for (const field of root.querySelectorAll<HTMLElement>('input, textarea, select')) out.push(field);
  return out;
}
function pick(el: HTMLElement): string {
  const s = getComputedStyle(el), dense = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t')) || 1, px = parseFloat(s.fontSize) / dense;
  if (/mono/i.test(s.fontFamily.split(',')[0])) return 'no';
  if (/title|cinzel|trajan/i.test(s.fontFamily.split(',')[0])) { const n = near(TITLE, px); return px >= 47 ? 'c24x2' : 'c' + n; }
  const bold = parseInt(s.fontWeight) >= 600, italic = s.fontStyle !== 'normal' && !bold;
  return 't' + near(italic ? TEXT.italic : bold ? TEXT.bold : TEXT.regular, px) + (italic ? 'i' : bold ? 'b' : '');
}
function draw(root: HTMLElement) {
  if (!root.isConnected) return;
  const words = letters(root);
  for (const el of words) el.removeAttribute('data-pxt');
  const sizes = words.map(pick);
  words.forEach((el, i) => { el.dataset.pxt = sizes[i]; });
  for (const svg of root.querySelectorAll<SVGElement>('svg.table-icon:not([data-ico]), svg.kd-icon:not([data-ico])')) {
    const name = svg.dataset.icon ? KIT[svg.dataset.icon] ?? svg.dataset.icon : ICONS[svg.querySelector('path')?.getAttribute('d')?.slice(0, 10) ?? ''];
    if (name) svg.dataset.ico = name;
  }
  const images = [...root.querySelectorAll<HTMLImageElement>('img')]; if (root instanceof HTMLImageElement) images.push(root);
  fit(images);
  ground();
  for (const bow of root.querySelectorAll<SVGSVGElement>('.first-flight > svg:not([data-ink])')) ink(bow);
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
  const draw = (name: string, down: number) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', name);
    path.setAttribute('d', [...cells].map(at => { const [x, y] = at.split(',').map(Number); return `M${x * cell} ${(y + down) * cell}h${cell}v${cell}h${-cell}z`; }).join(''));
    bow.append(path);
  };
  draw('px-ink px-edge', 1); draw('px-ink', 0);
}
/** The rival of New game stands on the ground of the painting behind the page, however high the page is. */
let stage: Element | undefined;
const floor = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
  const table = stage?.closest<HTMLElement>('.setup-table'); if (!table) return;
  table.style.setProperty('--floor', Math.round(stage!.getBoundingClientRect().bottom - table.getBoundingClientRect().top) + 'px');
  fit([...stage!.querySelectorAll('img')]);
});
function ground() {
  const next = document.querySelector('.setup-table .rivals') ?? undefined;
  if (next === stage) return;
  if (stage) floor?.unobserve(stage);
  stage = next; if (next) floor?.observe(next);
}
/** Whole device pixels for each cell of a picture that is shown whole. The box keeps its place: the margins give back
 * what the size takes. */
function fit(images: HTMLImageElement[]) {
  const seen = images.filter(image => cellOf(image.getAttribute('src') ?? '') && !image.closest('[data-pxi=no]'));
  for (const image of seen) { image.removeAttribute('data-pxi'); if (!image.complete) image.addEventListener('load', () => fit([image]), { once: true }); }
  const plans = seen.map(image => {
    const s = getComputedStyle(image), w = parseFloat(s.width), h = parseFloat(s.height), cell = cellOf(image.getAttribute('src')!);
    if (!image.naturalWidth || !w || !h || s.objectFit === 'none') return;
    const across = image.naturalWidth / cell, down = image.naturalHeight / cell, dpr = devicePixelRatio || 1, crop = s.objectFit === 'cover';
    const want = (crop ? Math.max : Math.min)(w / across, h / down) * dpr, step = Math.max(1, Math.round((parseFloat(s.getPropertyValue('--t')) || 1) * dpr));
    // The grid of the letters when that is near enough, else the nearest whole device pixels.
    let k = crop ? Math.ceil(want / step - .04) * step : Math.floor(want / step * 1.1) * step;
    if (!crop && k < want * .8) { k = Math.max(1, Math.floor(want + .001)); if ((k + 1) / want <= 1.12) k++; }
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
  const roots = new Set<HTMLElement>();
  for (const { type, target, addedNodes } of records) {
    if (type === 'childList') { for (const node of addedNodes) { if (node instanceof HTMLElement) roots.add(node); else if (node.nodeType === 3 && target instanceof HTMLElement) roots.add(target); else if (node instanceof SVGElement && node.parentElement) roots.add(node.parentElement); } }
    else if (type === 'characterData') { if (target.parentElement && !target.parentElement.dataset.pxt) roots.add(target.parentElement); }
    else if (target instanceof HTMLElement) roots.add(target);
  }
  for (const root of roots) if (![...roots].some(other => other !== root && other.contains(root))) draw(root);
}
const again = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(() => draw(document.body)); };

export function dress(): void {
  if (observer) return;
  observer = new MutationObserver(changed);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-form', 'data-layout', 'data-reading', 'data-state', 'data-tray', 'data-fit', 'data-table', 'open'] });
  addEventListener('resize', again);
  draw(document.body);
}
export function undress(): void {
  observer?.disconnect(); observer = undefined;
  removeEventListener('resize', again); cancelAnimationFrame(waiting);
  floor?.disconnect(); stage = undefined;
}
