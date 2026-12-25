import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { accountHtml, userOf } from './account';

const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(m => m[1].replace(/<[^>]*>/g, ''));

describe('Settings → Account', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
  it('signed out: the reason to sign in, Google and GitHub, and the privacy and terms links', () => {
    const html = accountHtml(null, false, ['google', 'github']);
    expect(html).toContain('Sign in to save your games on every device');
    expect(buttons(html)).toEqual(['Continue with Google', 'Continue with GitHub']);
    expect(html).toContain('href="/privacy.html"');
    expect(html).toContain('href="/terms.html"');
  });

  it('the app links to its stage site, because its own page path opens nothing there', async () => {
    vi.stubGlobal('location', new URL('capacitor://localhost/')); vi.stubEnv('VITE_KINGDOWN_STAGE', ''); vi.resetModules();
    const html = (await import('./account')).accountHtml(null, false, ['email']);
    expect(html).toContain('href="https://kingdown.dev/privacy.html"');
    expect(html).toContain('href="https://kingdown.dev/terms.html"');
  });

  it('Facebook shows only with its flag', () => {
    expect(buttons(accountHtml(null, true, ['google', 'github', 'facebook']))).toEqual(['Continue with Google', 'Continue with GitHub', 'Continue with Facebook']);
    expect(buttons(accountHtml(null, false, ['google', 'github', 'facebook']))).toEqual(['Continue with Google', 'Continue with GitHub']);
    expect(buttons(accountHtml(null, true, ['github']))).toEqual(['Continue with GitHub']);
  });

  it('signed in with an email code: says so, with the default name', () => {
    const user = userOf({ app_metadata: { provider: 'email' }, user_metadata: {} });
    expect(user).toEqual({ name: 'Player', avatar: null, provider: 'email' });
    expect(accountHtml(user, false)).toContain('Signed in with email');
  });

  it('shows Disconnect Muse only when signed in, in a build that serves the Muse connector', () => {
    const user = userOf({ app_metadata: { provider: 'email' }, user_metadata: {} });
    expect(buttons(accountHtml(user, false, [], true))).toEqual(['Sign out', 'Disconnect Muse', 'Delete my account']);
    expect(buttons(accountHtml(user, false, [], false))).toEqual(['Sign out', 'Delete my account']);
    expect(buttons(accountHtml(null, false, ['github'], true))).toEqual(['Continue with GitHub']);
    // The test build is not a staging build, so the default leaves the button out.
    expect(buttons(accountHtml(user, false))).not.toContain('Disconnect Muse');
  });

  it('ignores a name and picture that a stranger set on an email account', () => {
    expect(userOf({ app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Any text', avatar_url: 'https://evil.example/x.png' } })).toEqual({ name: 'Player', avatar: null, provider: 'email' });
  });

  it('says what an email code gives only when email is on', () => {
    expect(accountHtml(null, false, ['github', 'email'])).toContain('With an email code, we get only your email address');
    expect(accountHtml(null, false, ['github'])).toContain('We get only your name, picture');
  });

  it('email is no provider button', () => {
    expect(buttons(accountHtml(null, false, ['github', 'email']))).toEqual(['Continue with GitHub']);
  });

  it('shows no provider before settings load, or when all are disabled', () => {
    expect(buttons(accountHtml(null, false))).toEqual([]);
    expect(buttons(accountHtml(null, true, []))).toEqual([]);
  });

  it('signed in: picture, name, Sign out and Delete my account', () => {
    const html = accountHtml({ name: 'Ada Lovelace', avatar: 'https://g.example/ada.png', provider: 'google' }, false);
    expect(html).toContain('<img src="https://g.example/ada.png" alt=""');
    expect(html).toContain('<b>Ada Lovelace</b>');
    expect(html).toContain('Signed in with Google');
    expect(buttons(html)).toEqual(['Sign out', 'Delete my account']);
    expect(html).not.toContain('Continue with');
    expect(html).toContain('href="/privacy.html"');
  });

  it('a name from the sign-in service cannot inject markup', () => {
    const html = accountHtml({ name: '<img src=x onerror=alert(1)>', avatar: 'https://a/"onload="x', provider: 'github' }, false);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&#60;img src=x onerror=alert(1)&#62;');
    expect(html).not.toContain('"onload="');
  });

  it('reads the name and picture Google and GitHub send, and drops a picture that is not https', () => {
    expect(userOf({ user_metadata: { full_name: 'Ada', name: 'A', picture: 'https://lh3.googleusercontent.com/a/p=s96-c' }, app_metadata: { provider: 'google' } }))
      .toEqual({ name: 'Ada', avatar: 'https://lh3.googleusercontent.com/a/p=s96-c', provider: 'google' });
    expect(userOf({ user_metadata: { user_name: 'octo', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' }, app_metadata: { provider: 'github' } }))
      .toEqual({ name: 'octo', avatar: 'https://avatars.githubusercontent.com/u/1?v=4', provider: 'github' });
    expect(userOf({ user_metadata: { avatar_url: 'javascript:alert(1)' } })).toEqual({ name: 'Player', avatar: null, provider: '' });
    expect(userOf(null)).toBeNull();
  });

  it('drops a picture from any other host, because the page of another player would load it', () => {
    const avatar = (avatar_url: string) => userOf({ user_metadata: { avatar_url }, app_metadata: { provider: 'google' } })?.avatar;
    for (const url of ['https://lh4.googleusercontent.com/a/p', 'https://avatars1.githubusercontent.com/u/1', 'https://platform-lookaside.fbsbx.com/platform/profilepic/?asid=1']) expect(avatar(url), url).toBe(url);
    for (const url of ['https://tracker.example/p.png', 'http://lh3.googleusercontent.com/a/p', '//lh3.googleusercontent.com/a/p', 'https://lh3.googleusercontent.com',
      'https://lh3.googleusercontent.com.tracker.example/p.png', 'https://lh3.googleusercontent.com@tracker.example/p.png', 'https://lh3.googleusercontent.com:8443/p.png',
      'https://lh3.googleusercontent.com\\@tracker.example/p.png', 'https://tracker.example/https://lh3.googleusercontent.com/p.png', 'https://lh3xgoogleusercontent.com/p.png',
      'https://1.2.3.4.bc.googleusercontent.com/p.png', 'https://storage.googleusercontent.com/p.png', 'https://raw.githubusercontent.com/a/b/p.png', 'https://scontent.xx.fbcdn.net/p.png'])
      expect(avatar(url), url).toBeNull();
  });
});

describe('no secrets in what the browser gets', () => {
  // Built from parts, so this file does not match itself.
  const patterns = [
    new RegExp('sb_' + 'secret_'), // Supabase secret key
    new RegExp('service' + '_role'), // Supabase legacy secret (JWT role)
    new RegExp('GOC' + 'SPX-'), // Google OAuth client secret
    new RegExp('client' + '_secret', 'i'),
    new RegExp('gh[opsu]' + '_[A-Za-z0-9]{30,}'), // GitHub tokens
    new RegExp('eyJ[\\w-]{10,}\\.eyJ' + '[\\w-]{10,}\\.'), // any JWT (the publishable key is not one)
    new RegExp('(app|client)[_ ]?secret["\'\\s:=]+[0-9a-f]{32}', 'i'), // Facebook / GitHub app secret
  ];
  const text = /\.(ts|mjs|js|json|html|css|txt|md|webmanifest|svg)$/;
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : text.test(n) ? [p] : [];
  });
  it('no file under src/ or public/ holds a secret key or an OAuth secret', () => {
    const files = [...walk('src'), ...walk('public')];
    expect(files.length).toBeGreaterThan(50);
    const hits = files.flatMap(f => { const s = readFileSync(f, 'utf8'); return patterns.filter(p => p.test(s)).map(p => `${f}: ${p}`); });
    expect(hits).toEqual([]);
  });
});

it('the launch app local board links to the new deletion control; the default keeps its old control', () => {
  const user = userOf({ app_metadata: { provider: 'email' }, user_metadata: {} });
  const app = accountHtml(user, false, [], false, true), old = accountHtml(user, false);
  expect(app).toContain('<a class="menu-row" href="/next.html#you">Delete my account</a>');
  expect(app).not.toContain('data-act="delete"');
  expect(old).toContain('data-act="delete"'); expect(old).not.toContain('/next.html#you');
  const source = readFileSync(new URL('./account.ts', import.meta.url), 'utf8');
  expect(source).toContain('accountHtml(user, facebook, providers, muse, inApp);');
});
