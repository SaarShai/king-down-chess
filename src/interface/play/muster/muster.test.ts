import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../../game';
import { A, K, S, typeOf } from '../../../rules/engine';
import { stages, type Stage } from '../../../render/papercraft/Muster';
import { squareToWorld } from '../../../render/papercraft/types';
import { playEntrance, playWholeArmy } from './index';
import { plan } from './plan';

vi.mock('./light', () => ({ light: () => ({ draw() {}, remove() {} }) }));
const fen = (s: string) => new Game().context.fromFen(s + ' w - - 0 3');
const small = fen('r2k1a2/1p3pg1/2p1p3/8/8/1P2PS2/2A2PP1/R2K2G1');
const full = fen('rbaqksgo/pppppppp/8/8/8/8/PPPPPPPP/OGSKQABR');
const won = fen('3k4/1R6/4S3/8/4P3/2A5/5P2/3K4');

it.each([0, 1] as const)('calls the enemy King last, then the familiar pair for side %i', player => {
  const list = plan(full, player).sort((a,b) => a.start - b.start);
  expect(list.map(m => m.own)).toEqual([...Array(16).fill(false), ...Array(16).fill(true)]);
  expect(typeOf(list[15].code)).toBe(K);
  expect(list.slice(-2).map(m => typeOf(m.code))).toEqual([A, S]);
  expect(Math.max(...list.map(m => m.end))).toBeLessThan(2950);
});

it('keeps matching squares, accounts for promoted survivors and mirrors a changed seat', () => {
  const old = fen('3k4/1Q6/4Q3/8/4P3/2A5/5P2/3K4');
  const before = structuredClone(old);
  const list = plan(full, 1, old, 0);
  expect(list.filter(m => m.from !== undefined)).toHaveLength(6);
  expect(list.filter(m => m.leaving)).toHaveLength(1);
  expect(list.find(m => m.square === 50)?.from).toBe(50);
  expect(list.filter(m => !m.leaving)).toHaveLength(32);
  expect(list.filter(m => !m.own).every(m => m.start > Math.max(...list.filter(c => c.own).map(c => c.end)))).toBe(true);
  expect(old).toEqual(before);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function setup(position = small) {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }));
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 16));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const board = { isConnected: true, setAttribute() {}, removeAttribute() {} } as unknown as HTMLElement;
  const cards = new Map();
  position.board.forEach((pieceCode, square) => {
    if (pieceCode) cards.set(square, { piece: { square, pieceCode, root: { visible: true }, setWorldPos: vi.fn(), triggerLandingSettle: vi.fn() } });
  });
  const stage = { cards, scene: { requestRender() {}, markShadowsDirty() {} }, begin: () => true,
    rest: vi.fn(), walk: vi.fn(async () => null), stride: vi.fn(), dust: vi.fn(), clear: vi.fn() };
  stages.set(board, stage as unknown as Stage);
  const options = { position, board, sound: false, motion: 'normal' as const, onDone: vi.fn(), king: 'Shadow' as const };
  const visible = () => [...cards.values()].filter(c => c.piece.root.visible).length;
  return { page, options, stage, visible };
}

it('leaves the empty field on the first frame and returns control before three seconds', () => {
  const { options, visible, stage } = setup();
  const run = playEntrance(options);
  expect(visible()).toBe(0);
  vi.advanceTimersByTime(1160);
  expect(visible()).toBe(8);
  vi.advanceTimersByTime(1810);
  expect(visible()).toBe(stage.cards.size);
  expect(options.onDone).toHaveBeenCalledOnce();
  run.finish();
  run.dispose();
  expect(stage.clear).toHaveBeenCalledOnce();
  expect(options.onDone).toHaveBeenCalledOnce();
});

it('retries are short and reduced motion never requests a walk or dust', () => {
  const { options, visible, stage } = setup();
  playEntrance({ ...options, short: true, motion: 'off' });
  vi.advanceTimersByTime(1100);
  expect(visible()).toBe(stage.cards.size);
  expect(options.onDone).toHaveBeenCalledOnce();
  expect(stage.walk).not.toHaveBeenCalled();
  expect(stage.stride).not.toHaveBeenCalled();
  expect(stage.dust).not.toHaveBeenCalled();
});

it.each(['tap','hidden','dispose','timeout'])('restores the exact full ranks on %s', reason => {
  const { options, stage, visible, page } = setup(full);
  const before = structuredClone(full);
  const run = playWholeArmy({ ...options, from: won, to: full });
  expect(visible()).toBe(6);
  vi.advanceTimersByTime(840);
  if (reason === 'tap') window.dispatchEvent(new Event('click'));
  if (reason === 'hidden') { page.hidden = true; page.dispatchEvent(new Event('visibilitychange')); }
  if (reason === 'dispose') run.dispose();
  if (reason === 'timeout') vi.advanceTimersByTime(4100);
  expect(visible()).toBe(32);
  expect(stage.clear).toHaveBeenCalledOnce();
  for (const [square, { piece }] of stage.cards) {
    if (piece.setWorldPos.mock.calls.length) {
      const { x, z } = squareToWorld(square, false);
      expect(piece.setWorldPos).toHaveBeenLastCalledWith(x, 0, z);
    }
  }
  run.finish();
  vi.advanceTimersByTime(5000);
  expect(full).toEqual(before);
  expect(options.onDone).toHaveBeenCalledTimes(reason === 'dispose' ? 0 : 1);
});

it('skips Symbols without touching figures and lets teardown cancel notification', async () => {
  const { options, stage } = setup();
  playEntrance({ ...options, symbols: true }).dispose();
  playEntrance({ ...options, symbols: true });
  await Promise.resolve();
  expect(options.onDone).toHaveBeenCalledOnce();
  expect(stage.clear).not.toHaveBeenCalled();
});

it.each([['ArrowRight', false], ['Tab', false], ['Enter', true], [' ', true]])('ends the entrance on %s, and swallows it: %s', (key, swallowed) => {
  const { options, stage } = setup(full);
  playEntrance({ ...options, position: full });
  const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(swallowed);
  expect(stage.clear).toHaveBeenCalledOnce();
  expect(options.onDone.mock.calls).toEqual([[undefined]]);
});

it.each(['Enter', ' '])('leaves the native Skip button activation to %j during the entrance', key => {
  const { options } = setup();
  playEntrance(options);
  Object.assign(window, { matches: (selector: string) => selector === '.battle-skip' });
  const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(options.onDone.mock.calls).toEqual([[undefined]]);
});

it.each([['click', 1, true, true], ['click', 0, false, false], ['keydown', 0, false, true]] as const)('gives back a %s with detail %i as the first press: %s, and swallows it: %s', (type, detail, passes, swallowed) => {
  const { options, stage } = setup(full);
  playEntrance({ ...options, position: full });
  const event = Object.assign(new Event(type, { cancelable: true }), { detail });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(swallowed);
  expect(stage.clear).toHaveBeenCalledOnce();
  expect(options.onDone.mock.calls).toEqual([[passes ? event : undefined]]);
});
