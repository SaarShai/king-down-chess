import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { RELEASED_CARDS } from '../../../content/cards';
import { KINGS, type PowerName } from '../../../rules/rules';
import type { DeviceProfile, PaperPieceHandle, PaperSceneHost } from '../types';

// The visual builders print through paperkit-3d (canvas, absent in node); these tests stub every primitive.
vi.mock('../lib/paperkit-3d.js', () => ({ makeCard: vi.fn(), extrudedLayerStack: vi.fn(), paperMaterial: vi.fn() }));

import { cuts } from '../lib/paper-life.js';
import {
  DEFAULT_PAPER_TIMELINES, PAPER_CUTS, PAPER_PRIMITIVES, PAPER_TRACK_TYPES, REDUCED_FLASH_MAX, PaperVfx, filterReducedMotion,
  resolvePaperTimeline, timelineDurationMs, timelineLeadMs,
  type PaperPrimitive, type PaperPrimitiveBuilder, type PaperTrackType, type ResolvedPaperTimeline,
} from './PaperVfx';
import { CARD_PAPER_TIMELINE, PAPER_CARD_TIMELINES, resolveActionVfxId } from './paper-cards';
import { powerArc } from './Elements';
import {
  KING_DESIGN_TIMELINE, KING_POWER_TIMELINE, PIECE_CAPTURE_SKINS, PIECE_CAPTURE_TIMELINE, POWER_MOMENT_TIMELINE,
} from './paper-king-powers';

const registry = new Map(DEFAULT_PAPER_TIMELINES.map((s) => [s.id, s]));
const resolve = (id: string) => resolvePaperTimeline(id, registry);
const KNOWN_CUTS = new Set([...Object.keys(cuts), ...Object.keys(PAPER_CUTS)]);
const PIECE_SKINS = PIECE_CAPTURE_SKINS.map((s) => s.id);
const KING_IDS = Object.values(KING_DESIGN_TIMELINE);
const POWER_IDS = [...new Set([...Object.values(KING_POWER_TIMELINE), ...Object.values(POWER_MOMENT_TIMELINE)])];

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

/** Stub the visual primitives; keep the real victim / recoil / hop / lean (they touch only the mocks). */
function stubs() {
  const log = { built: 0, disposed: 0 };
  const make: PaperPrimitiveBuilder = () => {
    log.built++;
    const p: PaperPrimitive = { update: () => {}, release: () => {}, dispose: () => { log.disposed++; } };
    return p;
  };
  const visual = PAPER_TRACK_TYPES.filter((k) => !['victim', 'recoil', 'hop', 'lean'].includes(k));
  return { log, primitives: Object.fromEntries(visual.map((k) => [k, make])) as Record<PaperTrackType, PaperPrimitiveBuilder> };
}

function runUntilRest(vfx: PaperVfx, maxS = 6, dt = 1 / 60): number {
  let t = 0;
  while (t < maxS) { t += dt; if (!vfx.update(dt)) return t; }
  throw new Error('never came to rest');
}

/** Every structural check a shipped timeline must pass. */
function expectSound(tl: ResolvedPaperTimeline) {
  const ms = timelineDurationMs(tl);
  expect(Number.isFinite(ms), tl.id).toBe(true);
  expect(ms, tl.id).toBeGreaterThan(0);
  expect(ms, tl.id).toBeLessThan(3000);
  for (const t of tl.tracks) {
    expect(PAPER_TRACK_TYPES, `${tl.id}/${t.id}`).toContain(t.type);
    expect(tl.beats[t.beat], `${tl.id}/${t.id} beat ${t.beat}`).toBeTypeOf('number');   // no event beats: an honest duration
    if (t.type === 'bits' || t.type === 'puffs') expect(KNOWN_CUTS.has(t.cut ?? 'confetti'), `${tl.id}/${t.id} cut ${t.cut}`).toBe(true);
  }
  const calm = filterReducedMotion(tl);
  expect(calm.tracks.some((t) => t.type === 'recoil'), tl.id).toBe(false);
  expect(calm.tracks.some((t) => t.type === 'victim' && (t.flash ?? 1) > REDUCED_FLASH_MAX), tl.id).toBe(false);
  expect(calm.tracks.length, tl.id).toBeGreaterThan(0);
}

describe('the 21 released cards', () => {
  it('give every card a timeline, in the deal order', () => {
    expect(Object.keys(CARD_PAPER_TIMELINE).sort()).toEqual(RELEASED_CARDS.map((c) => c.id).sort());
    expect(PAPER_CARD_TIMELINES.map((s) => s.id)).toEqual(RELEASED_CARDS.map((c) => CARD_PAPER_TIMELINE[c.id]));
    expect(new Set(Object.values(CARD_PAPER_TIMELINE)).size).toBe(RELEASED_CARDS.length);
  });

  it.each(RELEASED_CARDS.map((c) => c.id))('%s resolves to a sound timeline in the defaults', (id) => {
    const tlId = resolveActionVfxId({ cardId: id });
    expect(tlId).toBe(CARD_PAPER_TIMELINE[id]);
    expect(registry.has(tlId)).toBe(true);
    const tl = resolve(tlId);
    expectSound(tl);
    expect(tl.tracks.some((t) => t.id === 'deal')).toBe(true);
    expect(timelineLeadMs(tl)).toBeCloseTo(0);              // the view plays a power burst contactMs - impact early
    const spec = PAPER_CARD_TIMELINES.find(s => s.id === tlId)!;
    expect(tl.beats.impact).toBe(id === 'Freeze' ? 200 : spec.extends === 'paper-burst' ? 260 : 320);
  });

  it.each(RELEASED_CARDS.map((c) => c.id))('%s plays to rest from a toSquare alone, under both motion settings', (id) => {
    for (const reduced of [false, true]) {
      const host = mockHost(reduced), victim = mockPiece(27, 1, -1);
      const vfx = new PaperVfx(host, { primitives: stubs().primitives });
      const h = vfx.play(CARD_PAPER_TIMELINE[id], { toSquare: 27, victim });
      runUntilRest(vfx);
      expect(h.done).toBe(true);
      expect(vfx.active).toBe(false);
      expect(vfx.update(1 / 60)).toBe(false);
      if (reduced) {
        expect(host.setBoardRecoil).not.toHaveBeenCalled();
        expect(victim.setFlash.mock.calls.every(([v]) => v <= REDUCED_FLASH_MAX)).toBe(true);
      }
    }
  });
});

describe('the six King powers, the power moments and the piece captures', () => {
  it('casts every King power in the two warm capture buffers and clears the last light', () => {
    const host = mockHost(), vfx = new PaperVfx(host), layers = [...vfx.layer.children];
    host.camera.position.set(0,12,12); host.camera.updateMatrixWorld();
    for (const id of [...KING_IDS,...POWER_IDS]) {
      const h = vfx.play(id,{ toSquare:35, fromSquare:19, victim:mockPiece(35,1,-1) });
      runUntilRest(vfx);
      expect(h.done,id).toBe(true);
      expect(vfx.layer.children,id).toEqual(layers);
      expect(layers.some(l => l.visible),id).toBe(false);
    }
    vfx.dispose();
  });

  it.each(['card-march','dark-sink','dark-grip','mercy-hop','king-spirit'])(
    '%s travels with a quiet step and leaves the next turn in full view', id => {
      const host = mockHost(), vfx = new PaperVfx(host);
      host.camera.position.set(0,20,9); host.camera.updateMatrixWorld();
      const camera = host.camera.projectionMatrix.clone(), actor = mockPiece(27,-1,2);
      const full = vfx.timeline(id);
      for (const pace of [1,.6]) {
        const rideMs = 410*pace;
        const step = vfx.play(id,{ actor, toSquare:11, rideMs, pace });
        expect(timelineDurationMs(step.timeline)*pace).toBeCloseTo(rideMs);
        expect(step.beatDelayMs('impact')).toBeCloseTo(rideMs);
        for (let i=1;i<=9;i++) {
          actor.root.position.z += .1;
          vfx.update(rideMs/10000);
          expect(host.camera.projectionMatrix.equals(camera)).toBe(true);
          expect(vfx.layer.children.some(m=>m.visible)).toBe(true);
          expect(step.done).toBe(false);
        }
        vfx.update(rideMs/10000+.001);
        expect(step.done).toBe(true);
        expect(vfx.active).toBe(false);
        expect(vfx.layer.children.every(m=>!m.visible)).toBe(true);
        expect(host.setBoardRecoil).not.toHaveBeenCalled();
        expect(vfx.timeline(id)).toBe(full);
      }
      vfx.dispose();
    });

  it('rides the actual flight clock at either pace and gives the camera back on a tap', () => {
    const host = mockHost(), vfx = new PaperVfx(host);
    host.camera.position.set(0,12,12); host.camera.updateMatrixWorld();
    const original = host.camera.projectionMatrix.clone();
    for (const id of ['card-leap','card-strike','card-flight']) {
      const arc = powerArc(id,0,24,false)!;
      expect(powerArc(id,63,39,true)).toEqual(arc);
      for (const pace of [.5,1]) {
        const beats: string[] = [], rideMs = arc.ms*pace;
        const h = vfx.play(id,{ actor:mockPiece(0,-3,3), toSquare:24, pace, rideMs, onBeat:b=>beats.push(b) });
        expect(h.beatDelayMs('impact')).toBeCloseTo(rideMs);
        for (let i=0;i<9;i++) vfx.update(rideMs/10000);
        expect(beats).toEqual(['cast']);
        vfx.update(rideMs/9000);
        expect(beats).toEqual(['cast','impact']);
        h.cancel();
        expect(host.camera.projectionMatrix).toEqual(original);
        expect(vfx.layer.children.some(l => l.visible)).toBe(false);
        runUntilRest(vfx);
      }
    }
    expect(powerArc('card-freeze',0,24,false)).toBeNull();
    vfx.dispose();
  });

  it('covers every King design and every power', () => {
    expect(Object.keys(KING_DESIGN_TIMELINE).sort()).toEqual(Object.keys(KINGS).map((k) => k.toLowerCase()).sort());
    const powers = Object.values(KINGS).flat() as PowerName[];
    expect(Object.keys(KING_POWER_TIMELINE).sort()).toEqual([...powers].sort());
    for (const p of powers) expect(registry.has(KING_POWER_TIMELINE[p]), p).toBe(true);
    expect(POWER_MOMENT_TIMELINE).toMatchObject({ DarkSink: 'dark-sink', MercyHop: 'mercy-hop', DarkGrip: 'dark-grip' });
    expect(PIECE_SKINS).toEqual(['ogre-slam', 'paladin-lance', 'queen-sweep', 'knight-impact', 'rook-ram', 'bishop-arc', 'guard-bash', 'maester-chime', 'king-strike']);
  });

  it.each([...KING_IDS, ...POWER_IDS])('%s is sound and plays to rest from a toSquare alone', (id) => {
    const tl = resolve(id);
    expectSound(tl);
    expect(timelineLeadMs(tl)).toBeCloseTo(0);
    for (const reduced of [false, true]) {
      const host = mockHost(reduced), victim = mockPiece(27, 1, -1);
      const vfx = new PaperVfx(host, { primitives: stubs().primitives });
      const h = vfx.play(id, { toSquare: 27, victim });
      runUntilRest(vfx);
      expect(h.done).toBe(true);
      expect(vfx.active).toBe(false);
      expect(vfx.update(1 / 60)).toBe(false);
      if (reduced) expect(host.setBoardRecoil).not.toHaveBeenCalled();
      else if (tl.tracks.some((t) => t.type === 'recoil')) expect(host.setBoardRecoil).toHaveBeenLastCalledWith(0, 0);
    }
  });

  it.each(PIECE_SKINS)('%s lands the actor on the victim square', (id) => {
    const tl = resolve(id), lunge = resolve('paper-lunge');
    expectSound(tl);
    if (id !== 'ogre-slam') expect(tl.beats).toEqual(lunge.beats);
    if (id !== 'ogre-slam' && id !== 'paladin-lance') expect(timelineLeadMs(tl)).toBe(timelineLeadMs(lunge));
    for (const reduced of [false, true]) {
      const host = mockHost(reduced), actor = mockPiece(18, -2, 2), victim = mockPiece(27, 4, -1);
      const vfx = new PaperVfx(host, { primitives: stubs().primitives });
      const h = vfx.play(id, { actor, victim, fromSquare: 18, toSquare: 27 });
      runUntilRest(vfx);
      expect(h.done).toBe(true);
      expect(vfx.active).toBe(false);
      const last = actor.setWorldPos.mock.calls.at(-1)!;
      expect(last[0]).toBeCloseTo(4); expect(last[2]).toBeCloseTo(-1);
      expect(actor.setLean).toHaveBeenLastCalledWith(0, 0);
      if (reduced) { expect(host.setBoardRecoil).not.toHaveBeenCalled(); expect(victim.setFlash).not.toHaveBeenCalled(); }
      else { expect(host.setBoardRecoil).toHaveBeenLastCalledWith(0, 0); expect(victim.setFlash).toHaveBeenLastCalledWith(0); }
    }
  });

  it('plays a piece capture the way the view does today: squares and a victim, no actor', () => {
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    for (const id of PIECE_SKINS) vfx.play(id, { victim: mockPiece(27, 4, -1), fromSquare: 18, toSquare: 27 });
    runUntilRest(vfx);
    expect(vfx.active).toBe(false);
  });
});

describe('every shipped timeline', () => {
  it('registers in order: new PaperVfx(host) knows them all', () => {
    const vfx = new PaperVfx(mockHost(), { primitives: stubs().primitives });
    expect(vfx.timelineIds).toEqual(DEFAULT_PAPER_TIMELINES.map((s) => s.id));
    expect(new Set(vfx.timelineIds).size).toBe(vfx.timelineIds.length);
  });

  it.each(DEFAULT_PAPER_TIMELINES.map((s) => s.id))('%s is sound', (id) => expectSound(resolve(id)));

  it('builds each track once, replays without building, and frees all of it on dispose()', () => {
    const { log, primitives } = stubs();
    const vfx = new PaperVfx(mockHost(), { primitives });
    const playAll = () => {
      for (const id of vfx.timelineIds) vfx.play(id, { actor: mockPiece(18, -2, 2), victim: mockPiece(27, 4, -1), fromSquare: 18, toSquare: 27 });
      runUntilRest(vfx);
    };
    playAll();
    const built = log.built;
    expect(built).toBeGreaterThan(0);
    playAll();
    expect(log.built).toBe(built);
    vfx.dispose();
    expect(log.disposed).toBe(built);
  });

  it('knows every cut it names, and the real bits builder takes the added cuts', () => {
    for (const name of Object.keys(PAPER_CUTS)) expect(cuts[name], name).toBeUndefined();   // no shadowing of paper-life's cuts
    const spawned: unknown[] = [];
    const env = { bursts: (o: Record<string, unknown>) => { spawned.push(o.cut); return { spawn: () => {}, mesh: new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 1) }; } };
    const track = resolve('king-mud').tracks.find((t) => t.id === 'wedges')!;
    PAPER_PRIMITIVES.bits(track, env as never);
    expect(spawned[0]).toBe(PAPER_CUTS.wedge);
  });
});

describe('resolveActionVfxId', () => {
  it('maps cards first, then power tags, then King designs', () => {
    expect(resolveActionVfxId({ cardId: 'EarthQuake', powerTag: 'freeze', isRanged: true })).toBe('card-earthquake');
    expect(resolveActionVfxId({ powerTag: 'quake' })).toBe('card-earthquake');
    expect(resolveActionVfxId({ powerTag: 'ward' })).toBe('card-icewall');
    expect(resolveActionVfxId({ powerTag: 'skylift' })).toBe('card-skylift');
    expect(resolveActionVfxId({ powerTag: 'IceWall' })).toBe('card-icewall');
    expect(resolveActionVfxId({ powerTag: 'HolyLight' })).toBe('holy-light');
    expect(resolveActionVfxId({ powerTag: 'DeathTouch' })).toBe('death-touch');
    expect(resolveActionVfxId({ powerTag: 'DarkSink' })).toBe('dark-sink');
    expect(resolveActionVfxId({ powerTag: 'MercyHop' })).toBe('mercy-hop');
    expect(resolveActionVfxId({ powerTag: 'DarkGrip' })).toBe('dark-grip');
    // a tag with no released card (Rage, Spawn) takes the side's King design, else the plain burst
    expect(resolveActionVfxId({ powerTag: 'rage', kingDesign: 'flame' })).toBe('king-flame');
    expect(resolveActionVfxId({ powerTag: 'spawn', kingDesign: 'mud' })).toBe('king-mud');
    expect(resolveActionVfxId({ powerTag: 'spawn' })).toBe('paper-burst');
    expect(resolveActionVfxId({ powerTag: 'constructor', kingDesign: 'none' })).toBe('paper-burst');
  });

  it('maps a plain capture by range and piece', () => {
    expect(resolveActionVfxId({ isRanged: true, pieceKind: 'archer' })).toBe('paper-shot');
    expect(resolveActionVfxId({ pieceKind: 'archer' })).toBe('paper-shot');
    for (const [kind, id] of Object.entries(PIECE_CAPTURE_TIMELINE)) expect(resolveActionVfxId({ pieceKind: kind })).toBe(id);
    expect(resolveActionVfxId({ pieceKind: 'beast' })).toBe('beast-maul');
    expect(resolveActionVfxId({ pieceKind: 'toString' })).toBe('paper-lunge');
    expect(resolveActionVfxId({})).toBe('paper-lunge');
    expect(resolveActionVfxId({ cardId: null, powerTag: null, pieceKind: 'ogre' })).toBe('ogre-slam');
  });

  it('only ever names a registered timeline', () => {
    const tags = ['freeze', 'ward', 'strike', 'haste', 'flight', 'sacrifice', 'march', 'leap', 'mimic', 'vault', 'curse', 'skylift', 'salvation',
      'rage', 'firewall', 'quake', 'burn', 'firestarter', 'control', 'rally', 'morphp', 'morph', 'spawn', 'DarkSink', 'MercyHop', 'DarkGrip', 'HolyLight', 'Mercy', 'Darkness'];
    for (const powerTag of tags) for (const kingDesign of [...Object.keys(KING_DESIGN_TIMELINE), undefined])
      expect(registry.has(resolveActionVfxId({ powerTag, kingDesign })), `${powerTag}/${kingDesign}`).toBe(true);
    for (const pieceKind of [...Object.keys(PIECE_CAPTURE_TIMELINE), 'unknown']) for (const isRanged of [false, true])
      expect(registry.has(resolveActionVfxId({ pieceKind, isRanged }))).toBe(true);
  });
});
