/** Account and player safety use the existing online routes and the house sheet. */
import type { OnlineClient, Target } from '../../../online/client';
import { REPORT_REASONS } from '../../../plugin/screens/board-model';
import type { ReportCategory } from '../../../account/profile';
import { apiOrigin } from '../../../platform';
import { button, setButtonState } from '../../ui/kit.js';
import { friendsOn } from '../friends';
import { friendText, leavingText } from './copy';
import { node, peopleSheet, say, statusLine, type PeopleSheet } from './sheet';

const support = () => { const link = node('a', 'kd-button people-plain', 'Support'); link.href = apiOrigin + '/support.html'; link.target = '_blank'; link.rel = 'noopener'; return link; };

export type SafetyClient = Pick<OnlineClient, 'report' | 'block' | 'relate' | 'record'> & {
  onAccountChange(close: () => void): () => void;
};
function safetySheet(api: Pick<SafetyClient, 'onAccountChange'>, source: HTMLElement, onClose?: () => void) {
  let stop = () => {};
  let closed = false;
  const sheet = peopleSheet(source, () => { closed = true; stop(); onClose?.(); });
  stop = api.onAccountChange(sheet.close);
  if (closed) stop();
  return sheet;
}

export function reportPlayer(api: Pick<SafetyClient, 'report' | 'onAccountChange'>, target: Target, source: HTMLElement, onClose?: () => void) {
  const sheet = safetySheet(api, source, onClose), status = statusLine(), form = node('form', 'people-form');
  const reason = node('select'), note = node('textarea');
  reason.required = true; reason.add(new Option('Choose a reason', ''));
  for (const [value, label] of Object.entries(REPORT_REASONS)) {
    reason.add(new Option(label, value));
    if (value === 'child_safety_or_illegal') reason.add(new Option('Intimate picture without consent', 'intimate')); // the same category, with 48 hours to act
  }
  note.maxLength = 1000; note.rows = 3;
  const field = (label: string, control: HTMLElement) => { const row = node('label', 'people-field'); row.append(node('span', '', label), control); return row; };
  const send = button('Send report', { kind: 'main', onPress: () => form.requestSubmit() });
  form.append(field('Reason', reason), field('Note (optional)', note), status, send);
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!sheet.isOpen || send.getAttribute('aria-busy') === 'true') return;
    setButtonState(send, { busy: true }); say(status);
    try {
      const intimate = reason.value === 'intimate';
      const receipt = await api.report({ ...target, target: reason.value === 'offensive_handle' ? 'handle' : 'player', category: intimate ? 'child_safety_or_illegal' : reason.value as ReportCategory, ...(intimate && { intimate_image: true }), ...(note.value.trim() && { note: note.value.trim() }) });
      if (!sheet.isOpen) return;
      sheet.show({ title: 'Report sent', body: [node('p', '', `Reference ${receipt.id}. Keep this number if you contact Support.`), support(), button('Done', { kind: 'main', onPress: sheet.close })] });
    } catch { if (sheet.isOpen) { setButtonState(send, {}); say(status, 'No answer yet. Your report may have arrived. If you try again, we may get it twice.'); } }
  });
  // In the hall the header already closes the sheet. Keep the form in place without a second cross.
  const hall = document.documentElement.matches('[data-kingdown-site][data-hall-ui][data-gui=pixel]');
  if (hall) form.classList.add('people-report');
  sheet.show({ title: 'Report player', body: hall ? [form] : [form, button('Cancel', { onPress: sheet.close })] });
  return sheet;
}

export function blockPlayer(api: Pick<SafetyClient, 'block' | 'relate' | 'onAccountChange'>, target: Target, source: HTMLElement, changed: () => void, onClose?: () => void) {
  const sheet = safetySheet(api, source, onClose), status = statusLine();
  const confirm = button('Block player', { kind: 'danger', onPress: async () => {
    if (!sheet.isOpen || confirm.getAttribute('aria-busy') === 'true') return;
    setButtonState(confirm, { busy: true }); say(status);
    try {
      if ('handle' in target) await api.relate('block', target);
      else { const reply = await api.block({ ...target, blocked: true }); if (!reply.blocked) throw new Error(); }
      if (!sheet.isOpen) return;
      changed();
      sheet.show({ title: 'Player blocked', body: [node('p', '', 'You can unblock this player in Settings. A match that you play now goes on.'), button('Done', { kind: 'main', onPress: sheet.close })] });
    } catch { if (sheet.isOpen) { setButtonState(confirm, {}); say(status, 'No answer yet. Try again.'); } }
  } });
  sheet.show({ title: 'Block player?', body: [node('p', '', `You will not meet again. This player cannot join your open matches. You see no messages from them. ${friendsOn() ? friendText.ended : 'You do not follow each other any more.'} A match that you play now goes on.`), status, confirm] });
  return sheet;
}

export function playerSafety(
  api: Pick<SafetyClient, 'report' | 'block' | 'relate' | 'onAccountChange'>, { guest, ...target }: Target & { guest?: true }, changed: () => void,
  beforeOpen: (open: () => void) => void = open => open(), returnTo?: HTMLElement,
  openSheet: (open: (onClose?: () => void) => PeopleSheet) => void = open => { open(); },
) {
  const report: HTMLButtonElement = button('Report player', { onPress: () => beforeOpen(() => openSheet(onClose => reportPlayer(api, target, returnTo ?? report, onClose))) });
  if (guest) return [report]; // no account to block
  const known = 'handle' in target ? null : target;
  let blocked: boolean | null = false; // null: the read failed, so the state is not known
  const block: HTMLButtonElement = button('Block player', { onPress: () => blocked === null ? read() : blocked ? void unblock() : beforeOpen(() => openSheet(onClose => blockPlayer(api, target, returnTo ?? block, changed, onClose))) });
  const show = (answer: { blocked: boolean }) => { blocked = answer.blocked; setButtonState(block, { label: blocked ? 'Unblock player' : 'Block player' }); };
  // The same call as Unblock in Settings (blockedPlayers).
  async function unblock() {
    setButtonState(block, { busy: true });
    try { const answer = await api.block({ ...known, blocked: false }); if (answer.blocked) throw new Error(); show(answer); changed(); }
    catch { setButtonState(block, { label: 'Unblock player' }); }
  }
  // A block with no `blocked` value only reads it. After a failed read the control offers the read again, not Block or Unblock.
  function read() { setButtonState(block, { busy: true }); api.block(known!).then(show, () => { blocked = null; setButtonState(block, { label: 'Check block again' }); }); }
  if (known) read();
  return [report, block];
}

export function playerOptions(api: Pick<SafetyClient, 'report' | 'block' | 'relate' | 'onAccountChange'>, target: Target, source: HTMLElement, changed: () => void) {
  const sheet = safetySheet(api, source);
  sheet.show({ title: 'Report or block', body: playerSafety(api, target, changed, open => { sheet.close(); open(); }, source) });
}

export function blockedPlayers(api: Pick<SafetyClient, 'record' | 'block' | 'onAccountChange'>, source: HTMLElement, onClose?: () => void) {
  const sheet = safetySheet(api, source, onClose), status = statusLine(), rows = node('div', 'people-form safety-block-list');
  let cursor: string | null = null, count = 0;
  const more = button('Load more', { onPress: () => void read() });
  async function read() {
    if (!sheet.isOpen || more.getAttribute('aria-busy') === 'true') return;
    setButtonState(more, { busy: true });
    status.removeAttribute('data-error');
    say(status, count ? '' : 'Loading…');
    try {
      const page = await api.record(cursor ? { blocks_after: cursor } : {});
      if (!sheet.isOpen) return;
      for (const player of page.blocks) {
        const row = node('div', 'safety-block-row');
        const unblock = button('Unblock', { onPress: async () => {
          if (!sheet.isOpen || unblock.getAttribute('aria-busy') === 'true') return;
          setButtonState(unblock, { busy: true }); say(status);
          try { const answer = await api.block({ user_id: player.user_id, blocked: false }); if (answer.blocked) throw new Error(); if (!sheet.isOpen) return; row.remove(); if (!--count && !cursor) say(status, 'No blocked players.'); }
          catch { if (sheet.isOpen) { setButtonState(unblock, {}); say(status, 'Could not unblock this player. Try again.'); } }
        } });
        row.append(node('span', '', player.handle ?? 'Deleted player'), unblock); rows.append(row); count++;
      }
      cursor = page.next_blocks_after; more.hidden = !cursor;
      say(status, count ? '' : 'No blocked players.');
      setButtonState(more, { label: 'Load more' });
    } catch { if (sheet.isOpen) { setButtonState(more, { label: 'Try again' }); more.hidden = false; status.dataset.error = ''; say(status, 'Could not load the list.'); } }
  }
  sheet.show({ title: 'Blocked players', body: [rows, status, more, button('Done', { onPress: sheet.close })] });
  void read();
  return sheet;
}

export function deleteAccount(source: HTMLElement, api: Pick<SafetyClient, 'onAccountChange'> & { remove(): Promise<{ runAfter: string; localCleared: boolean }> }, onClose?: () => void) {
  const sheet = safetySheet(api, source, onClose), status = statusLine();
  const confirm = button('Delete account', { kind: 'danger', onPress: async () => {
    if (!sheet.isOpen || confirm.getAttribute('aria-busy') === 'true') return;
    setButtonState(confirm, { busy: true }); say(status);
    try {
      const receipt = await api.remove();
      if (!sheet.isOpen) return;
      sheet.show({ title: 'Deletion requested', body: [node('p', '', `${leavingText.due(receipt.runAfter)} You are signed out on this device.`),
        node('p', '', 'To keep your account, sign in before then. A legal hold can delay deletion. When the deletion is done, we try to send one email to confirm it.'),
        ...(!receipt.localCleared ? [node('p', '', 'This device cannot clear all local account data. Clear site data on this device.')] : []),
        button('Done', { kind: 'main', onPress: sheet.close })] });
    } catch { if (sheet.isOpen) { setButtonState(confirm, {}); say(status, 'The request has no reply. Try again. A second request keeps the same date.'); } }
  } });
  sheet.show({ title: 'Delete account?', body: [node('p', '', 'After 7 days, we delete your account and private data, and your active games end. To keep your account, sign in before then. Account data on this device goes now.'),
    node('p', '', 'Opponents keep their game history with Deleted player as your name. Reports can stay for 12 months, or longer under a legal hold.'),
    status, confirm, button('Cancel', { onPress: sheet.close })] });
  return sheet;
}
