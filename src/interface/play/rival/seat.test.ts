import { afterEach, expect, it, vi } from 'vitest';
import { sit } from './seat';
import { hand } from './deal';

afterEach(() => vi.unstubAllGlobals());

it('keeps the normal row when the portrait fails before the card code arrives', () => {
  const table = { querySelector: () => null } as unknown as HTMLElement;
  expect(hand(table, vi.fn(), null)).toBeUndefined();
});

it('loads the complete card gesture when motion returns in the same match', () => {
  const files = new Set<string>();
  class ImageStub {
    src = '';
    cloneNode() { return new ImageStub(); }
    async decode() { files.add(this.src); }
    remove() {}
  }
  const node = () => ({
    dataset: {}, append() {}, remove() {}, toggleAttribute() {}, setAttribute() {}, cloneNode: node,
    querySelector: node, querySelectorAll: () => [], hasAttribute: () => false,
    addEventListener() {}, removeEventListener() {},
  });
  const style = { boardStyle: 'pixel', motion: 'reduce' };
  vi.stubGlobal('Image', ImageStub);
  vi.stubGlobal('document', { ...node(), documentElement: { dataset: style }, createElement: node, createElementNS: node });
  let refresh!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal('MutationObserver', class {
    constructor(update: () => void) { refresh = update; }
    observe() {}
    disconnect = disconnect;
  });
  const rival = sit(node() as unknown as HTMLElement, { kings: ['Spirit', 'Shadow'], you: 1, turn: 1,
    mode: 'bot', check: null, resumed: true, arranging: false, over: false, lost: [[], []] });
  style.boardStyle = 'paper'; refresh();
  expect(files).toEqual(new Set(['/ui/rival/mantle.webp', '/ui/rival/beard.webp']));
  style.motion = 'fast'; refresh();
  expect(rival.palm?.src).toBe('/ui/rival/deal-w.webp');
  expect(files).toContain('/ui/rival/beckon.webp');
  expect(files).toContain('/ui/rival/quill.webp');
  rival.leave();
  expect(disconnect).toHaveBeenCalledOnce();
});
