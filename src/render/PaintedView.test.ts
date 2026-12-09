// F13: the board canvas stays hidden until the stone art is loaded and decoded, so no gold or page colour
// shows in its place; it appears in the frame that first draws stone and pieces.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fromFen, toFen } from '../rules/setup';
import { Game } from '../game';
import { setRules } from '../rules/engine';
import type { PaintedScene } from './painted/scene.mjs';
import { emptyMarks, PLAIN } from './plain-marks';
import { SHARED_MECHANICS, assertMechanicExpected } from '../../tools/fixtures/shared-mechanics';

const { reducedMotion, lively, aim, decorate, disposeScene, disconnectResize, selectScene, sceneOptions, coords } = vi.hoisted(() => ({ reducedMotion: vi.fn(), lively: vi.fn(), aim: vi.fn(), decorate: vi.fn(), disposeScene: vi.fn(), disconnectResize: vi.fn(), selectScene: vi.fn(), sceneOptions: vi.fn(), coords: vi.fn() }));
let resolveLoad: () => void = () => {};
let pickedSquare: number | null = null;
vi.mock('./painted/scene.mjs', () => ({
  createScene: (options: unknown) => (sceneOptions(options), new Proxy({ prepareUndo: () => false, rewindUndo: async () => true, play: async () => true, load: () => new Promise<void>(r => { resolveLoad = r; }), dispose: disposeScene, squareAt: () => pickedSquare, kings: [], drawnKings: [], setReducedMotion: reducedMotion, setLively: lively, setAim: aim, setSelected: selectScene, setDecorate: decorate, setCoords: coords, animating: false, falling: false, PAD: 32, TILE: 112, cell: (sq: number) => ({col:sq % 8,row:7 - (sq >> 3)}) } as Record<string, unknown>,
    { get: (t, k: string) => k in t ? t[k] : () => {} })),
}));

const frames: FrameRequestCallback[] = [];
const listeners = new Map<string, EventListener>();
const documentListeners = new Map<string, EventListener>();
function stubDom() {
  const listen = (target: Map<string, EventListener>) => (name: string, listener: EventListener, options?: AddEventListenerOptions) => {
    target.set(name, listener);
    options?.signal?.addEventListener('abort', () => target.delete(name), { once: true });
  };
  const el = () => ({ style: {} as Record<string, string>, classList: { add() {}, toggle() {} },
    addEventListener: listen(listeners), appendChild() {}, getContext: () => new Proxy({}, { get: () => () => {} }), width: 0, height: 0,
    getClientRects: () => [1], getBoundingClientRect: () => ({ left: 0, top: 0, width: 960 }), setPointerCapture() {}, hasPointerCapture: () => true, releasePointerCapture() {} });
  vi.stubGlobal('document', { createElement: el, addEventListener: listen(documentListeners), hidden: false });
  vi.stubGlobal('Element', class {});
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: listen(documentListeners) }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnectResize; });
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  return el();
}
afterEach(() => { vi.unstubAllGlobals(); frames.length = 0; listeners.clear(); documentListeners.clear(); pickedSquare = null; vi.clearAllMocks(); setRules({}); });

it('passes capture targets to scene preparation on selection', async () => {
 const container=stubDom(), {PaintedView}=await import('./PaintedView');
 const view=new PaintedView(container as unknown as HTMLElement);
 view.highlight({selected:28,moves:[29],captures:[36]});
 expect(selectScene).toHaveBeenLastCalledWith(28,[29],[36]);
 view.dispose();
});

it('uses the selected idle on Daylight while quiet boards keep the random idle by default', async () => {
  const { PaintedView } = await import('./PaintedView');
  const quiet = new PaintedView(stubDom() as unknown as HTMLElement, { quiet: true });
  expect(lively).toHaveBeenLastCalledWith(expect.objectContaining({ ambient: true, idle: true }));
  quiet.dispose();
  const day = new PaintedView(stubDom() as unknown as HTMLElement, { quiet: true, daylight: true });
  expect(lively).toHaveBeenLastCalledWith(expect.objectContaining({ ambient: false, idle: true, atmosphere: false, pawns: false }));
  day.setPace('off');
  expect(lively).toHaveBeenLastCalledWith(expect.objectContaining({ ambient: false, idle: false }));
  day.dispose();
});

describe('PaintedView first paint', () => {
  it('releases input, observers and scene work before a delayed artwork load finishes', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    expect(listeners.size).toBeGreaterThan(0); expect(documentListeners.size).toBeGreaterThan(0);
    view.dispose(); view.dispose();
    expect(listeners.size).toBe(0); expect(documentListeners.size).toBe(0);
    expect(disconnectResize).toHaveBeenCalledOnce(); expect(disposeScene).toHaveBeenCalledOnce();
    resolveLoad(); await view.ready();
    expect(frames).toHaveLength(0);
  });

  it('stays unready until the loaded scene is visible on its first frame', async () => {
    const container = stubDom();
    const { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    const canvas = (view as unknown as { canvas: { style: { visibility: string } } }).canvas;
    expect(canvas.style.visibility).toBe('hidden');
    const ready = vi.fn();
    void view.ready().then(ready);
    resolveLoad();
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    expect(canvas.style.visibility).toBe('hidden');
    expect(ready).not.toHaveBeenCalled();
    frames.splice(0).forEach(f => f(0));
    await view.ready();
    expect(canvas.style.visibility).toBe('');
    expect(ready).toHaveBeenCalledOnce();
  });
});

describe('PaintedView touch input', () => {
  const down = { button: 0, pointerId: 1, pointerType: 'touch', clientX: 0, clientY: 0, shiftKey: false };
  const fire = (name: string, event: object = {}) => listeners.get(name)!(event as Event);
  async function board() {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    view.sync(fromFen('7k/8/8/8/8/8/4P3/K7 w - - 0 1'));
    view.onSquareClick = vi.fn(); view.onDragSelect = vi.fn();
    return view;
  }
  it.each([[40, 0], [0, -40]])('keeps a touch piece drag by %i/%i', async (clientX, clientY) => {
    const view = await board(), preventDefault = vi.fn();
    pickedSquare = 12; fire('pointerdown', down); fire('touchstart', { preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    pickedSquare = 28; fire('pointermove', { ...down, clientX, clientY }); fire('pointerup', { ...down, clientX, clientY });
    expect(view.onDragSelect).toHaveBeenCalledExactlyOnceWith(12);
    expect(view.onSquareClick).toHaveBeenCalledExactlyOnceWith(28, false);
  });
  it('allows a swipe from the side-to-move piece when the board takes no input', async () => {
    const view = await board(), preventDefault = vi.fn();
    view.canDrag = () => false; pickedSquare = 12;
    fire('pointerdown', down); fire('touchstart', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    fire('pointercancel'); fire('pointerup', down);
    expect(view.onDragSelect).not.toHaveBeenCalled(); expect(view.onSquareClick).not.toHaveBeenCalled();
  });
  it('keeps a swipe from selecting their piece when drag is off, but keeps a tap', async () => {
    const view = await board(); view.canDrag = () => false; pickedSquare = 12;
    fire('pointerdown', down);
    fire('pointermove', { ...down, clientY: -40 }); fire('pointerup', { ...down, clientY: -40 });
    expect(view.onDragSelect).not.toHaveBeenCalled();
    expect(view.onSquareClick).not.toHaveBeenCalled();
    fire('pointerdown', down); fire('pointerup', down);
    expect(view.onSquareClick).toHaveBeenCalledExactlyOnceWith(12, false);
    expect(view.onDragSelect).not.toHaveBeenCalled();
  });
  it('keeps a square tap', async () => {
    const view = await board(); pickedSquare = 12;
    fire('pointerdown', down); fire('touchstart', { preventDefault() {} }); fire('pointerup', down);
    expect(view.onSquareClick).toHaveBeenCalledExactlyOnceWith(12, false);
    expect(view.onDragSelect).not.toHaveBeenCalled();
  });
  it('leaves grid taps to the grid and sends only a drag to the move controller', async () => {
    const view = await board(), start = vi.fn(() => true), move = vi.fn(), finish = vi.fn();
    const grid = { addEventListener: (name: string, listener: EventListener) => listeners.set(name, listener),
      removeEventListener: (name: string) => listeners.delete(name) };
    view.bindGridDrag(grid as unknown as HTMLElement, from => from === 12 ? { start, move, finish } : undefined);
    const press = { ...down, isPrimary: true, timeStamp: 1 };
    pickedSquare = 12; fire('pointerdown', press); fire('pointerup', { ...press, clientY: 3 });
    expect(start).not.toHaveBeenCalled();
    fire('pointerdown', press);
    pickedSquare = 28; fire('pointermove', { ...press, clientY: 40 }); fire('pointerup', { ...press, clientY: 40 });
    expect(start).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledExactlyOnceWith(28);
    pickedSquare = 12; fire('pointerdown', press);
    pickedSquare = null; fire('pointermove', { ...press, clientY: 50 }); fire('pointercancel', press);
    expect(finish.mock.calls).toEqual([[28], [null]]);
  });
  it.each([20, 63])('allows scroll from square %i and clears a cancelled touch', async square => {
    const view = await board(), preventDefault = vi.fn(); pickedSquare = square;
    fire('pointerdown', down); fire('touchstart', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    fire('pointermove', { ...down, clientY: -40 }); fire('pointercancel'); fire('pointerup', down);
    expect(view.onSquareClick).not.toHaveBeenCalled(); expect(view.onDragSelect).not.toHaveBeenCalled();
    pickedSquare = 12; fire('pointerdown', down); fire('pointerup', down);
    expect(view.onSquareClick).toHaveBeenCalledExactlyOnceWith(12, false);
  });
});

// Off must reach the scene. A select value alone does not stop weapon motion.
describe('PaintedView motion setting', () => {
  it.each([false, true])('sets scene motion for system reduced motion %s', async systemReduced => {
    const container = stubDom();
    vi.stubGlobal('matchMedia', () => ({ matches: systemReduced, addEventListener() {} }));
    const { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    for (const pace of ['normal', 'fast', 'off'] as const) {
      view.setPace(pace);
      expect(reducedMotion).toHaveBeenLastCalledWith(systemReduced || pace === 'off');
      expect(lively).toHaveBeenLastCalledWith(expect.objectContaining({ moves: !systemReduced && pace !== 'off', idle: !systemReduced && pace !== 'off', pawns: !systemReduced && pace !== 'off' }));
      view.highlight({ selected: 12, moves: [20] });
      pickedSquare = 20;
      listeners.get('pointermove')!({ clientX: 0, clientY: 0 } as PointerEvent);
      expect(aim).toHaveBeenLastCalledWith(20);
    }
  });
});

it.each([false, true])('syncs the legal Earth Quake without a figure at its center (reduced motion %s)', async systemReduced => {
  const container = stubDom();
  vi.stubGlobal('Image', class { src = ''; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', () => ({ matches: systemReduced, addEventListener() {} }));
  const { PaintedView } = await import('./PaintedView');
  const { createScene } = await vi.importActual<typeof import('./painted/scene.mjs')>('./painted/scene.mjs');
  const scene = createScene({ canvas: document.createElement('canvas'), pieces: await import('../rules/engine') });
  scene.setReducedMotion(systemReduced);
  const view = new PaintedView(container as unknown as HTMLElement);
  (view as unknown as { scene: PaintedScene }).scene = scene;
  const fixture = SHARED_MECHANICS.find(row => row.id === 'card-earthquake')!;
  const game = new Game('RNBQKBNR', { hands: [fixture.setup.hand!, fixture.setup.hand!] });
  game.load(game.context.fromFen(fixture.setup.fen!)); view.setRules(game.context);
  const before = game.pos, move = game.legal.find(move => game.context.toLan(before, move) === fixture.actions[0])!;
  expect(move).toMatchObject({ power: 'quake', from: 27, to: 27 });
  expect(before.board[move.from]).toBe(0);
  const playing = vi.spyOn(scene, 'play').mockResolvedValue(true), synced = vi.spyOn(scene, 'setPosition');
  await expect(view.animateMove(before, move)).resolves.toBeUndefined();
  if (systemReduced) expect(playing).not.toHaveBeenCalled();
  else expect(playing).toHaveBeenCalledWith(move, expect.objectContaining({ effect: expect.anything() }));
  game.play(move); view.sync(game.pos);
  expect(synced).toHaveBeenLastCalledWith(game.pos);
  assertMechanicExpected({ fen: toFen(game.pos), rules: game.rules, turn: game.pos.turn, legal: game.legal.map(move => game.context.toLan(game.pos, move)) }, fixture.expected);
  view.dispose();
});

it('replaces the old Freeze image with the shared volume and draws its front after its row', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const { GameRules } = await import('../game-rules');
  const context = new GameRules({ kings: [{ king: 'Frost', power: 'Freeze' }, null] });
  const pos = context.fromFen('7k/8/8/4p3/8/8/P7/K7 w - - 0 1');
  const frozen = context.makeMove(pos, context.legalMoves(pos).find(m => m.power === 'freeze' && m.to === 36)!);
  const view = new PaintedView(container as unknown as HTMLElement);
  view.setRules(context); view.sync(frozen);
  const scene = (view as unknown as { scene: PaintedScene }).scene;
  Object.assign(scene, { foot: (sq: number) => ({ x: 32 + (sq % 8 + .5) * 112, y: 32 + (7 - (sq >> 3) + .8) * 112 }) });
  const draw = decorate.mock.lastCall![0], calls: string[] = [];
  const gradient = () => ({ addColorStop() {} });
  const ctx = new Proxy({ globalAlpha: 1, createLinearGradient: gradient, createRadialGradient: gradient,
    drawImage() { calls.push('image'); }, clip() { calls.push('ice'); }, roundRect() { calls.push('pip'); },
  } as Record<string, unknown>, { get: (target, key: string) => key in target ? target[key] : () => {} });
  draw(ctx, scene, 'under');
  expect(calls).toEqual(['ice']);
  calls.length = 0;
  for (let row = 0; row < 8; row++) {
    draw(ctx, scene, 'over', row);
    expect(calls.length).toBe(row < 3 ? 0 : 2);
  }
  expect(calls).toEqual(['ice', 'pip']);
  view.dispose();
});

it('shows the Daylight Freeze edge and badge until the mark clears', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const { fixtures, at } = await import('../../docs/specs/effects-animation/preview/signals/fixtures');
  const f = fixtures.freeze;
  const view = new PaintedView(container as unknown as HTMLElement, { quiet: true, daylight: true, plainMarks: true });
  const { scene } = view as unknown as { scene: PaintedScene };
  const setPosition = vi.fn(), play = vi.fn();
  Object.assign(scene, { SIZE: 960, setPosition, play, time: 0 });
  view.setRules(f.rules);
  view.sync(f.before);
  const move = f.rules.legalMoves(f.before).find(m => m.power === 'freeze' && m.to === at('d5'))!;
  await view.animateMove(f.before, move);
  expect(play).not.toHaveBeenCalled();
  view.sync(f.after);
  expect(setPosition).toHaveBeenLastCalledWith(f.after, new Set([at('d5')]));
  const draw = decorate.mock.lastCall![0], strokeRect = vi.fn(), arc = vi.fn(), drawImage = vi.fn();
  const ctx = new Proxy({ strokeRect, arc, drawImage } as Record<string, unknown>, { get: (target, key: string) => key in target ? target[key] : () => {} });
  draw(ctx, scene, 'under'); draw(ctx, scene, 'over', 7);
  expect(strokeRect).toHaveBeenCalledOnce();
  expect(arc).toHaveBeenCalledTimes(3);
  expect(drawImage).not.toHaveBeenCalled();
  view.sync(f.expired!);
  expect(setPosition).toHaveBeenLastCalledWith(f.expired, new Set());
  view.dispose();
});


it.each([['move', 'mouse'], ['move', 'touch'], ['fall', 'mouse'], ['fall', 'touch']])('A8: ends a %s from a board %s press and consumes the whole gesture', async (kind, pointerType) => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement);
  const { canvas, scene } = view as unknown as { canvas: HTMLCanvasElement; scene: PaintedScene };
  const cancel = vi.fn(), fallen = vi.fn();
  Object.assign(scene, { animating: kind === 'move', falling: kind === 'fall', cancel, setFallen: fallen });
  view.onSquareClick = vi.fn(); view.onSkipAnimation = vi.fn();
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    const event = { target: type === 'pointerdown' ? canvas : container, pointerType, button: 0, pointerId: 7, detail: 1, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    documentListeners.get(type)!(event as unknown as Event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopImmediatePropagation).toHaveBeenCalledOnce();
  }
  expect(view.onSkipAnimation).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledTimes(kind === 'move' ? 1 : 0);
  expect(fallen).toHaveBeenCalledTimes(kind === 'fall' ? 1 : 0);
  expect(view.onSquareClick).not.toHaveBeenCalled();
  Object.assign(scene, { animating: false, falling: false });
  const next = { target: canvas, pointerType, button: 0, pointerId: 8, detail: 1, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
  for (const type of ['pointerdown', 'pointerup', 'click']) documentListeners.get(type)!(next as unknown as Event);
  expect(next.preventDefault).not.toHaveBeenCalled();
});

it('consumes a board control click while the local board is animating', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement, { allowModalAndNavigation: true });
  const { scene } = view as unknown as { scene: PaintedScene };
  Object.assign(scene, { animating: true });
  view.onSkipAnimation = vi.fn();
  const event = { target: container, button: 0, pointerId: 7, detail: 1, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
  for (const type of ['pointerdown', 'pointerup', 'click']) documentListeners.get(type)!(event as unknown as Event);
  expect(event.preventDefault).toHaveBeenCalledTimes(3);
  expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(3);
  expect(view.onSkipAnimation).toHaveBeenCalledOnce();
  view.dispose();
});

it.each(['modal', 'link'])('leaves a %s press alone while the local board is animating', async kind => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement, { allowModalAndNavigation: true });
  const { scene } = view as unknown as { scene: PaintedScene };
  Object.assign(scene, { animating: true });
  vi.stubGlobal('location', { origin: 'https://example.test', pathname: '/', search: '' });
  const target = { closest: (selector: string) => selector === 'dialog:modal' && kind === 'modal' ? {} : selector === 'a[href]' && kind === 'link' ? { protocol: 'https:', origin: 'https://example.test', pathname: '/play/', search: '' } : null };
  const event = { target, button: 0, pointerId: 7, detail: 1, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
  for (const type of ['pointerdown', 'pointerup', 'click']) documentListeners.get(type)!(event as unknown as Event);
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
  view.dispose();
});

it.each([false, true])('A15: keeps check and threat marks above the selected tile (web %s)', async webInk => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement, { webInk });
  const scene = (view as unknown as { scene: PaintedScene }).scene;
  Object.assign(scene, { foot: () => ({ x: 536, y: 918 }) });
  view.sync(fromFen('4r2k/8/8/8/8/8/8/4K3 w - - 0 1'));
  view.setSymbols(() => 'figure' as unknown as HTMLImageElement);
  view.highlight({ selected: 4, check: 4, checkers: webInk ? [] : undefined, threats: [{ from: 60, to: 4 }] });
  const calls: string[] = [];
  const ctx = new Proxy({
    fillRect(this: CanvasRenderingContext2D) { calls.push(String(this.fillStyle)); },
    fill(this: CanvasRenderingContext2D) { calls.push(String(this.fillStyle)); },
    stroke(this: CanvasRenderingContext2D) { calls.push(String(this.strokeStyle)); },
    createRadialGradient: () => ({ addColorStop() {}, toString: () => 'threat' }),
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage: () => calls.push('figure'),
  } as Record<string, unknown>, { get: (target, key: string) => key in target ? target[key] : () => {} });
  decorate.mock.lastCall![0](ctx, scene, 'under');
  const tile = calls.indexOf('#d8aa43'), threat = calls.indexOf('threat');
  const ring = calls.indexOf('#b84d25'), figure = calls.indexOf('figure');
  expect(tile).toBeGreaterThanOrEqual(0);
  expect(threat).toBeGreaterThan(tile);
  expect(ring).toBeGreaterThan(tile);
  expect(figure).toBeGreaterThan(Math.max(threat, ring));
});

it('does not wake the scene for excluded marks and stops state work on hidden, Off and disposal', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const { fixtures } = await import('../../docs/specs/effects-animation/preview/signals/fixtures');
  const { StateEffects } = await import('./effects/states');
  const view = new PaintedView(container as unknown as HTMLElement);
  const { scene, stateEffects } = view as unknown as { scene: PaintedScene; stateEffects: InstanceType<typeof StateEffects> };
  const awake = vi.fn(); Object.assign(scene, { keepAwake: awake });
  view.highlight({ selected: 12, moves: [20, 28], captures: [21], last: [28], bites: [21], threats: [{ from: 36, to: 28 }] });
  expect(awake).not.toHaveBeenCalled();
  const f = fixtures.freeze;
  view.setRules(f.rules); view.sync(f.before); view.sync(f.after);
  expect(awake).toHaveBeenCalledOnce();
  (document as unknown as { hidden: boolean }).hidden = true;
  documentListeners.get('visibilitychange')!(new Event('visibilitychange'));
  expect(stateEffects.remaining(performance.now())).toBe(0);
  (document as unknown as { hidden: boolean }).hidden = false;
  documentListeners.get('visibilitychange')!(new Event('visibilitychange'));
  expect(stateEffects.remaining(performance.now())).toBe(0);
  view.setPace('off');
  expect(stateEffects.frames.every(frame => frame.since === -Infinity)).toBe(true);
  view.dispose();
  expect(stateEffects.frames).toEqual([]);
  awake.mockClear();
  view.sync(f.before); view.highlight({ hint: [1, 2] }); view.setPreview(2);
  expect(awake).not.toHaveBeenCalled();
  expect(stateEffects.remaining(performance.now())).toBe(0);
});

it('keeps the last-move wash static at different wall-clock times', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement);
  const scene = (view as unknown as { scene: PaintedScene }).scene;
  view.sync(fromFen('7k/8/8/8/8/8/P7/K7 w - - 0 1'));
  view.highlight({ last: [16] });
  const draw = decorate.mock.lastCall![0];
  const record = (time: number) => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(time), calls: unknown[][] = [];
    const ctx = new Proxy({ globalAlpha: 1, fillRect(this: CanvasRenderingContext2D, ...box: number[]) { calls.push([this.fillStyle, ...box]); } } as Record<string, unknown>, { get: (target, key: string) => key in target ? target[key] : () => {} });
    draw(ctx, scene, 'under'); clock.mockRestore(); return calls;
  };
  expect(record(1)).toEqual([['#e6b84a6e', 32, 592, 112, 112]]);
  expect(record(1)).toEqual(record(9000));
  view.dispose();
});

describe('Undo through the painted view', () => {
  it.each(['during', 'landed'] as const)('uses the scene rewind %s a Stratus move', async when => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    const pre = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), post = fromFen('4k3/8/8/8/8/8/4K3/8 b - - 0 1');
    const move = { from: 4, to: 12, captures: [] };
    view.sync(when === 'during' ? pre : post);
    const scene = (view as unknown as { scene: PaintedScene }).scene;
    const prepare = vi.spyOn(scene, 'prepareUndo').mockReturnValue(true), rewind = vi.spyOn(scene, 'rewindUndo').mockResolvedValue(true);
    view.prepareUndo(pre, move); await view.animateBack(pre, move, post);
    expect(prepare).toHaveBeenCalledWith(move, pre); expect(rewind).toHaveBeenCalledOnce();
  });
  it.each(['reduced', 'off'] as const)('keeps Undo instant with motion %s', async setting => {
    const container = stubDom();
    vi.stubGlobal('matchMedia', () => ({ matches: setting === 'reduced', addEventListener() {} }));
    const { PaintedView } = await import('./PaintedView'), view = new PaintedView(container as unknown as HTMLElement);
    if (setting === 'off') view.setPace('off');
    const pre = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), post = fromFen('4k3/8/8/8/8/8/4K3/8 b - - 0 1'), move = {from:4,to:12,captures:[]};
    view.sync(pre); const scene = (view as unknown as {scene: PaintedScene}).scene;
    const prepare = vi.spyOn(scene, 'prepareUndo'), play = vi.spyOn(scene, 'play'), rewind = vi.spyOn(scene, 'rewindUndo');
    view.prepareUndo(pre, move); await view.animateBack(pre, move, post);
    expect(prepare).not.toHaveBeenCalled(); expect(play).not.toHaveBeenCalled(); expect(rewind).not.toHaveBeenCalled();
  });
  it('uses the old reverse path when the scene rejects a non-Stratus king', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView'), view = new PaintedView(container as unknown as HTMLElement);
    const pre = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), post = fromFen('4k3/8/8/8/8/8/4K3/8 b - - 0 1'), move = {from:4,to:12,captures:[]};
    view.sync(pre); const scene = (view as unknown as {scene: PaintedScene}).scene;
    vi.spyOn(scene, 'prepareUndo').mockReturnValue(false); const play = vi.spyOn(scene, 'play').mockResolvedValue(true), rewind = vi.spyOn(scene, 'rewindUndo');
    view.prepareUndo(pre, move); await view.animateBack(pre, move, post);
    expect(play).toHaveBeenCalledWith(expect.objectContaining({from:12,to:4}), expect.anything()); expect(rewind).not.toHaveBeenCalled();
  });
  it('lets a pointer on Undo pass, and skips on another control', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView'), view = new PaintedView(container as unknown as HTMLElement);
    const scene = (view as unknown as {scene: PaintedScene}).scene; Object.assign(scene, {animating:true});
    class Target { constructor(private undo: boolean) {} closest() { return this.undo ? this : null; } }
    vi.stubGlobal('Element', Target); const skip = vi.spyOn(view, 'skip'), consume = vi.fn();
    const press = (undo: boolean) => documentListeners.get('pointerdown')!({button:0,pointerId:1,target:new Target(undo),preventDefault:consume,stopImmediatePropagation:consume} as unknown as Event);
    press(true); expect(skip).not.toHaveBeenCalled(); expect(consume).not.toHaveBeenCalled();
    press(false); expect(skip).toHaveBeenCalledOnce(); expect(consume).toHaveBeenCalledTimes(2);
  });
});

// The new interface turns these on; the old screens pass none of them.
describe('PaintedView options and methods for the new interface', () => {
  it('passes no new option to the scene and keeps the document skip handler by default', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    expect(sceneOptions).toHaveBeenLastCalledWith(expect.objectContaining({ holdStills: undefined, lazySheets: undefined }));
    expect([...documentListeners.keys()]).toEqual(expect.arrayContaining(['pointerdown', 'pointerup', 'click', 'pointercancel']));
    expect(lively).toHaveBeenLastCalledWith(expect.objectContaining({ atmosphere: true, kings: true, pawns: true }));
    expect(coords).not.toHaveBeenCalledWith(false, expect.anything(), expect.anything());
    view.dispose();
  });

  it('passes the still error callback to the scene only when the caller names it', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    new PaintedView(container as unknown as HTMLElement).dispose();
    expect(sceneOptions.mock.lastCall![0]).toMatchObject({ onArtError: undefined });
    const onArtError = vi.fn();
    new PaintedView(container as unknown as HTMLElement, { onArtError }).dispose();
    expect(sceneOptions.mock.lastCall![0]).toMatchObject({ onArtError });
  });

  it('passes holdStills and lazySheets to the scene', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    new PaintedView(container as unknown as HTMLElement, { holdStills: true, lazySheets: true }).dispose();
    expect(sceneOptions).toHaveBeenLastCalledWith(expect.objectContaining({ holdStills: true, lazySheets: true }));
  });

  it('liveInput: no document capture handler; a board press during playback skips it, then acts', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement, { liveInput: true });
    expect(['pointerdown', 'pointerup', 'click', 'pointercancel'].filter(name => documentListeners.has(name))).toEqual([]);
    view.sync(fromFen('7k/8/8/8/8/8/4P3/K7 w - - 0 1'));
    const { scene } = view as unknown as { scene: PaintedScene };
    const order: string[] = [];
    Object.assign(scene, { animating: true, cancel: () => order.push('cancel') });
    view.onSkipAnimation = () => order.push('skip-notice');
    view.onSquareClick = vi.fn((sq: number) => { order.push(`click ${sq}`); });
    const down = { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0, shiftKey: false };
    pickedSquare = 20; listeners.get('pointerdown')!(down as unknown as Event); listeners.get('pointerup')!(down as unknown as Event);
    expect(order).toEqual(['skip-notice', 'cancel', 'click 20']);
    Object.assign(scene, { animating: false }); order.length = 0;
    listeners.get('pointerdown')!(down as unknown as Event); listeners.get('pointerup')!(down as unknown as Event);
    expect(order).toEqual(['click 20']);
    view.dispose();
  });

  it('quiet: no coordinates or atmosphere effects; bounded figure idles stay', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement, { quiet: true });
    expect(coords).toHaveBeenLastCalledWith(false, expect.anything(), expect.anything());
    expect(lively).toHaveBeenLastCalledWith({ ambient: true, moves: true, atmosphere: false, captures: true, idle: true, kings: false, pawns: false });
    view.dispose();
  });

  it.each([false, true])('setReducedMotion overrides the system setting (system %s); null follows the system again', async systemReduced => {
    const container = stubDom();
    vi.stubGlobal('matchMedia', () => ({ matches: systemReduced, addEventListener() {} }));
    const { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    view.setReducedMotion(!systemReduced);
    expect(reducedMotion).toHaveBeenLastCalledWith(!systemReduced);
    expect(view.motion()).toBe(systemReduced);
    view.setReducedMotion(null);
    expect(reducedMotion).toHaveBeenLastCalledWith(systemReduced);
    expect(view.motion()).toBe(!systemReduced);
    view.dispose();
  });

  it('animating is true while a move or a king fall plays', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    const { scene } = view as unknown as { scene: PaintedScene };
    expect(view.animating).toBe(false);
    Object.assign(scene, { falling: true }); expect(view.animating).toBe(true);
    Object.assign(scene, { falling: false, animating: true }); expect(view.animating).toBe(true);
    view.dispose();
  });

  it('setSelected selects on the scene and leaves the marks as they are', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    view.highlight({ last: [16] });
    view.setSelected(12, [20]);
    expect(selectScene).toHaveBeenLastCalledWith(12, [20], []);
    expect((view as unknown as { marks: object }).marks).toEqual({ last: [16] });
    view.dispose();
  });

  it('setSkin and arrive reach the scene', async () => {
    const container = stubDom(), { PaintedView } = await import('./PaintedView');
    const view = new PaintedView(container as unknown as HTMLElement);
    const { scene } = view as unknown as { scene: PaintedScene };
    const setBoardArt = vi.fn(async () => {}), arrive = vi.fn();
    Object.assign(scene, { setBoardArt, arrive });
    await view.setSkin('/interface/stone-refined-light.webp');
    expect(setBoardArt).toHaveBeenCalledWith('/interface/stone-refined-light.webp');
    const delays = new Map([[0, 0], [1, 35]]);
    view.arrive(delays, 360);
    expect(arrive).toHaveBeenCalledWith(delays, 360, undefined);
    view.dispose();
  });
});

it('can keep a thaw on skip, while the old default still settles it', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement);
  const { StateEffects } = await import('./effects/states');
  const states = (view as unknown as { stateEffects: InstanceType<typeof StateEffects> }).stateEffects;
  const settle = vi.spyOn(states, 'settle');
  view.skip({ keepStates: true }); expect(settle).not.toHaveBeenCalled();
  view.skip(); expect(settle).toHaveBeenCalledOnce(); view.dispose();
});

it.each([false, true])('draws Painted marks only below figures, including symbols %s', async symbols => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement, { plainMarks: true });
  view.sync(fromFen('7k/7p/8/8/8/8/P7/K7 w - - 0 1'));
  if (symbols) view.setSymbols(() => ({} as HTMLImageElement));
  view.setReducedMotion(true);
  view.setPlainMarks({ ...emptyMarks(), rings: [{ square: 8, color: PLAIN.actor, role: 'actor' }] });
  const calls: string[] = [];
  const ctx = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>,
    { get: (obj, key: string) => obj[key] ?? (() => { if (key === 'ellipse' || key === 'drawImage') calls.push(key); }) });
  const draw = decorate.mock.lastCall![0], scene = (view as unknown as { scene: PaintedScene }).scene;
  draw(ctx, scene, 'over', 7); expect(calls).toEqual([]);
  draw(ctx, scene, 'under'); expect(calls[0]).toBe('ellipse');
  if (symbols) expect(calls.indexOf('drawImage')).toBeGreaterThan(calls.lastIndexOf('ellipse'));
  view.dispose();
});

it('draws move dots after the last row of figures, so a large figure (an Ogre) does not hide them', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement, { plainMarks: true });
  view.sync(fromFen('7k/7p/8/8/3O4/8/8/K7 w - - 0 1'));
  view.setReducedMotion(true);
  view.setPlainMarks({ ...emptyMarks(), rings: [{ square: 35, color: PLAIN.move, size: .78, role: 'target', shape: 'dot' }, { square: 27, color: PLAIN.actor, role: 'actor' }] });
  const ellipses: number[] = [];
  const ctx = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), ellipse: (_x: number, _y: number, a: number) => ellipses.push(a) } as Record<string, unknown>, { get: (obj, key: string) => obj[key] ?? (() => {}) });
  const draw = decorate.mock.lastCall![0], scene = (view as unknown as { scene: PaintedScene }).scene;
  draw(ctx, scene, 'under'); const under = ellipses.length;
  draw(ctx, scene, 'over', 6); expect(ellipses.length).toBe(under);
  draw(ctx, scene, 'over', 7); expect(ellipses.length).toBe(under + 2);
  view.dispose();
});

it('sweeps the selected ring and targets in order, keeps progress on focus, and fades on clear', async () => {
  const container = stubDom(), { PaintedView } = await import('./PaintedView');
  const view = new PaintedView(container as unknown as HTMLElement, { plainMarks: true });
  const scene = (view as unknown as { scene: PaintedScene }).scene;
  const keepAwake = vi.fn();
  Object.assign(scene, { keepAwake });
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const marks = emptyMarks();
  marks.rings.push({ square: 16, color: PLAIN.move, role: 'focus' }, { square: 8, color: PLAIN.actor, role: 'actor' });
  const fills: number[] = [], alphas: number[] = [];
  const canvas = {
    globalAlpha: 1,
    fill() { fills.push(this.globalAlpha); },
    fillRect() { this.fill(); },
    save() { alphas.push(this.globalAlpha); },
    restore() { this.globalAlpha = alphas.pop()!; },
    createLinearGradient: () => ({ addColorStop() {} }),
    ellipse: vi.fn(),
  };
  const ctx = new Proxy(canvas as typeof canvas & Record<string, unknown>, { get: (o, key: string) => o[key] ?? (() => {}) });
  const draw = () => {
    fills.length = 0;
    canvas.ellipse.mockClear();
    decorate.mock.lastCall![0](ctx, scene, 'under');
    return fills.slice();
  };
  try {
    view.setPlainMarks(marks);
    expect(keepAwake.mock.lastCall![0]).toBeGreaterThanOrEqual(162);
    expect(draw()).toEqual([]);
    now = 22; expect(draw()).toEqual([1, 1]);
    now = 23; expect(draw()).toEqual([1, 1, 1, 1]);
    now = 140; draw(); expect(canvas.ellipse).toHaveBeenCalledTimes(1);
    now = 150; view.setPlainMarks({ ...marks, rings: [{ ...marks.rings[0], role: 'target' }, marks.rings[1]] });
    now = 162; draw(); expect(canvas.ellipse).toHaveBeenCalledTimes(2);
    view.setPlainMarks(emptyMarks());
    now = 212; expect(draw()).toEqual([.5, .5, .5, .5]);
    now = 262; expect(draw()).toEqual([]);
    view.setPlainMarks(marks);
    view.setPace('off');
    draw(); expect(canvas.ellipse).toHaveBeenCalledTimes(2);
    view.setPlainMarks(emptyMarks());
    expect(draw()).toEqual([]);
    view.setPace('normal');
    view.setPlainMarks({ ...emptyMarks(), rings: [16, 24].map(square => ({ square, color: PLAIN.ice, role: 'target', frost: true })) });
    now = 288; expect(draw()).toHaveLength(1);
    now = 289; expect(draw()).toHaveLength(2);
    now = 422; expect(draw()[0]).toBe(1); expect(draw()[1]).toBeLessThan(1);
    now = 448; expect(draw()).toEqual([1, 1]);
  } finally { clock.mockRestore(); view.dispose(); }
});
