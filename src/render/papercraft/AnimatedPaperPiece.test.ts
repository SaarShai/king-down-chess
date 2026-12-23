import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { RuntimeBank } from '../painted/character-runtime.mjs';

// The kit's paperkit-3d pulls in Canvas2D paper textures; the piece only needs its paper material here.
vi.mock('./lib/paperkit-3d.js', () => ({
  paperMaterial: (o: { color?: string; map?: THREE.Texture; normalMap?: THREE.Texture; side?: THREE.Side; alphaTest?: number }) => {
    const m = new THREE.MeshLambertMaterial({ color: o.color, map: o.map, normalMap: o.normalMap, side: o.side, alphaTest: o.alphaTest });
    m.onBeforeCompile = () => {};
    m.customProgramCacheKey = () => 'papercraft-paper-cutout';
    return m;
  },
}));

const {
  AnimatedPaperPiece, SpriteTextureCache, mipBytes, bankPlane, bankFrameAt, sampleTime, stillOf, bankUnits, dieCutTexels, maskGap, DIE_CUT, SPRITE_PROGRAM_KEY, DEFAULT_SPRITE_BUDGET,
  DEFAULT_LEAN_SPRING, LANDING_SETTLE, SKID_LEAN, leanSpringOf, DEFAULT_FRAMELESS, DEFAULT_PIECE_SCALE, framelessOf, pieceScaleOf, frontMap, CARD_THICKNESS,
} = await import('./AnimatedPaperPiece');
const { resolveSharpness } = await import('./Sharpness');
const { DEFAULT_Y_SCALE } = await import('./CardPose');
const { DEFEAT_LIFE_MS, SELF_REMOVAL_MS } = await import('./PaperDefeat');
const { planCheckmateBow } = await import('./PaperCombat');

const MiB = 1024 * 1024;
const img = (w = 384, h = 384) => ({ width: w, height: h });
const flush = () => new Promise((r) => setTimeout(r, 0));

function bank(id: string, kind: string, times: number[], durationMs: number, extra: Partial<RuntimeBank> = {}): RuntimeBank {
  return {
    id: `black-${id}`, character: 'archer', army: 'black', kind, from: 'SW', to: 'S', facing: 'SW', durationMs, nearest: kind !== 'attack',
    frames: times.map((t, i) => ({ url: `assets/${id}-${i}.webp`, timeMs: t })), pivot: [192, 382], canvasSize: [384, 384],
    bodyHeightPx: 300, registrationHeightPx: 300, boardScale: null as unknown as undefined, ...extra,
  };
}
const ATTACK = bank('attack-E', 'attack', [0, 20, 80, 160, 240, 320, 440, 560, 680, 800], 850);
const IDLE = bank('idle', 'idle', [0, 100, 200, 300], 400);
const TURN = bank('turn-S-SW', 'turn', [0, 30, 60, 90, 120], 120);

function fakePaper() {
  return { map: new THREE.Texture(), normalMap: new THREE.Texture(), sheet: {} as HTMLCanvasElement };
}
function piece(opts: Partial<ConstructorParameters<typeof AnimatedPaperPiece>[0]> = {}) {
  const cache = new SpriteTextureCache({ load: async () => img() });
  const requestRender = vi.fn();
  const p = new AnimatedPaperPiece({ square: 12, pieceCode: 3, bank: IDLE, paper: fakePaper(), cache, requestRender, ...opts });
  return { p, cache: (opts.cache as InstanceType<typeof SpriteTextureCache>) ?? cache, requestRender };
}
/** Run the piece clock in 1/60 s steps; yields to let decodes settle. */
async function run(p: InstanceType<typeof AnimatedPaperPiece>, seconds: number) {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) { p.update(1 / 60); if (i % 10 === 0) await flush(); }
}

describe('SpriteTextureCache', () => {
  it('defaults to a 48 MiB byte budget', () => {
    expect(DEFAULT_SPRITE_BUDGET).toBe(48 * MiB);
    expect(new SpriteTextureCache().budgetBytes).toBe(48 * MiB);
  });

  it('counts decoded GPU bytes with mips, not frames', () => {
    const c = new SpriteTextureCache({ budgetBytes: 100 * MiB });
    c.add('a', img(384, 384)); c.add('b', img(768, 768));
    expect(c.bytes).toBe(mipBytes(384, 384) + mipBytes(768, 768));
    expect(c.size).toBe(2);
  });

  it('evicts least-recently-used entries by bytes and disposes their textures', () => {
    const each = mipBytes(384, 384);
    const c = new SpriteTextureCache({ budgetBytes: each * 3 });
    const a = c.add('a', img()), b = c.add('b', img()); c.add('c', img());
    const spyA = vi.spyOn(a.texture, 'dispose'), spyB = vi.spyOn(b.texture, 'dispose');
    expect(c.get('a')).toBe(a);                                    // a is now the most recent
    c.add('d', img());
    expect(c.keys()).toEqual(['c', 'a', 'd']);
    expect(spyB).toHaveBeenCalledOnce();
    expect(spyA).not.toHaveBeenCalled();
    expect(c.bytes).toBe(each * 3);
    expect(c.stats.evictions).toBe(1);
  });

  it('lets one big frame evict several small ones (bytes, not count)', () => {
    const c = new SpriteTextureCache({ budgetBytes: mipBytes(768, 768) + mipBytes(384, 384) });
    for (const k of ['a', 'b', 'c', 'd']) c.add(k, img());
    c.add('big', img(768, 768));
    expect(c.keys()).toEqual(['d', 'big']);
    expect(c.bytes).toBeLessThanOrEqual(c.budgetBytes);
  });

  it('never evicts a pinned frame, and evicts it once unpinned', () => {
    const each = mipBytes(384, 384);
    const c = new SpriteTextureCache({ budgetBytes: each * 2 });
    c.add('a', img()); c.pin('a');
    c.add('b', img()); c.add('c', img());
    expect(c.has('a')).toBe(true);
    expect(c.keys()).toEqual(['a', 'c']);
    c.add('d', img());                                             // over budget: only a can go, and it is pinned
    expect(c.keys()).toEqual(['a', 'd']);
    c.pin('d'); c.add('e', img());
    expect(c.bytes).toBe(each * 3);                                // pins can go over the budget
    c.unpin('a');
    expect(c.has('a')).toBe(false);
    expect(c.bytes).toBe(each * 2);
  });

  it('shares one load between parallel requests and counts hits and misses', async () => {
    const load = vi.fn(async () => img());
    const c = new SpriteTextureCache({ load });
    const [x, y] = await Promise.all([c.load('u'), c.load('u')]);
    expect(x).toBe(y);
    expect(load).toHaveBeenCalledOnce();
    expect(await c.load('u')).toBe(x);
    expect(load).toHaveBeenCalledOnce();
    expect(c.get('nope')).toBeUndefined();
    expect(c.stats.misses).toBe(1);
  });

  it('uploads at add time when given a renderer and reports failed loads', async () => {
    const initTexture = vi.fn();
    const c = new SpriteTextureCache({ renderer: { initTexture } as unknown as THREE.WebGLRenderer, load: async (u) => { if (u === 'bad') throw new Error('404'); return img(); } });
    await c.load('ok');
    expect(initTexture).toHaveBeenCalledOnce();
    await expect(c.load('bad')).rejects.toThrow('404');
    expect(c.stats.failures).toBe(1);
    expect(c.has('bad')).toBe(false);
  });

  it('uploads frames premultiplied, so transparent texels never bleed a dark fringe into the edge', () => {
    const e = new SpriteTextureCache().add('a', img());
    expect(e.texture.premultiplyAlpha).toBe(true);
    expect(e.texture.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it('releaseGpu() frees each GPU copy once and keeps the decoded frames for the next renderer', async () => {
    const renderer = { initTexture: vi.fn() } as unknown as THREE.WebGLRenderer;
    const c = new SpriteTextureCache({ renderer, load: async () => img() });
    const a = await c.load('a'), b = await c.load('b');
    c.pin('a');
    const spies = [vi.spyOn(a.texture, 'dispose'), vi.spyOn(b.texture, 'dispose')];
    const bytes = c.bytes;
    c.releaseGpu();
    for (const s of spies) expect(s).toHaveBeenCalledOnce();
    expect([c.renderer, c.size, c.bytes, c.keys()]).toEqual([null, 2, bytes, ['a', 'b']]);
    expect(c.get('a')!.texture).toBe(a.texture);              // the same texture: three uploads it again on its next use
    expect(await c.load('b')).toBe(b);                         // a hit, not a new fetch
    expect(c.stats.loads).toBe(2);
  });

  it('clear() disposes everything and drops loads in flight', async () => {
    let release!: () => void;
    const c = new SpriteTextureCache({ load: (u) => (u === 'slow' ? new Promise((r) => { release = () => r(img()); }) : Promise.resolve(img())) });
    const e = await c.load('a');
    const spy = vi.spyOn(e.texture, 'dispose');
    const slow = c.load('slow');
    c.clear();
    release();
    await expect(slow).rejects.toThrow();
    expect(spy).toHaveBeenCalledOnce();
    expect(c.size).toBe(0);
    expect(c.bytes).toBe(0);
  });
});

describe('bank sampling', () => {
  it('steps clip time to 12 fps when asked', () => {
    expect(sampleTime(90, 0)).toBe(90);
    expect(sampleTime(90, 12)).toBeCloseTo(83.333, 2);
    expect(sampleTime(83.3334, 12)).toBeCloseTo(83.333, 2);
    expect(sampleTime(82, 12)).toBe(0);
  });

  it('uses the bank timestamps (frameAt) and reverses', () => {
    expect(bankFrameAt(ATTACK, 450).timeMs).toBe(440);
    expect(bankFrameAt(ATTACK, 450, { stepFps: 12 }).timeMs).toBe(320);    // 450 -> 416.7 ms
    expect(bankFrameAt(TURN, 0, { reverse: true }).timeMs).toBe(120);
    expect(stillOf(ATTACK, true).frames).toEqual([ATTACK.frames.at(-1)]);
  });
});

describe('card geometry', () => {
  it('puts the bank pivot exactly at the hinge foot (no foot jitter)', () => {
    const k = bankUnits(ATTACK);
    const full = bankPlane(ATTACK, 'full', false);
    const P = full.attributes.position, UV = full.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      // invert the framing: world (x, y) back to canvas px; the foot pivot is world (0, 0)
      const cx = P.getX(i) / k + ATTACK.pivot[0], cy = ATTACK.pivot[1] - P.getY(i) / k;
      expect(cx).toBeCloseTo(UV.getX(i) * ATTACK.canvasSize[0], 3);
      expect(cy).toBeCloseTo((1 - UV.getY(i)) * ATTACK.canvasSize[1], 3);
    }
    full.computeBoundingBox();
    expect(full.boundingBox!.min.y).toBeCloseTo(-(384 - 382) * k, 5);
    expect(full.boundingBox!.max.x - full.boundingBox!.min.x).toBeCloseTo(384 * k, 5);
  });

  it('splits the card at mid body so the halves meet at the fold line', () => {
    const k = bankUnits(ATTACK), fold = 300 * 0.5 * k;
    const lo = bankPlane(ATTACK, 'lo', false), hi = bankPlane(ATTACK, 'hi', false);
    lo.computeBoundingBox(); hi.computeBoundingBox();
    expect(lo.boundingBox!.max.y).toBeCloseTo(fold, 5);
    expect(hi.boundingBox!.min.y).toBeCloseTo(0, 5);              // hi's origin is the fold hinge
    expect(hi.boundingBox!.max.y).toBeCloseTo(382 * k - fold, 5);
  });
});

describe('AnimatedPaperPiece', () => {
  it('builds front, back and two non-casting kraft core slabs per half when framed (?frameless=0), with the sprite program key', async () => {
    const { p } = piece({ frameless: false });
    const meshes: THREE.Mesh[] = [];
    p.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.pick) meshes.push(o as THREE.Mesh); });
    expect(meshes).toHaveLength(8);
    const cores = meshes.filter((m) => Math.abs(Math.abs(m.position.z) - 0.35 * (0.12 * 2.6 / 4)) < 1e-9);
    expect(cores).toHaveLength(4);
    expect(cores.every((m) => !m.castShadow)).toBe(true);
    // the back face casts, double-sided: three draws a FrontSide material's far side, so a front caster lit from the camera side writes nothing
    expect(meshes.filter((m) => m.castShadow)).toHaveLength(2);
    expect(meshes.filter((m) => m.castShadow).every((m) => m.userData.back && (m.material as THREE.Material).shadowSide === THREE.DoubleSide)).toBe(true);
    expect(meshes.every((m) => m.customDepthMaterial instanceof THREE.MeshDepthMaterial)).toBe(true);
    const keys = new Set(meshes.map((m) => (m.material as THREE.Material).customProgramCacheKey()));
    expect([...keys].sort()).toEqual([`${SPRITE_PROGRAM_KEY}-back`, `${SPRITE_PROGRAM_KEY}-core`, `${SPRITE_PROGRAM_KEY}-front`]);
    expect(p.cardMesh.userData.pick).toBe(true);
    expect(p.height).toBeCloseTo(300 * bankUnits(IDLE) * DEFAULT_Y_SCALE, 9);
    p.dispose();
  });

  it('stands at the lean and stretch it is given: the stretch is about the foot and the height follows it', async () => {
    const { p } = piece({ cardLean: (56 * Math.PI) / 180, yScale: 1 });
    await run(p, 0.1);
    expect(p.hingeGroup.rotation.x).toBeCloseTo((-56 * Math.PI) / 180, 9);
    expect(p.height).toBeCloseTo(300 * bankUnits(IDLE), 9);
    p.dispose();
    const { p: q } = piece({ cardLean: (28 * Math.PI) / 180, yScale: 1.12 });
    await run(q, 0.1);
    expect(q.hingeGroup.rotation.x).toBeCloseTo((-28 * Math.PI) / 180, 9);
    expect(q.height).toBeCloseTo(300 * bankUnits(IDLE) * 1.12, 9);
    const card = q.cardMesh.parent!;
    expect(card.scale.y).toBeCloseTo(1.12, 9);
    expect(card.position.y).toBe(0);                                  // the foot stays on the fold line
    q.dispose();
  });

  it('shares paper normalMap without cloning or disposing it, and gives mobile cards the full sharpness', () => {
    const sharedPaper = fakePaper();
    const disposeSpy = vi.spyOn(sharedPaper.normalMap, 'dispose');
    const { p } = piece({ paper: sharedPaper, mobile: true });
    const meshes: THREE.Mesh[] = [];
    p.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.pick) meshes.push(o as THREE.Mesh); });
    expect(meshes).toHaveLength(4); // front + back per half, no inner core slabs on mobile
    const front = meshes.find((m) => !m.userData.back)!;
    const mat = front.material as THREE.MeshLambertMaterial;
    expect(mat.normalMap).toBe(sharedPaper.normalMap);
    expect(mat.alphaToCoverage).toBe(true);
    expect(mat.customProgramCacheKey()).toBe(`${SPRITE_PROGRAM_KEY}-front-frameless`);
    p.dispose();
    const { p: framedMob } = piece({ paper: sharedPaper, mobile: true, frameless: false });
    const framedFront = (() => {
      let found: THREE.Mesh | null = null;
      framedMob.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.pick && !o.userData.back && !found) found = o as THREE.Mesh; });
      return found!;
    })();
    expect((framedFront.material as THREE.MeshLambertMaterial).customProgramCacheKey()).toBe(`${SPRITE_PROGRAM_KEY}-front`);
    framedMob.dispose();
    expect(disposeSpy).not.toHaveBeenCalled();
  });

  it('throttles concurrent sprite loads and skips eager initTexture for mobile background preloads', async () => {
    let active = 0, peak = 0;
    const initTexture = vi.fn();
    const cache = new SpriteTextureCache({
      mobile: true,
      maxConcurrent: 3,
      renderer: { initTexture, capabilities: { getMaxAnisotropy: () => 16 } } as unknown as THREE.WebGLRenderer,
      load: async () => {
        active++; peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return { width: 64, height: 64 };
      },
    });
    const urls = Array.from({ length: 8 }, (_, i) => `/frame-${i}.webp`);
    const entries = await Promise.all(urls.map((u) => cache.load(u, { background: true })));
    expect(peak).toBeLessThanOrEqual(3);
    expect(initTexture).not.toHaveBeenCalled();
    expect(entries[0].texture.anisotropy).toBe(16);   // phones get the GPU's full anisotropy too
    await cache.load('/foreground.webp');
    expect(initTexture).toHaveBeenCalledOnce();
  });

  it('draws one uninterrupted face at rest, exactly matching its hit plane, with one silhouette caster', () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    const visible: THREE.Mesh[] = [];
    p.root.traverseVisible(o => { if ((o as THREE.Mesh).isMesh && !o.userData.pick) visible.push(o as THREE.Mesh); });
    expect(visible).toHaveLength(2);
    expect(visible.find(m => !m.userData.back)?.geometry).toBe(p.cardMesh.geometry);
    expect(visible.filter(m => m.castShadow)).toHaveLength(1);
    p.dispose();
  });

  it('anchors both shadow halves at the painted sole and gives heavy figures more reach', () => {
    const reach = (character: string) => {
      const { p } = piece({ bank: { ...IDLE, character } });
      const caster = p.root.getObjectsByProperty('castShadow', true)[0] as THREE.Mesh;
      const shader = { vertexShader: '#include <project_vertex>', uniforms: {} as Record<string, THREE.IUniform> };
      caster.customDepthMaterial!.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      const v = shader.uniforms.uShadowFold.value as THREE.Vector4;
      const footV = 1 - IDLE.pivot[1] / IDLE.canvasSize[1];
      expect(v.x + footV * v.y).toBeCloseTo(0, 8);
      expect(v.z).toBeCloseTo(1);
      expect(shader.vertexShader).toContain('modelViewMatrix[1]');
      p.dispose();
      return v.w;
    };
    const archer = reach('archer');
    expect(reach('pawn')).toBeLessThan(archer);
    for (const figure of ['guard', 'rook', 'ogre', 'beast']) expect(reach(figure)).toBeGreaterThan(archer);
  });

  it('binds the live frame to the card and its shadow depth material', async () => {
    const { p, cache } = piece({ bank: ATTACK });
    await p.preload([ATTACK]);
    p.play(ATTACK);
    await run(p, 0.05);
    const front = p.root.getObjectsByProperty('isMesh', true).find((o) => o.userData.half === 'lo' && !o.userData.back) as THREE.Mesh;
    const depth = front.customDepthMaterial as THREE.MeshDepthMaterial;
    expect((front.material as THREE.MeshLambertMaterial).map).toBe(cache.get(p.currentFrameUrl!)!.texture);
    const e = cache.get(p.currentFrameUrl!)!;
    expect(depth.map).toBe(e.texture);
    const before = p.currentFrameUrl;
    await run(p, 0.5);
    expect(p.currentFrameUrl).not.toBe(before);
    expect(depth.map).toBe(cache.get(p.currentFrameUrl!)!.texture);
    expect(e.pins).toBe(0);                                         // the old frame is unpinned
    expect(cache.get(p.currentFrameUrl!)!.pins).toBe(1);
    p.dispose();
  });

  it('switches a prepared attack and its return before the next facing calculation', async () => {
    const { p } = piece();
    await p.preload([IDLE,ATTACK]);
    void p.play(ATTACK,{elapsedMs:170,immediate:true});
    expect(p.currentBank).toBe(ATTACK);
    expect(p.currentFrameUrl).toBe('/character-runtime/assets/attack-E-3.webp');
    void p.play(IDLE,{immediate:true});
    expect(p.currentBank).toBe(IDLE);
    expect(p.currentFrameUrl).toBe('/character-runtime/assets/idle-0.webp');
    p.dispose();
  });

  it('joins a swing at the board clock without shifting the end of the attack', async () => {
    const { p } = piece();
    await p.preload([ATTACK]);
    let done = false;
    p.play(ATTACK,{elapsedMs:150}).then(() => {done=true;});
    await run(p,.3);
    expect(p.currentFrameUrl).toBe('/character-runtime/assets/attack-E-6.webp');
    expect(done).toBe(false);
    await run(p,.42);
    expect(done).toBe(true);
    p.dispose();
  });

  it('holds the last attack frame and resolves at the end of the clip', async () => {
    const { p } = piece({ bank: ATTACK });
    let done = false;
    p.play(ATTACK).then(() => { done = true; });
    await run(p, 0.6);
    expect(done).toBe(false);
    await run(p, 0.4);
    await flush();
    expect(done).toBe(true);
    expect(p.currentFrameUrl).toBe('/character-runtime/assets/attack-E-9.webp');
    p.dispose();
  });

  it('samples at 12 fps steps when stepFps = 12', async () => {
    const native = piece({ bank: ATTACK }).p, stepped = piece({ bank: ATTACK, stepFps: 12 }).p;
    await native.preload([ATTACK]); await stepped.preload([ATTACK]);
    native.play(ATTACK); stepped.play(ATTACK);
    await run(native, 0.45); await run(stepped, 0.45);
    expect(native.currentFrameUrl).toBe('/character-runtime/assets/attack-E-6.webp');   // 440 ms
    expect(stepped.currentFrameUrl).toBe('/character-runtime/assets/attack-E-5.webp');  // 416.7 ms -> 320
    native.dispose(); stepped.dispose();
  });

  /** The card's yaw about its own axis (the group a card flip would turn); a steady card keeps 0. */
  const spinOf = (p: InstanceType<typeof AnimatedPaperPiece>) => (p.hingeGroup.children[0] as THREE.Group).rotation.y;
  /** Run the clock like run(), and return the largest card yaw seen on any frame. */
  async function maxSpin(p: InstanceType<typeof AnimatedPaperPiece>, seconds: number) {
    let most = Math.abs(spinOf(p));
    for (let i = 0; i < Math.round(seconds * 60); i++) { p.update(1 / 60); most = Math.max(most, Math.abs(spinOf(p))); if (i % 10 === 0) await flush(); }
    return most;
  }

  it('turns with a forward painted route on a steady card, then hands off to rest', async () => {
    const { p } = piece();
    await p.preload([IDLE, TURN]);
    await run(p, 0.1);
    let done = false;
    p.turn([{ bank: TURN, reverse: false }], IDLE).then(() => { done = true; });
    expect(await maxSpin(p, 0.05)).toBe(0);
    expect(p.currentBank).toBe(TURN);
    expect(done).toBe(false);
    expect(await maxSpin(p, 0.2)).toBe(0);
    await flush();
    expect(done).toBe(true);
    expect(p.currentBank).toBe(IDLE);
    p.dispose();
  });

  it('plays a reversed route from its last pose on a steady card', async () => {
    const { p } = piece();
    await p.preload([IDLE, TURN]);
    await run(p, 0.1);
    let done = false;
    p.turn([{ bank: TURN, reverse: true }], IDLE).then(() => { done = true; });
    p.update(0);
    expect(spinOf(p)).toBe(0);
    expect(p.currentFrameUrl).toBe('/character-runtime/assets/turn-S-SW-4.webp');   // reversed: starts on the last pose
    expect(await maxSpin(p, 0.25)).toBe(0);
    await flush();
    expect(done).toBe(true);
    expect(p.currentBank).toBe(IDLE);
    p.dispose();
  });

  it('holds the last turn pose when rest is null', async () => {
    for (const [reverse, url] of [[false, 'turn-S-SW-4'], [true, 'turn-S-SW-0']] as const) {
      const { p } = piece();
      await p.preload([IDLE, TURN]);
      await run(p, 0.1);
      let done = false;
      p.turn([{ bank: TURN, reverse }], null).then(() => { done = true; });
      expect(await maxSpin(p, 0.3)).toBe(0);
      await flush();
      expect(done).toBe(true);
      expect(p.currentFrameUrl).toBe(`/character-runtime/assets/${url}.webp`);
      p.dispose();
    }
  });

  it('swaps to rest at once with no painted route (Symbols, a one-still piece)', async () => {
    const S1 = stillOf(IDLE), S2 = { ...stillOf(TURN, true), id: 'symbol-still' };
    for (const route of [null, []]) {
      const { p } = piece({ bank: S1 });
      await p.preload([S1, S2]);
      await run(p, 0.1);
      await p.turn(route, S2);                                       // resolves at once
      expect(await maxSpin(p, 1 / 60)).toBe(0);
      expect(p.currentFrameUrl).toBe('/character-runtime/assets/turn-S-SW-4.webp');
      expect(await maxSpin(p, 0.5)).toBe(0);
      p.dispose();
    }
  });

  it('swaps to rest at once under reduced motion and never shows a turn frame', async () => {
    const { p } = piece({ reducedMotion: true });
    await p.preload([IDLE, TURN]);
    await run(p, 0.1);
    const seen = new Set<string | null>();
    await p.turn([{ bank: TURN, reverse: false }, { bank: TURN, reverse: true }], IDLE);
    for (let i = 0; i < 30; i++) { p.update(1 / 60); seen.add(p.currentBank?.id ?? null); expect(spinOf(p)).toBe(0); if (i % 10 === 0) await flush(); }
    expect([...seen]).toEqual([IDLE.id]);
    p.dispose();
  });

  it('capture B: flash, fall flat with onLand, fold, slide off, hide (about 1.3 s)', async () => {
    const { p } = piece();
    p.setWorldPos(0, 0, 0);
    await run(p, 0.1);
    const onLand = vi.fn();
    let done = false;
    p.triggerHitFallFoldSlide(1, 0, onLand).then(() => { done = true; });
    await run(p, 0.06);
    const front = p.root.getObjectByProperty('isMesh', true) as THREE.Mesh;
    expect(front).toBeTruthy();
    let landedAt = -1, folded = false, t = 0.16;
    while (!done && t < 3) {
      await run(p, 1 / 60); t += 1 / 60; await flush();
      if (landedAt < 0 && onLand.mock.calls.length) landedAt = t;
      if (p.foldAmount > 0.99) folded = true;
    }
    expect(done).toBe(true);
    expect(onLand).toHaveBeenCalledOnce();
    expect(landedAt).toBeGreaterThan(0.1);
    expect(folded).toBe(true);
    expect(p.hingeP).toBeLessThanOrEqual(0.05);
    expect(p.root.position.x).toBeGreaterThan(10);                  // slid off the 20.8-unit board
    expect(p.visible).toBe(false);
    expect(t).toBeGreaterThan(1.0);
    expect(t).toBeLessThan(2.2);
    p.dispose();
  });

  it('capture under reduced motion: no fall, fold or flash; a fade', async () => {
    const { p } = piece({ reducedMotion: true });
    await run(p, 0.05);
    const onLand = vi.fn(), flash = vi.spyOn(p, 'setFlash');
    const done = p.triggerHitFallFoldSlide(0, 1, onLand);
    expect(onLand).toHaveBeenCalledOnce();
    await run(p, 0.4); await done;
    expect(flash).not.toHaveBeenCalled();
    expect(p.hingeP).toBe(1);
    expect(p.foldAmount).toBe(0);
    expect(p.visible).toBe(false);
    p.dispose();
  });

  it('the five capture deaths from the painted board each play their curve, hide the card and then ask for no frames', async () => {
    const { DEFEAT_MODES, DEFEAT_LIFE_MS } = await import('./PaperDefeat');
    for (const mode of DEFEAT_MODES) {
      const { p } = piece({ bank: stillOf(IDLE) });
      p.setWorldPos(0, 0, 0);
      await run(p, 0.1);
      const hi = p.root.getObjectByProperty('isMesh', true)!.parent!;   // the lower half's group; the split moves the upper one
      void hi;
      let done = false, moved = 0, faded = false;
      const y0 = p.root.position.y;
      p.triggerDefeat(mode, 1, 0).then(() => { done = true; });
      for (let t = 0; t < 2 && !done; t += 1 / 60) {
        await run(p, 1 / 60);
        const card = p.root.children[0];
        let split = 0;
        card.traverse(o => { split = Math.max(split, Math.abs(o.rotation.z), Math.abs(o.position.x)); });
        moved = Math.max(moved, Math.abs(p.leanAngle), Math.abs(p.rockAngle), Math.abs(p.root.position.x), Math.abs(p.root.position.y - y0), split);
        card.traverse(o => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).opacity < 0.5) faded = true; });
      }
      expect(done, mode).toBe(true);
      expect(moved, mode).toBeGreaterThan(0.05);
      expect(faded, mode).toBe(true);
      expect(p.visible, mode).toBe(false);
      expect(p.update(1 / 60), mode).toBe(false);                   // gone: no idle frames
      expect(DEFEAT_LIFE_MS[mode]).toBeLessThan(700);               // quicker than the old 1.3 s pop-off
      p.dispose();
    }
  });

  it('a crush squashes the card about its foot; a cut parts its two halves', async () => {
    const crushed = piece({ bank: stillOf(IDLE) }).p;
    crushed.triggerDefeat('crush', 1, 0);
    await run(crushed, 0.07);
    const scale = crushed.root.getObjectByProperty('isMesh', true)!.parent!.parent!.scale;
    expect(scale.y).toBeLessThan(0.5);
    expect(scale.x).toBeGreaterThan(1.2);
    crushed.dispose();
    const cut = piece({ bank: stillOf(IDLE) }).p;
    cut.triggerDefeat('cut', 1, 0);
    await run(cut, 0.35);
    const halves = cut.root.getObjectByProperty('isMesh', true)!.parent!.parent!.children.filter(c => c.type === 'Group');
    expect(halves).toHaveLength(2);
    expect(Math.abs(halves[1].rotation.z)).toBeGreaterThan(0.05);
    expect(halves[1].position.x).toBeGreaterThan(halves[0].position.x);
    cut.dispose();
  });

  it('carries the arrow victim on the same arc when the painted fall has not loaded', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    p.setWorldPos(0, 0, 0);
    await run(p, .05);
    const flash = vi.spyOn(p, 'setFlash');
    const start = p.root.position.clone();
    const done = p.triggerDefeat('impale', 0, -1, 420, { mode: 'impale', x: 0, z: -1, force: 1, arrow: true });
    await run(p, .16);
    expect(p.root.position.z - start.z).toBeLessThan(-1.5);
    expect(p.root.position.y - start.y).toBeGreaterThan(.8);
    expect(flash).not.toHaveBeenCalled();
    await run(p, .2);
    expect(p.visible).toBe(false);
    await run(p, .1); await done;
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();
  });

  it('under reduced motion every death is a plain fade, no flash and no move', async () => {
    const { p } = piece({ reducedMotion: true, bank: stillOf(IDLE) });
    await run(p, 0.05);
    const flash = vi.spyOn(p, 'setFlash');
    const done = p.triggerDefeat('thrown', 1, 0);
    await run(p, 0.4); await done;
    expect(flash).not.toHaveBeenCalled();
    expect([p.leanAngle, p.rockAngle]).toEqual([0, 0]);
    expect(p.visible).toBe(false);
    p.dispose();
  });

  it.each([0, 22, 28, 56])('keeps every fall corner above the tile and rests flat from a %i° lean', (deg) => {
    const falls = [null, [0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, 1], [1, 2], [-2, -1]] as const;
    for (const dir of falls) {
      const { p } = piece({ bank: stillOf(IDLE), cardLean: THREE.MathUtils.degToRad(deg), yScale: 1.35, frameless: false });
      const life = dir ? DEFEAT_LIFE_MS.impale : SELF_REMOVAL_MS;
      if (dir) void p.triggerDefeat('impale', dir[0], dir[1]);
      else void p.triggerSelfRemoval();

      const faces = (p.root.getObjectsByProperty('isMesh', true) as THREE.Mesh[]).filter(m => !m.userData.pick);
      let lowest = Infinity;
      for (let ms = 0; ms <= life; ms += 5) {
        p.update(ms === 0 ? 0 : 0.005);
        p.root.updateMatrixWorld(true);
        for (const face of faces) {
          const points = face.geometry.getAttribute('position');
          for (let i = 0; i < points.count; i++) {
            const corner = new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(face.matrixWorld);
            lowest = Math.min(lowest, corner.y);
          }
        }
      }
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(faces[0].matrixWorld);
      const fall = dir?.join(', ') ?? 'Paladin';
      expect(lowest, fall).toBeGreaterThanOrEqual(0);
      expect(Math.abs(normal.y), fall).toBeCloseTo(1, 9);
      const face = faces[0];
      const corner = new THREE.Vector3().fromBufferAttribute(face.geometry.getAttribute('position'), 0);
      expect(corner.applyMatrix4(face.matrixWorld).y, fall).toBeLessThan(CARD_THICKNESS + 0.01);
      p.dispose();
    }
  });

  it('drops the Paladin cast shadow during the fade, before the card hides', () => {
    const { p } = piece({ bank: stillOf(IDLE), castShadow: true });
    const casters = (p.root.getObjectsByProperty('isMesh', true) as THREE.Mesh[]).filter(m => m.castShadow);
    expect(casters).toHaveLength(2);
    void p.triggerSelfRemoval();

    p.update(0.7);
    expect(casters.every(m => m.castShadow)).toBe(true);
    p.update(0.25);
    expect((casters[0].material as THREE.Material).opacity).toBeGreaterThan(0);
    expect(casters.every(m => !m.castShadow)).toBe(true);
    p.update(0.1);
    expect(p.visible).toBe(true);
    expect((casters[0].material as THREE.Material).opacity).toBe(0);
    expect(casters.every(m => !m.castShadow)).toBe(true);
    p.dispose();
  });

  it('puts the checkmate burst on the crown of the 56° card', () => {
    const lean = THREE.MathUtils.degToRad(56);
    const { p } = piece({ bank: stillOf(IDLE), cardLean: lean, yScale: 1.35 });
    const parent = new THREE.Group();
    parent.rotation.y = Math.PI;
    parent.position.set(2, 1, 3);
    parent.add(p.root);
    p.setWorldPos(5, 0.3, -4);

    const front = p.cardMesh.localToWorld(new THREE.Vector3());
    const anchor = p.crownWorldPosition();
    expect(anchor.y - front.y).toBeCloseTo(p.height * 0.82 * Math.cos(lean), 9);
    expect(Math.hypot(anchor.x - front.x, anchor.z - front.z)).toBeCloseTo(p.height * 0.82 * Math.sin(lean), 9);
    expect(anchor.z).toBeGreaterThan(front.z);
    p.dispose();
  });

  it('the Paladin falls back and fades; a driven fall pins the lean on its curve and holds the end', async () => {
    const { FLAT_BACK } = await import('./PaperDefeat');
    const { p } = piece({ bank: stillOf(IDLE) });
    let gone = false;
    p.triggerSelfRemoval(1100).then(() => { gone = true; });
    await run(p, 0.66);
    expect(p.leanAngle).toBeGreaterThan(0.95 * FLAT_BACK);
    await run(p, 0.6);
    expect(gone).toBe(true);
    expect(p.visible).toBe(false);
    p.dispose();

    const king = piece({ bank: stillOf(IDLE) }).p, seen: number[] = [];
    let ended = false;
    king.driveFall(500, u => u * 1.2, u => u * 0.04, u => seen.push(u)).then(() => { ended = true; });
    await run(king, 0.25);
    expect(king.leanAngle).toBeGreaterThan(0.5);
    expect(king.leanAngle).toBeLessThan(0.7);
    await run(king, 0.3);
    expect(ended).toBe(true);
    expect(king.leanAngle).toBeCloseTo(1.2, 6);
    expect(seen.at(-1)).toBe(1);
    await run(king, 0.5);
    expect(king.leanAngle).toBeCloseTo(1.2, 6);                     // it stays down
    expect(king.update(1 / 60)).toBe(false);
    // still motion mid-fall: the card lies at the curve's end at once
    king.driveFall(500, u => u * 0.5, () => 0);
    await run(king, 0.05);
    king.setReducedMotion(true);
    expect(king.leanAngle).toBeCloseTo(0.5, 6);
    king.dispose();
  });

  it('settles the focused target while the player is still choosing capture or push', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    await flush();
    p.triggerTremble(true);
    p.update(1 / 30);
    expect(p.rockAngle).toBeGreaterThan(.01);
    await run(p, 1);
    expect(p.update(1 / 60)).toBe(false);
    expect(p.rockAngle).toBe(0);
    p.setReducedMotion(true);
    p.triggerTremble(true);
    expect(p.update(1 / 30)).toBe(false);
    expect(p.rockAngle).toBe(0);
    p.dispose();
  });

  it('springs lift and settles to rest (update returns false when idle-still)', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    await run(p, 0.1);
    p.setLift(0.35);
    await run(p, 2);
    expect(p.root.position.y).toBeCloseTo(0.35, 3);
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();
  });

  it('rises on its hinge after a delay', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    p.rise(0.2);
    expect(p.hingeP).toBe(0);
    await run(p, 0.15);
    expect(p.hingeP).toBe(0);
    await run(p, 2);
    expect(p.hingeP).toBe(1);
    p.dispose();
  });

  it('holds flat with no frames asked, then stands at once (the start-of-game pop-up and its tap)', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    await run(p, 0.1);
    p.holdFlat();
    expect(p.hingeP).toBe(0);
    expect(p.rising).toBe(true);
    expect(p.update(1 / 60)).toBe(false);   // flat at rest: the scene loop stops
    p.rise(0.1);
    await run(p, 0.2);
    expect(p.hingeP).toBeGreaterThan(0);
    p.standNow();
    expect(p.hingeP).toBe(1);
    expect(p.rising).toBe(false);
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();
  });

  it('the pop-up lies face-down, and a card that stood falls face-up again (Capture B keeps its fall)', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    p.holdFlat(true);
    expect(p.lyingFaceDown).toBe(true);
    expect(p.hingeGroup.rotation.x).toBeGreaterThan(1.5);      // the top toward the camera: the kraft back up
    p.rise(0, true);
    await run(p, 1.5);
    expect(p.hingeP).toBe(1);
    expect(p.lyingFaceDown).toBe(false);                       // at rest: the next fall is the plain one
    p.rise(0);
    expect(p.hingeGroup.rotation.x).toBeLessThan(-1.5);
    p.holdFlat(true); p.standNow();
    expect(p.lyingFaceDown).toBe(false);
    p.dispose();
  });

  it('reduced motion never holds a card flat', () => {
    const { p } = piece({ bank: stillOf(IDLE), reducedMotion: true });
    p.holdFlat();
    expect(p.hingeP).toBe(1);
    expect(p.rising).toBe(false);
    p.dispose();
  });

  it('dispose releases per-piece geometry and materials but not shared cached textures', async () => {
    const cache = new SpriteTextureCache({ load: async () => img() });
    const a = new AnimatedPaperPiece({ square: 1, pieceCode: 1, bank: IDLE, paper: fakePaper(), cache });
    const b = new AnimatedPaperPiece({ square: 2, pieceCode: 1, bank: IDLE, paper: fakePaper(), cache });
    await run(a, 0.05); await run(b, 0.05);
    expect(a.currentFrameUrl).toBe(b.currentFrameUrl);
    const e = cache.get(a.currentFrameUrl!)!;
    expect(e.pins).toBe(2);
    const tex = vi.spyOn(e.texture, 'dispose');
    const geo = vi.spyOn(a.cardMesh.geometry, 'dispose');
    const parent = new THREE.Group(); parent.add(a.root);
    a.dispose();
    expect(parent.children).toHaveLength(0);
    expect(geo).toHaveBeenCalled();
    expect(tex).not.toHaveBeenCalled();
    expect(e.pins).toBe(1);
    expect(a.update(1 / 60)).toBe(false);
    b.dispose();
  });

  it('prints a smooth-edged die-cut card when framed (?frameless=0): straight colour from the premultiplied frame, a cream margin on every face', () => {
    const { p } = piece({ frameless: false });
    const mats = new Map<string, THREE.MeshLambertMaterial>();
    p.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !o.userData.pick) mats.set((m.material as THREE.Material).customProgramCacheKey(), m.material as THREE.MeshLambertMaterial); });
    const compile = (m: THREE.MeshLambertMaterial) => {
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <common>\n#include <uv_vertex>',
        fragmentShader: '#include <common>\n#include <map_fragment>\n#include <emissivemap_fragment>' };
      m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      return shader;
    };
    const front = compile(mats.get(`${SPRITE_PROGRAM_KEY}-front`)!), back = compile(mats.get(`${SPRITE_PROGRAM_KEY}-back`)!);
    expect(front.fragmentShader).toContain('/ max( spr.a, 1e-3 )');                // un-premultiplied in display space
    expect(front.fragmentShader).not.toMatch(/step\( 0\.5, spr\.a \)|step\( texture2D/); // no binary edge tests left
    expect(front.fragmentShader).toContain('kdCardAlpha( map, vMapUv, spr.a )');
    expect(back.fragmentShader).toContain('kdCardAlpha( map, vMapUv,');           // back and core share the die-cut silhouette
    expect(front.uniforms.uDieCut.value).toBeCloseTo(DIE_CUT * IDLE.registrationHeightPx);
    expect(dieCutTexels(IDLE)).toBeCloseTo(DIE_CUT * 300);
    expect(dieCutTexels({ ...IDLE, registrationHeightPx: 40 })).toBe(2);          // never thinner than 2 texels
    expect((front.uniforms.uCream.value as THREE.Color).getHexString()).not.toBe('ffffff');
    p.dispose();
  });

  it('flash and tint write the shader uniforms and wake the render loop', () => {
    const { p, requestRender } = piece();
    requestRender.mockClear();
    p.setFlash(0.8, '#ff0000');
    p.setTint('#d9a63f', 0.5);
    expect(requestRender).toHaveBeenCalledTimes(2);
    p.setTint(null);
    p.dispose();
  });

  it('plays a 180 ms damped horizontal refusal shudder and skips it under reduced motion', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    p.setWorldPos(2, 0, 3);
    await run(p, 0.05);
    p.triggerRefusalShudder();
    p.update(0.03);
    expect(Math.abs(p.root.position.x - 2)).toBeGreaterThan(1e-3);
    await run(p, 0.25);
    expect(p.root.position.x).toBeCloseTo(2, 6);
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();

    const { p: red, requestRender } = piece({ bank: stillOf(IDLE), reducedMotion: true });
    red.setWorldPos(2, 0, 3);
    await run(red, 0.05);
    requestRender.mockClear();
    red.triggerRefusalShudder();
    expect(requestRender).not.toHaveBeenCalled();
    expect(red.update(1 / 60)).toBe(false);
    red.dispose();
  });

  it('does not retry a failed frame decode forever', async () => {
    const load = vi.fn(async () => { throw new Error('decode failed'); });
    const cache = new SpriteTextureCache({ load });
    const single = stillOf(ATTACK);
    const { p } = piece({ bank: single, cache });
    p.play(single);
    await run(p, 0.25);
    expect(load).toHaveBeenCalledTimes(1);
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();
  });
});

describe('pick mask', () => {
  // A 10 x 8 mask with a 3 x 3 figure at columns 4..6, rows 2..4.
  const mask = { w: 10, h: 8, a: new Uint8ClampedArray(80) };
  for (let y = 2; y <= 4; y++) for (let x = 4; x <= 6; x++) mask.a[y * 10 + x] = 255;
  mask.a[0] = 60;                                                    // paint below the alpha that the card draws

  it('gives 0 on the figure, the distance beside it, and Infinity past the reach', () => {
    expect(maskGap(mask, 5.5, 3.5, 4)).toBe(0);
    expect(maskGap(mask, 2.2, 3.9, 4)).toBe(2);                      // column 2 to column 4
    expect(maskGap(mask, 8.5, 3.5, 1)).toBe(Infinity);               // 2 pixels away, reach 1
    expect(maskGap(mask, 0.5, 0.5, 2)).toBe(Infinity);               // faint paint is not figure
  });

  it('counts the die-cut rim as the card, and stays inside the box of one sheet frame', () => {
    expect(maskGap(mask, 2.5, 3.5, 4, 2)).toBe(0);                   // 2 pixels beside the figure, rim 2
    expect(maskGap(mask, 1.5, 3.5, 4, 2)).toBe(1);
    expect(maskGap(mask, 2.5, 3.5, 4, 0, [0, 0, 4, 8])).toBe(Infinity);   // the figure is in the next frame of the sheet
  });
});

describe('AnimatedPaperPiece juice', () => {
  /** Step until the card is still; returns the extreme leans seen. */
  async function settleAll(p: InstanceType<typeof AnimatedPaperPiece>, seconds = 3) {
    let minLean = 0, maxLean = 0, minRock = 0, maxRock = 0;
    for (let i = 0; i < seconds * 60; i++) {
      p.update(1 / 60);
      minLean = Math.min(minLean, p.leanAngle); maxLean = Math.max(maxLean, p.leanAngle);
      minRock = Math.min(minRock, p.rockAngle); maxRock = Math.max(maxRock, p.rockAngle);
      if (i % 20 === 0) await flush();
    }
    return { minLean, maxLean, minRock, maxRock };
  }

  it('converts a { stiffness, damping } spring to hz and zeta (the checkmate bows)', () => {
    const mud = leanSpringOf(planCheckmateBow('mud').spring), crowned = leanSpringOf(planCheckmateBow('spirit').spring);
    expect(mud.hz).toBeCloseTo(Math.sqrt(38) / (2 * Math.PI), 9);
    expect(mud.zeta).toBeCloseTo(11 / (2 * Math.sqrt(38)), 9);
    expect(crowned.hz).toBeCloseTo(Math.sqrt(62) / (2 * Math.PI), 9);
    // the mud king's clay slump is near critical; a crowned king topples with a bounce
    expect(mud.zeta).toBeGreaterThan(0.85);
    expect(crowned.zeta).toBeLessThan(0.5);
    expect(mud.hz).toBeLessThan(crowned.hz);
  });

  it('sets the lean spring, clamps it, and resets it to the default', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    expect(p.leanSpring).toEqual(DEFAULT_LEAN_SPRING);
    const mud = leanSpringOf(planCheckmateBow('mud').spring);
    p.setLeanSpring(mud.hz, mud.zeta);
    expect(p.leanSpring.hz).toBeCloseTo(mud.hz);
    expect(p.leanSpring.zeta).toBeCloseTo(mud.zeta);
    // the clay king slumps with no bounce past its target
    p.setLean(1);
    const { maxLean } = await settleAll(p, 6);
    expect(maxLean).toBeLessThan(1.01);
    expect(p.leanAngle).toBe(1);
    p.setLeanSpring(1000, -1);
    expect(p.leanSpring).toEqual({ hz: 30, zeta: 0.05 });
    p.setLeanSpring(Number.NaN, Number.NaN);
    expect(p.leanSpring).toEqual(DEFAULT_LEAN_SPRING);
    p.setLeanSpring(2, 2);
    p.resetLeanSpring();
    expect(p.leanSpring).toEqual(DEFAULT_LEAN_SPRING);
    p.dispose();
  });

  it('a landing settle leans the card forward about LANDING_SETTLE.lean, then rests at 0', async () => {
    const { p, requestRender } = piece({ bank: stillOf(IDLE) });
    await run(p, 0.1);
    requestRender.mockClear();
    p.triggerLandingSettle(1);
    expect(requestRender).toHaveBeenCalled();
    const { minLean } = await settleAll(p);
    expect(minLean).toBeLessThan(-LANDING_SETTLE.lean * 0.9);
    expect(minLean).toBeGreaterThan(-LANDING_SETTLE.lean * 1.1);
    expect(p.leanAngle).toBe(0);
    expect(p.update(1 / 60)).toBe(false);
    // the strength is clamped, and kicks do not stack
    p.triggerLandingSettle(50); p.triggerLandingSettle(50);
    const hard = await settleAll(p);
    expect(hard.minLean).toBeGreaterThan(-LANDING_SETTLE.lean * LANDING_SETTLE.maxStrength * 1.1);
    expect(p.leanAngle).toBe(0);
    p.dispose();
  });

  it('a skid tilts the card back against the shove, then settles to rest', async () => {
    const { p } = piece({ bank: stillOf(IDLE) });
    await run(p, 0.1);
    // pushed toward the camera (+z) and to the right (+x): the top lags back (+lean) and to the left (+rock)
    p.triggerSkidLean(1, 1);
    const tilt = await settleAll(p, 0.25);
    expect(tilt.maxLean).toBeGreaterThan(SKID_LEAN.amount * 0.5);
    expect(tilt.maxRock).toBeGreaterThan(SKID_LEAN.amount * 0.5);
    expect(tilt.maxLean).toBeLessThan(SKID_LEAN.max);
    await settleAll(p, 3);
    expect(p.leanAngle).toBe(0);
    expect(p.rockAngle).toBe(0);
    expect(p.update(1 / 60)).toBe(false);
    p.triggerSkidLean(0, -1, 5);
    const away = await settleAll(p, 0.25);
    expect(away.minLean).toBeLessThan(0);
    expect(away.minLean).toBeGreaterThan(-SKID_LEAN.max * 1.6);
    await settleAll(p, 3);
    expect(p.leanAngle).toBe(0);
    p.triggerSkidLean(0, 0);   // no direction: nothing
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();
  });

  it('skips the landing settle and the skid under reduced motion, and drops a skid when reduced motion turns on', async () => {
    const { p: calm, requestRender } = piece({ bank: stillOf(IDLE), reducedMotion: true });
    await run(calm, 0.05);
    requestRender.mockClear();
    calm.triggerLandingSettle(2);
    calm.triggerSkidLean(1, 0);
    expect(requestRender).not.toHaveBeenCalled();
    expect(calm.update(1 / 60)).toBe(false);
    expect(calm.leanAngle).toBe(0);
    calm.dispose();

    const { p } = piece({ bank: stillOf(IDLE) });
    await run(p, 0.05);
    p.triggerSkidLean(1, 0);
    await run(p, 0.1);
    expect(p.rockAngle).not.toBe(0);
    p.setReducedMotion(true);
    expect(p.rockAngle).toBe(0);
    expect(p.leanAngle).toBe(0);
    expect(p.update(1 / 60)).toBe(false);
    p.dispose();
  });
});

const { momentBank, boardHeightOf } = await import('./MomentSheets');
describe('painted moments on the card (sprite-sheet cells)', () => {
  const pack = { image: 'painted/collapse-knight-white.webp', size: 384, columns: 4, pivot: [192, 350] as [number, number], body: 275, ms: 1100,
    frames: [[0, 0], [100, 1], [300, 2], [500, 3], [700, 4], [925, 5]] as [number, number][] };
  const sheetPiece = (opts: Partial<ConstructorParameters<typeof AnimatedPaperPiece>[0]> = {}) => {
    const cache = new SpriteTextureCache({ load: async (url) => (url.endsWith('.webp') && url.includes('painted/') ? img(1536, 768) : img()) });
    return piece({ cache, ...opts });
  };
  const cellOf = (p: InstanceType<typeof AnimatedPaperPiece>) => {
    const front = p.root.getObjectsByProperty('isMesh', true).find((o) => o.userData.half === 'lo' && !o.userData.back) as THREE.Mesh;
    return front;
  };

  it('prepares painted attack frames at their native size before the first upload', async () => {
    const bitmap = { width: 512, height: 448, close: vi.fn() };
    const decode = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => bitmap);
    vi.stubGlobal('createImageBitmap', decode);
    vi.stubGlobal('fetch', async () => ({ blob: async () => new Blob() }));
    const cache = new SpriteTextureCache({ mobile:true });
    try {
      const frame = await cache.load('/character-runtime/assets/draw.webp');
      expect(decode.mock.calls[0][1]).toEqual({ imageOrientation:'flipY', premultiplyAlpha:'premultiply' });
      expect([frame.width,frame.height]).toEqual([512,448]);
      cache.clear();
      expect(bitmap.close).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps both painted falls and nine Paladin poses in the desktop cache at once', async () => {
    vi.stubGlobal('createImageBitmap', async (blob: Blob, options: ImageBitmapOptions) => {
      const width = options.resizeWidth ?? 896;
      const height = options.resizeWidth ? width / 4 * Number(await blob.text()) : 640;
      return { width,height,close:vi.fn() };
    });
    vi.stubGlobal('fetch', async (url:string) => ({ blob: async () => new Blob([url.includes('knight') ? '7' : '5']) }));
    const cache = new SpriteTextureCache();
    try {
      for (const name of ['knight-black','paladin-white']) {
        const fall = await cache.load('/moments/painted/collapse-'+name+'.webp');
        expect(fall.width).toBe(1024);
      }
      for (let i=0;i<9;i++) await cache.load('/character-runtime/assets/hammer-'+i+'.webp');
      expect(cache.stats.evictions).toBe(0);
      expect(cache.bytes).toBeLessThan(cache.budgetBytes);
    } finally { cache.clear(); vi.unstubAllGlobals(); }
  });

  it('prepares the phone atlas at half size, preserving every row and releasing it only on eviction', async () => {
    const bitmap = { width: 768, height: 384, close: vi.fn() };
    const decode = vi.fn(async () => bitmap);
    vi.stubGlobal('createImageBitmap', decode);
    vi.stubGlobal('fetch', async () => ({ blob: async () => new Blob() }));
    const cache = new SpriteTextureCache({ mobile: true });
    try {
      const bank = momentBank('collapse/knight/white', pack, 130, '/moments/');
      const { p } = sheetPiece({ bank, cache });
      await p.preload([bank]);
      p.play(bank, { durationMs: 600 });
      await run(p, 0.55);
      const mesh = cellOf(p), depth = mesh.customDepthMaterial as THREE.MeshDepthMaterial;
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' };
      depth.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      expect(decode).toHaveBeenCalledWith(expect.any(Blob), expect.objectContaining({ imageOrientation: 'flipY', premultiplyAlpha: 'premultiply' }));
      expect(p.currentCell).toBe(5);
      expect(shader.uniforms.uCell.value.toArray()).toEqual([0.25, 0, 0.25, 0.5]);
      expect(cache.bytes).toBe(mipBytes(768, 384));
      p.dispose();
      cache.releaseGpu();
      expect(bitmap.close).not.toHaveBeenCalled();
      cache.clear();
      expect(bitmap.close).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('a collapse plays every cell of its sheet at the card height and foot, holds the last pose, fades and hides', async () => {
    const { p, cache } = sheetPiece();
    await p.preload([IDLE]); await run(p, 0.05);
    const height = p.height, foot = p.root.position.clone();
    // the view builds the bank at the board height of the bank the card shows
    const k = momentBank('collapse/knight/white', pack, boardHeightOf(p.currentBank!), '/moments/');
    await p.preload([k]);
    const seen: string[] = [], beats: string[] = [];
    let hidden = false;
    p.triggerCollapse(k, { playMs: 600, holdMs: 120, fadeMs: 200, onFloor: () => beats.push('floor'), onDown: () => beats.push('down') }).then(() => { hidden = true; });
    for (let i = 0; i < 45; i++) { p.update(1 / 60); if (p.currentCell >= 0 && seen.at(-1) !== String(p.currentCell)) seen.push(String(p.currentCell)); if (i % 10 === 0) await flush(); }
    expect(seen).toEqual(['0', '1', '2', '3', '4', '5']);                // every painted cell, in order
    expect(p.currentFrameUrl).toBe('/moments/painted/collapse-knight-white.webp');
    expect(p.height).toBeCloseTo(height, 9);                             // no size jump from the idle
    expect(p.root.position.distanceTo(foot)).toBeLessThan(1e-9);         // the foot stays where it stood
    expect(p.leanAngle).toBe(0);                                         // the painting falls, not the card
    expect(beats).toEqual(['floor', 'down']);
    expect(p.visible).toBe(true);
    await run(p, 0.5); await flush();
    expect(hidden).toBe(true);
    expect(p.visible).toBe(false);
    expect(p.currentCell).toBe(5);                                       // it faded on the last pose
    const cell = cellOf(p).material as THREE.MeshLambertMaterial;
    expect(cell.map).toBe(cache.get(p.currentFrameUrl!)!.texture);       // one texture for the whole sheet
    expect(k.registrationHeightPx).toBe(275);
    p.dispose();
  });

  it('keeps a cut defender in two pieces until it scatters without a second fade', async () => {
    const { p } = sheetPiece();
    const bank = momentBank('collapse/knight/white', pack, 130, '/moments/');
    await p.preload([bank]);
    const beats: string[] = [];
    const ended = p.triggerCollapse(bank, { playMs: 420, blow: { mode: 'cut', x: 0, z: -1, force: 1 },
      onFloor: () => beats.push('floor'), onDown: () => beats.push('down') });
    await run(p, .19);
    const top = p.root.getObjectsByProperty('isMesh', true).find(o => o.userData.half === 'hi')!.parent!;
    expect(top.visible).toBe(true);
    expect(top.position.x).toBeGreaterThan(.3);
    const front = cellOf(p).material as THREE.Material;
    expect(front.opacity).toBe(1);
    await run(p, .29); await ended;
    expect(beats).toEqual(['floor','down']);
    expect(front.opacity).toBe(0);
    expect(p.visible).toBe(false);
    await run(p, .25);
    expect(front.opacity).toBe(0);
    p.dispose();
  });

  it('the cell is a uniform of the face and of the shadow depth: the sheet uploads once and both sample the same cell', async () => {
    const { p, cache } = sheetPiece();
    const k = momentBank('collapse/knight/white', pack, 130, '/moments/');
    await p.preload([k]);
    expect(cache.keys().filter(u => u.includes('painted/'))).toEqual(['/moments/painted/collapse-knight-white.webp']);   // one sheet, one texture
    p.play(k, { durationMs: 600 });
    await run(p, 0.35);
    const mesh = cellOf(p), depth = mesh.customDepthMaterial as THREE.MeshDepthMaterial;
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <common>\n#include <uv_vertex>', fragmentShader: '#include <common>\n#include <map_fragment>\n#include <emissivemap_fragment>' };
    depth.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('vMapUv = uCell.xy + vMapUv * uCell.zw;');
    expect(depth.customProgramCacheKey()).toBe(`${SPRITE_PROGRAM_KEY}-depth`);
    const front = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <common>\n#include <uv_vertex>', fragmentShader: '#include <common>\n#include <map_fragment>\n#include <emissivemap_fragment>' };
    (mesh.material as THREE.Material).onBeforeCompile(front as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(front.vertexShader).toContain('vCardUv = uv;');               // the card's own uv: the fibre and foot shade
    expect(front.uniforms.uCell).toBe(shader.uniforms.uCell);
    const [u, v, du, dv] = (shader.uniforms.uCell.value as THREE.Vector4).toArray();
    expect([du, dv]).toEqual([0.25, 0.5]);                               // a 4 x 2 sheet
    expect(u).toBe((p.currentCell % 4) * 0.25);
    expect(v).toBe(1 - (Math.floor(p.currentCell / 4) + 1) * 0.5);
    p.play(IDLE, { loop: true }); await run(p, 0.05);
    expect((shader.uniforms.uCell.value as THREE.Vector4).toArray()).toEqual([0, 0, 1, 1]);   // a whole frame again
    p.dispose();
  });

  it('samples one 128 px mask for the current atlas cell and reuses it on a second tap', async () => {
    const { p } = sheetPiece();
    const k = momentBank('collapse/knight/white', pack, 130, '/moments/');
    await p.preload([k]);
    p.play(k, { durationMs: 600 });
    await run(p, 0.35);
    const drawImage = vi.fn(), getImageData = vi.fn(() => ({ data: new Uint8ClampedArray(128 * 128 * 4).fill(255) }));
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage, getImageData }) }) });
    try {
      const cell = p.currentCell;
      expect(cell).toBeGreaterThan(0);
      const uv = new THREE.Vector2(0.5, 0.5);
      expect(p.figureGap(uv, 0)).toBe(0);
      expect(p.figureGap(uv, 0)).toBe(0);
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), (cell % 4) * 384, Math.floor(cell / 4) * 384, 384, 384, 0, 0, 128, 128);
      expect(getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 128, 128);
    } finally { vi.unstubAllGlobals(); p.dispose(); }
  });

  it('a bow ends held on its last cell, with no frames asked at rest; reduced motion shows it at once', async () => {
    const bow = momentBank('bow/spirit/white', { ...pack, image: 'painted/bow-spirit-white.webp', ms: 1400 }, 130, '/moments/');
    const { p } = sheetPiece();
    await p.preload([bow]);
    const us: number[] = [];
    let done = false;
    p.playBow(bow, 700, (u) => us.push(u)).then(() => { done = true; });
    await run(p, 0.8); await flush();
    expect(done).toBe(true);
    expect(us.at(-1)).toBe(1);
    expect(p.currentCell).toBe(5);
    expect(p.currentBank!.id).toBe(`${bow.id}:end`);
    expect(p.update(1 / 60)).toBe(false);                                // at rest: 0 draws
    expect(p.leanAngle).toBe(0);
    const still = sheetPiece({ reducedMotion: true }).p;
    await still.preload([bow]);
    let at = -1;
    await still.playBow(bow, 700, (u) => { at = u; });
    still.update(0);
    expect(at).toBe(1);
    expect(still.currentCell).toBe(5);
    expect(still.update(1 / 60)).toBe(false);
    p.dispose(); still.dispose();
  });

  it('a collapse under reduced motion shows the last pose at once, then fades without motion', async () => {
    const { p } = sheetPiece({ reducedMotion: true });
    const k = momentBank('collapse/knight/white', pack, 130, '/moments/');
    await p.preload([k]);
    let down = false;
    const gone = p.triggerCollapse(k, { onDown: () => { down = true; } });
    p.update(0);
    expect(down).toBe(true);
    expect(p.currentCell).toBe(5);
    expect(p.leanAngle).toBe(0);
    await run(p, 0.4); await gone;
    expect(p.visible).toBe(false);
    p.dispose();
  });
});

describe('frameless and piecescale defaults (Option B: frameless + 1.25x)', () => {
  it('defaults to frameless=true and piecescale=1.25, with ?frameless=0 and ?piecescale=<num> overrides', () => {
    expect(DEFAULT_FRAMELESS).toBe(true);
    expect(DEFAULT_PIECE_SCALE).toBe(1.25);
    expect(framelessOf('')).toBe(true);
    expect(framelessOf('?frameless=1')).toBe(true);
    expect(framelessOf('?frameless=0')).toBe(false);
    expect(pieceScaleOf('')).toBe(1.25);
    expect(pieceScaleOf('?piecescale=1')).toBe(1);
    expect(pieceScaleOf('?piecescale=1.15')).toBeCloseTo(1.15);
    expect(pieceScaleOf('?piecescale=1.25')).toBeCloseTo(1.25);
    expect(pieceScaleOf('?piecescale=5')).toBe(2);
    expect(pieceScaleOf('?piecescale=0.1')).toBe(0.5);
    expect(pieceScaleOf('?piecescale=abc')).toBe(1.25);
  });

  it('gives framed and frameless cards the full Option E front shader', () => {
    const sh = resolveSharpness('');
    const desktopFramed = frontMap(sh, false);
    const desktopFrameless = frontMap(sh, true);
    expect(desktopFrameless).toContain('casCol');
    expect(desktopFrameless).toContain('wide');

    expect(desktopFramed).toContain('kdCardAlpha');
    expect(desktopFramed).toContain('uCream');
    expect(desktopFramed).toContain('casCol');

    expect(desktopFrameless).not.toContain('kdCardAlpha');
    expect(desktopFrameless).not.toContain('uCream');
    expect(desktopFrameless).toContain('float card = spr.a;');
    expect(desktopFrameless).toContain('outN');
    expect(desktopFrameless).toContain('uLit');
    expect(desktopFrameless).toContain('casCol');

    expect(desktopFrameless).toContain('kdLum');
    expect(desktopFrameless).toContain('mix( uTooth, 0.120, inside )');
  });

  it('reserves the charcoal finish for black paintings and leaves symbols and ivory untouched', async () => {
    const { p } = piece();
    await flush();
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '#include <map_fragment>' };
    p.root.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material;
      if (m?.customProgramCacheKey().includes('-front-')) m.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    });
    const charcoal = shader.uniforms.uCharcoal;
    const archer = charcoal.value;
    expect(archer).toBeGreaterThan(0);
    expect(shader.uniforms.uShade.value).toBe(1);
    void p.play({ ...IDLE, character: 'pawn' });
    p.update(1 / 60);
    expect(charcoal.value).toBeGreaterThan(archer);
    expect(shader.uniforms.uShade.value).toBe(0);
    void p.play({ ...IDLE, character: 'pawn', army: 'white' });
    p.update(1 / 60);
    expect(charcoal.value).toBe(0);
    for (const army of ['white', 'black'] as const) {
      const portrait = bank('maester-' + army, 'still', [0], 1, { character: 'maester', army });
      await p.preload([portrait]);
      void p.play(portrait);
      p.update(1 / 60);
      expect(p.currentBank).toBe(portrait);
      expect(shader.uniforms.uShade.value).toBe(army === 'black' ? 1 : 0);
    }
    void p.play({ ...IDLE, character: 'symbol' });
    p.update(1 / 60);
    expect(charcoal.value).toBe(0);
    expect(shader.uniforms.uShade.value).toBe(0);
    p.dispose();
  });

  it('defaults AnimatedPaperPiece to frameless (no kraft core slabs, thin zHalf) and separates shader cache keys', () => {
    const { p: def } = piece();
    const { p: framed } = piece({ frameless: false });
    const meshesOf = (root: THREE.Object3D) => {
      const list: THREE.Mesh[] = [];
      root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.pick) list.push(o as THREE.Mesh); });
      return list;
    };
    const mDef = meshesOf(def.root);
    const mFramed = meshesOf(framed.root);
    expect(mDef).toHaveLength(4);
    expect(mFramed).toHaveLength(8);
    expect(def.cardMesh.position.z).toBeCloseTo(CARD_THICKNESS * 0.15, 9);
    expect(framed.cardMesh.position.z).toBeCloseTo(CARD_THICKNESS * 0.5, 9);
    const framedKeys = new Set(mFramed.map((m) => (m.material as THREE.Material).customProgramCacheKey()));
    const defKeys = new Set(mDef.map((m) => (m.material as THREE.Material).customProgramCacheKey()));
    for (const k of defKeys) {
      expect(k).toContain('-frameless');
      expect(framedKeys.has(k)).toBe(false);
    }
    def.dispose();
    framed.dispose();
  });
});
