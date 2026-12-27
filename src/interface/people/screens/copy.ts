/**
 * The product texts of the people screens (docs/specs/people-screens). Source: the design project's copy tables,
 * `runs/people/people-spec.md` section 4 and `runs/account/account-spec.md` section 3. The ticket lists the few texts
 * that the tables do not have.
 */
import { agoWords } from '../words';

export type Way = 'apple' | 'google' | 'facebook' | 'github' | 'email';
/** The fixed order of the sign-in ways (account spec S1). */
export const WAYS: readonly Way[] = ['apple', 'google', 'facebook', 'github', 'email'];
const WAY_NAMES: Record<Way, string> = { apple: 'Apple', google: 'Google', facebook: 'Facebook', github: 'GitHub', email: 'email' };

export const signInText = {
  person: 'Sign in to play a friend',
  join: (inviter: string | null) => inviter ? `Sign in to join ${inviter}’s match` : 'Sign in to join your friend’s match',
  again: 'Sign in again',
  line: 'Your match stays with your account. Others see your player name and picture, never your sign-in photo.',
  againLine: 'Sign in to open your match. An unsent turn stays on this device.',
  way: (way: Way) => way === 'apple' ? 'Sign in with Apple' : `Continue with ${WAY_NAMES[way]}`,
  opening: (way: Way) => `Opening ${WAY_NAMES[way]}…`,
  loading: 'One moment…',
  notNow: 'Not now',
  private: 'Other players never see your email.',
  privacy: 'Privacy', terms: 'Terms',
  retry: 'Sign-in did not finish. Try again.',
  expired: 'Sign-in took too long. Try again.',
  suspended: 'This account is suspended. To ask for a review, write to hello@kingdown.dev.',
  // S2: the email code.
  emailTitle: 'Continue with email', emailLine: 'We send you a code. No password.', email: 'Email', sendCode: 'Send code', back: 'Back',
  codeTitle: 'Enter the code', codeLine: (email: string) => `We sent a code to ${email}. The code works for 1 hour.`,
  code: 'Code', continue: 'Continue', newCode: 'Send a new code',
  badAddress: 'Could not send a code to that address. Check it and try again.',
  badCode: 'That code is wrong or has expired. Try again, or ask for a new code.',
  notSent: 'No code was sent. Try again later.', notSentGoogle: 'No code was sent. Try again later, or continue with Google.',
  tooMany: 'Too many tries. Wait a minute and try again.',
  noReach: 'Sign-in does not answer. Check your connection and try again.',
  serviceFault: 'Sign-in has a problem on our side. Try again later.',
  // S3: the name.
  nameTitle: 'You play as', nameLine: 'Other players see this name and picture.',
  checkingName: 'Checking your name…',
  playAs: (name: string) => `Play as ${name}`, change: 'Change name or picture',
  nameFailed: 'Could not save your name. Check your connection and try again.',
} as const;

export const figureText = {
  title: 'Your picture', change: 'Change your picture', failed: 'Not saved. Try again.',
} as const;

export const recoveryText = {
  signedIn: 'Signed in. Turn sent.',
  otherTitle: 'This match is in another account',
  otherLine: (name: string) => `You are signed in as ${name}. Sign in with the account that plays this match.`,
  switch: 'Switch account', switchLine: (name: string) => `We sign out ${name} on this device. Then you sign in with the other account.`, cancel: 'Cancel',
  downTitle: 'Sign-in does not work now',
  downLine: 'Try again in a few minutes.',
  computer: 'Play Bot', tryAgain: 'Try again',
  offline: 'No connection. You can still play the matches on this device.',
  service: 'King Down does not answer right now. Your matches are safe. Try again in a few minutes.', serviceLine: 'Your matches are safe. Try again in a few minutes.',
  goneTitle: 'This match is gone', goneLine: 'The other player deleted the account, or the match has ended.',
  back: 'Home',
} as const;

export const personText = {
  offline: 'You are offline.',
  title: 'Play a friend', game: 'Match', time: '3 days a turn. Both get the same lineup.',
  again: 'Recent players', invite: 'Send invite', link: 'Get invite link', making: 'Preparing your match…',
  byName: 'Invite by name',
  field: 'Friend’s name', known: 'Players you know', hint: 'Type the full player name.', none: 'No player has this name. Check the spelling.', self: 'This is your own name. Enter the name of a friend.',
  linkField: 'Link', copyLink: 'Copy this link and send it to your friend.',
  // The iOS share sheet can put text and a URL in separate clipboard items. Keep one pasteable message.
  share: (you: string, link: string) => `${you || 'A friend'} invites you to play King Down.\n${link}`,
  linkTitle: 'Invite link', shareLink: 'Share link', copy: 'Copy link',
  linkReady: 'You will find this match on Home.', linkCopied: 'Invite link copied. Send it to your friend.',
  noNextGame: 'No other match waits for you now.',
  inviteSent: (name: string) => `Invite sent. ${name} can accept on Home.`,
  openLimit: 'You have 2 open links. Cancel one from Home first.',
  openInvites: 'You have 10 open invites. Cancel one from Home first.',
  inviteLimit: (name: string) => `You sent ${name} 2 invites. Cancel one, or wait.`,
  gameLimit: (count: number, name: string) => `You have ${count} matches with ${name}. Finish one of them first.`,
  closed: (name: string) => `${name} does not take invites now.`,
  tooMany: 'Too many tries. Try again later.',
} as const;
/** Friends (docs/specs/friends/README.md). The words are "friends" only. No line says that a player has not answered: they may have said "Not now". */
export const friendText = {
  choose: 'Choose a friend', list: 'Your friends', edit: 'Edit', done: 'Done',
  myName: (name: string) => `Your player name is ${name}.`,
  field: 'Friend’s player name', search: 'Search', searching: 'Searching…', hint: 'Type the full player name.',
  none: 'No player has this full name. Check the spelling.', self: 'That is you.', blocked: 'You blocked this player.',
  already: (name: string) => `${name} is your friend already.`, nobody: 'None of your friends has this name.',
  add: 'Add friend', remove: 'Remove', removed: 'Removed', gone: 'Blocked', friends: 'Friends',
  requests: 'Friend requests', asks: 'wants to be friends', accept: 'Accept', notNow: 'Not now', next: 'Next request',
  now: (name: string) => `${name} is your friend now.`,
  // The page says "you asked", never "no answer yet". `sent` is the word on the button of a match card after the press.
  asked: (name: string) => `You asked ${name} to be friends. They must accept first.`, sent: 'Asked',
  // One line for a player who refuses, who blocks and who is gone.
  cannot: (name: string) => `You cannot add ${name} now.`,
  failed: 'Could not load your friends.', again: 'Try again', offline: 'No connection. Try again.', silent: 'No answer yet. Try again.',
  ended: 'If you are friends, that ends too.', unread: 'Not loaded. Try again.', invites: 'Invites and friend requests',
} as const;
const friendNews = /^(?:\S+ is your friend now|You asked \S+ to be friends\. They must accept first|You cannot add \S+ now)\.$/;
/** A sent invite or link: Home shows it as a short status line, not as a note that stays (main.ts toast). */
export const passingNote = (message: string) => message === personText.linkCopied || message === personText.linkReady
  || message === personText.noNextGame || message === 'Invite declined.' || friendNews.test(message) || /^Invite sent\. .+ can accept on Home\.$/.test(message);
/** "{result}, {when}" of a Play again row, for example "You win, 2 days ago". */
export function againLine(name: string, result: 'won' | 'lost' | 'drawn' | null, ago: number | null): string {
  const words = result === 'won' ? 'You win' : result === 'lost' ? `${name} wins` : result === 'drawn' ? 'Draw' : '';
  const when = ago === null ? '' : `${agoWords(Math.max(0, ago))} ago`;
  return [words, when].filter(Boolean).join(', ');
}

export const landingText = {
  brand: 'King Down', loading: 'Loading the invite…',
  title: (inviter: string) => `${inviter} invites you to play`, titlePlain: 'A friend invites you to play',
  line: 'Chess with new pieces.', time: '3 days a turn', side: (white: boolean) => white ? 'You start as White' : 'You go second as Black',
  join: 'Join match', signIn: 'Sign in to join',
  ended: 'This invite has ended', endedLine: 'It was used, cancelled or too old. Ask for a new one.',
  own: 'This is your invite', ownLine: 'Send this link to a friend. Your friend opens it to join.', again: 'Send the link again', back: 'Home',
  limit: (count: number, inviter: string | null) => `You have ${count} matches with ${inviter ?? 'this player'}`, limitLine: 'Finish one of them first.', games: 'Open your matches',
  bad: 'This link does not open a match', badLine: 'It may be old or not complete. Ask your friend for a new link.',
  inviteBack: (inviter: string) => `Invite ${inviter} to a new match`, inviteSent: (inviter: string) => `Invite sent to ${inviter}.`,
  computer: 'Play Bot',
  /** The painted page of an old invitation (play/after/past-invite.ts). */
  past: 'This link has expired.', inviteFriend: 'Invite a friend',
} as const;

/** A waiting deletion, as each device says it. `runAfter` is the server's date: the deletion runs in the first night after it. */
const day = (runAfter: string) => new Date(runAfter).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
export const leavingText = {
  due: (runAfter: string) => `Your account is due for deletion after ${day(runAfter)}.`,
  told: (runAfter: string) => `Your account is due for deletion after ${day(runAfter)}. To keep it, open Settings.`,
  keep: 'Keep my account', kept: 'Your account stays.', failed: 'No reply. Your account is still due for deletion. Try again.',
};
/** The guest seat (docs/specs/guest-friend-links, "Screens (web)"). */
export const guestText = {
  play: 'Join as guest', noAccount: 'No account needed. Play in this browser.', signIn: 'Sign in instead',
  unsaved: 'You can play now, but this browser cannot save your place. Do not close or reload this page.',
  accountNeeded: 'This match needs an account. Sign in to join.',
  otherBrowser: 'Already playing? Open the link in the browser where you joined.',
  gameLimit: 'You have 3 matches without an account. Finish one, or sign in to play more.',
  keep: 'This match is only in this browser.', keepAction: 'Keep this match',
  keepYours: (friends: readonly string[]) => friends.length > 1 ? `Keep your ${friends.length} matches` : `Keep your match with ${friends[0]}`,
  whose: (name: string) => `This device is signed in as ${name}. The match moves to that account.`, keepAs: (name: string) => `Keep it as ${name}`,
  saving: 'Saving your match…', saved: 'This match is now in your account.',
  ownGame: 'This account plays the other side of this match. Sign in with another account to keep it.',
  claimed: 'This match is already in another account.', expired: 'Your guest place in this match has ended.',
  pairLimit: (count: number, handle: string) => `You have ${count} matches with ${handle}. Finish one, then keep this match.`,
  blocked: 'This match cannot move to this account.',
  failed: 'Could not save your match. Try again.',
  lostTitle: 'This guest seat has ended', lostLine: 'Sign in to play this match.',
  keepTitle: 'Sign in to keep this match', keepLine: 'Your match stays saved.', signInAction: 'Sign in',
  challenge: 'Challenge a friend',
} as const;
