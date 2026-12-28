import { expect, it, vi } from 'vitest';
import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from 'three';
import { blockOf, PixelCourt } from './PixelCourt';
import type { PaperBoardScene } from './PaperBoardScene';
import { edge } from '../lands/light';
import { wall, type Painting } from '../lands/painted';

it('gives a pixel of the board the size of a figure\'s pixel, in whole device pixels', () => {
  // A 1x and a 2x desk, then a 2x and a 3x phone.
  expect([1, 2, 78 / 66, 117 / 66].map(blockOf)).toEqual([1, 2, 1, 2]);
  expect(blockOf(.2)).toBe(1);
});

it('gives back every sheet of both paintings when the board goes', () => {
  vi.stubGlobal('window', globalThis);
  try {
    const court = new PixelCourt({ scene: new Scene(), camera: new PerspectiveCamera(), renderer: { shadowMap: { enabled: false } }, canvas: {}, setDrawn() {}, requestRender() {} } as unknown as PaperBoardScene, () => 2);
    const { stones, uniforms } = court as unknown as { stones: { paint: Record<string, { value: unknown }> }; uniforms: Record<string, { value: unknown }> }, gone: string[] = [];
    const sheets = { ...Object.fromEntries(['paintStones', 'paintStonesB', 'paintWhen'].map(name => [name, stones.paint[name]])), ...Object.fromEntries(['paintRim', 'paintRimB', 'paintInk', 'paintInkB'].map(name => [name, uniforms[name]])) };
    for (const [name, at] of Object.entries(sheets)) at.value = { dispose: () => gone.push(name) };
    court.dispose(); expect(gone.sort()).toEqual(Object.keys(sheets).sort());
  } finally { vi.unstubAllGlobals(); }
});

it('keeps the ground out of the figures\' pass, and keeps its picture while only the figures breathe', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  vi.stubGlobal('window', globalThis);
  try {
    const world = new Scene(), camera = new PerspectiveCamera(), asked = vi.fn();
    const tile = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), figure = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ transparent: true }));
    figure.renderOrder = 3; world.add(tile, figure);
    const renderer = { shadowMap: { enabled: false, needsUpdate: false }, getPixelRatio: () => 3, getRenderTarget: () => null, setRenderTarget: () => {}, render: vi.fn() };
    class Host { scene = world; camera = camera; renderer = renderer; canvas = { width: 300, height: 300, parentElement: null }; setDrawn() {} requestRender() { asked(); } }
    const host = new Host(), court = new PixelCourt(host as unknown as PaperBoardScene, () => 2);
    type Hook = (...a: unknown[]) => void;
    const frame = () => { (world.onBeforeRender as unknown as Hook)(renderer, world, camera); const seen = [tile, figure].map(o => o.layers.test(camera.layers)); (world.onAfterRender as unknown as Hook)(renderer, world, camera); vi.advanceTimersByTime(340); return seen; };
    court.show(true);
    expect(frame()).toEqual([false, true]);
    expect(tile.layers.test(camera.layers)).toBe(true); // picking and shadows find it between frames
    expect(renderer.render).toHaveBeenCalledTimes(1);
    court.breathe(); expect(frame()).toEqual([false, true]);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    // A living figure breathes six times a second. One breath soon after another does not count as movement of the board.
    const quick = () => { court.breathe(); (world.onBeforeRender as unknown as Hook)(renderer, world, camera); (world.onAfterRender as unknown as Hook)(renderer, world, camera); vi.advanceTimersByTime(160); };
    quick(); quick(); quick(); expect(renderer.render).toHaveBeenCalledTimes(1);
    // The light goes out over a board at rest, without a new picture of the ground.
    const { paintCool } = (court as unknown as { uniforms: { paintCool: { value: number } } }).uniforms;
    for (const cool of [.5, 1]) { edge.cool = () => cool; edge.ask!(); frame(); expect(paintCool.value).toBe(cool); }
    edge.cool = undefined; edge.ask!(); frame(); expect(paintCool.value).toBe(0); expect(renderer.render).toHaveBeenCalledTimes(1);
    // Another request in the same frame, a breath in the middle of a move, and a frame that nobody asked for by name.
    court.breathe(); host.requestRender(); frame(); expect(renderer.render).toHaveBeenCalledTimes(2);
    frame(); expect(renderer.render).toHaveBeenCalledTimes(3);
    court.breathe(); renderer.shadowMap.needsUpdate = true; frame(); expect(renderer.render).toHaveBeenCalledTimes(4);
    renderer.shadowMap.needsUpdate = false; court.breathe(); host.canvas.width = 600; frame(); expect(renderer.render).toHaveBeenCalledTimes(5);
    // One unrelated refresh during an idle must not turn every pose into another ground draw.
    const pose = () => { court.breathe('idle'); (world.onBeforeRender as unknown as Hook)(renderer, world, camera); (world.onAfterRender as unknown as Hook)(renderer, world, camera); vi.advanceTimersByTime(100); };
    host.requestRender(); pose(); pose(); pose(); expect(renderer.render).toHaveBeenCalledTimes(6);
    renderer.shadowMap.needsUpdate = true; pose(); expect(renderer.render).toHaveBeenCalledTimes(7);
    renderer.shadowMap.needsUpdate = false; pose(); expect(renderer.render).toHaveBeenCalledTimes(7);
    // The next figures come before the old ones go (a new board after lost graphics): the old one leaves the new one alone.
    const next = new PixelCourt(host as unknown as PaperBoardScene, () => 2);
    court.show(false); next.show(true); court.dispose(); renderer.render.mockClear();
    expect(frame()).toEqual([false, true]); expect(renderer.render).toHaveBeenCalledTimes(1);
    next.show(false); renderer.render.mockClear(); frame(); expect(renderer.render).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('hides only the painted coordinates through both seats and the change of land', () => {
  vi.stubGlobal('window', globalThis);
  const previous = wall.now;
  try {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 15, 10); camera.lookAt(0, 0, 0);
    const host = { scene: new Scene(), camera, flipped: false, coordinatesVisible: true, restingCamera: () => camera,
      renderer: { shadowMap: { enabled: false } }, setDrawn() {}, requestRender() {},
      canvas: { width: 4, height: 4, clientWidth: 4, getBoundingClientRect: () => ({ left: 0, top: 0, width: 4 }) } };
    const court = new PixelCourt(host as unknown as PaperBoardScene, () => 1);
    const ink = court as unknown as { hang(w: number, h: number, b: number): void; rail: Mesh;
      uniforms: Record<string, { value: { image: { data: Uint8Array } } }> };
    const sheet = (colour: number) => ({ width: 4, height: 4, data: new Uint8Array(64).fill(colour) });
    const panel = (n: number) => ({ dot: 1, cols: 4, rows: 4, squares: sheet(1), rim: sheet(2),
      letters: sheet(n), turned: sheet(n + 1), front: [1, .5, 0] }) as unknown as Painting;
    wall.now = panel(10); wall.now.next = panel(20);
    ink.rail = new Mesh();
    const colour = (name: string) => ink.uniforms[name].value.image.data[0];
    const frame = () => { ink.hang(4, 4, 1); return ['paintInk', 'paintInkB', 'paintRim'].map(colour); };
    expect(frame()).toEqual([10, 20, 2]);
    host.coordinatesVisible = false;
    expect(frame()).toEqual([0, 0, 2]);
    host.flipped = true;
    expect(frame()).toEqual([0, 0, 2]);
    host.coordinatesVisible = true;
    expect(frame()).toEqual([11, 21, 2]);
    court.dispose();
  } finally { wall.now = previous; vi.unstubAllGlobals(); }
});
