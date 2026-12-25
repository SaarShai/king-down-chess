import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceProfile, PaperPieceHandle, PaperSceneHost } from '../types';
import {
  DEFAULT_PAPER_TIMELINES, EVENT_GRACE_MS, PAPER_CHECKMATE_TIMELINES, PAPER_CUTS, PAPER_JUICE_TIMELINES, PaperVfx, filterReducedMotion, resolvePaperTimeline, timelineDurationMs, timelineLeadMs,
  type PaperPrimitive, type PaperPrimitiveBuilder, type PaperTimelineSpec, type PaperTrackType,
} from './PaperVfx';
import paperShot from './paper-shot';
import { SACRIFICE_PACE } from './Grace';
import { CLATTER_MS } from './Fragments';
import { COOL_MS } from './Embers';
import { PIECE_CHOREOGRAPHY } from '../PaperCombat';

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

describe('interrupting a capture', () => {
  it('prepares each possible first strike without touching the board or starting a clock', () => {
    for (const { strikeVfx } of Object.values(PIECE_CHOREOGRAPHY)) {
      const host = mockHost(), vfx = new PaperVfx(host), striker = mockPiece(19,-1,4);
      const g = striker.hingeGroup;
      g.position.set(.01,.02,.03); g.scale.set(.81,1.1,1); g.rotation.z = .41;
      const camera = host.camera.projectionMatrix.clone();
      const first = vi.spyOn(g,'localToWorld');
      vfx.prepareStrike(strikeVfx,striker,35);
      vfx.prepareStrike(strikeVfx,striker,37);
      expect(first).toHaveBeenCalledOnce();
      for (const mesh of vfx.layer.children) if (mesh instanceof THREE.Mesh) {
        const p = mesh.geometry.attributes.position;
        for (let i=0;i<4;i++) expect(new THREE.Vector3().fromBufferAttribute(p,i).length()).toBe(0);
      }
      expect(g.scale.toArray()).toEqual([.81,1.1,1]);
      expect(g.position.toArray()).toEqual([.01,.02,.03]);
      expect(g.rotation.z).toBe(.41);
      expect(striker.setFlash).not.toHaveBeenCalled();
      expect(host.requestRender).not.toHaveBeenCalled();
      expect(vfx.update(.05)).toBe(false);
      expect(host.camera.projectionMatrix.equals(camera)).toBe(true);
      vfx.dispose();
    }
  });

  it('plays the hammer and kneel from the warm batches at either pace and drops all light at rest', () => {
    const host = mockHost(), vfx = new PaperVfx(host);
    const pieces = [...vfx.layer.children], striker = mockPiece(12,1,3);
    for (const pace of [1,.55]) {
      vfx.play('paladin-lance',{striker,victim:mockPiece(36,1,0),fromSquare:12,toSquare:36,pace});
      runUntilRest(vfx);
      const gift = vfx.play('paladin-sacrifice',{toSquare:36,victim:striker,pace:SACRIFICE_PACE*pace});
      expect(gift.beatDelayMs('fold')).toBeCloseTo(420*SACRIFICE_PACE*pace);
      expect(timelineDurationMs(gift.timeline)).toBe(1720);
      const played = runUntilRest(vfx);
      expect(played).toBeGreaterThan(.98*pace);
      expect(vfx.layer.children).toEqual(pieces);
      expect(pieces.some(p => p.visible)).toBe(false);
    }
    vfx.dispose();
  });

  it('accelerates the three bites without separating sound and reaction', () => {
    const vfx = new PaperVfx(mockHost());
    const delays = ['beast-maul','beast-maul-2','beast-maul-3'].map(id => {
      const beats: string[] = [], striker = mockPiece(11,0,3), victim = mockPiece(19,0,0);
      const bite = vfx.play(id, { striker, victim, fromSquare: 11, toSquare: 19, onBeat: b => beats.push(b) });
      const delay = bite.beatDelayMs('contact')!;
      expect(bite.beatDelayMs('leap')).toBeGreaterThanOrEqual(0);
      runUntilRest(vfx);
      expect(beats).toEqual(['leap','contact','land']);
      expect(striker.hingeGroup.scale.toArray()).toEqual([1,1,1]);
      return delay;
    });
    expect(delays[0]-delays[1]).toBeCloseTo(39);
    expect(delays[1]-delays[2]).toBeCloseTo(39);
    vfx.dispose();
  });

  it('restores a recoiling neighbour on a tap while keeping the board pose', () => {
    const host = mockHost(), neighbour = mockPiece(28,2.6,0);
    neighbour.hingeGroup.rotation.z = .03;
    const vfx = new PaperVfx({...host,allPieces: () => [neighbour]});
    const shot = vfx.play('queen-sweep',{striker: mockPiece(11,0,3), victim: mockPiece(27,0,0), fromSquare: 11, toSquare: 27});
    for (let i=0;i<26;i++) vfx.update(1/60);
    expect(neighbour.hingeGroup.rotation.z).toBeLessThan(-.07);
    shot.cancel();
    expect(neighbour.hingeGroup.rotation.z).toBeCloseTo(.03,7);
    expect(neighbour.setFlash).toHaveBeenLastCalledWith(0);
    vfx.dispose();
  });

  it('flies the shaft, lands at the same beat and releases the arrow without creating new meshes', () => {
    const host = mockHost(), vfx = new PaperVfx(host);
    const archer = mockPiece(19, -1, 4), victim = mockPiece(35, -1, -1);
    const children = [...vfx.layer.children];
    const shot = vfx.play('paper-shot', { striker: archer, actor: archer, victim, fromSquare: 19, toSquare: 35 });
    expect(shot.beatDelayMs('release')).toBeCloseTo(276);
    expect(shot.beatDelayMs('contact')).toBeCloseTo(460);
    expect(shot.elapsedMs()).toBe(0);
    vfx.update(.08);
    expect(shot.elapsedMs()).toBeCloseTo(80);
    runUntilRest(vfx);
    expect(vfx.layer.children).toEqual(children);
    expect(vfx.layer.children.every(o => !o.visible)).toBe(true);
    vfx.dispose();
  });

  it.each([1, .55])('plays the first plate once, on the landing frame at pace %s, unless skipped', pace => {
    const vfx = new PaperVfx(mockHost()), archer = mockPiece(19,-1,4);
    const beats: string[] = [];
    const play = () => vfx.play('paper-shot', { striker:archer, actor:archer, victim:mockPiece(35,-1,-1),
      fromSquare:19, toSquare:35, onBeat:b => beats.push(b), pace });
    const shot = play();
    const landing = shot.beatDelayMs('contact')! + CLATTER_MS*pace;
    expect(shot.beatDelayMs('clatter')).toBeCloseTo(landing);
    while (shot.elapsedMs()+16 < landing) vfx.update(.016);
    expect(beats).not.toContain('clatter');
    vfx.update(.016);
    expect(beats.at(-1)).toBe('clatter');
    expect(shot.done).toBe(false);
    runUntilRest(vfx);
    expect(shot.elapsedMs()).toBeGreaterThanOrEqual((460+COOL_MS)*pace);
    expect(vfx.layer.children.every(o => !o.visible)).toBe(true);
    const cut = play();
    while (cut.elapsedMs()+16 < landing) vfx.update(.016);
    vfx.clear();
    expect(vfx.update(.016)).toBe(false);
    expect(beats.filter(b => b==='clatter')).toHaveLength(1);
    vfx.setReducedMotion(true);
    expect(play().beatDelayMs('clatter')).toBeNull();
    vfx.dispose();
  });

  it('fits the shot and all eight neighbours in the two warm buffers', () => {
    const neighbours = [26,27,28,34,36,42,43,44].map(s=>mockPiece(s,(s%8-3)*4,4*(4-(s>>3))));
    const vfx = new PaperVfx({...mockHost(),allPieces: () => neighbours});
    const archer = mockPiece(19,0,8);
    vfx.play('paper-shot',{striker:archer,actor:archer,victim:mockPiece(35,0,0),fromSquare:19,toSquare:35});
    for (let i=0;i<64;i++) {
      vfx.update(1/60);
      for (const mesh of vfx.layer.children) if (mesh instanceof THREE.Mesh && mesh.visible) {
        expect(mesh.geometry.drawRange.count).toBeLessThan(mesh.geometry.index.count);
      }
    }
    vfx.dispose();
  });

  it.each(['cancel','reduce'])('relaxes the fighter immediately on %s', why => {
    const host = mockHost(), { camera } = host;
    camera.position.set(0, 84, 45); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const home = camera.projectionMatrix.clone(), inverse = camera.projectionMatrixInverse.clone();
    const vfx = new PaperVfx(host, { primitives: stubs().primitives });
    const striker = mockPiece(11, 0, 3), victim = mockPiece(27, 0, 0);
    const shot = vfx.play('queen-sweep', { striker, victim, fromSquare: 11, toSquare: 27 });
    vfx.update(0.09); vfx.update(0.09);
    expect(Math.abs(striker.hingeGroup.rotation.z)).toBeGreaterThan(0.1);
    expect(camera.projectionMatrix.elements[0]).toBeGreaterThan(home.elements[0]);
    expect(camera.projectionMatrixInverse.equals(camera.projectionMatrix.clone().invert())).toBe(true);
    if (why === 'reduce') vfx.setReducedMotion(true);
    else shot.cancel();
    expect(striker.hingeGroup.rotation.z).toBe(0);
    expect(striker.hingeGroup.position.length()).toBe(0);
    expect(camera.projectionMatrix.equals(home)).toBe(true);
    expect(camera.projectionMatrixInverse.equals(inverse)).toBe(true);
    expect(vfx.layer.children.every(m => !m.visible)).toBe(true);
    runUntilRest(vfx);
    vfx.dispose();
  });
});

describe('resolvePaperTimeline', () => {
  it('keeps resolved timings through later additions and recomputes a skin if its base changes', () => {
    const vfx = new PaperVfx(mockHost());
    const first = vfx.timeline('beast-maul');
    vfx.register({ id:'other', beats:{ contact:0 }, tracks:[] });
    expect(vfx.timeline('beast-maul')).toBe(first);
    const base = registry.get('paper-lunge')!;
    vfx.register({ ...base, beats:{ ...base.beats, contact:123 } });
    expect(vfx.timeline('beast-maul').beats.contact).toBe(123);
    vfx.dispose();
  });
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
    expect(timelineLeadMs(shot)).toBe(340);
    expect(timelineDurationMs(shot)).toBeCloseTo(340 + 450 + 800);
    const { log, primitives } = stubs();
    const host = mockHost();
    const vfx = new PaperVfx(host, { primitives });
    const archer = mockPiece(0, -5, 5), victim = mockPiece(36, 2, -2);
    const h = vfx.play('paper-shot', { actor: archer, victim });
    expect(h.beatDelayMs('release')).toBeCloseTo(340);
    expect(h.beatDelayMs('contact')).toBeCloseTo(460);
    runUntilRest(vfx, 10, 0.01);
    expect(log.starts.get('charge')).toBeCloseTo(0.0, 1);
    expect(log.starts.get('bolt')).toBeCloseTo(0.34, 1);
    expect(log.starts.get('burst')).toBeCloseTo(0.46, 1);
    expect(log.starts.get('dust')).toBeCloseTo(0.79, 1);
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

describe('signature-move juice', () => {
  const JUICE = ['beast-maul', 'beast-maul-2', 'beast-maul-3', 'ogre-shove', 'paladin-sacrifice', 'landing-dust'];
  /** True when two segments cross (shared ends do not count). */
  const crosses = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) => {
    const o = (p: readonly number[], q: readonly number[], r: readonly number[]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };

  it('adds the shred and claw cuts: simple outlines about 1 across, centred', () => {
    for (const name of ['shred', 'claw']) {
      const pts = PAPER_CUTS[name];
      expect(pts.length, name).toBeGreaterThanOrEqual(8);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      expect(Math.max(...xs) - Math.min(...xs), name).toBeGreaterThan(0.7);
      expect(Math.max(...xs) - Math.min(...xs), name).toBeLessThanOrEqual(1.05);
      expect(Math.max(...ys) - Math.min(...ys), name).toBeLessThanOrEqual(1.05);
      expect(Math.abs((Math.max(...xs) + Math.min(...xs)) / 2), name).toBeLessThan(0.1);
      const n = pts.length;
      for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        expect(crosses(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]), `${name} edges ${i} and ${j}`).toBe(false);
      }
    }
    // the claw has three tips (the three lowest points, one per tine)
    const low = [...PAPER_CUTS.claw].sort((a, b) => a[1] - b[1]).slice(0, 3);
    expect(new Set(low.map((p) => p[1])).size).toBe(1);
  });

  it('registers the six timelines in the defaults, after the lunge they extend', () => {
    expect(PAPER_JUICE_TIMELINES.map((t) => t.id)).toEqual(JUICE);
    const ids = DEFAULT_PAPER_TIMELINES.map((t) => t.id);
    for (const id of JUICE) expect(ids.indexOf(id)).toBeGreaterThan(ids.indexOf('paper-lunge'));
  });

  it('keeps the Beast tiers on the lunge clock and escalates them', () => {
    const lunge = resolvePaperTimeline('paper-lunge', registry);
    const tiers = ['beast-maul', 'beast-maul-2', 'beast-maul-3'].map((id) => resolvePaperTimeline(id, registry));
    const track = (tl: (typeof tiers)[number], id: string) => tl.tracks.find((t) => t.id === id);
    for (const tl of tiers) {
      expect(tl.beats).toEqual(lunge.beats);
      expect(timelineLeadMs(tl)).toBe(70);
      expect(track(tl, 'hop')?.type).toBe('hop');
      const shreds = track(tl, 'shreds')!;
      expect(shreds.cut).toBe('shred');
      expect(shreds.fromMs).toBeGreaterThanOrEqual(40); expect(shreds.fromMs).toBeLessThanOrEqual(60);   // the follow-through lags the hit
      expect(track(tl, 'claws')!.cut).toBe('claw');
    }
    expect(tiers.map((tl) => track(tl, 'shreds')!.count)).toEqual([14, 22, 30]);
    expect(track(tiers[0], 'slash2')).toBeUndefined();
    expect(track(tiers[1], 'slash2')?.type).toBe('slash');
    const sweep = tiers.map((tl) => track(tl, 'slash')!.sweep!);
    expect(sweep[0]).toBeLessThan(sweep[1]); expect(sweep[1]).toBeLessThan(sweep[2]);
    const reach = tiers.map((tl) => track(tl, 'shreds')!.speed![1]);
    expect(reach[0]).toBeLessThan(reach[1]); expect(reach[1]).toBeLessThan(reach[2]);
  });

  it('stays dead-matte paper: no glow on any juice track', () => {
    for (const id of JUICE) for (const t of resolvePaperTimeline(id, registry).tracks) expect(t.glow ?? 0, `${id}/${t.id}`).toBe(0);
  });

  it.each(JUICE)('%s spawns, comes to rest and makes no more work, under both motion settings', (id) => {
    for (const reduced of [false, true]) {
      const { log, primitives } = stubs();
      const host = mockHost(reduced), actor = mockPiece(18, -2, 2), victim = mockPiece(27, 4, -1);
      const vfx = new PaperVfx(host, { primitives });
      const tl = vfx.timeline(id);
      expect(timelineDurationMs(tl)).toBeLessThan(3000);
      const h = vfx.play(id, { actor, victim, fromSquare: 18, toSquare: 27 });
      expect(vfx.update(1 / 60)).toBe(true);
      runUntilRest(vfx);
      expect(h.done).toBe(true);
      expect(vfx.active).toBe(false);
      expect(log.starts.size).toBeGreaterThan(0);
      host.requestRender.mockClear();
      for (let i = 0; i < 120; i++) expect(vfx.update(1 / 60)).toBe(false);
      expect(host.requestRender).not.toHaveBeenCalled();
      if (reduced) {
        expect(host.setBoardRecoil).not.toHaveBeenCalled();
        expect(victim.setFlash.mock.calls.every(([v]) => v <= 0.5)).toBe(true);
      } else if (tl.tracks.some((t) => t.type === 'recoil')) expect(host.setBoardRecoil).toHaveBeenLastCalledWith(0, 0);
      vfx.dispose();
    }
  });

  it('plays the shove, the sacrifice and the landing dust from a square alone', () => {
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    for (const id of ['ogre-shove', 'paladin-sacrifice', 'landing-dust']) expect(() => vfx.play(id, { toSquare: 27 })).not.toThrow();
    runUntilRest(vfx);
    expect(vfx.active).toBe(false);
  });

  it('kicks the board along the shove line when the ogre is the actor', () => {
    const host = mockHost(), actor = mockPiece(18, 0, 3), victim = mockPiece(26, 0, 0);
    const vfx = new PaperVfx(host, { primitives: stubs().primitives });
    vfx.play('ogre-shove', { actor, victim });
    runUntilRest(vfx);
    const moves = host.setBoardRecoil.mock.calls.filter(([x, z]) => Math.hypot(x, z) > 0);
    expect(moves.length).toBeGreaterThan(0);
    // the ogre at +z shoves toward -z: the first kick goes that way, not sideways
    expect(moves[0][1]).toBeLessThan(0);
    expect(Math.abs(moves[0][0])).toBeLessThan(1e-9);
  });
});
