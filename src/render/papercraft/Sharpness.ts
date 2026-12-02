// Character-art sharpness. 'e', the default, is the owner's pick of the ?sharp= bakeoff (2026-11-29): 3x DPR on phones,
// the GPU's most anisotropy, less paper tooth and a lower normal scale on the figure face, and in the front shader a
// local-contrast pass (a shadow lift and a midtone clarity on perceptual luma, the wide blur
// read from the alpha-weighted mips) and a 5-tap CAS. All of it runs on the GPU: no pixel work on the CPU, so a
// 768x512 animation frame uploads as fast as a rest still. ?sharp=a is the board as it was, for QA.

export type SharpMode = 'a' | 'e';
export const SHARP_MODES: readonly SharpMode[] = ['a', 'e'];

export interface Sharpness {
  mode: SharpMode;
  /** The DPR cap of the mobile tier. */
  phoneMaxDpr: number;
  /** Sprite anisotropy: the GPU's most (true) or 8. */
  maxAniso: boolean;
  /** CAS strength on the painted figure (0: no CAS taps in the shader). */
  cas: number;
  /** LOD bias of the figure colour fetch. */
  lodBias: number;
  /** Paper tooth over the painted figure (the cream border keeps 0.30). */
  figureTooth: number;
  /** Normal-map scale of the front face. */
  normalScale: number;
  /** Fine clarity: luma minus the mean of the 4 CAS taps, in the midtones (0: none). */
  fine: number;
  /** Wide clarity: luma minus the alpha-weighted mip blur `wideBias` levels up, in the midtones (0: no local contrast). */
  wide: number;
  wideBias: number;
  /** Shadow lift towards pow(L, 0.82), full below L* 0.12 and gone at L* `liftTop`. */
  lift: number;
  liftTop: number;
}

const A: Sharpness = { mode: 'a', phoneMaxDpr: 2, maxAniso: false, cas: 0, lodBias: 0, figureTooth: 0.3, normalScale: 0.55, fine: 0, wide: 0, wideBias: 0, lift: 0, liftTop: 0.5 };
// Tuned live against the approved CPU Option E shots (same game, same camera): mean luma within 0.1 of 255 and edge
// contrast within 0.2 % on a 3x phone and a 2x desktop. A negative LOD bias made the figures sharper and darker than E.
const E: Sharpness = { mode: 'e', phoneMaxDpr: 3, maxAniso: true, cas: 0.35, lodBias: 0, figureTooth: 0.12, normalScale: 0.32, fine: 0.35, wide: 0.22, wideBias: 2.2, lift: 1.1, liftTop: 0.85 };

/** The sharpness of a query string: 'a' for ?sharp=a, else 'e'. */
export function resolveSharpness(search = ''): Sharpness {
  return { ...(new URLSearchParams(search).get('sharp') === 'a' ? A : E) };
}

/** The sharpness of this page (outside a browser: 'e'). */
export const detectSharpness = (): Sharpness => resolveSharpness(globalThis.location?.search ?? '');
