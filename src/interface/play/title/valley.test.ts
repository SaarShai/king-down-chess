import { afterEach, expect, it, vi } from 'vitest';
import { valley } from './valley';

afterEach(() => vi.unstubAllGlobals());

it.each([true, false])('keeps both Kings on the last decoded painting across a resize (phone %s)', async phone => {
  const size = Object.assign(new EventTarget(), { matches: phone });
  const browser = new EventTarget();
  const style = new Map<string, string>();
  const home = Object.assign(new EventTarget(), { prepend() {}, setAttribute() {}, style: { setProperty: style.set.bind(style) } });
  // Stop before the optional sky module. The static scene and the moving layers inherit the same painting.
  const seen = vi.fn();
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    documentElement: { setAttribute: seen },
    createElement: () => ({ style: {}, append() {}, prepend() {}, setAttribute() {} }),
  }));
  vi.stubGlobal('window', browser);
  vi.stubGlobal('matchMedia', (query: string) => query === '(max-width: 640px)' ? size : new EventTarget());
  vi.stubGlobal('MutationObserver', class { disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const images: { onload?: () => void }[] = [];
  const loads: { src: string; finish(): void; fail(): void }[] = [];
  vi.stubGlobal('Image', class {
    src = ''; complete = false; naturalWidth = 0; onload?: () => void;
    constructor() { images.push(this); }
    decode() { return new Promise<void>((finish, fail) => loads.push({ src: this.src, finish, fail })); }
  });
  const resize = (small: boolean) => { size.matches = small; size.dispatchEvent(new Event('change')); };
  const src = (small: boolean) => small ? '/interface/dusk-phone.webp' : '/interface/dusk.webp';
  const visible = () => style.get('--vista');
  const stop = valley(home as unknown as HTMLElement);
  expect(visible()).toContain(src(phone));
  // The blurred copy stands until the file is complete.
  expect(seen).not.toHaveBeenCalled();
  images[0].onload!();
  expect(seen).toHaveBeenCalledWith('data-dusk', '');
  resize(!phone);
  expect(loads[0].src).toBe(src(!phone));
  expect(visible()).toContain(src(phone));
  loads[0].fail(); await Promise.resolve();
  expect(visible()).toContain(src(phone));
  browser.dispatchEvent(new Event('online'));
  resize(phone);
  loads[1].finish(); await Promise.resolve();
  expect(visible()).toContain(src(phone));
  resize(!phone);
  loads[2].finish(); await Promise.resolve();
  expect(visible()).toContain(src(!phone));
  resize(phone);
  stop();
  loads[3].finish(); await Promise.resolve();
  browser.dispatchEvent(new Event('online'));
  resize(phone);
  expect(loads).toHaveLength(4);
  expect(visible()).toContain(src(!phone));
});
