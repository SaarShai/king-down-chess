/**
 * Settings → Account uses the web providers the service enables, sign-out, deletion and cloud saves.
 * main.ts loads this after the board is drawn; the Supabase client loads only for a sign-in or a
 * saved session. Without a network, or without an account, the game plays exactly as before.
 * The server status enables "Disconnect Muse" (migration 0024).
 */
import { Sync, stamp, type SavedGameAccess, type Section } from './sync';
import type { Client, Provider, SignInOption } from './client';
import { emailCodeForm, forgetEmailCode } from './email-code';
import { browserHint, socialBrowser, webWays } from './web-ways';
import { AUTH_KEY, sessionKey, type AccountSession } from './session';
import { canWriteLocal, openLocalPlayer } from './local';
import { apiOrigin, inApp } from '../platform';
import { readWebAccountAccess } from '../online/account-access';
export type User = { name: string; provider: string };
type AuthUser = { user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> };

const PROVIDERS: [Provider, string][] = [['apple', 'Apple'], ['google', 'Google'], ['github', 'GitHub'], ['facebook', 'Facebook']];
/** Each service's own mark, as its sign-in branding rules ask (Google's sits on white). */
const LOGO: Record<Provider, string> = {
  apple: '<svg class="logo" aria-hidden="true" viewBox="0 0 384 512" fill="currentColor"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.5 4 272.6q0 39 14.2 80.6c12.7 36.7 58.3 126.7 105.9 125.2 24.9-.6 42.5-17.7 75-17.7 31.5 0 47.8 17.7 75.6 17.7 48-1 89.3-82.8 101.4-119.6-64.4-30.4-57.4-88.4-57.4-90.1Zm-56.1-164.2c26.9-31.8 24.5-60.8 23.7-71.2-23.8 1.4-51.3 16.2-67 34.3-17.3 19.6-27.5 43.8-25.3 71 25.7 2 49.2-11.2 68.6-34.1Z"/></svg>',
  google: '<svg class="logo logo-google" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  github: '<svg class="logo" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>',
  facebook: '<svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#0866FF" d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07z"/></svg>',
};
const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Name and provider from what the sign-in service sent. Its picture is not read: no page of the game loads it. */
export function userOf(u: AuthUser | null | undefined): User | null {
  if (!u) return null;
  // The Auth API lets anyone set the metadata of an email account, so only a social service's is used.
  const m = u.app_metadata?.provider === 'email' ? {} : u.user_metadata ?? {};
  return {
    name: text(m.full_name) ?? text(m.name) ?? text(m.user_name) ?? 'Player',
    provider: String(u.app_metadata?.provider ?? ''),
  };
}

/** The Account section's content. The name comes from outside the game, so it is escaped. */
export function accountHtml(user: User | null, available: readonly SignInOption[] = [], muse = false, newDeletion = false): string {
  // The app's own page path opens nothing there (capacitor://localhost); its stage's site opens in the system browser.
  const links = `<p class="account-links"><a href="${apiOrigin}/privacy.html" target="_blank" rel="noopener">Privacy</a>`
    + `<a href="${apiOrigin}/terms.html" target="_blank" rel="noopener">Terms</a></p>`;
  if (!user) {
    const ways = webWays(available);
    return '<p>' + (socialBrowser() && available.includes('email') ? browserHint : 'Sign in to save your games on every device.') + '</p>'
      + PROVIDERS.filter(([p]) => ways.includes(p))
        .map(([p, name]) => `<button type="button" data-provider="${p}">${LOGO[p]}<span>${p === 'apple' ? 'Sign in with' : 'Continue with'} ${name}</span></button>`).join('')
      + `<small>${available.includes('email') ? 'With an email code, we get only your email address and an account number. Google and GitHub also send your name and picture.' : 'We get only your name, picture, email address and an account number.'} Other players never see your email.</small>`
      + links;
  }
  const via = user.provider === 'email' ? 'email' : PROVIDERS.find(([p]) => p === user.provider)?.[1];
  return '<div class="account-who">'
    + `<div><b>${esc(user.name)}</b>${via ? `<small>Signed in with ${via}</small>` : ''}</div></div>`
    + '<small>Your settings, lessons and saved game are kept with your account.</small>'
    + '<button type="button" data-act="sign-out">Sign out</button>'
    + (muse ? '<button type="button" class="quiet" data-act="disconnect-muse">Disconnect Muse</button>' : '')
    + (newDeletion ? '<a class="menu-row" href="/next.html#you">Delete my account</a>' : '<button type="button" class="quiet" data-act="delete">Delete my account</button>')
    + links;
}

let sync: Sync | null = null;

/** The game saved something (screen/play.ts save; main.ts once at load): note what changed, and send it soon when signed in. */
export function changed(): void {
  try { if (sync) sync.changed(); else if (canWriteLocal(localStorage)) stamp(localStorage); } catch { /* storage blocked: nothing to sync */ }
}

/** Draws the Account section and starts the cloud save; `onApply` gets the sections the account had newer. */
export function startAccount(onApply: (down: Section[], switched?: boolean) => void, savedGame: SavedGameAccess): void {
  const $ = (id: string) => document.getElementById(id)!;
  const body = $('account-body'), note = $('account-note'), ask = $('delete-account') as HTMLDialogElement;
  const params = new URLSearchParams(location.search);
  let client: Promise<Client> | null = null, user: User | null = null, userId = '', lastPull = 0;
  let shown: AccountSession | null = null, deleting: AccountSession | null = null;
  let muse = false;
  // The session in storage now (the client delivers only events that match it).
  const storedSession = (): AccountSession | null => {
    try {
      const s = JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null');
      return typeof s?.user?.id === 'string' && typeof s.access_token === 'string' ? { userId: s.user.id, accessToken: s.access_token } : null;
    } catch { return null; }
  };
  const same = (a: AccountSession | null, b: AccountSession | null): boolean => a && b ? sessionKey(a) === sessionKey(b) : a === b;
  // After a reply: the screen or the storage already holds another session, whose own auth event sets up its screen and cloud save.
  const later = (expected: AccountSession | null): boolean => [shown, storedSession()].some(s => s !== null && !same(s, expected));
  let providers: SignInOption[] = [], checkingProviders = false;
  let emailForm: HTMLFormElement | null = null;
  // A signed-out note (a refused sign-in, sign-out, deletion) that the next provider check shows again once.
  let keptNote = '';
  const say = (t: string): void => { note.textContent = t; };
  const keep = (t: string): void => { keptNote = t; say(t); };
  const render = (): void => {
    const hadFocus = body.contains(document.activeElement);
    body.innerHTML = accountHtml(user, providers, muse, inApp);
    // One form across redraws, so a code on its way keeps its step and typed address.
    if (user) { emailForm = null; forgetEmailCode(); }
    else if (providers.includes('email')) {
      const first = socialBrowser() && body.querySelector('button');
      (first || body.querySelector('small')!).before(emailForm ??= emailCodeForm(load, say));
    }
    if (!user && !checkingProviders && !providers.length) body.insertAdjacentHTML('beforeend', '<button type="button" data-act="retry-signin">Try again</button>');
    body.querySelector('img')?.addEventListener('error', e => (e.target as HTMLElement).remove());
    if (hadFocus) body.querySelector('button')?.focus();
  };
  const selectPlayer = () => {
    if (openLocalPlayer()) onApply(['settings', 'lessons', 'saved_game'], true);
  };
  const load = (): Promise<Client> => client ??= import('./client').then(m => {
    const c = m.connect(AUTH_KEY, { github: true, apple: !inApp });
    c.onSession(s => {
      user = userOf(s?.user);
      shown = s ? { userId: s.user.id, accessToken: s.access_token } : null;
      if (user) say('');
      render();
      selectPlayer(); // Clear the last board even when a new player's local copy cannot open.
      if ((s?.user.id ?? '') === userId) return;
      sync?.stop();
      sync = null;
      userId = s?.user.id ?? '';
      if (s) { sync = new Sync(localStorage, c.remote(s.user.id), onApply, savedGame); lastPull = Date.now(); void sync.pull(); }
    });
    return c;
  }, e => { client = null; throw e; }); // offline before this part was cached: a later tap tries again
  async function refreshProviders(): Promise<void> {
    if (user || checkingProviders) return;
    checkingProviders = true; providers = []; render(); say('Checking sign-in options…');
    try {
      const enabled = await (await load()).providers();
      if (user) return;
      providers = webWays(enabled);
      say(providers.length ? keptNote : 'Sign-in is temporarily unavailable. Try again later.');
      if (providers.length) keptNote = '';
    } catch { if (!user) say('Sign-in options could not load. Check your connection and try again.'); }
    finally { checkingProviders = false; render(); }
  }
  document.querySelector('[data-go="account"]')!.addEventListener('click', () => {
    void refreshProviders();
    void readWebAccountAccess({ muse: true }).then(status => {
      const enabled = status.muse === true;
      if (muse === enabled) return;
      muse = enabled; render();
    });
  });

  // Back from the sign-in page. A refusal or a cancel leaves error fields in the address: clear them.
  if (params.has('error') || location.hash.includes('error')) {
    keep('Sign-in did not finish. Please try again.');
    const url = new URL(location.href);
    for (const k of ['error', 'error_code', 'error_description', 'sb_flow_id']) url.searchParams.delete(k);
    if (url.hash.includes('error')) url.hash = '';
    history.replaceState(history.state, '', url.href);
  }
  let stored: unknown = null;
  try { stored = JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null'); } catch { /* none */ }
  user = userOf((stored as { user?: AuthUser } | null)?.user);
  shown = storedSession(); // The first screen and its Sign out target come from the same record.
  render();
  $('account').hidden = false;
  if (user || params.has('code')) void load().catch(() => {});

  body.addEventListener('click', async e => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    const provider = b.dataset.provider as Provider | undefined;
    if (b.dataset.act === 'retry-signin') { void refreshProviders(); }
    else if (provider) {
      say(`Opening ${PROVIDERS.find(([p]) => p === provider)?.[1]}…`);
      try { await (await load()).signIn(provider); } catch { say('Could not reach the sign-in service. Check your connection and try again.'); }
    } else if (b.dataset.act === 'sign-out') {
      // Bind sign-out to the session on screen now: another tab can sign in during the waits below.
      const expected = shown;
      // The last changes go up first (waiting 3 s at most), so the account's copy has them.
      await Promise.race([sync?.flush(), new Promise(r => setTimeout(r, 3000))]);
      try { if (expected) await (await load()).signOutSession(expected); }
      catch { keep('Could not finish sign-out. Check your connection and try again.'); return; }
      if (later(expected)) return;
      sync?.stop(); sync = null; userId = ''; user = null; shown = null;
      selectPlayer(); render();
      keep('Signed out. Your games stay on this device.');
      await refreshProviders();
    } else if (muse && b.dataset.act === 'disconnect-muse') {
      if (window.top !== window.self) return say('Open King Down in its own tab to disconnect Muse.');
      if (!confirm('Disconnect Muse? Muse can no longer use your account, and we delete the games you started in Muse.')) return;
      say('Disconnecting Muse…');
      try {
        const deleted = await (await load()).disconnectMuse(shown ?? undefined);
        say(deleted === null ? 'Could not disconnect Muse. Try again later.' : 'Muse is disconnected. We deleted the games you started in Muse.');
      } catch { say('Could not disconnect Muse. Check your connection and try again.'); }
    } else if (b.dataset.act === 'delete') {
      // Inside another site's frame, a click may not be the player's own (clickjacking).
      if (window.top !== window.self) return say('Open King Down in its own tab to delete your account.');
      deleting = shown; // The account on screen when the dialog opens: another tab can sign in while it is open.
      ask.returnValue = '';
      ask.showModal();
    }
  });
  ask.addEventListener('close', async () => {
    if (ask.returnValue !== 'delete') return;
    const expected = deleting; deleting = null;
    if (!expected || !same(shown, expected)) return say('The account on this page changed. Open Delete my account again.');
    say('Deleting your account…');
    try {
      await (await load()).deleteAccount(expected);
      if (later(expected)) return;
      sync?.stop(); sync = null; userId = ''; user = null; shown = null;
      selectPlayer(); render();
      keep('We delete your account in seven days. To keep it, sign in again before then. Your games stay on this device.');
    } catch { say('Could not delete your account. Check your connection and try again.'); }
  });
  addEventListener('online', () => { if (sync) void sync.flush(); else if (user) void load().catch(() => {}); });
  document.addEventListener('visibilitychange', () => {
    if (!sync) return;
    if (document.visibilityState === 'hidden') void sync.flush();
    else if (Date.now() - lastPull > 30_000) { lastPull = Date.now(); void sync.pull(); } // played on another device meanwhile?
  });
}
