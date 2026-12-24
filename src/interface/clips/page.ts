/** The mock-up page: one clip under the other. A tap plays a clip again. With reduced motion a clip shows three stills. */
import { CLIPS } from './clips';
import { compile } from './script';
import { clipView, picturesOf, type Art } from './draw';
import atlasUrl from '../../render/pixel/atlas.webp';

const pictures = import.meta.glob<string>(['./art/*.webp', '../../../public/ui/pixel-art/card-*.webp'], { eager: true, query: '?url', import: 'default' });
const urlOf = new Map(Object.entries(pictures).map(([path, url]) => [/([\w-]+)\.webp$/.exec(path)![1], url]));
const load = async (url: string) => { const image = new Image(); image.src = url; await image.decode(); return image; };

export async function artFor(names: readonly string[]): Promise<Art> {
  const got = new Map<string, HTMLImageElement>(), [sheet] = await Promise.all([load(atlasUrl), ...names.map(async name => { const url = urlOf.get(name); if (!url) throw new Error(`No picture ${name}`); got.set(name, await load(url)); })]);
  return { sheet: sheet as HTMLImageElement, picture: name => got.get(name) };
}

const bare = new URLSearchParams(location.search).has('bare') ? { words: false } : {};
const main = document.querySelector('main')!, still = matchMedia('(prefers-reduced-motion: reduce)');
const art = await artFor([...new Set(CLIPS.flatMap(picturesOf))]);
const views = CLIPS.map(clip => {
  const script = compile(clip), section = document.createElement('section'), title = document.createElement('h2'), button = document.createElement('button');
  title.textContent = clip.name; button.type = 'button'; button.setAttribute('aria-label', `Play ${clip.name} again`); section.id = clip.id; section.append(title, button); main.append(section);
  const canvas = document.createElement('canvas'), view = clipView(canvas, script, art, bare); button.append(canvas);
  const own = { clip, script, view, start: 0, seen: false, drawn: -1 };
  // One art pixel is a whole number of screen pixels.
  const fit = () => { const dpr = devicePixelRatio || 1, zoom = Math.max(1, Math.floor(Math.min(innerWidth, 390) * dpr / view.width)) / dpr; canvas.style.width = `${view.width * zoom}px`; canvas.style.height = `${view.height * zoom}px`; }; fit(); addEventListener('resize', fit);
  button.onclick = () => { own.start = performance.now(); own.drawn = -1; };
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !own.seen) own.start = performance.now(); own.seen = e.isIntersecting; }, { threshold: .35 }).observe(canvas);
  view.renderAt(0); return own;
});
/** Twenty-five pictures a second: enough for drawn frames, and half the work of the screen's own rate. */
const STEP = 40;
function tick(now: number): void {
  if (!document.hidden && !still.matches) for (const v of views) if (v.seen) { const frame = Math.floor((now - v.start) / STEP); if (frame !== v.drawn) { v.drawn = frame; v.view.renderAt(Math.max(0, frame) * STEP); } }
  requestAnimationFrame(tick);
}
if (!new URLSearchParams(location.search).has('frames')) requestAnimationFrame(tick);
Object.assign(window, { clips: views, clipArt: art, clipView });
