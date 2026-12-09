import type { DeviceProfile, QualityTier, ShadowTier } from './types';
import { resolveSharpness } from './Sharpness';

/** What the profile is picked from. Pure data, so resolveDeviceProfile runs in Node (no WebGL, no window). */
export interface DeviceEnv {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  /** false when the main pointer is fine (a mouse): a touch laptop then stays desktop. */
  coarsePointer?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  devicePixelRatio?: number;
  reducedMotion?: boolean;
  /** false when the browser has no WebGL2 context. */
  webgl2?: boolean;
  /** location.search, for ?tier= ?shadows= ?dof= overrides. */
  search?: string;
}

export const PHONE_MAX_WIDTH = 500;

const PROFILES: Record<QualityTier, DeviceProfile> = {
  desktop: { tier: 'desktop', shadows: 'pcss', shadowMapSize: 2048, lensPost: false, maxDpr: 2, pcssBlockerSamples: 12, pcssFilterSamples: 16 },
  mobile: { tier: 'mobile', shadows: 'pcf', shadowMapSize: 2048, lensPost: false, maxDpr: 2, pcssBlockerSamples: 8, pcssFilterSamples: 12 },
  low: { tier: 'low', shadows: 'contact', shadowMapSize: 0, lensPost: false, maxDpr: 1.5, pcssBlockerSamples: 8, pcssFilterSamples: 12 },
};

const TIERS: readonly QualityTier[] = ['desktop', 'mobile', 'low'];
const SHADOWS: readonly ShadowTier[] = ['pcss', 'pcf', 'contact'];

/** iPhone, iPod, iPad, and iPadOS that reports itself as a Mac with touch. */
export function isIOS(env: DeviceEnv): boolean {
  const ua = env.userAgent ?? '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Mac/i.test(env.platform ?? ua) && (env.maxTouchPoints ?? 0) > 1;
}

/** A phone-class device: iOS, Android, a narrow viewport (<= 500 px) or a touch-first screen. */
export function isMobileEnv(env: DeviceEnv): boolean {
  if (isIOS(env) || /Android|Mobile/i.test(env.userAgent ?? '')) return true;
  if ((env.viewportWidth ?? Infinity) <= PHONE_MAX_WIDTH) return true;
  return (env.maxTouchPoints ?? 0) > 0 && env.coarsePointer !== false;
}

/** Pick rendering quality from the device. The scene handles its motion preference separately. */
export function detectTier(env: DeviceEnv): QualityTier {
  if (env.webgl2 === false) return 'low';
  return isMobileEnv(env) ? 'mobile' : 'desktop';
}

/** The render profile for a device: tier defaults, then the ?tier= ?shadows= ?dof= query overrides. */
export function resolveDeviceProfile(env: DeviceEnv = {}): DeviceProfile {
  const q = new URLSearchParams(env.search ?? '');
  const forced = q.get('tier') as QualityTier | null;
  const tier = forced && TIERS.includes(forced) ? forced : detectTier(env);
  const p: DeviceProfile = { ...PROFILES[tier] };
  // A high-DPI wide desktop screen has the fill rate and the pixels for a 4K shadow map.
  if (tier === 'desktop' && (env.devicePixelRatio ?? 1) >= 2 && (env.viewportWidth ?? 0) >= 1440) p.shadowMapSize = 4096;

  const shadows = q.get('shadows') as ShadowTier | null;
  if (shadows && SHADOWS.includes(shadows)) {
    p.shadows = shadows;
    if (shadows === 'contact') p.shadowMapSize = 0;
    else if (p.shadowMapSize === 0) p.shadowMapSize = 2048;
  }
  // sharpness E: a 3x phone draws its native pixels (the board draws nothing at rest); ?sharp=a keeps 2
  if (tier === 'mobile') p.maxDpr = resolveSharpness(env.search).phoneMaxDpr;
  const dof = q.get('dof');
  if (dof === '0') p.lensPost = false;
  else if (dof === '1') p.lensPost = true;
  return p;
}

/** Read the live browser into a DeviceEnv (safe outside a browser: returns {}). */
export function readDeviceEnv(win: (Window & typeof globalThis) | undefined = globalThis.window): DeviceEnv {
  if (!win) return {};
  const nav = win.navigator;
  const mq = (query: string): boolean | undefined => (typeof win.matchMedia === 'function' ? win.matchMedia(query).matches : undefined);
  return {
    userAgent: nav?.userAgent,
    platform: nav?.platform,
    maxTouchPoints: nav?.maxTouchPoints,
    coarsePointer: mq('(pointer: coarse)'),
    viewportWidth: win.innerWidth,
    viewportHeight: win.innerHeight,
    devicePixelRatio: win.devicePixelRatio,
    reducedMotion: mq('(prefers-reduced-motion: reduce)') ?? false,
    webgl2: typeof win.WebGL2RenderingContext !== 'undefined',
    search: win.location?.search,
  };
}

/** The profile for this browser. */
export function detectDeviceProfile(win?: Window & typeof globalThis): DeviceProfile {
  return resolveDeviceProfile(readDeviceEnv(win));
}
