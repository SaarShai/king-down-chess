import { existsSync, readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { sit } from './seat';
import { hand } from './deal';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('keeps the normal row when the portrait fails before the card code arrives', () => {
  const table = { querySelector: () => null } as unknown as HTMLElement;
  expect(hand(table, vi.fn(), null)).toBeUndefined();
});

it('asks for round() before the difficulty line trusts it: with a variable in it, an old browser drops the limit', () => {
  const css = readFileSync('src/interface/play/rival/seat.css', 'utf8'), rules = css.match(/[^{}]*\{[^{}]*round\([^{}]*\}/g);
  expect(rules).toHaveLength(1); expect(css).toContain(`@supports (max-height: round(down, 27px, 26px)) {${rules![0]}\n}`);
});

function mount(tableOf = (node: () => object): object => node()) {
  const files = new Set<string>();
  const animate = vi.fn(() => ({ cancel() {} }));
  class ImageStub {
    src = '';
    cloneNode() { return new ImageStub(); }
    async decode() { files.add(this.src); }
    remove() {}
  }
  const node = () => ({
    dataset: {}, append() {}, remove() {}, toggleAttribute() {}, setAttribute() {}, cloneNode: node,
    querySelector: node, querySelectorAll: () => [], hasAttribute: () => false,
    addEventListener() {}, removeEventListener() {}, removeAttribute() {}, animate,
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
  const rival = sit(tableOf(node) as HTMLElement, { kings: ['Spirit', 'Shadow'], you: 1, turn: 1,
    mode: 'bot', check: null, resumed: true, arranging: false, over: false, lost: [[], []] });
  return { rival, files, animate, style, refresh, disconnect };
}

it('loads the complete card gesture when motion returns in the same match', () => {
  const { rival, files, style, refresh, disconnect } = mount();
  style.boardStyle = 'paper'; refresh();
  expect(files).toEqual(new Set(['/ui/rival/mantle.webp', '/ui/rival/beard.webp']));
  style.motion = 'fast'; refresh();
  expect(rival.palm?.src).toBe('/ui/rival/deal-w.webp');
  expect(files).toContain('/ui/rival/beckon.webp');
  expect(files).toContain('/ui/rival/quill.webp');
  rival.leave();
  expect(disconnect).toHaveBeenCalledOnce();
});

it('keeps the impact frame free and cancels a pending recoil on handover', () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const { rival, animate, style, refresh } = mount();
  style.boardStyle = 'paper'; style.motion = 'normal'; refresh();
  const hit = { by: 1, yours: true, animated: true, from: 27, piece: 'beast',
    captured: { piece: 'rook', square: 36, side: 0 } } as const;
  rival.blow(hit);
  vi.advanceTimersByTime(249);
  expect(animate).not.toHaveBeenCalled();
  rival.turn(false);
  vi.advanceTimersByTime(500);
  expect(animate).not.toHaveBeenCalled();
  style.motion = 'fast'; refresh();
  rival.blow(hit);
  vi.advanceTimersByTime(125);
  expect(animate).toHaveBeenCalledTimes(5);
  rival.leave();
});

it.each([['pixel', false], ['paper', false], ['pixel', true]] as const)('keeps the still king at the table after the last move (%s, symbols %s)', async (boardStyle, symbols) => {
  const strong = { textContent: 'Bot Brain' }, removed = vi.fn(), attributes = new Set(symbols ? ['data-symbols'] : []);
  const { rival, style } = mount(node => ({ ...node(), hasAttribute: (name: string) => attributes.has(name), querySelector: () => Object.assign(node(), strong, {
    append: (el: { className: string; remove(): void }) => { if (el.className === 'rival-seat') Object.assign(el, { remove: removed, isConnected: true }); } }) }));
  style.boardStyle = boardStyle; await rival.seated; rival.leave(true);
  expect(removed).toHaveBeenCalledTimes(symbols ? 1 : 0);
});

it('has a bareheaded still for each king, and shows it only on a won result', () => {
  for (const king of ['shadow', 'spirit', 'mud', 'stratus', 'flame', 'frost']) for (const army of ['b', 'w'])
    expect(existsSync(`public/ui/pixel-art/king-${king}-${army}-bare.webp`), `${king}-${army}`).toBe(true);
  expect(readFileSync('src/interface/play/rival/seat.css', 'utf8').match(/^.*var\(--bare.*$/gm)).toEqual([expect.stringContaining('.play-result[data-outcome=win]')]);
});
