import { expect, it, vi } from 'vitest';
import { filmFit, nameFit, revealPoster, revealVariant, revealVideo } from './home-reveal';

it.each([
  [390, 844, 'portrait'],
  [78, 100, 'portrait'],
  [79, 100, 'square'],
  [820, 961, 'square'],
  [125, 100, 'square'],
  [126, 100, 'wide'],
  [1440, 900, 'wide'],
] as const)('selects the reveal for %i by %i', (width, height, variant) => {
  expect(revealVariant(width, height)).toBe(variant);
});

it('uses only the MP4 for the selected variant', () => {
  expect(revealVideo('portrait')).toBe('/interface/reveal/portrait.mp4');
  expect(revealVideo('square')).toBe('/interface/reveal/square.mp4');
  expect(revealVideo('wide')).toBe('/interface/reveal/wide.mp4');
});

it('uses the still that matches the selected variant', () => {
  expect(revealPoster('portrait')).toBe('/interface/reveal/hero-portrait.webp');
  expect(revealPoster('square')).toBe('/interface/reveal/hero-square.webp');
  expect(revealPoster('wide')).toBe('/interface/reveal/hero-wide.webp');
});

// The top of a name in the square film (39 of 1080 lines), on the screen: the film covers the art box from its top
// edge, and it is scaled from the foot of the box.
const nameTop = (width: number, height: number, size: number) => height * (1 - size) + size * 39 / 1080 * Math.max(width, height);

it.each([
  [320, 303.6],
  [360, 370.8],
  [390, 461.9],
  [320, 215],
] as const)('puts the names of the square film 60 px below the top of a %i by %i art box', (width, height) => {
  const size = nameFit('square', width, height, 60);
  expect(size).toBeLessThan(1);
  expect(size).toBeGreaterThan(.7);
  expect(nameTop(width, height, size)).toBeCloseTo(60, 6);
});

it('keeps the whole film where no top button covers a name', () => {
  expect(nameFit('square', 820, 750, 0)).toBe(1);
  expect(nameFit('square', 1800, 1700, 60)).toBe(1); // The name starts below the buttons already.
  expect(nameFit('portrait', 390, 697, 60)).toBe(1);
  expect(nameFit('wide', 1440, 900, 60)).toBe(1);
  expect(nameFit('square', 390, 0, 60)).toBe(1);
});

it('holds the small film to the last name, then grows it to the whole frame before the film ends', () => {
  for (const time of [0, 9.5, 20.7, 21]) expect(filmFit(.84, time)).toBe(.84);
  const steps = [21.1, 21.2, 21.3, 21.4].map(time => filmFit(.84, time));
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  expect(steps[0]).toBeGreaterThan(.84);
  expect(steps[3]).toBeLessThan(1);
  for (const time of [21.45, 22, 23]) expect(filmFit(.84, time)).toBe(1);
  expect(filmFit(1, 9.5)).toBe(1);
});

function fakePage(av1Answer: string, hevcAnswer = av1Answer, app = false, search = '') {
  vi.resetModules();
  const codecChecks: string[] = [];
  const node = (tag = 'div') => {
    const classes = new Set<string>(), attributes = new Map<string, string>();
    const listeners = new Map<string, (event: { propertyName?: string }) => void>();
    let paused = true;
    return {
      tag, textContent: '', dataset: {} as Record<string, string>, isConnected: true, clientWidth: 1440, clientHeight: 900, currentTime: 0,
      get paused() { return paused; },
      classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), contains: (name: string) => classes.has(name), toggle: (name: string, on: boolean) => on ? classes.add(name) : classes.delete(name) },
      setAttribute: (name: string, value: string) => attributes.set(name, value), hasAttribute: (name: string) => attributes.has(name),
      removeAttribute: (name: string) => attributes.delete(name), get src() { return attributes.get('src'); }, set src(value) { attributes.set('src', value!); },
      append() {}, addEventListener: (type: string, listener: (event: { propertyName?: string }) => void) => listeners.set(type, listener),
      emit: (type: string, propertyName?: string) => listeners.get(type)?.({ propertyName }),
      decode: () => Promise.resolve(), play: vi.fn(() => { paused = false; return Promise.resolve(); }), pause: vi.fn(() => { paused = true; }), load() {},
      canPlayType: (type: string) => {
        codecChecks.push(type);
        return type.includes('av01') ? av1Answer : type.includes('hvc1') ? hevcAnswer : '';
      },
    };
  };
  const observers: ((entries: { intersectionRatio: number }[]) => void)[] = [];
  let overlays = 0;
  const mutations = new Set<() => void>();
  vi.stubGlobal('MutationObserver', class {
    constructor(private changed: () => void) {}
    observe() { mutations.add(this.changed); }
    disconnect() { mutations.delete(this.changed); }
  });
  vi.stubGlobal('document', { body: {}, createElement: node, addEventListener() {}, hidden: false,
    querySelectorAll: () => Array.from({ length: overlays }, () => ({ closest: () => null })),
  });
  const resized: (() => void)[] = [], heard = new Map<string, () => void>();
  vi.stubGlobal('window', { addEventListener(type: string, listener: () => void) { if (type === 'resize') resized.push(listener); else heard.set(type, listener); }, innerWidth: 1440, innerHeight: 900 });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('location', { protocol: app ? 'capacitor:' : 'https:', search });
  const media = { matches: false, listeners: [] as (() => void)[], addEventListener(_type: string, listener: () => void) { media.listeners.push(listener); } };
  vi.stubGlobal('matchMedia', () => media);
  vi.stubGlobal('IntersectionObserver', class { constructor(seen: typeof observers[number]) { observers.push(seen); } observe() {} disconnect() {} });
  return {
    codecChecks, media, resized, heard,
    cover(count: number) { overlays = count; mutations.forEach(changed => changed()); },
    intersect(ratio: number) { observers.at(-1)!([{ intersectionRatio: ratio }]); },
    async show(playError?: DOMException, [clientWidth, clientHeight] = [1440, 900], framed = () => {}, ended = () => {}) {
      const { homeReveal } = await import('./home-reveal');
      const art = node(), children: ReturnType<typeof node>[] = [];
      Object.assign(art, { clientWidth, clientHeight, append: (...nodes: typeof children) => children.push(...nodes) });
      const reveal = homeReveal(art as unknown as HTMLElement, framed, ended);
      const [still, video, caption] = children;
      if (playError) video.play.mockRejectedValue(playError);
      observers.at(-1)!([{ intersectionRatio: 1 }]);
      return { art, video, still, caption, reveal };
    },
  };
}

it.each([[1440, 900, 'right'], [390, 390, 'top'], [390, 844, 'top']] as const)('labels recognizable poses and clears the names during transitions at %i × %i', async (w, h, lettering) => {
  const { video, caption, art, reveal } = await fakePage('probably').show(undefined, [w, h]);
  class Cue {
    id = '';
    constructor(readonly startTime: number, readonly endTime: number, readonly text: string) {}
  }
  vi.stubGlobal('VTTCue', Cue);
  const cues: Cue[] = [];
  const track = Object.assign(new EventTarget(), { activeCues: [] as Cue[], addCue: (cue: Cue) => cues.push(cue) });
  Object.assign(video, { addTextTrack: () => track });
  video.emit('loadedmetadata');
  const seek = (seconds: number) => {
    track.activeCues = cues.filter(cue => seconds >= cue.startTime && seconds < cue.endTime);
    track.dispatchEvent(new Event('cuechange'));
    return [caption.textContent, art.dataset.lettering];
  };
  const pose = (side: string) => lettering === 'top' ? 'top' : side;
  [
    ['Pawn', 'left'], ['Knight', 'right'], ['Bishop', 'right'], ['Rook', 'left'],
    ['Archer', 'right'], ['Beast', 'left'], ['Maester', 'right'], ['Ogre', 'left'],
    ['Guard', 'right'], ['Paladin', 'left'], ['Queens', 'right'],
  ].forEach(([name, side], i) => {
    const cut = i * 1.5;
    expect(seek(cut)).toEqual(['', pose(side)]);
    expect(seek(cut + .05)).toEqual(['', pose(side)]);
    expect(seek(cut + .1)).toEqual([name, pose(side)]);
    expect(seek(cut + 1.49)).toEqual([name, pose(side)]);
  });
  expect(seek(16.5)).toEqual(['', 'top']);
  expect(seek(16.75)).toEqual(['', 'top']);
  expect(seek(16.8)).toEqual(['Kings', 'top']);
  expect(seek(20.65)).toEqual(['Kings', 'top']);
  expect(seek(20.7)).toEqual(['', 'top']);
  expect(seek(21)).toEqual(['', undefined]);
  expect(seek(1.49)).toEqual(['Pawn', pose('left')]);
  reveal.dispose();
});

it('holds the current frame through nested sheets and resumes when Home is visible again', async () => {
  const page = fakePage('probably');
  page.cover(1);
  const { video, reveal } = await page.show();
  expect(video.play).not.toHaveBeenCalled();
  page.cover(0);
  expect(video.paused).toBe(false);
  video.currentTime = 8.25;
  const source = video.src;
  page.cover(1); page.cover(2); page.cover(1);
  expect(video.paused).toBe(true);
  expect(video.play).toHaveBeenCalledTimes(1);
  page.intersect(0); page.cover(0);
  expect(video.paused).toBe(true);
  page.intersect(1);
  expect([video.paused, video.src, video.currentTime]).toEqual([false, source, 8.25]);
  reveal.dispose();
  page.cover(1); page.cover(0);
  expect(video.play).toHaveBeenCalledTimes(2);
});

it('plays the film once in each page session and shows the still on later Home views', async () => {
  const page = fakePage('probably');
  const first = await page.show();
  expect(first.video.src).toBe('/interface/reveal/wide-av1.mp4');
  expect((first.video as unknown as { preload: string }).preload).toBe('auto');
  expect((first.still as unknown as { fetchPriority?: string }).fetchPriority).toBeUndefined();
  first.reveal.dispose();
  const second = await page.show();
  expect(second.video.src).toBeUndefined();
  expect((second.still as unknown as { fetchPriority?: string }).fetchPriority).toBe('high');
  expect(second.art.classList.contains('home-art-still')).toBe(true);
});

it('assigns video.src immediately on sync() before intersection fires, and plays once visible', async () => {
  fakePage('probably');
  const { homeReveal } = await import('./home-reveal');
  const art = { tag: 'div', dataset: {} as Record<string, string>, isConnected: true, clientWidth: 390, clientHeight: 844, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, append: vi.fn() };
  let video!: { src?: string; preload?: string; paused: boolean; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; hasAttribute: (n: string) => boolean };
  let still!: { fetchPriority?: string };
  art.append.mockImplementation((...children: any[]) => { still = children[0]; video = children[1]; });
  const reveal = homeReveal(art as unknown as HTMLElement, () => {});
  reveal.sync();
  expect(video.src).toBe('/interface/reveal/portrait-av1.mp4');
  expect(video.preload).toBe('auto');
  expect(still.fetchPriority).toBeUndefined();
  expect(video.play).not.toHaveBeenCalled();
  reveal.dispose();
});

it('starts the title entrance once, when the film ends; a later Home view shows the still and the settled title', async () => {
  const page = fakePage('probably'), ended = vi.fn();
  const first = await page.show(undefined, undefined, undefined, ended);
  first.video.emit('playing');
  expect(ended).not.toHaveBeenCalled();
  first.video.emit('ended');
  expect(first.art.classList.contains('home-art-settled')).toBe(true);
  expect(ended).toHaveBeenCalledOnce();
  first.reveal.sync();
  expect(ended).toHaveBeenCalledOnce();
  first.reveal.dispose();
  const again = vi.fn(), second = await page.show(undefined, undefined, undefined, again);
  expect(second.art.classList.contains('home-art-still')).toBe(true);
  second.video.emit('ended');
  expect(again).not.toHaveBeenCalled();
});

it('QA: ?logo=play skips the film and starts the title entrance on the still', async () => {
  const ended = vi.fn(), first = await fakePage('probably', 'probably', false, '?logo=play').show(undefined, undefined, undefined, ended);
  await new Promise(done => setTimeout(done));
  expect(first.video.src).toBeUndefined();
  expect(first.art.classList.contains('home-art-settled')).toBe(true);
  expect(first.art.classList.contains('home-art-still')).toBe(false);
  expect(ended).toHaveBeenCalledOnce();
});

it('moves an AV1 error to HEVC, then H.264, then the still', async () => {
  const first = await fakePage('probably', 'probably').show();
  expect(first.video.src).toBe('/interface/reveal/wide-av1.mp4');
  first.video.emit('error');
  expect(first.video.src).toBe('/interface/reveal/wide-hevc.mp4');
  expect(first.video.play).toHaveBeenCalledTimes(2);
  first.video.emit('error');
  expect(first.video.src).toBe('/interface/reveal/wide.mp4');
  expect(first.video.play).toHaveBeenCalledTimes(3);
  expect(first.art.classList.contains('home-art-still')).toBe(false);
  first.video.emit('error');
  expect(first.video.src).toBeUndefined();
  expect(first.art.classList.contains('home-art-still')).toBe(true);
});

it('shows the still while the next film loads after a playback error', async () => {
  const first = await fakePage('probably').show();
  first.video.emit('playing');
  expect(first.video.dataset).toHaveProperty('ready');

  first.video.emit('error');
  expect(first.video.src).toBe('/interface/reveal/wide-hevc.mp4');
  expect(first.video.dataset).not.toHaveProperty('ready');

  first.video.emit('playing');
  expect(first.video.dataset).toHaveProperty('ready');
});

it('shows the still if reduced motion is on when a film fails', async () => {
  const first = await fakePage('probably').show();
  const { setFxMotion } = await import('./fx');
  setFxMotion('normal', true);

  first.video.emit('error');
  expect(first.video.src).toBeUndefined();
  expect(first.art.classList.contains('home-art-still')).toBe(true);
  expect(first.video.play).toHaveBeenCalledTimes(1);
});

it('shows the still when the browser refuses playback', async () => {
  const first = await fakePage('probably').show(new DOMException('Playback is blocked', 'NotAllowedError'));
  expect(first.video.play).toHaveBeenCalledTimes(1);
  expect(first.video.src).toBeUndefined();
  expect(first.art.classList.contains('home-art-still')).toBe(true);
});

it('uses only H.264 in the app and makes no codec check', async () => {
  const page = fakePage('probably', 'probably', true);
  const first = await page.show();
  expect(first.video.src).toBe('/interface/reveal/wide.mp4');
  expect(page.codecChecks).toEqual([]);
});

it.each([
  { av1: 'probably', hevc: 'probably', src: '/interface/reveal/wide-av1.mp4', checks: ['av01'] },
  { av1: '', hevc: 'probably', src: '/interface/reveal/wide-hevc.mp4', checks: ['av01', 'hvc1'] },
  { av1: '', hevc: '', src: '/interface/reveal/wide.mp4', checks: ['av01', 'hvc1'] },
])('uses the first supported film: AV1 $av1, HEVC $hevc', async ({ av1, hevc, src, checks }) => {
  const page = fakePage(av1, hevc);
  const first = await page.show();
  expect(first.video.src).toBe(src);
  expect(page.codecChecks.map(type => type.includes('av01') ? 'av01' : 'hvc1')).toEqual(checks);
});

/** Home with its film; `resize` sets the art box and enters or leaves the wide layout; `answers` settles the pictures in turn. */
async function openHome(wide: boolean, box: [number, number] = wide ? [1280, 720] : [500, 1000], app = false) {
  const page = fakePage('probably', 'probably', app), answers: ((ok: boolean) => Promise<void>)[] = [], framed = vi.fn();
  page.media.matches = wide;
  const decode = () => new Promise<void>((done, fail) => { answers.push(async ok => { if (ok) done(); else fail(new Error('EncodingError')); for (let i = 0; i < 9; i++) await Promise.resolve(); }); });
  const home = await page.show(undefined, box, framed);
  type Still = typeof home.still;
  let still = home.still;
  // Each decode after the first picture waits for its answer. Only the picture on the page can be replaced.
  const picture = (node: Still): Still => Object.assign(node, { decode, cloneNode: () => picture(Object.create(null)), replaceWith: (next: Still) => { if (still === node) still = next; } });
  picture(still);
  const resize = (wide: boolean, box = wide ? [1280, 720] : [500, 780]) => {
    const changed = page.media.matches !== wide;
    page.media.matches = wide; Object.assign(home.art, { clientWidth: box[0], clientHeight: box[1] });
    page.resized.forEach(listener => listener());
    if (changed) page.media.listeners.forEach(listener => listener());
  };
  const shown = () => [still.src, home.art.dataset.frame, home.video.src !== undefined];
  const whole = () => home.art.classList.contains('home-art-whole');
  const connect = (onLine: boolean) => { (navigator as { onLine: boolean }).onLine = onLine; page.heard.get(onLine ? 'online' : 'offline')!(); };
  return { ...home, resize, answers, framed, shown, whole, connect };
}
const narrowHome = () => openHome(false);
const PORTRAIT = ['/interface/reveal/hero-portrait.webp', 'portrait', true], WIDE = ['/interface/reveal/hero-wide.webp', 'wide', false];
const PORTRAIT_STILL = [...PORTRAIT.slice(0, 2), false], SQUARE_STILL = ['/interface/reveal/hero-square.webp', 'square', false];

it('enters the wide layout when the wide picture is ready: until then the portrait film and picture stay', async () => {
  const home = await narrowHome();
  expect(home.video.src).toBe('/interface/reveal/portrait-av1.mp4');
  home.resize(true);
  expect(home.shown()).toEqual(PORTRAIT);
  expect(home.framed).not.toHaveBeenCalled();
  // The picture, the film and the layout change together: no second decode can leave the wide picture blank.
  await home.answers[0](true);
  expect(home.shown()).toEqual(WIDE);
  expect(home.art.classList.contains('home-art-still')).toBe(true);
  expect(home.framed).toHaveBeenCalledOnce();
  expect(home.answers).toHaveLength(1);
});
it('a resize back to narrow before the load ends changes no picture and no layout', async () => {
  const home = await narrowHome();
  home.resize(true); home.resize(false);
  expect(home.shown()).toEqual(PORTRAIT);
  await home.answers[0](true);
  expect(home.shown()).toEqual(PORTRAIT);
  expect(home.framed).not.toHaveBeenCalled();
});
it('two fast resizes into the wide layout frame it once', async () => {
  const home = await narrowHome();
  home.resize(true); home.resize(false); home.resize(true);
  expect(home.shown()).toEqual(PORTRAIT);
  await home.answers[0](true); await home.answers[1](true);
  expect(home.shown()).toEqual(WIDE);
  expect(home.framed).toHaveBeenCalledOnce();
});
it('a wide picture that cannot load leaves the portrait frame; a later resize tries again', async () => {
  const home = await narrowHome();
  home.resize(true);
  expect(home.shown()).toEqual(PORTRAIT);
  await home.answers[0](false);
  expect(home.shown()).toEqual(PORTRAIT);
  home.resize(false); home.resize(true);
  expect(home.shown()).toEqual(PORTRAIT);
  await home.answers[1](true);
  expect(home.shown()).toEqual(WIDE);
});
it('Home that closes during the load takes no wide picture', async () => {
  const home = await narrowHome();
  home.resize(true);
  expect(home.shown()).toEqual(PORTRAIT);
  home.reveal.dispose(); await home.answers[0](true);
  expect(home.shown()).toEqual(['/interface/reveal/hero-portrait.webp', 'portrait', false]);
  expect(home.framed).not.toHaveBeenCalled();
});
it('a film that ended and reduced motion take the wide picture the same way', async () => {
  for (const before of [(home: Awaited<ReturnType<typeof narrowHome>>) => home.video.emit('ended'), async () => { (await import('./fx')).setFxMotion('normal', true); }]) {
    const home = await narrowHome();
    await before(home);
    home.resize(true); expect(home.shown().slice(0, 2)).toEqual(PORTRAIT.slice(0, 2));
    await home.answers[0](true);
    expect(home.shown()).toEqual(WIDE);
  }
});
it('Home that opens wide has its wide frame at once', async () => {
  const page = fakePage('probably'); page.media.matches = true;
  const home = await page.show();
  expect([home.still.src, home.art.dataset.frame]).toEqual(['/interface/reveal/hero-wide.webp', 'wide']);
});
it('a hidden tab takes the wide picture too, and starts no film', async () => {
  const home = await narrowHome();
  (document as { hidden: boolean }).hidden = true;
  const plays = home.video.play.mock.calls.length;
  home.resize(true); expect(home.shown()).toEqual(PORTRAIT);
  await home.answers[0](true); home.reveal.sync();
  expect(home.shown()).toEqual(WIDE);
  expect(home.video.play.mock.calls.length).toBe(plays);
});

it('a resize out of the wide layout shows the still for its shape when it is ready; the film does not start again', async () => {
  const home = await narrowHome();
  const plays = home.video.play.mock.calls.length;
  home.resize(true); await home.answers[0](true);
  home.resize(false);
  expect(home.shown()).toEqual(WIDE);
  await home.answers[1](true); home.reveal.sync();
  expect(home.shown()).toEqual(PORTRAIT_STILL);
  expect(home.art.classList.contains('home-art-still')).toBe(true);
  // And back: the wide picture comes again, and again only when it is ready.
  home.resize(true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
  await home.answers[2](true);
  expect(home.shown()).toEqual(WIDE);
  home.resize(false, [900, 800]); await home.answers[3](true);
  expect(home.shown()).toEqual(SQUARE_STILL);
  expect(home.framed).toHaveBeenCalledTimes(4);
  expect(home.video.play.mock.calls.length).toBe(plays);
});
it('a window that a player drags from wide to narrow ends with the still for its last shape', async () => {
  const home = await openHome(true);
  // The wide layout ends while the art box is still a wide shape: the picture fits.
  home.resize(false, [1150, 798]);
  expect(home.answers).toHaveLength(0);
  home.resize(false, [860, 760]); home.resize(false, [850, 760]);
  expect(home.answers).toHaveLength(1);
  await home.answers[0](true);
  expect(home.shown()).toEqual(SQUARE_STILL);
  home.resize(false); await home.answers[1](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
});
it('Home that opens wide takes the narrow still and stops the wide film together', async () => {
  const home = await openHome(true);
  expect(home.shown()).toEqual(['/interface/reveal/hero-wide.webp', 'wide', true]);
  home.resize(false);
  expect(home.shown()).toEqual(['/interface/reveal/hero-wide.webp', 'wide', true]);
  await home.answers[0](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
  expect(home.framed).toHaveBeenCalledOnce();
});
it('a narrow decode that ends after another resize changes nothing', async () => {
  const home = await narrowHome();
  home.resize(true); await home.answers[0](true);
  home.resize(false); home.resize(true);
  await home.answers[1](true);
  expect(home.shown()).toEqual(WIDE);
  // Two shapes in turn: the first answer comes last.
  home.resize(false, [860, 760]); home.resize(false);
  await home.answers[3](true); await home.answers[2](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
  expect(home.framed).toHaveBeenCalledTimes(2);
});
it('a late error of a stale decode does not drop the decode that replaced it', async () => {
  const home = await openHome(true);
  home.resize(false, [860, 760]); home.resize(false);
  await home.answers[0](false); await home.answers[1](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
});
it('a layout that changes shape during the decode without a resize gets the still for its last shape', async () => {
  const home = await openHome(true);
  home.resize(false, [860, 760]);
  Object.assign(home.art, { clientWidth: 500, clientHeight: 780 });
  await home.answers[0](true);
  expect(home.shown()).toEqual(['/interface/reveal/hero-wide.webp', 'wide', true]);
  await home.answers[1](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
});
it('a narrow picture that cannot load leaves the wide picture; the next resize tries again', async () => {
  const home = await narrowHome();
  home.resize(true); await home.answers[0](true);
  home.resize(false); await home.answers[1](false);
  expect(home.shown()).toEqual(WIDE);
  expect(home.framed).toHaveBeenCalledOnce();
  home.resize(false, [501, 780]); await home.answers[2](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
});
it('Home that closes during the narrow load keeps its wide picture', async () => {
  const home = await narrowHome();
  home.resize(true); await home.answers[0](true);
  home.resize(false); home.reveal.dispose(); await home.answers[1](true);
  expect(home.shown()).toEqual(WIDE);
  expect(home.framed).toHaveBeenCalledOnce();
});
it.each([
  ['a film that ended', (home: Awaited<ReturnType<typeof openHome>>) => home.video.emit('ended')],
  ['reduced motion', async () => { (await import('./fx')).setFxMotion('normal', true); }],
  ['a hidden tab', () => { (document as { hidden: boolean }).hidden = true; }],
] as const)('%s takes the narrow still the same way, from narrow and from wide, and starts no film', async (_name, before) => {
  for (const wide of [false, true]) {
    const home = await openHome(wide);
    await before(home);
    const plays = home.video.play.mock.calls.length;
    if (!wide) { home.resize(true); await home.answers[0](true); }
    home.resize(false);
    expect(home.shown().slice(0, 2)).toEqual(WIDE.slice(0, 2));
    await home.answers.at(-1)!(true); home.reveal.sync();
    expect(home.shown()).toEqual(PORTRAIT_STILL);
    expect(home.video.play.mock.calls.length).toBe(plays);
  }
});
it('a narrow film keeps its frame through narrow resizes', async () => {
  const home = await narrowHome();
  home.resize(false, [860, 760]); home.resize(false, [1150, 798]);
  expect(home.answers).toHaveLength(0);
  expect(home.shown()).toEqual(PORTRAIT);
});
const turns = [
  ['a tablet that turns from a wide shape', false, [1180, 820], [820, 900], SQUARE_STILL],
  ['a phone in the app that turns from a wide shape', true, [844, 390], [390, 600], PORTRAIT_STILL],
  ['a tablet in split view', false, [1024, 700], [500, 900], PORTRAIT_STILL],
] as const;
it.each(turns)('%s keeps its film and shows it whole; the still for its shape comes after the film', async (_name, app, from, to, still) => {
  const home = await openHome(false, [...from], app), plays = home.video.play.mock.calls.length, film = ['/interface/reveal/hero-wide.webp', 'wide', true];
  for (const [box, whole] of [[to, true], [from, false], [to, true]] as const) {
    home.resize(false, [...box]);
    expect([home.shown(), home.whole(), home.art.classList.contains('home-art-still')]).toEqual([film, whole, false]);
  }
  expect(home.answers).toHaveLength(0);
  home.video.emit('ended');
  expect([home.shown(), home.whole()]).toEqual([film, true]);
  await home.answers[0](true);
  expect([home.shown(), home.whole(), home.video.play.mock.calls.length]).toEqual([still, false, plays]);
  home.resize(false, [...from]); await home.answers[1](true);
  expect([home.shown(), home.whole()]).toEqual([WIDE, false]);
});
it.each(turns)('%s after its film ended takes the still for its shape; a load error leaves the wide picture whole', async (_name, app, from, to, still) => {
  const home = await openHome(false, [...from], app);
  home.video.emit('ended');
  expect(home.answers).toHaveLength(0);
  home.resize(false, [...to]); await home.answers[0](false);
  expect([home.shown().slice(0, 2), home.whole()]).toEqual([WIDE.slice(0, 2), true]);
  home.resize(false, [...to]); await home.answers[1](true);
  expect([home.shown(), home.whole()]).toEqual([still, false]);
});
const settledClass = (home: Home) => home.art.classList.contains('home-art-settled');
it.each(turns)('%s holds the last film frame until its still is ready, then changes one time', async (_name, app, from, to, still) => {
  vi.useFakeTimers();
  try {
    const home = await openHome(false, [...from], app), film = home.shown();
    home.resize(false, [...to]); home.video.emit('ended');
    vi.advanceTimersByTime(1400);
    expect([settledClass(home), home.shown(), home.whole()]).toEqual([false, film, true]);
    await home.answers[0](true); home.reveal.sync();
    expect([home.shown(), home.whole(), home.art.classList.contains('home-art-still')]).toEqual([still, false, true]);
    expect([home.answers.length, home.framed.mock.calls.length]).toEqual([1, 1]);
  } finally { vi.useRealTimers(); }
});
it.each([
  ['a still that cannot load', async (home: Home) => { await home.answers[0](false); }],
  ['a turn back before the still came', (home: Home) => home.resize(false, [1180, 820])],
  ['a still that comes after the turn back', async (home: Home) => { home.resize(false, [1180, 820]); await home.answers[0](true); }],
] as const)('%s ends the film on the picture that it has', async (_name, end) => {
  vi.useFakeTimers();
  try {
    const home = await openHome(false, [1180, 820]);
    home.resize(false, [820, 900]); home.video.emit('ended');
    expect(settledClass(home)).toBe(false);
    await end(home);
    expect([settledClass(home), home.shown()[0]]).toEqual([true, '/interface/reveal/hero-wide.webp']);
    vi.advanceTimersByTime(400);
    expect(home.shown()).toEqual(WIDE);
  } finally { vi.useRealTimers(); }
});
it('a second turn during the hold keeps the last frame, and the still of the last shape comes', async () => {
  const home = await openHome(false, [1180, 820]), film = home.shown();
  home.resize(false, [820, 900]); home.video.emit('ended'); home.resize(false, [500, 900]);
  await home.answers[0](true); expect([settledClass(home), home.shown()]).toEqual([false, film]);
  await home.answers[1](true); expect([home.shown(), home.whole()]).toEqual([PORTRAIT_STILL, false]);
});
it('a load with no answer ends the hold after 1.5 s on the still that the page has', async () => {
  vi.useFakeTimers();
  try {
    const home = await openHome(false, [1180, 820]), film = home.shown();
    home.resize(false, [820, 900]); home.video.emit('ended');
    home.resize(false, [830, 900]); home.video.emit('transitionend', 'opacity'); // the fade-in of the film ends late
    vi.advanceTimersByTime(1499);
    expect([settledClass(home), home.shown()]).toEqual([false, film]);
    vi.advanceTimersByTime(1);
    expect([settledClass(home), home.shown()[0]]).toEqual([true, '/interface/reveal/hero-wide.webp']);
    vi.advanceTimersByTime(400);
    expect([home.shown(), home.whole()]).toEqual([WIDE, true]);
    await home.answers[0](true); // late, and still the shape of the screen
    expect([home.shown(), home.whole()]).toEqual([SQUARE_STILL, false]);
  } finally { vi.useRealTimers(); }
});
it('a late still of another shape is not shown', async () => {
  vi.useFakeTimers();
  try {
    const home = await openHome(false, [1180, 820]);
    home.resize(false, [820, 900]); home.video.emit('ended');
    vi.advanceTimersByTime(2000);
    Object.assign(home.art, { clientWidth: 500, clientHeight: 900 }); // no resize event
    await home.answers[0](true);
    expect(home.shown()).toEqual(WIDE);
    await home.answers[1](true);
    expect(home.shown()).toEqual(PORTRAIT_STILL);
  } finally { vi.useRealTimers(); }
});
it.each([
  ['a lost connection', (home: Home) => home.connect(false)],
  ['Motion Off', (home: Home) => motionOff(true, home)],
] as const)('%s ends the hold at once; a late still of the same shape comes', async (_name, end) => {
  vi.useFakeTimers();
  try {
    const home = await openHome(false, [1180, 820]);
    home.resize(false, [820, 900]); home.video.emit('ended');
    expect(settledClass(home)).toBe(false);
    await end(home);
    expect([settledClass(home), home.art.classList.contains('home-art-still'), home.shown()[0]]).toEqual([true, true, '/interface/reveal/hero-wide.webp']);
    vi.advanceTimersByTime(400);
    expect([home.shown(), home.whole()]).toEqual([WIDE, true]);
    await home.answers[0](true);
    expect([home.shown(), home.whole()]).toEqual([SQUARE_STILL, false]);
  } finally { vi.useRealTimers(); }
});
it('a film that ends with no turn settles at once', async () => {
  const home = await openHome(false); home.video.emit('ended');
  expect([settledClass(home), home.answers.length]).toEqual([true, 0]);
});
it('a redraw that changes the art box during the film changes no picture at its end', async () => {
  const home = await openHome(false);
  Object.assign(home.art, { clientWidth: 500, clientHeight: 450 });
  home.video.emit('ended');
  expect([home.answers.length, home.whole()]).toEqual([0, false]);
});
it('a film that cannot play and reduced motion take the still for each turn of a touch device', async () => {
  for (const before of [(home: Awaited<ReturnType<typeof openHome>>) => { for (let i = 0; i < 3; i++) home.video.emit('error'); }, async () => { (await import('./fx')).setFxMotion('normal', true); }]) {
    const home = await openHome(false, [1180, 820]);
    await before(home);
    home.resize(false, [820, 900]);
    expect(home.whole()).toBe(true);
    await home.answers[0](true);
    expect([home.shown(), home.whole()]).toEqual([SQUARE_STILL, false]);
  }
});
it('a window that touches the wide layout and leaves it before the picture came keeps its film in each later resize', async () => {
  const home = await narrowHome();
  home.resize(true); home.resize(false); await home.answers[0](true);
  home.resize(false, [860, 760]); home.resize(false, [1150, 798]);
  expect(home.answers).toHaveLength(1);
  expect(home.shown()).toEqual(PORTRAIT);
  home.resize(false);
  expect(home.whole()).toBe(false);
});
it('a wide shape outside the wide layout keeps its film into the wide layout, and takes the narrow still on the way back', async () => {
  const home = await openHome(false, [1150, 798]);
  home.resize(true);
  expect(home.shown()).toEqual(['/interface/reveal/hero-wide.webp', 'wide', true]);
  home.resize(false); await home.answers[0](true);
  expect(home.shown()).toEqual(PORTRAIT_STILL);
});
it('after the wide layout the old picture shows whole until the picture of the layout is ready', async () => {
  const home = await openHome(true);
  expect(home.whole()).toBe(false);
  home.resize(false, [860, 760]);
  expect(home.whole()).toBe(true);
  home.resize(true);
  expect(home.whole()).toBe(false);
  home.resize(false, [860, 760]); await home.answers[1](true);
  expect([home.shown(), home.whole()]).toEqual([SQUARE_STILL, false]);
  home.resize(false);
  expect(home.whole()).toBe(true);
  await home.answers[2](true);
  expect([home.shown(), home.whole()]).toEqual([PORTRAIT_STILL, false]);
});
it('a narrow picture that cannot load leaves the wide picture whole, for as long as that lasts', async () => {
  const home = await openHome(true);
  home.resize(false); await home.answers[0](false); home.reveal.sync();
  expect(home.whole()).toBe(true);
  home.resize(false, [501, 780]); await home.answers[1](false);
  expect(home.whole()).toBe(true);
  home.resize(false); await home.answers[2](true);
  expect([home.shown(), home.whole()]).toEqual([PORTRAIT_STILL, false]);
});
type Home = Awaited<ReturnType<typeof openHome>>;
const motionOff = async (off: boolean, home: Home) => { (await import('./fx')).setFxMotion('normal', off); home.reveal.sync(); };
it.each([
  ['a film that fails', (home: Home) => { for (let i = 0; i < 3; i++) home.video.emit('error'); }],
  ['Motion Off', (home: Home) => motionOff(true, home)],
  ['no connection', (home: Home) => home.connect(false)],
] as const)('after a turn during the film, %s takes the still for the new shape', async (_name, stop) => {
  const home = await openHome(false, [1180, 820]), plays = home.video.play.mock.calls.length;
  home.resize(false, [820, 900]);
  expect(home.answers).toHaveLength(0);
  await stop(home);
  expect([home.answers.length, home.whole()]).toEqual([1, true]);
  const tries = home.video.play.mock.calls.length;
  await home.answers[0](true); home.reveal.sync();
  expect([home.shown(), home.whole(), home.answers.length]).toEqual([SQUARE_STILL, false, 1]);
  expect(home.framed).toHaveBeenCalledOnce();
  expect(home.video.play.mock.calls.length).toBe(tries);
  expect(plays).toBe(1);
});
it('a film that goes on before its still is ready keeps its frame, and takes the still at its end', async () => {
  const home = await openHome(false, [1180, 820]), film = ['/interface/reveal/hero-wide.webp', 'wide', true];
  home.resize(false, [820, 900]);
  await motionOff(true, home); await motionOff(false, home);
  await home.answers[0](true);
  expect([home.shown(), home.whole(), home.art.classList.contains('home-art-still')]).toEqual([film, true, false]);
  home.video.emit('ended'); await home.answers[1](true);
  expect([home.shown(), home.whole()]).toEqual([SQUARE_STILL, false]);
});
it('a still that failed to load comes when the connection returns', async () => {
  const home = await openHome(false, [1180, 820]);
  home.video.emit('ended'); home.resize(false, [820, 900]);
  home.connect(false); await home.answers[0](false);
  expect(home.whole()).toBe(true);
  home.connect(true); await home.answers[1](true);
  expect([home.shown(), home.whole()]).toEqual([SQUARE_STILL, false]);
});

it('draws the film small while it shows the names, follows the film time, and frees the size at the full painting', async () => {
  const page = fakePage('probably');
  const frames: (() => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const { homeReveal } = await import('./home-reveal');
  const art = { tag: 'div', dataset: {} as Record<string, string>, isConnected: true, clientWidth: 390, clientHeight: 462, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, append: vi.fn() };
  let video!: { style: { scale?: string }; currentTime: number; emit(type: string): void };
  art.append.mockImplementation((...children: any[]) => { video = Object.assign(children[1], { style: {}, currentTime: 0 }); });
  let clear = 60;
  const reveal = homeReveal(art as unknown as HTMLElement, () => {}, undefined, () => clear);
  const frame = () => frames.shift()!();
  reveal.sync();
  const small = nameFit('square', 390, 462, 60);
  expect(Number(video.style.scale)).toBe(small);
  expect(frames).toHaveLength(0);
  page.intersect(1); video.emit('playing');
  expect(frames).toHaveLength(1);
  video.currentTime = 12; frame();
  expect(Number(video.style.scale)).toBe(small);
  video.currentTime = 21.2; frame();
  expect(Number(video.style.scale)).toBeGreaterThan(small);
  expect(Number(video.style.scale)).toBeLessThan(1);
  video.currentTime = 21.5; frame();
  expect(video.style.scale).toBe('');
  expect(frames).toHaveLength(0);
  // A seek back to a name (a check does this) makes the film small again.
  video.currentTime = 3; video.emit('seeked');
  expect(Number(video.style.scale)).toBe(small);
  // No top button over the art (a wider window): the whole film.
  clear = 0; reveal.sync(); frame();
  expect(video.style.scale).toBe('');
  reveal.dispose();
});
