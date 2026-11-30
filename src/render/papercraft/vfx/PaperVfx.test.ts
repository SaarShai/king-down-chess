import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceProfile, PaperPieceHandle, PaperSceneHost } from '../types';
import {
  DEFAULT_PAPER_TIMELINES, EVENT_GRACE_MS, PAPER_CHECKMATE_TIMELINES, PAPER_CUTS, PaperVfx, filterReducedMotion, resolvePaperTimeline, timelineDurationMs, timelineLeadMs,
  type PaperPrimitive, type PaperPrimitiveBuilder, type PaperTimelineSpec, type PaperTrackType,
} from './PaperVfx';
import paperShot from './paper-shot';

// The visual builders print through paperkit-3d (canvas, absent in node); these tests stub every visual primitive.
vi.mock('../lib/paperkit-3d.js', () => ({ makeCard: vi.fn(), extrudedLayerStack: vi.fn(), paperMaterial: vi.fn() }));

import paperFlame from './paper-flame';
import { PAPER_SPELLS } from './paper-spells';

const registry = new Map(DEFAULT_PAPER_TIMELINES.map((s) => [s.id, s]));
const VISUAL: PaperTrackType[] = ['star', 'bolt', 'ribbon', 'stack', 'bits', 'puffs', 'slash', 'shock'];

function mockHost(reducedMotion = false) {
  const boardGroup = new THREE.Group(), scene = new THREE.Scene(); scene.add(boardGroup);
  const host = {
    scene, boardGroup, camera: new THREE.PerspectiveCamera(), renderer: {} as THREE.WebGLRenderer,
    paper: { map: new THREE.Texture(), normalMap: new THREE.Texture(), sheet: {} as HTMLCanvasElement },
    boardPlane: new THREE.Object3D(), flipped: false, reducedMotion, isPhone: false, profile: {} as DeviceProfile,
    setTileLift: vi.fn(), setBoardRecoil: vi.fn(), requestRender: vi.fn(),
    getPiece: () => undefined, allPieces: () => [],
  };
  return host as typeof host & PaperSceneHost;
}

function mockPiece(square: number, x: number, z: number) {
  const root = new THREE.Group(); root.position.set(x, 0, z);
  return {
    square, pieceCode: 1, root, hingeGroup: new THREE.Group(), cardMesh: new THREE.Mesh(), height: 3, width: 2,
    setFlash: vi.fn(), setTint: vi.fn(), setLift: vi.fn(), setLean: vi.fn(), setWorldPos: vi.fn(), triggerTremble: vi.fn(),
    triggerHitFallFoldSlide: vi.fn(async () => {}), dispose: vi.fn(),
  } satisfies PaperPieceHandle;
}

/** Stub visual primitives (no DOM in node): record when each track starts, ends, and is released / disposed. */
function stubs() {
  const log = { starts: new Map<string, number>(), built: 0, released: [] as boolean[], disposed: 0 };
  const make: PaperPrimitiveBuilder = (t) => {
    log.built++;
    const p: PaperPrimitive = {
      update: (f) => { if (f.first) log.starts.set(t.id, f.time); },
      release: (cancelled) => { log.released.push(cancelled); },
      dispose: () => { log.disposed++; },
    };
    return p;
  };
  const primitives = Object.fromEntries(VISUAL.map((k) => [k, make])) as Record<PaperTrackType, PaperPrimitiveBuilder>;
  return { log, primitives };
}

function runUntilRest(vfx: PaperVfx, maxS = 10, dt = 1 / 60): number {
  let t = 0;
  while (t < maxS) { t += dt; if (!vfx.update(dt)) return t; }
  throw new Error('never came to rest');
}

describe('resolvePaperTimeline', () => {
  it('merges the flame skin onto the shot by track id', () => {
    const flame = resolvePaperTimeline('paper-flame', registry);
    expect(flame.id).toBe('paper-flame');
    expect(flame.beats).toEqual(paperShot.beats);
    expect(flame.arc).toBe(paperShot.arc);
    expect(flame.tracks.map((t) => t.id)).toEqual([...paperShot.tracks.map((t) => t.id), 'embers']);
    const bolt = flame.tracks.find((t) => t.id === 'bolt')!;
    expect(bolt.type).toBe('bolt');
    expect(bolt.toMs).toBe('flight');
    expect(bolt.colours).toEqual({ face: '#f0803a', deep: '#c8441a', core: '#ffe2a8' });
    expect(flame.tracks.find((t) => t.id === 'ribbon')!.width).toBe(0.5);
  });

  it('never changes the base or skin specs, and freezes the result', () => {
    const before = JSON.stringify([paperShot, paperFlame]);
    const flame = resolvePaperTimeline('paper-flame', registry);
    resolvePaperTimeline(paperShot, registry);
    expect(JSON.stringify([paperShot, paperFlame])).toBe(before);
    expect(Object.isFrozen(flame)).toBe(true);
    expect(Object.isFrozen(flame.tracks[0])).toBe(true);
    expect(flame.tracks.find((t) => t.id === 'charge')).not.toBe(paperShot.tracks.find((t) => t.id === 'charge'));
  });

  it('resolves every shipped timeline, the four elemental skins included', () => {
    for (const s of DEFAULT_PAPER_TIMELINES) expect(() => resolvePaperTimeline(s.id, registry)).not.toThrow();
    for (const id of ['frost-burst', 'holy-burst', 'shadow-burst', 'ember-burst']) {
      const tl = resolvePaperTimeline(id, registry);
      expect(tl.tracks.find((t) => t.id === 'burst')!.type).toBe('stack');
    }
    expect(PAPER_SPELLS.map((s) => s.id)).toContain('frost-burst');
  });

  it('throws clearly on unknown names, unknown extends and cycles', () => {
    expect(() => resolvePaperTimeline('nope', registry)).toThrow(/Unknown paper timeline "nope"/);
    expect(() => resolvePaperTimeline({ id: 'x', extends: 'ghost', tracks: [] }, registry)).toThrow(/extends unknown timeline "ghost"/);
    const cyc: Record<string, PaperTimelineSpec> = { a: { id: 'a', extends: 'b', tracks: [] }, b: { id: 'b', extends: 'a', tracks: [] } };
    expect(() => resolvePaperTimeline('a', cyc)).toThrow(/cycle: a -> b -> a/);
    expect(() => resolvePaperTimeline({ id: 's', extends: 'paper-shot', tracks: [{ id: 'new', beat: 'contact' }] }, registry)).toThrow(/track "new" has no known type/);
  });
});

describe('scheduling', () => {
  it('starts wind-ups at play() and gives beat delays', () => {
    const shot = resolvePaperTimeline('paper-shot', registry);
    expect(timelineLeadMs(shot)).toBe(420);
    expect(timelineDurationMs(shot)).toBeCloseTo(420 + 560 + 800);
    const { log, primitives } = stubs();
    const host = mockHost();
    const vfx = new PaperVfx(host, { primitives });
    const archer = mockPiece(0, -5, 5), victim = mockPiece(36, 2, -2);
    const h = vfx.play('paper-shot', { actor: archer, victim });
    expect(h.beatDelayMs('release')).toBeCloseTo(420);
    expect(h.beatDelayMs('contact')).toBeCloseTo(650);
    runUntilRest(vfx, 10, 0.01);
    expect(log.starts.get('charge')).toBeCloseTo(0.1, 1);
    expect(log.starts.get('bolt')).toBeCloseTo(0.42, 1);
    expect(log.starts.get('burst')).toBeCloseTo(0.65, 1);
    expect(log.starts.get('dust')).toBeCloseTo(0.98, 1);
  });

  it('fires onBeat in order and resolves finished', async () => {
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    const beats: string[] = [];
    const h = vfx.play('paper-shot', { actor: mockPiece(0, -5, 5), victim: mockPiece(36, 2, -2), onBeat: (b) => beats.push(b) });
    runUntilRest(vfx);
    expect(beats).toEqual(['release', 'contact', 'land']);
    expect(h.done).toBe(true);
    await expect(h.finished).resolves.toBeUndefined();
  });

  it('runs event-beat tracks on fire(), and skips them after the grace time', () => {
    const spec: PaperTimelineSpec = { id: 'ev', beats: { go: 0 }, tracks: [
      { id: 'a', type: 'star', beat: 'go', anchor: 'impact', toMs: 100 },
      { id: 'b', type: 'star', beat: 'later', anchor: 'impact', toMs: 100 },
    ] };
    const { log, primitives } = stubs();
    const vfx = new PaperVfx(mockHost(), { primitives, timelines: [spec] });
    vfx.play('ev', { toSquare: 10 });
    const rest = runUntilRest(vfx);
    expect(rest).toBeGreaterThan(EVENT_GRACE_MS / 1000);
    expect(log.starts.has('b')).toBe(false);

    const h = vfx.play('ev', { toSquare: 10 });
    vfx.update(0.05); h.fire('later');
    runUntilRest(vfx);
    expect(log.starts.has('b')).toBe(true);
  });

  it('throws when a track anchor is missing', () => {
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    expect(() => vfx.play('paper-shot', { victim: mockPiece(36, 2, -2) })).toThrow(/track "charge" needs anchor "bow"/);
    expect(() => vfx.play('frost-burst', { toSquare: 27 })).not.toThrow();
  });
});

describe('reduced motion', () => {
  it('filters board recoil and strong victim flashes, keeps projectiles and bursts', () => {
    const tl = filterReducedMotion(resolvePaperTimeline('paper-shot', registry));
    const ids = tl.tracks.map((t) => t.id);
    expect(ids).not.toContain('recoil');
    expect(ids).not.toContain('hitflash');
    expect(ids).toEqual(expect.arrayContaining(['bolt', 'ribbon', 'burst', 'sparks']));
  });

  it('never kicks the board or flashes the victim when the host prefers reduced motion', () => {
    const host = mockHost(true), victim = mockPiece(36, 2, -2);
    const vfx = new PaperVfx(host, { primitives: stubs().primitives });
    vfx.play('paper-shot', { actor: mockPiece(0, -5, 5), victim });
    vfx.play('paper-lunge', { actor: mockPiece(1, -2, 2), victim });
    runUntilRest(vfx);
    expect(host.setBoardRecoil).not.toHaveBeenCalled();
    expect(victim.setFlash).not.toHaveBeenCalled();
  });

  it('kicks and flashes at full motion, then puts the board back at rest', () => {
    const host = mockHost(false), victim = mockPiece(36, 2, -2);
    const vfx = new PaperVfx(host, { primitives: stubs().primitives });
    vfx.play('paper-shot', { actor: mockPiece(0, -5, 5), victim });
    runUntilRest(vfx);
    expect(victim.setFlash.mock.calls.some(([v]) => v > 1)).toBe(true);
    expect(victim.setFlash).toHaveBeenLastCalledWith(0);
    expect(host.setBoardRecoil.mock.calls.some(([x, z]) => Math.hypot(x, z) > 0)).toBe(true);
    expect(host.setBoardRecoil).toHaveBeenLastCalledWith(0, 0);
  });
});

describe('lifecycle', () => {
  it('update returns true while playing and false at calm rest', () => {
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    expect(vfx.update(1 / 60)).toBe(false);
    vfx.play('paper-lunge', { actor: mockPiece(1, -2, 2), victim: mockPiece(10, 0, 0) });
    expect(vfx.update(1 / 60)).toBe(true);
    expect(vfx.active).toBe(true);
    runUntilRest(vfx);
    expect(vfx.active).toBe(false);
    expect(vfx.update(1 / 60)).toBe(false);
  });

  it('hops the actor through the handle and lands on the victim square', () => {
    const actor = mockPiece(1, -2, 2), victim = mockPiece(10, 4, -1);
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    vfx.play('paper-lunge', { actor, victim });
    runUntilRest(vfx);
    const last = actor.setWorldPos.mock.calls.at(-1)!;
    expect(last[0]).toBeCloseTo(4); expect(last[2]).toBeCloseTo(-1);
    expect(actor.setWorldPos.mock.calls.some(([, y]) => y > 0.5)).toBe(true);
    expect(actor.setLean).toHaveBeenLastCalledWith(0, 0);
  });

  it('pools primitives: a replay builds nothing new', () => {
    const { log, primitives } = stubs();
    const vfx = new PaperVfx(mockHost(), { primitives });
    const o = { actor: mockPiece(0, -5, 5), victim: mockPiece(36, 2, -2) };
    vfx.play('paper-shot', o); runUntilRest(vfx);
    const built = log.built;
    vfx.play('paper-shot', o); runUntilRest(vfx);
    expect(log.built).toBe(built);
  });

  it('clear() cancels timelines and resets the board recoil', () => {
    const host = mockHost(), { log, primitives } = stubs(), victim = mockPiece(36, 2, -2);
    const vfx = new PaperVfx(host, { primitives });
    const h = vfx.play('paper-shot', { actor: mockPiece(0, -5, 5), victim });
    for (let i = 0; i < 45; i++) vfx.update(1 / 60);   // past contact: flashing and recoiling
    vfx.clear();
    expect(h.done).toBe(true);
    expect(vfx.active).toBe(false);
    expect(vfx.update(1 / 60)).toBe(false);
    expect(log.released).toContain(true);
    expect(host.setBoardRecoil).toHaveBeenLastCalledWith(0, 0);
    expect(victim.setFlash).toHaveBeenLastCalledWith(0);
  });

  it('dispose() frees every built primitive and leaves the board', () => {
    const host = mockHost(), { log, primitives } = stubs();
    const vfx = new PaperVfx(host, { primitives });
    vfx.play('paper-flame', { actor: mockPiece(0, -5, 5), victim: mockPiece(36, 2, -2) });
    vfx.update(0.5);
    expect(host.boardGroup.children).toContain(vfx.layer);
    vfx.dispose();
    expect(log.disposed).toBe(log.built);
    expect(host.boardGroup.children).not.toContain(vfx.layer);
    expect(host.setBoardRecoil).toHaveBeenLastCalledWith(0, 0);
    expect(() => vfx.play('paper-shot', {})).toThrow(/disposed/);
    expect(vfx.update(1 / 60)).toBe(false);
  });

  it('ships crown cut and checkmate crown-flutter timelines that settle cleanly', () => {
    expect(PAPER_CUTS.crown.length).toBeGreaterThanOrEqual(6);
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    for (const tl of PAPER_CHECKMATE_TIMELINES) {
      vfx.play(tl.id, { toSquare: 60 });
      runUntilRest(vfx);
    }
    expect(vfx.active).toBe(false);
    vfx.setReducedMotion(true);
    const spirit = vfx.timeline('checkmate-spirit');
    expect(spirit.tracks.some(t => t.type === 'recoil')).toBe(false);
    vfx.dispose();
  });

  it('update calls requestRender on active ticks and the final transition to rest, then zero times at rest', () => {
    const host = mockHost();
    const vfx = new PaperVfx(host, { primitives: stubs().primitives });
    host.requestRender.mockClear();
    expect(vfx.update(1 / 60)).toBe(false);
    expect(host.requestRender).not.toHaveBeenCalled();

    vfx.play('paper-lunge', { actor: mockPiece(1, -2, 2), victim: mockPiece(10, 0, 0) });
    host.requestRender.mockClear();
    let ticks = 0;
    while (vfx.active && ticks < 240) {
      vfx.update(1 / 60);
      ticks++;
    }
    expect(vfx.active).toBe(false);
    expect(ticks).toBeGreaterThan(0);
    // Every active tick plus the final transition tick draws so finished VFX meshes never freeze on screen.
    expect(host.requestRender).toHaveBeenCalledTimes(ticks);

    host.requestRender.mockClear();
    expect(vfx.update(1 / 60)).toBe(false);
    expect(host.requestRender).not.toHaveBeenCalled();
  });
});
