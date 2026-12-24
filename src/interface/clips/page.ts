/**
 * The mock-up page: one clip under the other. A tap plays a clip again. With reduced motion (or `?still`) a clip shows
 * three stills: a tap shows the next one, and three marks say which one it is.
 */
import { CLIPS, SHOWN } from './clips';
import { compile } from './script';
import { clipView, picturesOf, stillsOf, type Art } from './draw';
import atlasUrl from '../../render/pixel/atlas.webp';

const pictures = import.meta.glob<string>(['./art/*.webp', '../../../public/ui/pixel-art/card-*.webp'], { eager: true, query: '?url', import: 'default' });
const urlOf = new Map(Object.entries(pictures).map(([path, url]) => [/([\w-]+)\.webp$/.exec(path)![1], url]));
const load = async (url: string) => { const image = new Image(); image.src = url; await image.decode(); return image; };

export async function artFor(names: readonly string[]): Promise<Art> {
  const got = new Map<string, HTMLImageElement>(), [sheet] = await Promise.all([load(atlasUrl), ...names.map(async name => { const url = urlOf.get(name); if (!url) throw new Error(`No picture ${name}`); got.set(name, await load(url)); })]);
  return { sheet: sheet as HTMLImageElement, picture: name => got.get(name) };
}

const ask = new URLSearchParams(location.search), bare = ask.has('bare') ? { words: false } : {};
const main = document.querySelector('main')!, calm = matchMedia('(prefers-reduced-motion: reduce)'), still = () => calm.matches || ask.has('still');
const art = await artFor([...new Set(CLIPS.flatMap(picturesOf))]);
let held: object | undefined, quiet = 0; addEventListener('scroll', () => { if (performance.now() > quiet) held = undefined; }, { passive: true }); // a tapped clip plays until the page moves
const views = (ask.has('all') ? CLIPS : CLIPS.slice(0, SHOWN)).map(clip => {
  const script = compile(clip), section = document.createElement('section'), title = document.createElement('h2'), button = document.createElement('button');
  title.textContent = clip.name; button.type = 'button'; button.setAttribute('aria-label', `Play ${clip.name} again`); section.id = clip.id; section.append(title, button); main.append(section);
  const canvas = document.createElement('canvas'), view = clipView(canvas, script, art, bare); button.append(canvas);
  const steps = document.createElement('span'), stills = stillsOf(script); steps.className = 'steps'; steps.setAttribute('aria-hidden', 'true'); steps.append(...stills.map(() => document.createElement('i'))); button.append(steps);
  const own = { clip, script, view, start: 0, canvas, drawn: -1, step: 0, stand };
  /** Show the still of this step, or give the clip back to its clock. */
  function stand(step: number): void {
    own.step = step % 3; own.drawn = -1; own.start = performance.now(); steps.hidden = !still(); [...steps.children].forEach((mark, i) => mark.toggleAttribute('data-on', i === own.step));
    button.setAttribute('aria-label', still() ? `${clip.name}, picture ${own.step + 1} of 3. Next picture` : `Play ${clip.name} again`); if (still()) view.renderAt(stills[own.step], true);
  }
  // One art pixel is a whole number of screen pixels.
  const fit = () => { const dpr = devicePixelRatio || 1, zoom = Math.max(1, Math.floor(Math.min(innerWidth, 390) * dpr / view.width)) / dpr; canvas.style.width = `${view.width * zoom}px`; canvas.style.height = `${view.height * zoom}px`; }; fit(); addEventListener('resize', fit);
  button.onclick = () => { held = own; quiet = performance.now() + 300; button.scrollIntoView({ block: 'nearest' }); stand(own.step + 1); };
  view.renderAt(0); stand(0); return own;
});
calm.addEventListener('change', () => views.forEach(v => v.stand(0)));
/** Twenty-five pictures a second: enough for drawn frames, and half the work of the screen's own rate. */
const STEP = 40;
type Shown = (typeof views)[number]; let playing: Shown | undefined; // one clip moves at a time: the one nearest to the middle of the screen
function tick(now: number): void {
  if (!document.hidden && !still()) {
    const far = (v: Shown) => { const { top, bottom } = v.canvas.getBoundingClientRect(); return Math.abs((top + bottom) / 2 - innerHeight / 2); }, near = views.find(v => v === held) ?? views.reduce((a, b) => far(b) < far(a) - 1 ? b : a);
    if (near !== playing) { if (playing) { playing.view.renderAt(0); playing.drawn = -1; } playing = near; near.start = now; }
    const frame = Math.max(0, Math.floor((now - near.start) / STEP)); if (frame !== near.drawn) { near.drawn = frame; near.view.renderAt(frame * STEP); }
  }
  requestAnimationFrame(tick);
}
if (!ask.has('frames')) requestAnimationFrame(tick);
Object.assign(window, { clips: views, clipArt: art, clipView });
