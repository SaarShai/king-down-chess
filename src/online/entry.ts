import { installLocalSolo, installAccountControls } from './launch';
import { openLocalPlayer } from '../account/local';
import { accountData } from '../account/data';
import { AUTH_KEY, sessionKey } from '../account/session';
import { emailCodeForm } from '../account/email-code';
import { stagingPasswordSignInEnabled } from '../account/public-config';
import { configureRuntime } from '../account-game/host';
import { onlineClient } from './client';
import { createBrowserRuntime } from './runtime';
import { beginAccountSignIn, consumeSignInReturn, type SignInHost } from './sign-in';
import { accountPath, parseAccountRoute } from './routes';
import { readWebAccountAccess } from './account-access';
import { apiOrigin } from '../platform';
import template from '../plugin/index.html?raw';
import './page-host.css';

document.title = 'King Down';
document.body.replaceChildren();
function message(words: string, providers: readonly ('google' | 'github')[] = [], retry = false, testSignIn = false, emailCode = false) {
  document.body.replaceChildren();
  const main = document.createElement('main'); main.className = 'account-entry';
  const title = document.createElement('h1'); title.textContent = 'King Down';
  const line = document.createElement('p'); line.textContent = words; line.setAttribute('role', 'status'); main.append(title, line);
  for (const provider of providers) {
    const button = document.createElement('button'); button.textContent = `Continue with ${provider === 'google' ? 'Google' : 'GitHub'}`;
    button.onclick = async () => {
      main.querySelectorAll('button').forEach(button => { button.disabled = true; });
      try {
        const route = parseAccountRoute(new URL(location.href));
        await beginAccountSignIn(provider, route ? accountPath(route) : '/play/', signInHost);
      }
      catch (error) { line.textContent = error instanceof Error ? error.message : String(error); main.querySelectorAll('button').forEach(button => { button.disabled = false; }); }
    };
    main.append(button);
  }
  if (emailCode) main.append(emailCodeForm(getClient, words => { line.textContent = words; }, () => {
    const route = parseAccountRoute(new URL(location.href));
    location.assign(route ? accountPath(route) : '/play/');
  }));
  if (retry) {
    const button = document.createElement('button'); button.textContent = 'Try again'; button.onclick = () => location.reload(); main.append(button);
  }
  if (testSignIn && stagingPasswordSignInEnabled(import.meta.env)) {
    const form = document.createElement('form'); form.className = 'staging-sign-in';
    const heading = document.createElement('h2'); heading.textContent = 'Staging test account';
    const emailLabel = document.createElement('label'); emailLabel.textContent = 'Email';
    const email = document.createElement('input'); email.type = 'email'; email.name = 'username'; email.autocomplete = 'username'; email.required = true; emailLabel.append(email);
    const passwordLabel = document.createElement('label'); passwordLabel.textContent = 'Password';
    const password = document.createElement('input'); password.type = 'password'; password.name = 'password'; password.autocomplete = 'current-password'; password.required = true; passwordLabel.append(password);
    const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = 'Sign in to test account';
    let pending = false;
    form.onsubmit = async event => {
      event.preventDefault(); if (pending) return; pending = true;
      main.querySelectorAll('button, input').forEach(control => { (control as HTMLInputElement).disabled = true; });
      line.textContent = 'Signing in…';
      const secret = password.value; password.value = '';
      try {
        await (await getClient()).signInWithPassword(email.value, secret);
        const route = parseAccountRoute(new URL(location.href));
        location.assign(route ? accountPath(route) : '/play/');
      } catch {
        line.textContent = 'Sign-in failed. Check the email and password and try again.';
        main.querySelectorAll('button, input').forEach(control => { (control as HTMLInputElement).disabled = false; });
        pending = false; password.focus();
      }
    };
    form.append(heading, emailLabel, passwordLabel, submit); main.append(form);
  }
  const local = document.createElement('a'); local.href = '/'; local.textContent = 'Play on this device'; main.append(local);
  document.body.append(main);
  return main;
}
message('Loading your games…');
let client: Promise<import('../account/client').Client> | undefined;
const getClient = () => client ??= import('../account/client').then(({ connect }) => connect(AUTH_KEY, { manualCallback: true, github: true }));
const signInHost: SignInHost = { location, history, storage: sessionStorage, now: Date.now, client: getClient };
async function signInMessage(words: string) {
  message('Checking sign-in options…');
  try {
    const options = await (await getClient()).providers(), email = options.includes('email');
    const providers = options.filter(provider => provider === 'google' || provider === 'github');
    const any = providers.length > 0 || email;
    message(any ? words : 'Sign-in is temporarily unavailable. Try again later.', providers, !any, true, email);
  } catch { message('Sign-in options could not load. Check your connection and try again.', [], true, true); }
}
try {
  const access = await readWebAccountAccess();
  if (!access.enabled) message('Account play is temporarily unavailable. Try again later.', [], true);
  else {
    const returned = await consumeSignInReturn(signInHost), auth = await getClient();
    const session = returned.status === 'signed-in' ? returned.session : await auth.readSession();
    if (returned.status === 'retry' || !session) await signInMessage(returned.status === 'retry' ? 'Sign-in did not finish. Please try again.' : 'Sign in to play with your account.');
    else {
      await accountData(session.userId, localStorage).confirm(() => auth.readSession());
      const parsed = new DOMParser().parseFromString(template, 'text/html'); parsed.querySelectorAll('script').forEach(script => script.remove());
      document.body.replaceChildren(...Array.from(parsed.body.childNodes));
      const api = onlineClient({ origin: apiOrigin, token: async () => { const current = await auth.readSession(); return current?.userId === session.userId && sessionKey(current) === sessionKey(session) ? current.accessToken : null; } });
      openLocalPlayer();
      installLocalSolo(api, session.userId);
      const host = createBrowserRuntime(api, session.userId);
      host.onAccessLost = () => {
        const main = message('This game is not available to this account. You can open your own games.');
        const games = document.createElement('a'); games.href = '/play/'; games.textContent = 'Open your games'; main.append(games);
      };
      const reload = () => {
        host.dispose?.();
        message('This page cannot save your moves. Reload the page to continue.', [], true);
      };
      host.onSaveRefused = reload;
      configureRuntime(host);
      const logout = document.createElement('button'); logout.type = 'button'; logout.id = 'settings-logout'; logout.className = 'menu-row'; logout.textContent = 'Log out';
      const logoutError = document.createElement('p'); logoutError.setAttribute('role', 'alert'); logoutError.hidden = true; logoutError.textContent = 'Could not log out. Try again.';
      const logoutGroup = document.createElement('fieldset'); logoutGroup.className = 'group'; logoutGroup.append(logout);
      let logoutPending = false;
      logout.onclick = async () => {
        if (logoutPending) return;
        logoutPending = true; logoutGroup.disabled = true; logout.setAttribute('aria-busy', 'true'); logoutError.hidden = true;
        try {
          await auth.signOutSession(session); // A later sign-in belongs to a different screen.
          openLocalPlayer();
          // A fresh account entry drops the private screen and checks whoever is signed in now.
          location.replace('/play/');
        } catch { logoutPending = false; logoutGroup.disabled = false; logout.disabled = false; logout.removeAttribute('aria-busy'); logoutError.hidden = false; }
      };
      document.querySelector('#settings-sheet .new-game-body')!.append(logoutError, logoutGroup);
      installAccountControls(auth, session);
      await import('../account-game/runtime');
      auth.onSession(current => {
        if (current?.user.id === session.userId) {
          if (sessionKey({ userId: current.user.id, accessToken: current.access_token }) !== sessionKey(session)) reload();
          return;
        }
        host.dispose?.();
        openLocalPlayer();
        void signInMessage('Sign in to play with your account.');
      });
    }
  }
} catch (error) { message(error instanceof Error ? error.message : 'Account play could not load.', [], true); }
