import { afterEach, expect, it, vi } from 'vitest';
import * as kit from '../ui/kit.js';
import * as fx from './fx';
import { levelPill } from './level-pill';
import { LEVELS } from './new-game';

afterEach(() => { fx.setFxMotion('normal', false); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('commits touch swipes in both directions after capture transfers from a label, and cancels on track capture loss', () => {
  const group = Object.assign(new EventTarget(), { classList: { add() {} }, dataset: {}, append() {}, querySelector: () => track });
  const controls = LEVELS.map(value => ({
    offsetTop: 0, focus() {},
    click: () => group.dispatchEvent(new CustomEvent('kd-change', { detail: { value } })),
  }));
  const track = Object.assign(new EventTarget(), {
    querySelectorAll: () => controls, prepend() {}, setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ left: 0, width: 300 }),
  });
  vi.spyOn(kit, 'choiceGroup').mockReturnValue(group as unknown as HTMLFieldSetElement);
  vi.stubGlobal('document', { createElement: () => ({ style: { setProperty() {}, removeProperty() {} }, dataset: {}, setAttribute() {}, append() {} }) });
  vi.spyOn(fx, 'sound').mockImplementation(() => {});
  vi.spyOn(fx, 'pulse').mockImplementation(() => {});
  fx.setFxMotion('normal', true);
  const change = vi.fn();
  levelPill('casual', value => value, change);
  const child = new EventTarget();
  const send = (type: string, x: number, target = track as EventTarget) => {
    const event = Object.assign(new Event(type, { bubbles: true }), { pointerId: 4, pointerType: 'touch', button: 0, clientX: x });
    Object.defineProperty(event, 'target', { value: target });
    track.dispatchEvent(event);
  };
  const swipe = (from: number, to: number, lostAt: EventTarget) => {
    send('pointerdown', from, child);
    send('pointermove', (from + to) / 2, child);
    send('lostpointercapture', from, lostAt);
    send('pointermove', to);
    send('pointerup', to);
  };
  swipe(50, 250, child);
  expect(group.dataset).toMatchObject({ level: '3' });
  swipe(250, 50, child);
  expect(group.dataset).toMatchObject({ level: '1' });
  swipe(50, 250, track);
  expect(track.setPointerCapture).toHaveBeenCalledTimes(3);
  expect(change.mock.calls).toEqual([['club'], ['casual']]);
});
