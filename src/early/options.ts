import type { SignInOption } from '../account/providers';

export function embeddedBrowser(agent: string) {
  // An Android web view names itself. A web view on an iPhone has no Safari token.
  return /; wv\)/.test(agent) || /iPhone|iPad|iPod/.test(agent) && /Mobile\//.test(agent) && !/Safari\//.test(agent)
    || /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|TikTok|musical_ly|BytedanceWebview|Aweme/i.test(agent);
}

/** Keep the keyboard and visual order identical. A browser embedded in another app cannot open Google. */
export function options(enabled: readonly SignInOption[], apple: boolean, embedded: boolean, facebook = true): SignInOption[] {
  const order: SignInOption[] = embedded ? ['email', 'apple', 'facebook', 'github'] : ['google', 'apple', 'facebook', 'github', 'email'];
  const shown = order.filter(way =>
    enabled.includes(way) && (way !== 'apple' || apple) && (way !== 'facebook' || facebook)
  );
  if (!embedded && !shown.includes('google') && shown.includes('email')) return ['email', ...shown.filter(w => w !== 'email')];
  return shown;
}
