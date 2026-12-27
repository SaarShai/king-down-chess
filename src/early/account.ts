import { offerName } from './return';
import type { Client, SignInOption } from '../account/client';
import { appleSignInEnabled } from '../account/apple';
import { emailCodeForm, forgetEmailCode } from '../account/email-code';
import { AUTH_KEY } from '../account/session';
import { beginAccountSignIn, cancelAccountSignIn, EARLY_SIGN_IN, type SignInHost } from '../online/sign-in';
import { embeddedBrowser, options } from './options';

const gate = document.querySelector<HTMLElement>('.gate')!;
const open = gate.dataset.signup === 'on';
const facebook = gate.dataset.facebook !== 'off';
const ways = document.querySelector<HTMLElement>('#ways')!;
const row = document.querySelector<HTMLElement>('#options')!;
const buttons = Array.from(row.querySelectorAll('button'));
const welcome = document.querySelector<HTMLElement>('#welcome')!;
const greeting = welcome.textContent;
const play = document.querySelector<HTMLElement>('#play')!;
const dialog = document.querySelector('dialog')!;
const message = document.querySelector<HTMLElement>('#message')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
const reload = document.querySelector<HTMLButtonElement>('#reload')!;
const closed = 'Sign-up is closed for this preview.';
const retry = 'Sign-in did not finish. Try again with your original sign-in method.';
const blocked = 'Allow site data in your browser, then try again.';
const embedded = embeddedBrowser(navigator.userAgent);
const apple = gate.dataset.apple !== 'off' && appleSignInEnabled(import.meta.env);
let shown: SignInOption[] = [];
let pending: Promise<Client> | undefined;

function client(): Promise<Client> {
  if (!open) throw new Error('Sign-up closed');
  return pending ??= import('../account/client').then(({ connect }) =>
    connect(AUTH_KEY, { manualCallback: true, apple, github: true })
  ).catch(error => { pending = undefined; throw error; });
}
function host(): SignInHost {
  return { entryPath: '/next.html', location, history, storage: sessionStorage, now: Date.now, client };
}

function session(active: boolean) {
  if (active === ways.hidden) return;
  if (dialog.open) dialog.close();
  if (active) forgetEmailCode();
  ways.hidden = active;
  play.hidden = !active;
  notice.textContent = '';
  welcome.removeAttribute('data-retry');
  welcome.textContent = active ? "You're in." : greeting;
  welcome.focus({ preventScroll: true });
  if (!active) void load();
}

function busy(on: boolean) {
  for (const button of buttons) button.disabled = on || !!button.hidden;
}
function display(enabled: SignInOption[]) {
  shown = options(enabled, apple, embedded, facebook);
  if (!shown.length) throw new Error('No methods available');
  for (const button of buttons) button.hidden = true;
  for (const way of shown) {
    const button = buttons.find(b => b.id === way)!;
    button.hidden = false;
    button.classList.toggle('gold', way === shown[0]);
    row.append(button);
  }
  const note = document.querySelector<HTMLElement>('#embedded')!;
  note.hidden = !embedded || !enabled.includes('google');
  note.textContent = shown.includes('email') ? 'Google needs a browser. Use email here.' : 'Open in your browser to use Google.';
  busy(false);
  ways.setAttribute('aria-busy', 'false');
}
function limited() {
  return shown.includes('google') ? 'We can’t send more codes right now. Try Google or come back later.'
    : 'We can’t send more codes right now. Please try again later.';
}
const form = emailCodeForm(async () => {
  cancelAccountSignIn(host());
  const auth = await client();
  return {
    sendEmailCode: auth.sendEmailCode,
    verifyEmailCode: async (address, code) => {
      const current = await auth.verifyEmailCode(address, code);
      offerName(current.userId);
      return current;
    },
  };
}, words => {
  message.textContent = words;
  if (words === limited()) {
    dialog.close();
    row.querySelector<HTMLButtonElement>('.gold')?.focus();
    notice.textContent = words;
    message.textContent = '';
  }
}, () => session(true), { get limit() { return limited(); }, send: 'Send me a code' });
dialog.querySelector('h2')!.after(form);
document.querySelector<HTMLButtonElement>('#close')!.onclick = () => dialog.close();

for (const button of buttons) button.onclick = async () => {
  const way = button.id as SignInOption;
  if (!shown.includes(way)) return;
  notice.textContent = '';
  if (way === 'email') {
    if (!open) {
      for (const field of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button, input')) field.disabled = true;
      message.textContent = closed;
    }
    dialog.showModal();
    form.querySelector<HTMLInputElement>('label:not([hidden]) input')?.focus();
    return;
  }
  if (!open) { notice.textContent = closed; return; }
  busy(true);
  const name = button.title.split(' ').at(-1);
  notice.textContent = 'Opening ' + name + '…';
  try { await beginAccountSignIn(way, EARLY_SIGN_IN, host()); }
  catch {
    notice.textContent = name + ' could not open. Try again or choose another way.';
    busy(false);
  }
};

window.addEventListener('pageshow', event => {
  if (event.persisted && open) {
    try { cancelAccountSignIn(host()); } catch { /* Storage can change while away. */ }
    busy(false); notice.textContent = '';
    void client().then(auth => auth.readSession()).then(value => session(!!value)).catch(() => {});
  }
});

let listening = false;
async function load() {
  reload.hidden = true;
  row.hidden = false;
  ways.setAttribute('aria-busy', 'true');
  if (!open) {
    display(['google', 'apple', 'facebook', 'github', 'email']);
    return;
  }
  let problem = blocked;
  try {
    if (!navigator.cookieEnabled) throw new Error();
    for (const store of [localStorage, sessionStorage]) {
      const name = 'kingdown.early-probe';
      store.setItem(name, '1');
      store.removeItem(name);
    }
    problem = 'Sign-up options could not load. Check your connection.';
    const auth = await client();
    if (!listening) {
      auth.onSession(current => session(!!current?.user.id && !!current.access_token));
      listening = true;
    }
    if (await auth.readSession()) { session(true); return; }
    display(await auth.providers());
  } catch {
    if (ways.hidden) return;
    ways.setAttribute('aria-busy', 'false');
    notice.textContent = problem;
    row.hidden = true;
    reload.hidden = false;
  }
}
reload.onclick = () => { notice.textContent = ''; void load(); };
if (open && location.hash === '#retry') {
  history.replaceState(null, '', location.pathname);
  welcome.dataset.retry = '';
  welcome.textContent = retry;
  welcome.focus({ preventScroll: true });
  welcome.scrollIntoView({ block: 'center' });
}
void load();
