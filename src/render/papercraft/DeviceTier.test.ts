import { describe, expect, it } from 'vitest';
import { detectTier, isIOS, isMobileEnv, readDeviceEnv, resolveDeviceProfile } from './DeviceTier';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const desktop = { userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0, viewportWidth: 960, viewportHeight: 1020, devicePixelRatio: 1 };

describe('resolveDeviceProfile', () => {
  it('gives a desktop PCSS profile without the lens (a clear canvas, like the phone)', () => {
    expect(resolveDeviceProfile(desktop)).toEqual({ tier: 'desktop', shadows: 'pcss', shadowMapSize: 2048, lensPost: false, maxDpr: 2, pcssBlockerSamples: 12, pcssFilterSamples: 16 });
  });

  it('uses a 4096 shadow map on a high-DPI wide screen only', () => {
    expect(resolveDeviceProfile({ ...desktop, devicePixelRatio: 2, viewportWidth: 1728 }).shadowMapSize).toBe(4096);
    expect(resolveDeviceProfile({ ...desktop, devicePixelRatio: 2, viewportWidth: 1280 }).shadowMapSize).toBe(2048);
    expect(resolveDeviceProfile({ ...desktop, devicePixelRatio: 1, viewportWidth: 2560 }).shadowMapSize).toBe(2048);
  });

  it('gives phones PCF, no lens, a 2048 shadow map and a 3x DPR cap', () => {
    const p = resolveDeviceProfile({ userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5, viewportWidth: 390, viewportHeight: 844, devicePixelRatio: 3 });
    expect(p).toEqual({ tier: 'mobile', shadows: 'pcf', shadowMapSize: 2048, lensPost: false, maxDpr: 3, pcssBlockerSamples: 8, pcssFilterSamples: 12 });
  });

  it('lets a 3x phone draw native pixels (sharpness E); ?sharp=a keeps 2; the desktop cap stays 2', () => {
    const phone = { userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5, viewportWidth: 390, viewportHeight: 844, devicePixelRatio: 3 };
    expect(resolveDeviceProfile(phone).maxDpr).toBe(3);
    expect(resolveDeviceProfile({ ...phone, search: '?sharp=e' }).maxDpr).toBe(3);
    expect(resolveDeviceProfile({ ...phone, search: '?sharp=a' }).maxDpr).toBe(2);
    expect(resolveDeviceProfile(desktop).maxDpr).toBe(2);
    expect(resolveDeviceProfile({ ...desktop, search: '?sharp=a' }).maxDpr).toBe(2);
  });

  it('treats Android, iPadOS-as-Mac, narrow viewports and coarse touch as mobile', () => {
    expect(isMobileEnv({ userAgent: ANDROID, viewportWidth: 412 })).toBe(true);
    expect(isIOS({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isMobileEnv({ ...desktop, viewportWidth: 500 })).toBe(true);
    expect(isMobileEnv({ ...desktop, viewportWidth: 501 })).toBe(false);
    expect(isMobileEnv({ ...desktop, platform: 'Win32', userAgent: 'Windows', maxTouchPoints: 10 })).toBe(true);
    expect(isMobileEnv({ ...desktop, platform: 'Win32', userAgent: 'Windows', maxTouchPoints: 10, coarsePointer: false })).toBe(false);
  });

  it.each([
    { viewportWidth: 1440, devicePixelRatio: 2, shadows: 'pcss', shadowMapSize: 4096 },
    { viewportWidth: 390, devicePixelRatio: 3, shadows: 'pcf', shadowMapSize: 2048 },
  ])('keeps native sharpness and static shadows at $viewportWidth px with reduced motion', ({ viewportWidth, devicePixelRatio, shadows, shadowMapSize }) => {
    const env = { ...desktop, viewportWidth, devicePixelRatio };
    const reduced = resolveDeviceProfile({ ...env, reducedMotion: true });
    expect(reduced).toEqual(resolveDeviceProfile(env));
    expect(reduced).toMatchObject({ maxDpr: devicePixelRatio, shadows, shadowMapSize });
  });

  it('falls back to low without WebGL2', () => {
    const low = { tier: 'low', shadows: 'contact', shadowMapSize: 0, lensPost: false, maxDpr: 1.5 };
    expect(resolveDeviceProfile({ ...desktop, webgl2: false })).toMatchObject(low);
    expect(detectTier({})).toBe('desktop');
  });

  it('honours ?tier, ?shadows and ?dof overrides', () => {
    expect(resolveDeviceProfile({ ...desktop, search: '?tier=low' }).tier).toBe('low');
    expect(resolveDeviceProfile({ ...desktop, search: '?tier=mobile' })).toMatchObject({ tier: 'mobile', shadows: 'pcf' });
    expect(resolveDeviceProfile({ userAgent: IPHONE, search: '?tier=desktop' })).toMatchObject({ tier: 'desktop', shadows: 'pcss', lensPost: false });
    expect(resolveDeviceProfile({ ...desktop, search: '?shadows=contact' })).toMatchObject({ shadows: 'contact', shadowMapSize: 0 });
    expect(resolveDeviceProfile({ ...desktop, search: '?tier=low&shadows=pcf' })).toMatchObject({ tier: 'low', shadows: 'pcf', shadowMapSize: 2048 });
    expect(resolveDeviceProfile({ ...desktop, search: '?dof=0' }).lensPost).toBe(false);
    expect(resolveDeviceProfile({ ...desktop, search: '?dof=1' }).lensPost).toBe(true);
    expect(resolveDeviceProfile({ userAgent: IPHONE, search: '?dof=1' }).lensPost).toBe(true);
    expect(resolveDeviceProfile({ ...desktop, search: '?tier=bogus&shadows=rtx' })).toMatchObject({ tier: 'desktop', shadows: 'pcss' });
  });

  it('returns a fresh object each call', () => {
    const a = resolveDeviceProfile(desktop);
    a.maxDpr = 9;
    expect(resolveDeviceProfile(desktop).maxDpr).toBe(2);
  });

  it('reads an empty env outside a browser', () => {
    expect(readDeviceEnv(undefined)).toEqual({});
  });
});
