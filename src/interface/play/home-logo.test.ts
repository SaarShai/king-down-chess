import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ART, SLICE, runSlice, splitLogo, swordOffset } from './home-logo';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

describe('the sword-slice entrance', () => {
  it('draws each frame to the end, then asks for no more frames', () => {
    const queue: ((now: number) => void)[] = [], draws: number[] = [], done = vi.fn();
    runSlice(t => draws.push(t), done, { request: step => queue.push(step), cancel: () => {} });
    for (let now = 1000; queue.length; now += 1000 / 60) queue.shift()!(now);
    expect(draws[0]).toBe(0);
    expect(draws.at(-1)).toBe(SLICE.end);
    expect(draws.length).toBeGreaterThan(100);
    expect(draws.every((t, i) => !i || t > draws[i - 1])).toBe(true);
    expect(done).toHaveBeenCalledOnce();
    expect(queue).toHaveLength(0); // 0 frames at rest
  });

  it('stops at once and cancels the next frame', () => {
    const queue: ((now: number) => void)[] = [], cancel = vi.fn(), done = vi.fn();
    const stop = runSlice(() => {}, done, { request: step => queue.push(step), cancel });
    queue.shift()!(0);
    stop(); stop();
    expect(cancel).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it('hangs the sword above the crown, draws it back, and plunges it home on the impact', () => {
    const tip = (t: number) => ART.tip[1] + swordOffset(t);
    expect(tip(SLICE.glide[1])).toBeLessThan(219); // the tip of the crown's centre spike
    expect(swordOffset(SLICE.drop)).toBeLessThan(swordOffset(SLICE.glide[1]));
    for (let t = SLICE.drop; t < SLICE.impact; t += .01) expect(swordOffset(t + .01)).toBeGreaterThanOrEqual(swordOffset(t));
    expect(swordOffset(SLICE.impact)).toBe(0);
    expect(SLICE.end).toBeLessThan(2);
  });
});

describe('the logo split', () => {
  // A plain logo: a steel blade down the middle, a gold helmet across it, and blood on the blade under the helmet.
  const logo = () => {
    const o = new Uint8ClampedArray(ART.w * ART.h * 4), set = (x: number, y: number, rgb: number[]) => o.set([...rgb, 255], (y * ART.w + x) * 4);
    for (let y = 0; y < ART.h; y++) for (let x = 140; x <= 180; x++) set(x, y, [150, 155, 165]);
    for (let y = ART.entry - 10; y < ART.gap[2]; y++) for (let x = 20; x < 300; x++) if (y < ART.plate || x < 136 || x > 181) set(x, y, [200, 160, 60]);
    set(160, 700, [190, 20, 20]);
    return o;
  };
  const alpha = (p: Uint8ClampedArray, x: number, y: number) => p[(y * ART.w + x) * 4 + 3];

  it('gives the helmet no sword and the sword no helmet or blood', () => {
    const { helmet, sword, front } = splitLogo(logo());
    expect(alpha(helmet, 160, 100)).toBe(0);          // the hilt is the sword's
    expect(alpha(sword, 160, 100)).toBe(255);
    expect(alpha(sword, 160, 400)).toBe(255);         // the blade goes on through the helmet
    expect(alpha(front, 160, 400)).toBe(255);         // and the helmet hides it there
    expect(alpha(front, 160, ART.plate)).toBe(0);     // under the plate the blade is in front
    expect(alpha(helmet, 160, ART.gap[2] + 5)).toBe(0); // the helmet has no blade below its rim
    const i = (700 * ART.w + 160) * 4;
    expect([...sword.slice(i, i + 3)]).toEqual([150, 155, 165]); // the falling blade is clean
  });
});

describe('the slice sounds', () => {
  it('plays the draw, the whoosh and the cleave once each, at their beats', async () => {
    const { SLICE, sliceSounds } = await import('./home-logo');
    const heard: string[] = [], beats = sliceSounds(name => heard.push(name));
    for (const t of [0, .1, SLICE.glide[0], .3, .5, SLICE.drop, .8, SLICE.impact, 1.2, SLICE.end]) beats(t);
    expect(heard).toEqual(['swordDraw', 'swordWhoosh', 'swordCleave']);
    // a late frame that jumps past two beats plays both, in order, and still once
    const late: string[] = [], jump = sliceSounds(name => late.push(name));
    jump(.1); jump(.8); jump(2);
    expect(late).toEqual(['swordDraw', 'swordWhoosh', 'swordCleave']);
  });
});

describe('the Home title', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const node = (tag: string) => ({ tag, className: '', textContent: '', style: {} as Record<string, string>, children: [] as unknown[], append(...nodes: unknown[]) { this.children.push(...nodes); } });

  it('is a level-one heading named King Down, with the logo as its picture', async () => {
    vi.stubGlobal('document', { createElement: node, hidden: false });
    const { homeLogo } = await import('./home-logo');
    const { element } = homeLogo('King Down') as unknown as { element: ReturnType<typeof node> & { tabIndex: number } };
    const [label, art] = element.children as (ReturnType<typeof node> & { alt: string; src: string })[];
    expect([element.tag, element.tabIndex, label.className, label.textContent]).toEqual(['h1', -1, 'kd-sr', 'King Down']);
    expect([art.className, art.alt, art.src]).toEqual(['home-logo-art', '', '/interface/king-down-logo.webp']);
  });

  it('shows the settled logo at once with reduced motion: no canvas, no frames', async () => {
    const raf = vi.fn();
    vi.stubGlobal('document', { createElement: node, hidden: false });
    vi.stubGlobal('requestAnimationFrame', raf);
    const { setFxMotion } = await import('./fx');
    setFxMotion('normal', true);
    const { homeLogo } = await import('./home-logo');
    const logo = homeLogo('King Down') as unknown as { element: ReturnType<typeof node>; play(): void };
    logo.play();
    await Promise.resolve();
    expect(logo.element.children).toHaveLength(2);
    expect((logo.element.children[1] as ReturnType<typeof node>).style.visibility).toBeUndefined();
    expect(raf).not.toHaveBeenCalled();
    setFxMotion('normal', false);
  });

  it('uses the game title as the accessible name of the single Home image', () => {
    const home = read('./home.ts');
    expect(home).toContain("picture.alt = text.title");
    expect(home).toContain("picture.src = '/interface/title.svg'");
    expect(home).not.toContain('homeReveal(');
    expect(home).not.toContain('daylightCrown');
  });
});

describe('the frameless Home hero', () => {
  const menus = read('./menus.css'), paper = read('./paper-skin-screens.css');
  const home = paper.slice(paper.indexOf('2. Home / Title'), paper.indexOf('Saved game folio'));

  it('has no card, plate or border round the painting or the logo in either skin', () => {
    expect(home).not.toMatch(/\.home-hero[^{]*\{/);
    expect(home).not.toMatch(/\.home-art\s*\{/);
    expect(home).not.toMatch(/\.home-brand/);
    expect(menus).not.toMatch(/:is\(\.home-brand, \.home-start\)/);
    const table = read('./table-home.css');
    expect(table).not.toMatch(/\.(?:table-title|horizon)\b[^{]*\{[^}]*\b(?:border|box-shadow|background):/);
    expect(menus).not.toMatch(/\.home-(?:hero|art|brand)\s*\{/);
  });

  it('sizes the single title for portrait, landscape and the list of games, and plays the film in its own dialog', () => {
    const table = read('./table-home.css');
    expect(table).toMatch(/\.table-title \{ width: min\(44vw, 23dvh\)/);
    expect(table).toMatch(/\.table-title \{ width: min\(24vw,\s*32dvh\)/);
    expect(table).toMatch(/\.play-home\[data-table=games\] \.table-title \{ width: min\(41vw, 22dvh\)/);
    expect(table).toContain('.table-title img { width: 100%; height: auto;');
    expect(read('./home.ts')).toContain("el('dialog', 'table-film')");
    expect(table).toMatch(/\.table-film \{[^}]*inset: 0; width: 100%; height: 100%/);
  });

  it('has only a dark drop shadow behind the title', () => {
    const table = read('./table-home.css');
    expect(table).not.toMatch(/\.table-title::(before|after)/);
    const shadows = [...table.matchAll(/\.table-title[^{]*\{[^}]*filter:([^;]*);/g)].map(m => m[1].trim());
    expect(shadows).toEqual(['drop-shadow(0 5px 8px #04151990)']);
  });
});
