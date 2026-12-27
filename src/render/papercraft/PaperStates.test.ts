import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, StateKind } from '../effects/states';
import { BOARD_SIZE, BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from './types';

// The paper builders paint on DOM canvases: stand-ins keep the shape of what PaperStates reads (userData.follow, meshes).
const life = vi.hoisted(() => ({ spawn: [] as { count?: number }[][], updates: 0, flakes: undefined as THREE.InstancedMesh | undefined }));
vi.mock('./lib/paperkit-3d.js', async importOriginal => {
  const THREE = await import('three');
  const group = (mats = 1) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), mats > 1 ? Array.from({ length: mats }, () => new THREE.MeshStandardMaterial()) : new THREE.MeshStandardMaterial()));
    g.userData.follow = vi.fn();
    return g;
  };
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    extrudedLayerStack: vi.fn(() => group()),
    makeCard: vi.fn(() => group()),
  };
});
vi.mock('./lib/paper-life.js', async () => {
  const THREE = await import('three');
  return {
    createLife: () => ({
      group: new THREE.Group().add(life.flakes = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), 48)),
      update: () => { life.updates++; },
      bursts: () => ({ spawn: (_at: number[], o: { count?: number }) => { life.spawn.push([o]); } }),
    }),
  };
});

const { PaperStates, RELEASE, THAW_FLAKES } = await import('./PaperStates');
const { extrudedLayerStack } = await import('./lib/paperkit-3d.js');

const sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;

/** A 2D context that records calls and ignores them. */
function createCanvas(w: number, h: number) {
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(t, k: string) {
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
  return { width: w, height: h, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

function piece(square: number): PaperPieceHandle {
  const root = new THREE.Group(), hingeGroup = new THREE.Group();
  const cardMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 3), new THREE.MeshBasicMaterial());
  hingeGroup.add(cardMesh); root.add(hingeGroup);
  const { x, z } = squareToWorld(square, false);
  root.position.set(x, BOARD_Y, z);
  return { square, pieceCode: 1, root, hingeGroup, cardMesh, height: 3, width: TILE_SIZE * 0.62,
    setFlash: vi.fn(), setTint: vi.fn(), setLift: vi.fn(), setLean: vi.fn(), setWorldPos: vi.fn(), triggerTremble: vi.fn(),
    triggerHitFallFoldSlide: async () => {}, dispose: vi.fn() };
}

function makeHost(reducedMotion = false, squares = ['d4', 'e5', 'c3', 'f6', 'b2']) {
  const scene = new THREE.Scene(), boardGroup = new THREE.Group(); scene.add(boardGroup);
  const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE).rotateX(-Math.PI / 2)); boardGroup.add(boardPlane);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 200);
  const pieces = new Map(squares.map(n => [sq(n), piece(sq(n))]));
  const host = {
    scene, camera, boardGroup, boardPlane, flipped: false, isPhone: false, reducedMotion,
    renderer: {} as THREE.WebGLRenderer, paper: {} as PaperSceneHost['paper'], profile: {} as PaperSceneHost['profile'],
    setTileLift: vi.fn(), setBoardRecoil: vi.fn(), requestRender: vi.fn(),
    getPiece: (s: number) => pieces.get(s), allPieces: () => pieces.values(),
  } satisfies PaperSceneHost;
  return { host, pieces, states: new PaperStates(host, { createCanvas }) };
}

const state = (kind: StateKind, name: string, extra: Partial<BoardState> = {}): BoardState =>
  ({ key: `${kind}:0:${sq(name)}`, owner: 0, kind, sq: sq(name), code: 1, turns: 1, ...extra });
const ALL: BoardState[] = [state('freeze', 'd4'), state('ward', 'e5'), state('firewall', 'c3'), state('holy-light', 'f6'), state('mercy', 'b2', { exception: 'pawn' })];

/** Step n frames of dt; returns the last step's answer. */
const run = (s: InstanceType<typeof PaperStates>, seconds: number, dt = 1 / 60) => { let more = false; for (let t = 0; t < seconds; t += dt) more = s.step(dt); return more; };
const named = (root: THREE.Object3D, name: string) => root.children.find(c => c.name === name);
const meshes = (o: THREE.Object3D) => { const out: THREE.Mesh[] = []; o.traverse(n => { if ((n as THREE.Mesh).isMesh) out.push(n as THREE.Mesh); }); return out; };
const opacity = (m: THREE.Mesh) => (m.material as THREE.Material).opacity;

beforeEach(() => { life.spawn.length = 0; life.updates = 0; vi.mocked(extrudedLayerStack).mockClear(); });

describe('PaperStates idle', () => {
  it('hides its root and does no work with no states', () => {
    const { states, host } = makeHost();
    expect(states.root.visible).toBe(false);
    expect(states.step(1 / 60)).toBe(false);
    states.sync([]);
    expect(states.root.visible).toBe(false);
    host.requestRender.mockClear();
    expect(states.step(1 / 60)).toBe(false);
    expect(host.requestRender).not.toHaveBeenCalled();
  });

  it('returns to zero work once every release ends', () => {
    const { states } = makeHost();
    states.sync(ALL); run(states, 1);
    states.sync([]);
    expect(states.root.visible).toBe(true);
    expect(states.releasing).toBe(5);
    run(states, 3);   // the releases and the thaw flakes end
    expect(states.releasing).toBe(0);
    expect(states.root.visible).toBe(false);
    expect(states.step(1 / 60)).toBe(false);
  });
});

describe('PaperStates kinds', () => {
  it('builds a distinct paper piece for each of the five kinds', () => {
    const { states } = makeHost();
    states.sync(ALL);
    expect(states.size).toBe(5);
    expect(states.root.children.map(c => c.name).sort()).toEqual(['firewall', 'freeze', 'holy-light', 'mercy', 'ward']);
    expect(named(named(states.root, 'freeze')!, 'freeze-prism')).toBeDefined();
  });

  it('gives the firewall a crimson-gold crest and a warm tile rim, the ward a blue-gold one and no rim', () => {
    const { states } = makeHost();
    states.sync([state('ward', 'e5'), state('firewall', 'c3')]);
    const colors = vi.mocked(extrudedLayerStack).mock.calls.map(c => (c[1] as { layers: { color: string }[] }).layers.map(l => l.color));
    expect(colors).toEqual([['#2f5f86', '#8fc3e0', '#f4ead6'], ['#8c231b', '#e8501c', '#ffe2a8']]);
    expect(named(named(states.root, 'firewall')!, 'firewall-rim')).toBeDefined();
    expect(named(named(states.root, 'ward')!, 'firewall-rim')).toBeUndefined();
  });

  it('tints a frozen card cool and a sheltered one warm', () => {
    const { states, pieces } = makeHost();
    states.sync([state('freeze', 'd4'), state('holy-light', 'f6')], { animate: false });
    expect(pieces.get(sq('d4'))!.setTint).toHaveBeenLastCalledWith('#9cc0da', expect.closeTo(0.38, 5));
    expect(pieces.get(sq('f6'))!.setTint).toHaveBeenLastCalledWith('#ffcf7a', expect.any(Number));
  });

  it.each(['mercy', 'holy-light'] as const)('keeps the %s light at tile depth', kind => {
    const { states } = makeHost();
    states.sync([state(kind, 'c1')], { animate: false });
    const disc = meshes(states.root)[0], material = disc.material as THREE.Material;
    expect(disc.position.y).toBeGreaterThan(BOARD_Y);
    expect(material.depthTest).toBe(true);
    expect(material.polygonOffset && material.polygonOffsetFactor < 0).toBe(false);
  });

  it("draws mercy's pawn exception as a pip on the front arc of its disc", () => {
    const { states } = makeHost();
    states.sync([state('mercy', 'b2', { exception: 'pawn' }), state('mercy', 'd4')], { animate: false });
    const [withPawn, without] = states.root.children;
    const pip = named(withPawn, 'mercy-pawn-pip')!;
    expect(pip).toBeDefined();
    expect(pip.position.z).toBeGreaterThan(0);   // toward the camera
    expect(meshes(pip).every(m => opacity(m) > 0.5)).toBe(true);
    expect(named(without, 'mercy-pawn-pip')).toBeUndefined();
  });

  it('rebuilds a state whose pawn exception comes or goes', () => {
    const { states } = makeHost();
    states.sync([state('mercy', 'b2', { exception: 'pawn' })]);
    const before = states.root.children[0];
    states.sync([state('mercy', 'b2')]);
    expect(states.releasing).toBe(0);   // a quiet swap, not a release
    expect(states.root.children).toHaveLength(1);
    expect(states.root.children[0]).not.toBe(before);
    expect(named(states.root.children[0], 'mercy-pawn-pip')).toBeUndefined();
  });
});

describe('PaperStates onsets', () => {
  it('plays an onset on an animated sync and holds the end at once on a quiet one', () => {
    const a = makeHost(), b = makeHost();
    a.states.sync([state('holy-light', 'f6')]);
    b.states.sync([state('holy-light', 'f6')], { animate: false });
    const disc = (s: InstanceType<typeof PaperStates>) => meshes(s.root.children[0])[0];
    expect(opacity(disc(a.states))).toBe(0);
    expect(opacity(disc(b.states))).toBe(1);
    run(a.states, 0.6);
    expect(opacity(disc(a.states))).toBe(1);
  });

  it('stands the ward crest up on its spring and settles', () => {
    const { states } = makeHost();
    states.sync([state('ward', 'e5')]);
    expect(states.step(1 / 60)).toBe(true);
    expect(run(states, 3)).toBe(false);
  });

  it('drifts paper snowflakes over a freeze', () => {
    const { states } = makeHost();
    states.sync([state('freeze', 'd4')]);
    run(states, 1);
    expect(life.spawn.length).toBeGreaterThan(0);
  });

  it('settles holy-light, mercy, and freeze to zero rest draws after onset', () => {
    const { states, host } = makeHost();
    states.sync([state('freeze', 'd4'), state('holy-light', 'f6'), state('mercy', 'b2')]);
    expect(run(states, 3)).toBe(false);
    host.requestRender.mockClear();
    expect(states.step(1 / 60)).toBe(false);
    expect(host.requestRender).not.toHaveBeenCalled();
  });
});

describe('PaperStates releases', () => {
  it.each([['freeze', 'd4'], ['ward', 'e5'], ['firewall', 'c3'], ['holy-light', 'f6'], ['mercy', 'b2']] as [StateKind, string][])(
    '%s lets go over its release time, then disposes', (kind, name) => {
      const { states } = makeHost();
      states.sync([state(kind, name)]); run(states, 1.2);
      const grp = states.root.children[0], disposed = meshes(grp).map(m => vi.spyOn(m.geometry, 'dispose'));
      states.sync([]);
      expect(states.size).toBe(0);
      expect(states.releasing).toBe(1);
      expect(grp.parent).toBe(states.root);
      run(states, RELEASE[kind] * 0.5);
      expect(grp.parent).toBe(states.root);
      run(states, RELEASE[kind] * 0.6);
      expect(grp.parent).toBeNull();
      expect(states.releasing).toBe(0);
      for (const d of disposed) expect(d).toHaveBeenCalled();
    });

  it('thaws a freeze: the prism folds down and eight frost flakes fall once', () => {
    const { states, pieces } = makeHost();
    states.sync([state('freeze', 'd4')]); run(states, 1);
    const prism = named(states.root.children[0], 'freeze-prism')!;
    expect(meshes(prism)).toHaveLength(1);
    expect(prism.scale.y).toBeCloseTo(1);
    life.spawn.length = 0;
    states.sync([]);
    run(states, RELEASE.freeze * 0.5);
    const thaw = life.spawn.flat().filter(o => o.count === THAW_FLAKES);
    expect(thaw).toHaveLength(1);
    expect(prism.position.y).toBeLessThan(0);
    const fold = prism.scale.y;
    expect(fold).toBeGreaterThan(0); expect(fold).toBeLessThan(1);
    run(states, RELEASE.freeze);
    expect(pieces.get(sq('d4'))!.setTint).toHaveBeenLastCalledWith(null, undefined);
  });

  it('thaws from where the onset reached when a freeze ends mid-onset', () => {
    const { states } = makeHost();
    states.sync([state('freeze', 'd4')]); run(states, 0.2);
    const prism = named(states.root.children[0], 'freeze-prism')!;
    const reached = prism.scale.y;
    expect(reached).toBeGreaterThan(0); expect(reached).toBeLessThan(1);
    states.sync([]);
    expect(prism.scale.y).toBeCloseTo(reached, 5);
    states.step(1 / 60);
    expect(prism.scale.y).toBeLessThanOrEqual(reached);
  });

  it('folds a ward crest flat on its hinge', () => {
    const { states } = makeHost();
    states.sync([state('ward', 'e5')], { animate: false });
    const hingeYaw = states.root.children[0].children[0], pivot = hingeYaw.children[0], up = pivot.rotation.x;
    states.sync([]);
    run(states, RELEASE.ward * 0.9);
    expect(pivot.rotation.x).toBeLessThan(up);   // toward flat (-pi/2)
  });

  it('fades a shelter light out', () => {
    const { states, pieces } = makeHost();
    states.sync([state('holy-light', 'f6')], { animate: false });
    const disc = meshes(states.root.children[0])[0];
    states.sync([]);
    run(states, RELEASE['holy-light'] * 0.5);
    expect(opacity(disc)).toBeGreaterThan(0); expect(opacity(disc)).toBeLessThan(1);
    run(states, RELEASE['holy-light']);
    expect(pieces.get(sq('f6'))!.setTint).toHaveBeenLastCalledWith(null, undefined);
  });

  it('removes at once on a quiet sync, and a quiet sync ends releases still playing', () => {
    const { states } = makeHost();
    states.sync(ALL); run(states, 1);
    states.sync([], { animate: false });
    expect(states.releasing).toBe(0);
    expect(states.root.children).toHaveLength(0);
    expect(states.root.visible).toBe(false);
    states.sync(ALL); run(states, 1);
    states.sync([]);
    expect(states.releasing).toBe(5);
    states.sync([], { animate: false });
    expect(states.releasing).toBe(0);
    expect(states.root.children).toHaveLength(0);
  });

  it('builds a fresh copy of a state that returns while it lets go', () => {
    const { states } = makeHost();
    const s = state('ward', 'e5');
    states.sync([s]); run(states, 1);
    states.sync([]);
    states.sync([s]);
    expect(states.releasing).toBe(0);
    expect(states.size).toBe(1);
    expect(states.root.children).toHaveLength(1);
  });

  it('does not clear the tint of a card that another state now holds', () => {
    const { states, pieces } = makeHost();
    const pc = pieces.get(sq('f6'))!;
    states.sync([state('holy-light', 'f6')]); run(states, 1);
    states.sync([state('mercy', 'f6')]);   // the holy light lets go, mercy holds the same card
    run(states, 1);
    expect(vi.mocked(pc.setTint).mock.calls.at(-1)![0]).toBe('#fff1d8');
  });

  it('dispose ends releases and restores tints', () => {
    const { states, pieces } = makeHost();
    states.sync(ALL); run(states, 1);
    const freed = vi.fn(); life.flakes!.addEventListener('dispose', freed);   // the renderer frees the instance buffers on it
    states.sync([]);
    states.dispose();
    expect(freed).toHaveBeenCalledOnce();
    expect(states.releasing).toBe(0);
    expect(states.root.parent).toBeNull();
    expect(pieces.get(sq('d4'))!.setTint).toHaveBeenLastCalledWith(null, undefined);
    expect(states.step(1 / 60)).toBe(false);
  });
});

describe('PaperStates reduced motion', () => {
  it('shows onsets at once, removes at once, keeps the glow still and spawns no flakes', () => {
    const { states } = makeHost(true);
    states.sync(ALL);
    const holy = named(states.root, 'holy-light')!, disc = meshes(holy)[0];
    expect(opacity(disc)).toBe(1);
    const glow = (disc.material as THREE.MeshLambertMaterial).emissiveIntensity;
    run(states, 1.5);
    expect((disc.material as THREE.MeshLambertMaterial).emissiveIntensity).toBe(glow);
    expect(states.step(1 / 60)).toBe(false);
    expect(life.spawn).toHaveLength(0);
    states.sync([]);
    expect(states.releasing).toBe(0);
    expect(states.root.visible).toBe(false);
    expect(life.spawn).toHaveLength(0);
  });
});
