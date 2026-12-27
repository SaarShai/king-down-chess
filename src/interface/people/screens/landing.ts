/**
 * The invite landing (`/j#{token}`, people spec P6 and flows F5, F6): a full page with no bar. One state for each
 * answer of the server; each state has one main action. Join signs in first (S1) and takes the ready name (S3) when
 * the player has none, then joins.
 */
import { figureOf, type Icon } from '../../../account/profile';
import type { JoinPreview } from '../../../match/protocol';
import type { Options } from '../../../match/setup';
import { rulesWords } from '../words';
import { INVITE_NOTICES } from '../../../match/invite-notices';
import { copyText } from '../../../clipboard';
import { button, setButtonState } from '../../ui/kit.js';
import { guestText, landingText, personText } from './copy';
import { pastInvite } from '../../play/after/past-invite';
import { guestOffer, inTime, SWITCH_GRACE_MS } from '../guest';
import { inviteProblem, limitCount, longLimit, serviceLine } from './problems';
import { ObsoleteAction, faultOf, inviteKey, type Fault, type InviteKey } from '../server';
import { node, peopleSheet, picture, say, statusLine } from './sheet';
import { shareWay } from './person';
import { nameSheet, plain, signInSheet, type SignInHost } from './sign-in';
import { playerSafety, type SafetyClient } from './safety';

export type LandingKind = 'valid' | 'plain' | 'own' | 'ended' | 'limit' | 'bad';
export interface Landing { kind: LandingKind; inviter: string | null; icon: Icon | null; facts: string[]; count?: number }

export { rulesWords };
const factsOf = (preview: JoinPreview) => [rulesWords(preview.options), landingText.time, landingText.side(preview.colour === 'white')];

/**
 * The state of the page. `me` is the player's game name (null when signed out or with no name).
 * - No preview with no sign-in: today the server shows an invite only after sign-in, so the page is "plain".
 * - `INVITE_UNAVAILABLE` with the text of a closed or past invite (taken, cancelled, replaced, past its time): "ended".
 *   The server gives one answer for these causes; the line of "ended" is true for each of them.
 * - `INVITE_UNAVAILABLE` with the text "not available" (a block, an invite for another player), or a bad key: "bad".
 */
export function landingState(key: InviteKey | undefined, me: string | null, answer: JoinPreview | Fault | undefined, known: JoinPreview | undefined = undefined): Landing {
  const inviter = known?.creator.handle ?? null, icon = known?.creator.icon ?? null;
  if (!key) return { kind: 'bad', inviter: null, icon: null, facts: [] };
  if (!answer) return { kind: 'plain', inviter: null, icon: null, facts: [] };
  if ('code' in answer && 'creator' in answer) {
    const kind = me !== null && answer.creator.handle === me ? 'own' : 'valid';
    return { kind, inviter: answer.creator.handle, icon: answer.creator.icon, facts: kind === 'valid' ? factsOf(answer) : [] };
  }
  const fault = answer as Fault;
  if (fault.kind === 'auth') return { kind: 'plain', inviter, icon, facts: known ? factsOf(known) : [] };
  if (fault.code === 'FRIEND_GAME_LIMIT') return { kind: 'limit', inviter, icon, facts: [], count: limitCount(fault) };
  if (fault.code === 'INVITE_UNAVAILABLE' && fault.message !== INVITE_NOTICES.unavailable) return { kind: 'ended', inviter, icon, facts: [] };
  return { kind: 'bad', inviter, icon, facts: [] };
}

export interface LandingHost extends SignInHost {
  safety?: Pick<SafetyClient, 'report' | 'block' | 'relate' | 'onAccountChange'> & { changed(): void };
  named?: boolean;
  photo?: boolean;
  /** The signed-in player, or null when signed out. */
  me(): { handle: string | null; icon: Icon | null } | null;
  preview(key: InviteKey): Promise<JoinPreview>;
  resumeGame?(id: string): void;
  /** Join, then open the board. */
  join(key: InviteKey): Promise<void>;
  /** "Invite {inviter} to a new game": an invite by name with the same rules. */
  inviteBack(handle: string, options: Options | null): Promise<void>;
  toPlay(): void;
  toast(text: string): void;
  share?: (data: ShareData) => Promise<void>;
  copy?: (text: string) => Promise<boolean>;
  coarse?: boolean;
  /** The page address, for "Send the link again". */
  href?: string;
  /**
   * The guest seat (website only; none in the iOS app). `enabled` reads the join switch, `counts` the counts switch
   * (the landing sends its beacon only with it on), `join` seats a guest with no account and opens the board, `playBot`
   * starts a Bot game.
   */
  guest?: { enabled(key?: InviteKey): Promise<boolean>; resume?(key: InviteKey): Promise<string | undefined>; counts?(): Promise<boolean>; join(key: InviteKey): Promise<void>; playBot?(): void };
}

/** The page. It reads the invite at once. `inviteFriend`: the window has the painted pages, and this opens Play a friend. */
export function landingPage(host: LandingHost, fragment: string, inviteFriend?: () => void) {
  const key = inviteKey(fragment);
  const element = node('section', 'people-landing'), status = statusLine();
  element.setAttribute('aria-labelledby', 'people-landing-title');
  let known: JoinPreview | undefined, joining = false, offer = false;

  const read = async (checked?: boolean) => {
    say(status);
    if (!key) return render(landingState(key, null, undefined));
    if (!host.me() && host.guest?.resume && host.resumeGame) {
      const id = await host.guest.resume(key);
      if (id && !host.me()) {
        if (element.isConnected) host.resumeGame(id);
        return;
      }
    }
    // The switch read runs beside the preview; a failed read is "off" (the page as on main).
    const enabled = checked !== undefined ? Promise.resolve(checked) : host.guest && !host.me() ? host.guest.enabled(key).catch(() => false) : Promise.resolve(false);
    // The page does not wait for a slow switch read: it draws the page of main, and an "on" that comes later draws the offer.
    const offered = async () => {
      let late = false;
      const on = await inTime(enabled, SWITCH_GRACE_MS, undefined);
      if (on === undefined) { late = true; void enabled.then(now => { if (now && late && !offer && !joining && element.isConnected && !host.me() && !document.querySelector('dialog[open]')) void read(now); }); }
      offer = guestOffer({ app: !host.guest, signedIn: !!host.me(), enabled: on === true });
    };
    try {
      known = await host.preview(key);
      if (known.resume_game_id && host.me() && host.resumeGame) {
        if (element.isConnected) host.resumeGame(known.resume_game_id);
        return;
      }
      await offered(); render(landingState(key, host.me()?.handle ?? null, known));
    }
    catch (error) {
      // A link that this browser used as a guest, before the sign-in: the match is still there.
      const id = host.me() && host.resumeGame ? await host.guest?.resume?.(key) : undefined;
      if (id) { if (element.isConnected) host.resumeGame!(id); return; }
      await offered();
      const fault = faultOf(error, host.online?.() ?? navigator.onLine), line = serviceLine(fault) ?? longLimit(fault);
      if (line && fault.kind !== 'auth') { render(landingState(key, null, undefined, known), true); say(status, line); return; }
      render(landingState(key, host.me()?.handle ?? null, fault, known));
    }
  };
  // Join signs in first and takes the ready name, then comes back to Join.
  const signIn = (control: HTMLButtonElement) => { const sheet = peopleSheet(control); signInSheet(sheet, host, { kind: 'join', inviter: known?.creator.handle ?? null }, () => { sheet.close(); void join(control); }); };
  const name = (control: HTMLButtonElement) => { const sheet = peopleSheet(control); nameSheet(sheet, host, () => { sheet.close(); void join(control); }); };
  const join = async (control: HTMLButtonElement): Promise<void> => {
    if (joining || !key) return;
    if (!host.me()) return signIn(control);
    if (!host.me()!.handle) return name(control);
    joining = true; setButtonState(control, { busy: true }); say(status);
    try { await host.join(key); }
    catch (error) {
      if (error instanceof ObsoleteAction) return;
      const fault = faultOf(error, host.online?.() ?? navigator.onLine), line = serviceLine(fault) ?? longLimit(fault);
      if (fault.code === 'HANDLE_NEEDED') name(control);
      else if (fault.kind === 'auth') signIn(control);
      else if (line || fault.code === 'RATE_LIMITED') say(status, line ?? personText.tooMany);
      else render(landingState(key, host.me()?.handle ?? null, fault, known));
    } finally { joining = false; if (control.isConnected) setButtonState(control, {}); }
  };
  // "Play now": a guest seat with no account. A dead link shows the ended line; the switch going off shows the page as on main.
  const playNow = async (control: HTMLButtonElement): Promise<void> => {
    if (joining || !key || !host.guest) return;
    joining = true; setButtonState(control, { busy: true }); say(status);
    try { await host.guest.join(key); }
    catch (error) {
      if (error instanceof ObsoleteAction) return;
      const fault = faultOf(error, host.online?.() ?? navigator.onLine), line = serviceLine(fault) ?? longLimit(fault);
      if (fault.code === 'GUEST_OFF') { offer = false; render(landingState(key, null, undefined, known)); say(status, guestText.accountNeeded); }
      else if (fault.code === 'GUEST_GAME_LIMIT') say(status, guestText.gameLimit);
      else if (line || fault.code === 'RATE_LIMITED') say(status, line ?? personText.tooMany);
      else render(landingState(key, host.me()?.handle ?? null, fault, known));
    } finally { joining = false; if (control.isConnected) setButtonState(control, {}); }
  };
  const sendAgain = async (control: HTMLButtonElement) => {
    const url = host.href ?? location.href;
    setButtonState(control, { busy: true });
    try {
      if (shareWay(host) === 'share') { try { await host.share!({ text: personText.share(host.me()?.handle ?? '', url) }); return; } catch (error) { if ((error as Error)?.name === 'AbortError') return; } }
      if (await (host.copy ?? copyText)(url)) host.toast(personText.linkCopied);
      else say(status, 'Copy the address from your browser and send it to your friend.');
    } finally { setButtonState(control, {}); }
  };
  const inviteBack = async (control: HTMLButtonElement, handle: string) => {
    setButtonState(control, { busy: true }); say(status);
    try { await host.inviteBack(handle, known?.options ?? null); host.toast(landingText.inviteSent(handle)); host.toPlay(); }
    catch (error) { if (error instanceof ObsoleteAction) return; setButtonState(control, {}); say(status, inviteProblem(error, handle, host.online?.() ?? navigator.onLine)); }
  };

  function render(state: Landing, retry = false) {
    const restore = element.isConnected;
    // A player who is signed in and knows who invited him keeps the letter of today: it can invite that friend back, and holds Report and Block.
    if (inviteFriend && state.kind === 'ended' && !(host.me() && state.inviter)) {
      const page = pastInvite({ title: landingText.past, invite: landingText.inviteFriend, close: landingText.back, onInvite: inviteFriend, onClose: () => host.toPlay() }), title = page.querySelector('h1')!;
      element.replaceChildren(page); element.setAttribute('aria-labelledby', title.id); element.dataset.state = state.kind; if (restore) title.focus({ preventScroll: true }); return;
    }
    const title = node('h2', '', titleOf(state)); title.id = 'people-landing-title'; title.tabIndex = -1;
    const facts = node('p', 'people-facts'); facts.append(...state.facts.map(fact => node('span', 'people-fact', fact)));
    const guest = offer && !host.me() ? host.guest : undefined;
    const computer = () => button(landingText.computer, { kind: 'main', onPress: () => guest?.playBot ? guest.playBot() : host.playComputer() });
    const actions: HTMLElement[] = [];
    switch (state.kind) {
      case 'valid': case 'plain': if (guest) {
        const main: HTMLButtonElement = button(guestText.play, { kind: 'main', onPress: () => void playNow(main) });
        main.dataset.guest = 'play';
        const other: HTMLButtonElement = plain(guestText.signIn, () => signIn(other)); other.dataset.guest = 'sign-in';
        actions.push(retry ? button('Try again', { kind: 'main', onPress: () => void read() }) : main, node('p', 'people-small people-guest-line', guestText.noAccount), other); break;
      } else {
        const main: HTMLButtonElement = button(host.me() ? landingText.join : landingText.signIn, { kind: 'main', onPress: () => void join(main) });
        actions.push(retry ? button('Try again', { kind: 'main', onPress: () => void read() }) : main, plain(landingText.back, () => host.toPlay())); break;
      }
      case 'own': {
        const main: HTMLButtonElement = button(landingText.again, { kind: 'main', onPress: () => void sendAgain(main) });
        actions.push(main, plain(landingText.back, () => host.toPlay())); break;
      }
      case 'ended':
        if (host.named !== false && host.me()?.handle && state.inviter) {
          const handle = state.inviter, main: HTMLButtonElement = button(landingText.inviteBack(handle), { kind: 'main', onPress: () => void inviteBack(main, handle) });
          actions.push(main, plain(landingText.computer, () => host.playComputer()));
        } else actions.push(...(guest ? [node('p', 'people-small people-guest-line', guestText.otherBrowser)] : []), computer(), plain(landingText.back, () => host.toPlay()));
        break;
      case 'limit': actions.push(button(landingText.games, { kind: 'main', onPress: () => host.toPlay() })); break;
      case 'bad': actions.push(computer(), plain(landingText.back, () => host.toPlay())); break;
    }
    const lineText = guest && state.kind === 'plain' && !state.facts.length ? landingText.line : lineOf(state);
    if (host.safety && host.me() && state.inviter && state.kind !== 'own' && state.kind !== 'bad') {
      const safety = node('div', 'people-safety');
      safety.append(...playerSafety(host.safety, { handle: state.inviter }, host.safety.changed));
      actions.push(safety);
    }
    const letter = node('section', 'people-letter');
    const seal = picture(figureOf(state.icon, state.inviter), 'large');
    letter.append(seal, title,
      ...(lineText ? [node('p', '', lineText)] : []), ...(state.facts.length ? [facts] : []), status, ...actions);
    element.replaceChildren(node('h1', 'people-brand', landingText.brand), letter);
    element.dataset.state = state.kind;
    if (guest) element.dataset.guest = 'on'; else delete element.dataset.guest;
    if (restore) title.focus();
  }
  element.append(node('p', 'people-loading', landingText.loading));
  void read();
  return element;
}

function titleOf(state: Landing): string {
  switch (state.kind) {
    case 'valid': return state.inviter ? landingText.title(state.inviter) : landingText.titlePlain;
    case 'plain': return state.inviter ? landingText.title(state.inviter) : landingText.titlePlain;
    case 'own': return landingText.own;
    case 'ended': return landingText.ended;
    case 'limit': return landingText.limit(state.count ?? 0, state.inviter);
    case 'bad': return landingText.bad;
  }
}
function lineOf(state: Landing): string {
  switch (state.kind) {
    case 'valid': return landingText.line;
    case 'plain': return state.facts.length ? landingText.line : landingText.line + ' Sign in to see who invites you.';
    case 'own': return landingText.ownLine;
    case 'ended': return landingText.endedLine;
    case 'limit': return landingText.limitLine;
    case 'bad': return landingText.badLine;
  }
}
