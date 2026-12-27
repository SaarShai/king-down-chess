import { afterEach, expect, it, vi } from 'vitest';
import { passOn } from './press';

afterEach(() => { vi.unstubAllGlobals(); });
/** What stands under the finger: `inside` names the ancestors that `closest` finds. */
function under(inside: Record<string, unknown>) {
  const events: string[] = [];
  const node = { closest: (query: string) => inside[query] ?? null, dispatchEvent: (event: { type: string }) => events.push(event.type) };
  vi.stubGlobal('document', { elementFromPoint: (x: number, y: number) => x === 40 && y === 60 ? node : null });
  vi.stubGlobal('PointerEvent', class { constructor(readonly type: string, init: object) { Object.assign(this, init); } });
  return events;
}
const press = { clientX: 40, clientY: 60 };
const control = (skip = false) => ({ click: vi.fn(), matches: (query: string) => skip && query === '.battle-skip' });

it('gives the board a whole touch, so its own picker finds the figure', () => {
  const events = under({ '.play-board': {}, 'button, a': control() });
  passOn(press);
  expect(events).toEqual(['pointerdown', 'pointerup']);
});

it('presses the control under the finger once, including Skip to a full match', () => {
  const menu = control(), skip = control(true);
  under({ 'button, a': menu }); passOn(press);
  expect(menu.click).toHaveBeenCalledOnce();
  under({ 'button, a': skip }); passOn(press);
  expect(skip.click).toHaveBeenCalledOnce();
});

it('does nothing where nothing stands', () => {
  under({}); passOn(press); passOn({ clientX: 1, clientY: 1 });
});
