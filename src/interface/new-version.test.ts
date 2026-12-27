import { existsSync, readFileSync, statSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newVersionPictures, PICTURE_MS, PICTURES } from './new-version';

type Picture = { tag: string; alt?: string; src?: string; complete: boolean; naturalWidth: number; dataset: Record<string, string>; heard: Record<string, () => void>; remove: () => void; children: Picture[]; isConnected: boolean };
let reduced: boolean;
beforeEach(() => {
  vi.useFakeTimers(); reduced = false;
  vi.stubGlobal('matchMedia', () => ({ get matches() { return reduced; } }));
  vi.stubGlobal('document', { createElement: (tag: string) => {
    const node = { tag, className: '', complete: true, naturalWidth: 718, dataset: {}, heard: {}, children: [] as unknown[], isConnected: true, setAttribute() {}, remove: vi.fn(),
      append(child: unknown) { node.children.push(child); }, addEventListener(type: string, fn: () => void) { (node.heard as Record<string, () => void>)[type] = fn; } };
    return node;
  } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const open = () => newVersionPictures() as unknown as Picture;
const seen = (box: Picture) => box.children.filter(picture => picture.dataset.on && picture.dataset.on !== 'under').map(picture => picture.dataset.picture);

it('shows all three pictures one after the other, four seconds each, and starts again', () => {
  const box = open();
  expect(box.children.map(picture => picture.src)).toEqual(['/ui/new-version/gate.webp']); // the others wait for the first
  box.children[0].heard.load();
  const order = [seen(box)];
  for (let i = 0; i < 3; i++) { vi.advanceTimersByTime(PICTURE_MS); order.push(seen(box)); }
  expect(order).toEqual([['gate'], ['forge'], ['harbour'], ['gate']]);
  expect(box.children.filter(node => node.tag === 'img').map(picture => picture.dataset.on)).toEqual(['light', undefined, 'under']);
  expect(box.children.every(node => node.tag !== 'img' || node.alt === '')).toBe(true);
});
it('keeps one still picture with "reduce motion", and loads no other', () => {
  reduced = true;
  const box = open();
  expect(Object.keys(box.children[0].heard)).toEqual(['error']);
  expect(vi.getTimerCount()).toBe(0);
  expect(seen(box)).toEqual(['gate']);
});
it('stays on a picture when the next one did not come, and stops when the message goes', () => {
  const box = open(); box.children[0].heard.load();
  box.children[1].naturalWidth = 0;
  vi.advanceTimersByTime(PICTURE_MS); expect(seen(box)).toEqual(['gate']);
  box.isConnected = false;
  vi.advanceTimersByTime(PICTURE_MS); expect(vi.getTimerCount()).toBe(0);
});
it('leaves the message on its scroll when no picture comes', () => {
  const box = open(); box.children[0].heard.error();
  expect(box.remove).toHaveBeenCalledOnce();
});
it('has small files, and only the message of a new version uses them', () => {
  for (const name of PICTURES) { const file = `public/ui/new-version/${name}.webp`; expect(existsSync(file)).toBe(true); expect(statSync(file).size).toBeLessThan(300_000); }
  const platform = readFileSync('src/interface/platform.ts', 'utf8');
  expect(platform).toContain("message(root, 'Welcome back', RETURN_NOTICE, 'Continue', done, newVersionPictures())");
  expect(platform.match(/newVersionPictures\(\)/g)).toHaveLength(1);
});
