import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { tellTimes } from '../clock-times';
import { setFxMotion } from '../fx';
import { ready } from '../page/letters';
vi.mock('../../../render/lands/sword', () => ({ PARTS: { scroll: [203, 742] }, RAISED: 673, THREE: 139, picture: vi.fn(), paperOn: () => {} }));
const { placesOf, promotionRows } = await import('./new-piece');

it('stands the pieces of the approved page in two rows', () => {
  expect(placesOf(7, false)).toEqual([[181, 448], [300, 448], [419, 448], [538, 448], [240, 573], [359, 573], [478, 573]]);
  expect(placesOf(4, false)).toEqual([[276, 448], [395, 448], [324, 573], [443, 573]]);
});
it.each([[false, 718, 58], [true, 585, 54]] as const)('gives each piece its own place for a finger, on the page (phone %s)', (phone, wide, half) => {
  for (let n = 1; n <= 10; n++) { const places = placesOf(n, phone); expect(places).toHaveLength(n);
    places.forEach(([x, y], i) => { if (n <= 8 || !phone) { expect(x - half).toBeGreaterThanOrEqual(0); expect(x + half).toBeLessThanOrEqual(wide); } places.slice(i + 1).forEach(([u, v]) => expect(Math.abs(u - x) >= 2 * half || Math.abs(v - y) >= 114).toBe(true)); }); }
});
it('tells a listener what the page asks, with real buttons', () => { const code = readFileSync(new URL('./new-piece.ts', import.meta.url), 'utf8'); expect(code).toContain("setAttribute('aria-labelledby', title.id)"); expect(code).toContain('showModal()'); });

/** Just enough of a page: elements keep their children and their listeners. */
function page(context = {}) {
  class Part {
    children: Part[] = []; style = { setProperty() {}, getPropertyValue: () => '1' }; dataset: Record<string, string> = {}; textContent = ''; disabled = false; isConnected = true; heard: Record<string, (event: object) => void> = {};
    append(...all: Part[]) { this.children.push(...all); } addEventListener(name: string, act: (event: object) => void) { this.heard[name] = act; }
    setAttribute() {} hasAttribute() { return false; } querySelector() { return null; } querySelectorAll() { return []; } focus() {} showModal() {} close() {} remove() { this.isConnected = false; }
    getContext() { return context; } getBoundingClientRect() { return { x: 0, y: 0, width: 80, height: 80 }; }
  }
  if (!globalThis.ResizeObserver) vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  if (!globalThis.MutationObserver) vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('document', { createElement: () => new Part(), body: new Part() }); vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  return new Part() as unknown as HTMLElement;
}
it('keeps promotion on the board as a laptop window narrows', async () => {
  try {
    const { newPiece } = await import('./new-piece');
    const game = page(), sword = page() as HTMLCanvasElement;
    game.dataset.fit = 'wide';
    game.style.getPropertyValue = () => '.8';
    let left = 350, dot = .8, resize!: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal('MutationObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect = disconnect;
    });
    vi.spyOn(game, 'querySelector').mockReturnValue(sword);
    vi.spyOn(sword, 'getBoundingClientRect').mockImplementation(() => ({ left, top: 5, width: 718 * dot }) as DOMRect);
    const choice = newPiece({ game, square: page(), side: 'w', title: 'New piece', cancel: 'Cancel',
      names: ['Queen', 'Rook', 'Bishop', 'Knight'], first: 0, landed: Promise.resolve(), onLand() {}, onPick() {}, onCancel() {} });
    const [canvas, , queen] = Array.from(choice.element.children) as HTMLElement[];
    expect(canvas.style.left).toBe('350px');
    expect(parseFloat(queen.style.left)).toBeCloseTo(left + (276 - 58) * .8);
    expect(parseFloat(queen.style.top)).toBeCloseTo(5 + (448 - 80) * .8);
    left = 140; resize();
    expect(canvas.style.left).toBe('140px');
    expect(parseFloat(queen.style.left)).toBeCloseTo(left + (276 - 58) * .8);
    // At 764 high the wide sword has exactly as many backing columns as the phone.
    const cancel = Array.from(choice.element.children).at(-1) as HTMLElement;
    for (const height of [762, 763, 764, 765]) {
      dot = height / 937; sword.width = Math.round(718 * dot); resize();
      expect((canvas as HTMLCanvasElement).width).toBe(718);
      expect(parseFloat(queen.style.left)).toBeCloseTo(left + (276 - 58) * dot);
      expect(parseFloat(cancel.style.top) + parseFloat(cancel.style.height)).toBeLessThanOrEqual(height);
    }
    choice.close();
    expect(disconnect).toHaveBeenCalledOnce();
  } finally { vi.unstubAllGlobals(); }
});

it.each(['phone', 'window'])('repaints the countdown on the %s promotion scroll with both hands and motion off', async fit => {
  const { newPiece } = await import('./new-piece'), { picture } = await import('../../../render/lands/sword');
  await ready();
  let left = 3000, marks = 0;
  const frames: FrameRequestCallback[] = [];
  const pen = {
    fillStyle: '', clearRect() { marks = 0; }, drawImage() {}, putImageData() {},
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    // Each remaining second has one red mark under the small clock.
    fillRect() { if (this.fillStyle === '#bc412b') marks++; },
  };
  try {
    const clock = page(), sword = page(), game = page(pen);
    setFxMotion('normal', true);
    vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => frames.push(paint));
    vi.mocked(picture).mockReturnValue({ naturalWidth: 490 } as HTMLImageElement);
    game.dataset.fit = fit; game.dataset.sword = 'hand';
    vi.spyOn(game, 'querySelector').mockImplementation(selector => selector === ':scope > .play-clock' ? clock : sword);
    tellTimes(clock, () => ({ eachTurn: true, running: true, initialMs: 15000, leftAt: () => left }));
    const choice = newPiece({ game, square: game, side: 'w', title: 'Choose the new piece.', cancel: 'Cancel', names: ['Queen', 'Knight'],
      first: 0, landed: new Promise(() => {}), onLand() {}, onPick() {}, onCancel() {} });
    expect(marks).toBe(3);
    for (left of [2000, 1000, 0]) {
      choice.timeChanged?.();
      expect(frames).toHaveLength(1);
      frames.shift()!(performance.now());
      expect(marks).toBe(left / 1000);
    }
    choice.close();
  } finally { setFxMotion('normal', false); vi.mocked(picture).mockReset(); vi.unstubAllGlobals(); }
});

it('commits the pressed choice before zero and cannot play it again on a later turn', async () => {
  vi.useFakeTimers();
  try {
    const said: string[] = [], { newPiece } = await import('./new-piece'), open = () => newPiece({ game: page(), square: page(), side: 'w', title: 'New piece', cancel: 'Cancel', names: ['Queen', 'Knight'], first: 0, landed: Promise.resolve(), onLand: () => said.push('landed'), onPick: n => said.push(`pick ${n}`), onCancel: () => said.push('closed') });
    const press = (made: ReturnType<typeof open>, n: number) => (made.element as unknown as { children: { heard: Record<string, () => void> }[] }).children[2 + n].heard.click();
    let made = open(); press(made, 1); expect(said).toEqual(['pick 1']);
    vi.advanceTimersByTime(100); made.close(); press(made, 0);
    await vi.advanceTimersByTimeAsync(1000); expect(said).toEqual(['pick 1']); expect(made.element.isConnected).toBe(false);
    said.length = 0; made = open(); press(made, 2); press(made, 1); await vi.advanceTimersByTimeAsync(1000);
    expect(said).toEqual(['closed']);
    said.length = 0; made = open(); await vi.advanceTimersByTimeAsync(1); press(made, 1); await vi.advanceTimersByTimeAsync(1000); made.close(); expect(said).toEqual(['landed', 'pick 1']); expect(made.element.isConnected).toBe(false);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it.each([false, true])('covers the full timed scroll and separates the clock and promotion prompt (phone %s)', phone => {
  const { top, clock, divider, question, height } = promotionRows(phone);
  expect([top, clock]).toEqual(phone ? [989, 1035] : [719, 765]);
  expect(top + height).toBeGreaterThanOrEqual(phone ? 1128 : 858);
  expect(clock + 18).toBeLessThan(divider);
  expect(question - 12).toBeGreaterThan(divider);
  expect(question + 33).toBeLessThanOrEqual(top + height);
});

it('requires both drawings before choosing the painted panel', async () => {
  const { readyNewPiece } = await import('./new-piece'), { picture } = await import('../../../render/lands/sword');
  const loaded = new Set(['scroll']);
  vi.mocked(picture).mockImplementation(name => loaded.has(name) ? {} as HTMLImageElement : undefined);
  try {
    expect(readyNewPiece()).toBe(false);
    loaded.add('rise'); expect(readyNewPiece()).toBe(true);
    loaded.delete('scroll'); expect(readyNewPiece()).toBe(false);
  } finally { vi.mocked(picture).mockReset(); }
});

it('fits both rows and Cancel when the phone loses and regains the sword', async () => {
  try {
    const { newPiece } = await import('./new-piece');
    const game = page(), sword = page(), board = page(), square = page();
    let portrait = true, refit!: () => void;
    vi.stubGlobal('MutationObserver', class { constructor(callback: () => void) { refit = callback; } observe() {} disconnect() {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '.5px' }));
    game.dataset.fit = 'phone';
    vi.spyOn(game, 'querySelector').mockImplementation(selector => selector === '.play-grid' ? board : portrait && selector.startsWith('.kd-sword') ? sword : null);
    vi.spyOn(game, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 844, height: 390, right: 844 } as DOMRect);
    vi.spyOn(sword, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 390 } as DOMRect);
    vi.spyOn(board, 'getBoundingClientRect').mockReturnValue({ left: 10, width: 417 } as DOMRect);
    const pick = vi.fn(), names = ['Rook', 'Queen', 'Bishop', 'Archer', 'Paladin', 'Knight', 'Ogre'];
    const choice = newPiece({ game, square, side: 'w', title: 'New piece', cancel: 'Cancel', names, first: 1,
      landed: Promise.resolve(), onLand() {}, onPick: pick, onCancel() {} });
    const buttons = Array.from(choice.element.children).slice(2) as HTMLElement[];
    const initial = buttons.map(b => b.style.top);
    portrait = false; delete game.dataset.fit; refit();
    expect(buttons.map(b => b.textContent)).toEqual([...names, 'Cancel']);
    for (const { style } of buttons) {
      expect(parseFloat(style.top)).toBeGreaterThanOrEqual(0);
      expect(parseFloat(style.height)).toBeGreaterThanOrEqual(44);
      expect(parseFloat(style.top) + parseFloat(style.height)).toBeLessThanOrEqual(390);
    }
    portrait = true; game.dataset.fit = 'phone'; refit();
    expect(buttons.map(b => b.style.top)).toEqual(initial);
    expect(pick).not.toHaveBeenCalled(); choice.close();
  } finally { vi.unstubAllGlobals(); }
});
