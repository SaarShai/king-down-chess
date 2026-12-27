/** A fixed, per-tab return. Only the /next.html callback of an early signup skips game startup. */
export function earlyReturn(href: string, tab: Pick<Storage, 'getItem'>): boolean {
  const url = new URL(href);
  if (url.pathname !== '/next.html' || (!url.search && !url.hash)) return false;
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (!['code', 'sb_flow_id', 'error', 'error_code', 'error_description'].some(k => url.searchParams.has(k) || fragment.has(k))) return false;
  try { return JSON.parse(tab.getItem('kingdown.account-signin') ?? 'null')?.target === '/early'; }
  catch { return false; }
}

/** Only the account that just signed up gets a name offer on the first new Home. */
export function offerName(userId: string) {
  try { localStorage.setItem('kingdown.early-name', userId); } catch { /* The game also offers a name before a friend match. */ }
}

export async function finishEarly() {
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = 'Signing in…';
  document.body.append(status);
  try {
    const { consumeSignInReturn } = await import('../online/sign-in');
    const { AUTH_KEY } = await import('../account/session');
    const result = await consumeSignInReturn({
      entryPath: '/next.html', location, history, storage: sessionStorage, now: Date.now,
      client: async () => (await import('../account/client')).connect(AUTH_KEY, { manualCallback: true }),
    });
    if (result.status === 'signed-in' && result.route.screen === 'early') {
      offerName(result.session.userId);
      location.replace('/early');
      return;
    }
  } catch { /* The retry page never receives the provider query. */ }
  location.replace('/early#retry');
}
