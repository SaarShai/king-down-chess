import { describe, expect, it } from 'vitest';
import { resolveSharpness } from './Sharpness';
import { frontMap, SpriteTextureCache } from './AnimatedPaperPiece';

describe('resolveSharpness', () => {
  it('ships Option E by default and for any ?sharp= but a', () => {
    for (const q of ['', '?sharp=', '?sharp=e', '?sharp=b', '?sharp=zz']) {
      expect(resolveSharpness(q)).toEqual({ mode: 'e', phoneMaxDpr: 3, maxAniso: true, cas: 0.35, lodBias: 0, figureTooth: 0.12, normalScale: 0.32,
        fine: 0.35, wide: 0.22, wideBias: 2.2, lift: 1.1, liftTop: 0.85 });
    }
  });
  it('keeps ?sharp=a as the board as it was', () => {
    expect(resolveSharpness('?sharp=a')).toMatchObject({ mode: 'a', phoneMaxDpr: 2, maxAniso: false, cas: 0, figureTooth: 0.3, normalScale: 0.55, wide: 0, lift: 0 });
  });
});

describe('the front shader', () => {
  it('keeps the baseline chunk as it is under ?sharp=a', () => {
    const a = frontMap(resolveSharpness('?sharp=a'));
    expect(a).not.toMatch(/dFdx|casCol|kdLum/);
    expect(a).toContain('texture2D( map, vMapUv );');
    expect(a).toContain('uTooth );');
  });
  it('does Option E on the GPU: CAS, local contrast from the alpha-weighted mips, shadow lift and figure tooth', () => {
    const e = frontMap(resolveSharpness());
    expect(e).toContain('mix( 8.0, 5.0, 0.350 )');
    expect(e).toContain('texture2D( map, vMapUv, 2.200 )');                // the wide blur: a coarser mip, rgb / a
    expect(e).toContain('dot( tB.rgb, kdLum ) / tB.a');
    expect(e).toContain('smoothstep( 0.12, 0.850, y )');
    expect(e).toContain('pow( max( y2, 0.0 ), 0.82 )');
    expect(e).not.toMatch(/step\( 0\.5, spr\.a \)/);                       // the paint only, with a soft gate: no stair step at the cut
    expect(e).toContain('mix( uTooth, 0.120, inside )');
    expect(e).toContain('vec4 spr = texture2D( map, vMapUv );');            // no LOD bias at the tuned constants
    expect(e.indexOf('casCol')).toBeLessThan(e.indexOf('kdLum'));           // CAS on the painted colour, then the contrast
  });
  it('gives frameless cards (the phone and desktop default) the same Option E pass', () => {
    const e = frontMap(resolveSharpness(), true);
    for (const part of ['casCol', 'kdLum', 'texture2D( map, vMapUv, 2.200 )', 'mix( uTooth, 0.120, inside )']) expect(e).toContain(part);
  });
});

describe('the sprite upload', () => {
  it('does no pixel work on the CPU: the frame image is the texture image, with GPU mips', () => {
    const cache = new SpriteTextureCache();
    const img = { width: 768, height: 512, naturalWidth: 768, naturalHeight: 512 };
    const e = cache.add('/a.webp', img as never);
    expect(e.texture.image).toBe(img);
    expect(e.texture.mipmaps).toEqual([]);
    expect(e.texture.generateMipmaps).toBe(true);
    expect(cache.timing.frames).toBe(1);
  });
});
