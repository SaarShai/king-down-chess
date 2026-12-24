/**
 * The lesson clip on a page of the Guide. The clip takes the place of the small board, and "Try it" brings that board back.
 * It plays three times and rests: a tap stops it or plays it again. Reduced motion has three stills, one for each tap.
 * Pixel only: its figures are the figures of that board. A page without a clip, or without its pictures, keeps the small board.
 */
import { CLIPS } from './clips';
import { compile } from './script';
import { WIDTH, clipView, heightOf, picturesOf, stillsOf, type Art } from './draw';
import atlasUrl from '../../render/pixel/atlas.webp';
import './lesson.css';

/** The clips of a page of the Guide. Two or more have a short name on their button. */
export const PAGES: Record<string, readonly (readonly [id: string, name?: string])[]> = {
  'piece/A': [['archer']], 'piece/S': [['beast']], 'piece/L': [['paladin']],
  'power/Mercy': [['shelter']], 'power/Darkness': [['darkness', 'Your pawns'], ['dusk', 'Their pawns']],
  'card/Mimic': [['mimic']], 'card/Strike': [['strike']], 'card/Control': [['control']], 'card/Vault': [['hop']], 'card/Burn': [['burn']], 'card/Firewall': [['firewall']],
  match: [['turn', 'Turn'], ['cards', 'Cards'], ['draw', 'Draw']],
};
/** Twenty-five pictures a second: enough for drawn frames, and half the work of the screen's own rate. */
const STEP = 40, PASSES = 3;

const loaded = new Map<string, Promise<HTMLImageElement>>();
const load = (url: string) => {
  let image = loaded.get(url);
  if (!image) { const fresh = new Image(); fresh.src = url; loaded.set(url, image = fresh.decode().then(() => fresh)); image.catch(() => loaded.delete(url)); }
  return image;
};
/** The figures, and the paintings of cards and medals that the match has too. */
export async function artFor(names: readonly string[]): Promise<Art> {
  const [sheet, ...pictures] = await Promise.all([atlasUrl, ...names.map(name => `/ui/pixel-art/${name}.webp`)].map(load));
  return { sheet, picture: name => pictures[names.indexOf(name)] };
}

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
const press = (label: string, fn: () => void, cls = '') => { const b = node('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };

/** The player of one page. `still` says if the reader wants no motion; `fail` runs when a picture does not load. */
function player(page: string, still: () => boolean, fail: () => void): HTMLElement {
  const parts = PAGES[page].map(([id, name]) => { const clip = CLIPS.find(c => c.id === id)!, script = compile(clip); return { clip, script, name, high: heightOf(script) }; });
  const box = node('section', 'clip'), stage = press('', tap, 'clip-stage'), canvas = node('canvas'), marks = node('span', 'clip-steps');
  const art = artFor([...new Set(parts.flatMap(p => picturesOf(p.clip)))]), sheet = document.createElement('canvas'), pen = canvas.getContext('2d')!;
  let part = parts[0], view: ReturnType<typeof clipView> | undefined, at = 0, last = 0, drawn = -1, step = 0, scale = 1, running = 0, rest = false, seen = false;
  marks.append(node('i'), node('i'), node('i')); marks.setAttribute('aria-hidden', 'true'); stage.append(canvas, marks);
  if (parts.length > 1) {
    const names = node('div', 'clip-names');
    names.append(...parts.map(p => press(p.name!, () => { part = p; start(); }))); box.append(names);
  }
  box.append(stage);

  function draw(t: number, posed = false): void {
    if (!view) return;
    view.renderAt(t, posed); pen.imageSmoothingEnabled = false; pen.drawImage(sheet, 0, 0, canvas.width, canvas.height);
  }
  /** One art pixel is a whole number of screen pixels. A narrow phone has no room for that: there the picture is drawn double and the browser makes it smaller. */
  function fit(): void {
    // The words and "Try it" stay in view: below the clip on a phone, beside it on a wide page.
    const spare = innerHeight - (matchMedia('(min-width: 46.01em)').matches ? 150 : 318), dpr = devicePixelRatio || 1; if (!stage.clientWidth) return;
    const room = Math.min(stage.clientWidth + 6, Math.max(190, spare * WIDTH / 372));
    const whole = Math.max(1, Math.floor(room * dpr / WIDTH)) / dpr, soft = whole < 1 && whole < .85 * Math.min(1, room / WIDTH), zoom = soft ? Math.min(1, room / WIDTH) : whole;
    canvas.style.width = `${WIDTH * zoom}px`; canvas.style.height = `${part.high * zoom}px`; stage.style.height = `${part.high * zoom + (still() ? 28 : 0)}px`;
    scale = soft ? 2 : 1; canvas.toggleAttribute('data-soft', soft);
    if (canvas.width !== WIDTH * scale || canvas.height !== part.high * scale) { canvas.width = WIDTH * scale; canvas.height = part.high * scale; show(); }
  }
  /** Draw the moment that the clip is at. */
  function show(): void { if (still()) draw(stillsOf(part.script)[step], true); else if (rest && at === 0) draw(stillsOf(part.script)[2], true); else draw(at); drawn = -1; }
  function say(): void {
    const calm = still(); marks.hidden = !calm; [...marks.children].forEach((m, i) => m.toggleAttribute('data-on', i === step)); stage.toggleAttribute('data-rest', rest && !calm);
    stage.setAttribute('aria-label', calm ? `${part.clip.name}, picture ${step + 1} of 3. Next picture` : `${rest ? 'Play' : 'Stop'} the ${part.clip.name} clip`);
    box.querySelectorAll('.clip-names button').forEach((b, i) => b.setAttribute('aria-pressed', String(parts[i] === part)));
  }
  function tap(): void {
    if (still()) { step = (step + 1) % 3; show(); say(); return; }
    rest = !rest; say(); run();
  }
  /** Play the chosen clip from its first picture. */
  function start(): void {
    at = step = 0; rest = false; view = undefined; say(); fit();
    const mine = part; void art.then(a => { if (part !== mine) return; view = clipView(sheet, mine.script, a); fit(); show(); run(); }, () => { if (box.isConnected) fail(); });
  }
  function run(): void { if (!running && seen && view && !rest && !still()) { last = performance.now(); running = requestAnimationFrame(tick); } }
  function tick(now: number): void {
    running = 0; if (!seen || rest || !box.isConnected || still()) return;
    at += Math.min(100, now - last); last = now;
    if (at >= part.clip.ms * PASSES) { at = 0; rest = true; show(); say(); return; }
    const frame = Math.floor(at / STEP); if (frame !== drawn) { drawn = frame; draw(frame * STEP); }
    running = requestAnimationFrame(tick);
  }
  // Both observers end with the page: they hold nothing but the box.
  new IntersectionObserver(all => { seen = all.at(-1)!.isIntersecting; run(); }).observe(stage);
  new ResizeObserver(fit).observe(box);
  start(); return box;
}

/** Put the clip of an entry on its finished page. "Try it" shows the small board of the page, and "Watch demo" on that board shows the clip again. */
export function lesson(id: string, page: HTMLElement, still: () => boolean): void {
  if (!PAGES[id]) return;
  const body = page.querySelector<HTMLElement>('.fg-detail-body')!, copy = body.querySelector('.fg-copy')!, demo = body.querySelector<HTMLElement>('.fg-demo')!, notes = copy.querySelector('.fg-notes');
  const watch = (on: boolean) => { page.toggleAttribute('data-clip', on); page.scrollTop = 0; };
  const go = press('Try it', () => { watch(false); demo.querySelector<HTMLElement>('.fg-board [tabindex="0"]')?.focus({ preventScroll: true }); }, 'clip-try');
  // The words of the page stand below the clip: the picture says it first.
  const line = page.querySelector('.fg-headline')!, cost = id.startsWith('power/') && page.querySelector('.fg-cost'); if (cost) line.prepend(cost, ' ');
  copy.append(line); copy.after(go);
  if (id.startsWith('piece/')) page.prepend(copy.querySelector('.fg-identity')!);
  if (notes) { const rules = node('details', 'clip-rules'); rules.append(node('summary', '', 'Full rules'), notes); body.append(rules); }
  demo.addEventListener('click', event => {
    const play = (event.target as HTMLElement).closest('.fg-play'); if (!play || !/^(Watch demo|Replay)$/.test(play.textContent!)) return;
    event.stopImmediatePropagation(); watch(true); go.focus({ preventScroll: true });
  }, true);
  body.before(player(id, still, () => watch(false))); watch(true);
}

/** What a player asks about a match: three clips and five lines. */
export function matchPage(pixel: boolean, still: () => boolean): HTMLElement {
  const page = node('article', 'fg-folio clip-match'), list = node('ul', 'clip-lines'); page.tabIndex = 0; page.setAttribute('aria-label', 'The match');
  for (const [icon, line] of [
    ['end', 'Undo works until you tap End turn.'],
    ['king', 'No check, but no move, card or power is possible: a draw.'],
    ['three', 'Same board, same cards, same turn, three times: a draw.'],
    ['fire', 'Firewall card: while the fire burns, nobody can capture this piece.'],
    ['circle', 'Pale circle beside the King: nobody can capture this piece. With the pawn sign: only a pawn can capture it.'],
  ]) { const row = node('li', '', line); row.dataset.icon = icon; list.append(row); }
  if (pixel) { const clip = player('match', still, () => clip.remove()); page.append(clip); }
  page.append(list); return page;
}
