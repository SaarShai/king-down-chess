import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The kit makes Canvas2D paper and real lights; the scene only needs their shapes here.
vi.mock('./lib/paperkit-3d.js', async () => {
  const T = await import('three');
  return {
    paperMaterial: (o: { color?: string; map?: THREE.Texture; normalMap?: THREE.Texture } = {}) => new T.MeshLambertMaterial({ color: o.color, map: o.map, normalMap: o.normalMap }),
    paperTextures: () => ({ map: new T.Texture(), normalMap: new T.Texture(), sheet: {} }),
    paperLights: () => ({ key: new T.DirectionalLight() }),
    enableSoftShadows: () => {}, PaperPost: class {}, PAPER_LIGHT: { leak: { value: new T.Color() } },
  };
});
// A renderer with no GL: it records the calls that free the GPU.
const calls: string[] = [];
vi.mock('three', async (original) => {
  const T = await original<typeof import('three')>();
  class FakeRenderer {
    readonly domElement: HTMLCanvasElement;
    outputColorSpace = ''; shadowMap = { enabled: false, type: 0, autoUpdate: false };
    capabilities = { getMaxAnisotropy: () => 8 };
    renderLists = { dispose: () => calls.push('renderLists.dispose') };
    constructor(o: { canvas: HTMLCanvasElement }) { this.domElement = o.canvas; }
    setPixelRatio() {} setClearColor() {} setSize() {} render() {}
    dispose() { calls.push('dispose'); }
    forceContextLoss() { calls.push('forceContextLoss'); }
  }
  return { ...T, WebGLRenderer: FakeRenderer };
});
const landing = vi.hoisted(() => ({ pave: vi.fn(), release: vi.fn() }));
vi.mock('./Landscape', () => ({ pave: landing.pave.mockReturnValue(landing.release) }));
const { PaperBoardScene } = await import('./PaperBoardScene');

function stubCanvas() {
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : k.startsWith('create') ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  const listeners = new Map<string, Set<unknown>>();
  return {
    width: 1, height: 1, style: {} as Record<string, string>, removed: false, clientWidth: 960, clientHeight: 1020,
    getContext: () => ctx,
    addEventListener: (t: string, f: unknown) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(f); },
    removeEventListener: (t: string, f: unknown) => { listeners.get(t)?.delete(f); },
    get listenerCount() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); },
    remove() { this.removed = true; },
  };
}
const profile = { tier: 'desktop', shadows: 'contact', shadowMapSize: 0, lensPost: false, maxDpr: 1, pcssBlockerSamples: 0, pcssFilterSamples: 0 } as const;
const made: ReturnType<typeof stubCanvas>[] = [];

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => { const c = stubCanvas(); made.push(c); return c; } });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterAll(() => { vi.unstubAllGlobals(); });

describe('PaperBoardScene dispose', () => {
  it('frees the GL context of its own canvas at once, after three lets go of its objects, and removes the canvas', () => {
    calls.length = 0;
    const scene = new PaperBoardScene({ profile });
    const canvas = scene.canvas as unknown as ReturnType<typeof stubCanvas>;
    expect(canvas.listenerCount).toBe(2);                        // webglcontextlost, webglcontextrestored
    scene.dispose(); scene.dispose();
    expect(calls).toEqual(['renderLists.dispose', 'dispose', 'forceContextLoss']);
    expect([canvas.removed, canvas.listenerCount]).toEqual([true, 0]);
  });

  it('leaves the context of a canvas that the host gave', () => {
    calls.length = 0;
    const own = stubCanvas();
    const scene = new PaperBoardScene({ profile, canvas: own as unknown as HTMLCanvasElement });
    scene.dispose();
    expect(calls).toEqual(['renderLists.dispose', 'dispose']);
    expect(own.removed).toBe(false);
  });

  it('lays no landing for a board that went during the download, and takes back the landing of the others', async () => {
    const container = { clientWidth: 960, clientHeight: 1020, appendChild() {} } as unknown as HTMLElement;
    // One after the other: of two imports at once, the mock serves only the first.
    const gone = new PaperBoardScene({ profile, container }); gone.dispose();
    await vi.dynamicImportSettled(); expect(landing.pave).not.toHaveBeenCalled();
    const stays = new PaperBoardScene({ profile, container });
    await vi.dynamicImportSettled(); expect(landing.pave.mock.calls.map(([canvas]) => canvas)).toEqual([stays.canvas]);
    expect(landing.release).not.toHaveBeenCalled();
    stays.dispose(); expect(landing.release).toHaveBeenCalledOnce();
  });
});
