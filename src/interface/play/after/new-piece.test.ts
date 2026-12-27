import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
vi.mock('../../../render/lands/sword', () => ({ PARTS: { scroll: [203, 742] }, RAISED: 673, picture: () => undefined, paperOn: () => {} }));
const { placesOf } = await import('./new-piece');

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
function page() {
  class Part {
    children: Part[] = []; style = { setProperty() {}, getPropertyValue: () => '1' }; dataset: Record<string, string> = {}; textContent = ''; disabled = false; isConnected = true; heard: Record<string, (event: object) => void> = {};
    append(...all: Part[]) { this.children.push(...all); } addEventListener(name: string, act: (event: object) => void) { this.heard[name] = act; }
    setAttribute() {} hasAttribute() { return false; } querySelector() { return null; } querySelectorAll() { return []; } focus() {} showModal() {} close() {} remove() { this.isConnected = false; }
    getContext() { return {}; } getBoundingClientRect() { return { x: 0, y: 0, width: 80, height: 80 }; }
  }
  vi.stubGlobal('document', { createElement: () => new Part(), body: new Part() }); vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  return new Part() as unknown as HTMLElement;
}
it('lets a turn that the clock ends keep its own choice: a press just before it does not play later', async () => {
  vi.useFakeTimers();
  try {
    const said: string[] = [], { newPiece } = await import('./new-piece'), open = () => newPiece({ game: page(), square: page(), side: 'w', title: 'New piece', cancel: 'Cancel', names: ['Queen', 'Rook'], first: 0, landed: Promise.resolve(), onLand: () => said.push('landed'), onPick: n => said.push(`pick ${n}`), onCancel: () => said.push('closed') });
    const press = (made: ReturnType<typeof open>, n: number) => (made.element as unknown as { children: { heard: Record<string, () => void> }[] }).children[2 + n].heard.click();
    let made = open(); press(made, 1); vi.advanceTimersByTime(100); made.close(); await vi.advanceTimersByTimeAsync(1000); expect(said).toEqual(['closed']); expect(made.element.isConnected).toBe(false);
    said.length = 0; made = open(); await vi.advanceTimersByTimeAsync(1); press(made, 1); await vi.advanceTimersByTimeAsync(1000); made.close(); expect(said).toEqual(['landed', 'pick 1']); expect(made.element.isConnected).toBe(false);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
