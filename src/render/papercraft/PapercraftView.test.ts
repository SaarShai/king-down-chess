import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { RuntimeBank } from '../painted/character-runtime.mjs';

// The kit's paperkit-3d draws Canvas2D textures at import; the helpers under test need none of it.
vi.mock('./lib/paperkit-3d.js', () => ({
  paperMaterial: () => new THREE.MeshLambertMaterial(),
  paperLights: () => ({}), paperTextures: () => ({}), enableSoftShadows: () => {}, PaperPost: class {}, PAPER_LIGHT: { leak: { value: new THREE.Color() } },
  extrudedLayerStack: () => new THREE.Group(), hinge: () => ({}), makeCard: () => new THREE.Group(), prismFold: () => new THREE.Group(),
}));

const { actionVfxOf, armyOf, attackBankOf, characterOf, PROMOTE_STAR, facingFor, mergeMarks, mountPapercraftBoard, stillBankOf, travelBankOf, webgl2Available } = await import('./PapercraftView');
const { A, B, K, N, P, colorOf } = await import('../../rules/engine');
const { GameRules } = await import('../../game-rules');

const bank = (kind: string, facing: string, extra: Partial<RuntimeBank> = {}): RuntimeBank => ({
  id: `${kind}-${facing}`, character: 'knight', army: 'white', kind, from: 'SE', to: facing, facing, durationMs: 400,
  frames: [{ url: `assets/${kind}-${facing}.webp`, timeMs: 0 }], pivot: [192, 350], canvasSize: [384, 384], bodyHeightPx: 240, registrationHeightPx: 240, ...extra,
});

describe('papercraft view helpers', () => {
  it('maps pieces to runtime characters, kings by design, and art-less types to the pawn', () => {
    const kings = ['frost', 'shadow'] as const;
    expect(characterOf(K, kings)).toBe('king-frost');
    expect(characterOf(K | 16, kings)).toBe('king-shadow');
    expect(characterOf(A, kings)).toBe('archer');
    expect(characterOf(N | 16, kings)).toBe('knight');
    expect(characterOf(14, kings)).toBe('pawn');   // the reaver has no art
    expect(armyOf(B | 16)).toBe('black');
    expect(colorOf(P)).toBe(0);
  });

  it('makes a one-frame rest bank from the WebP still with its runtime framing', () => {
    const still = stillBankOf('archer', 'black');
    expect(still.kind).toBe('still');
    expect(still.frames).toEqual([{ url: '/ui/pieces/archer-b.webp', timeMs: 0 }]);
    expect(still.canvasSize).toHaveLength(2);
    expect(still.registrationHeightPx).toBeGreaterThan(0);
    expect(stillBankOf('reaver', 'white').frames[0].url).toBe('/ui/pieces/pawn-w.webp');
  });

  it('turns a square step into the facing the viewer sees, also on a flipped board', () => {
    expect(facingFor(12, 28, false)).toBe('N');   // e2 to e4: away from White
    expect(facingFor(12, 28, true)).toBe('S');    // seen from Black, the same step comes toward the camera
    expect(facingFor(12, 13, false)).toBe('E');
  });

  it('chooses a leap for a jumper and a walk for the others, and the attack by facing', () => {
    const banks = [bank('move', 'N'), bank('movement', 'N'), bank('attack', 'NE')];
    expect(travelBankOf(banks, 'knight', 'N')?.kind).toBe('movement');
    expect(travelBankOf(banks, 'archer', 'N')?.kind).toBe('move');
    expect(travelBankOf(banks, 'archer', 'S')).toBeNull();
    expect(attackBankOf(banks, 'NE')?.id).toBe('attack-NE');
    expect(attackBankOf(banks, 'N')).toBeNull();
  });

  it('plays each power or card on its own paper timeline, and none for a plain move', () => {
    const rules = new GameRules({ kings: [{ king: 'Frost', power: 'Freeze' }, { king: 'Shadow', power: 'Darkness' }] });
    const start = rules.startPosition('RNBQKBNR');
    const plain = rules.legalMoves(start).find(m => !m.power && m.from === 12 && m.to === 28)!;
    expect(plain).toBeDefined();
    expect(actionVfxOf(rules, start, plain, 'frost')).toBeNull();
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'freeze' }, 'frost')).toBe('card-freeze');
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'quake' }, 'mud')).toBe('card-earthquake');
    expect(actionVfxOf(rules, start, { ...plain, to: 12, power: 'rage' }, 'flame')).toBe('king-flame');
    expect(actionVfxOf(rules, start, { ...plain, pass: true, power: 'haste' }, 'flame')).toBeNull();
    expect(PROMOTE_STAR.extends).toBe('paper-burst');
  });

  it('keeps the plain rings when a check mark comes in', () => {
    const merged = mergeMarks({ rings: [{ square: 3 } as never], paths: [], steps: [] }, { check: 4 });
    expect(merged.check).toBe(4);
    expect(merged.rings).toHaveLength(1);
  });

  it('refuses to mount without WebGL2, so the caller falls back to the painted board', () => {
    expect(webgl2Available(undefined)).toBe(false);
    const doc = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
    expect(webgl2Available(doc)).toBe(false);
    expect(() => mountPapercraftBoard({ ownerDocument: doc } as unknown as HTMLElement)).toThrow(/WebGL2/);
  });
});
