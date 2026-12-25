import { copyText } from '../../../clipboard';
import { button, setButtonState } from '../../ui/kit.js';
import { personText } from './copy';
import { node } from './sheet';

interface WaitingInvite {
  invited?: string | null;
  address?: string;
  message?: string;
  replace: () => Promise<void>;
  /** `pending`: the cancel has no answer yet, and the device sends it again later. */
  cancel: () => Promise<boolean | 'pending'>;
}

/** The invitation stays valid until the sender explicitly replaces it or closes the game. */
export function waitingActions(block: HTMLElement, { invited, address, message: initial, replace, cancel }: WaitingInvite) {
  const message = node('p', '', invited ? `The game starts when ${invited} accepts.` : initial ?? personText.linkReady);
  message.setAttribute('role', 'status');
  const original = message.textContent;
  const field = node('input');
  field.readOnly = true; field.setAttribute('aria-label', 'Invite link'); field.hidden = true;
  const copy = button(address ? 'Copy link' : 'New link', { kind: 'main', onPress: () => address ? void copyAddress(address) : confirm(false) });
  const end = button(invited ? 'Cancel invite' : 'Cancel game', { onPress: () => confirm(true) });
  let busy = false;

  function show() {
    block.replaceChildren(message, ...(invited ? [] : [field, copy]), end);
  }
  async function copyAddress(url: string) {
    if (busy) return;
    busy = true; setButtonState(copy, { busy: true });
    const copied = await copyText(url).catch(() => false);
    busy = false; setButtonState(copy, {});
    if (!block.isConnected) return;
    message.textContent = copied ? 'Link copied. Send it to your friend.' : 'Select and copy the link below.';
    field.hidden = copied;
    if (!copied) { field.value = url; field.focus(); field.select(); }
  }

  function confirm(ending: boolean) {
    if (busy) return;
    const opener = ending ? end : copy;
    message.textContent = ending ? 'Cancel this invitation and close the game?' : 'A new link stops the previous one from working.';
    const back = button(ending ? 'Keep game' : 'Keep link', { kind: 'main', onPress: () => {
      if (busy) return;
      message.textContent = original; show(); opener.focus();
    } });
    let label = ending ? 'Yes, cancel' : 'Replace link';
    const proceed = button(label, { kind: 'danger', onPress: async () => {
      if (busy) return;
      busy = true; setButtonState(proceed, { busy: true });
      try {
        if (ending) {
          const done = await cancel();
          // The saved cancel can still close the game, so the page cannot promise to keep it.
          if (done === 'pending') { back.remove(); label = 'Try again'; message.textContent = 'Your cancel is not confirmed yet. The game can still close.'; }
          else if (!done) message.textContent = 'Could not cancel. Check your connection.';
        } else {
          await replace();
          if (block.isConnected) message.textContent = 'Checking the new link…';
        }
      } catch {
        message.textContent = ending ? 'Could not cancel. Check your connection.' : 'Could not get a link. Check your connection.';
      } finally { busy = false; setButtonState(proceed, { label }); }
    } });
    block.replaceChildren(message, back, proceed); back.focus();
  }
  show();
}
