import type { SignInOption } from './providers';

/** Google blocks embedded web views. Keep email first in the affected social browsers. */
export function socialBrowser(agent = globalThis.navigator?.userAgent ?? ''): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|TikTok|musical_ly|BytedanceWebview|Aweme/i.test(agent);
}

export function webWays(enabled: readonly SignInOption[], embedded = socialBrowser()): SignInOption[] {
  // The service can advertise Facebook while its app is still limited to developers.
  if (!embedded) return enabled.filter(way => way !== 'facebook');
  return (['email', 'apple', 'github'] as const).filter(way => enabled.includes(way));
}
export const browserHint = 'Google needs a browser. Use email here.';
