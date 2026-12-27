import { offerName } from './return';
import type { Client } from '../account/client';
import { emailCodeForm, forgetEmailCode } from '../account/email-code';
import { AUTH_KEY } from '../account/session';
import { beginAccountSignIn, cancelAccountSignIn, EARLY_SIGN_IN, type SignInHost } from '../online/sign-in';

const gate = document.querySelector<HTMLElement>('.gate')!;
const open = gate.dataset.signup === 'on';
const ways = document.querySelector<HTMLElement>('#ways')!;
const welcome = document.querySelector<HTMLElement>('#welcome')!;
const google = document.querySelector<HTMLButtonElement>('#google')!;
const email = document.querySelector<HTMLButtonElement>('#email')!;
const dialog = document.querySelector('dialog')!;
const back = document.querySelector<HTMLButtonElement>('#close')!;
const message = document.querySelector<HTMLElement>('#message')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
const closed = 'Sign-up is closed for this preview.';
const retry = 'Sign-in did not finish. Please try again.';
const limited = 'We can’t send more codes right now. Try Google or come back later.';

let pending: Promise<Client> | undefined;
function client(): Promise<Client> {
  if (!open) throw new Error('Sign-up closed');
  return pending ??= import('../account/client').then(({ connect }) =>
    connect(AUTH_KEY, { manualCallback: true })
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
  notice.textContent = '';
  welcome.textContent = active ? "You're in. The gates open tonight." : 'The gates open tonight.';
  welcome.focus({ preventScroll: true });
}

function reset() { google.disabled = email.disabled = false; }
google.onclick = async () => {
  if (!open) { notice.textContent = closed; return; }
  google.disabled = email.disabled = true;
  notice.textContent = 'Opening Google…';
  try {
    if (!(await (await client()).providers()).includes('google')) {
      notice.textContent = 'Google is unavailable. Please use email.';
      reset();
      return;
    }
    await beginAccountSignIn('google', EARLY_SIGN_IN, host());
  } catch {
    notice.textContent = 'Google could not open. Try again or use email.';
    reset();
  }
};
window.addEventListener('pageshow', event => {
  if (event.persisted) { reset(); notice.textContent = ''; }
});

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
  if (words === limited) {
    dialog.close();
    google.focus();
    notice.textContent = limited;
    message.textContent = '';
  }
}, () => session(true), { limit: limited, send: 'Send me a code' });
dialog.querySelector('h2')!.after(form);
back.onclick = () => dialog.close();
email.onclick = () => {
  notice.textContent = '';
  if (!open) {
    for (const field of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button, input')) field.disabled = true;
    message.textContent = closed;
  }
  dialog.showModal();
  form.querySelector<HTMLInputElement>('label:not([hidden]) input')?.focus();
};

reset();
if (open) {
  if (location.hash === '#retry') {
    history.replaceState(null, '', location.pathname);
    notice.textContent = retry;
  }
  void client().then(async auth => {
    auth.onSession(current => session(!!current?.user.id && !!current.access_token));
    session(!!await auth.readSession());
  }).catch(() => { notice.textContent = 'Could not check your account. Please try again.'; });
}
