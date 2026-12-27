/** The switch "Invites and friend requests" of Settings (docs/specs/friends). The server holds the value, so the row waits for it. */
import type { OnlineHost } from '../people/host/index';
import { figureText, friendText } from '../people/screens/copy';
import { switchSetting } from './menus';

export function invitesSwitch(host: Pick<OnlineHost, 'takesInvites' | 'readTakesInvites' | 'setTakesInvites'>, announce: (line: string) => void): HTMLElement {
  let shown: HTMLElement | undefined, failed = false, unread = false;
  function read() {
    unread = false; draw();
    void host.readTakesInvites().then(draw, () => { unread = true; draw(); announce(friendText.unread); });
  }
  const draw = () => {
    // A failed save or read says so in the place of the words; the switch keeps its name.
    const on = host.takesInvites, row = switchSetting(failed ? figureText.failed : unread ? friendText.unread : friendText.invites, on ?? true, value => {
      if (on === undefined) { if (unread) read(); return; }
      row.setAttribute('aria-busy', 'true'); row.setAttribute('aria-disabled', 'true');
      void host.setTakesInvites(value).then(() => { failed = false; }, () => { failed = true; announce(figureText.failed); }).finally(draw);
    });
    row.removeAttribute('aria-labelledby'); row.setAttribute('aria-label', friendText.invites);
    row.classList.add('account-invites');
    // No answer yet: no On and no Off, and no press. After a failed read a press reads again.
    row.toggleAttribute('data-unknown', on === undefined);
    if (on === undefined) {
      row.removeAttribute('role'); row.removeAttribute('aria-checked');
      if (unread) row.setAttribute('aria-label', `${friendText.invites}: ${friendText.unread}`); else row.setAttribute('aria-disabled', 'true');
    }
    const focused = !!shown && document.activeElement === shown;
    shown?.replaceWith(row); shown = row; if (focused) row.focus({ preventScroll: true });
  };
  if (host.takesInvites === undefined) read(); else draw();
  return shown!; // the row of the last drawing: an earlier one would stay on the page and never change
}
