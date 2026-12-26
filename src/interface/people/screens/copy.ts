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
  join: (inviter: string | null) => inviter ? `Sign in to join ${inviter}'s game` : "Sign in to join your friend's game",
  again: 'Sign in again',
  line: 'Your game stays with your account. Other players see your game name and picture, never your sign-in photo.',
  againLine: 'Your sign-in has ended. Your turn stays on this device. Sign in to send it.',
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
  noReach: 'Could not reach the sign-in service. Check your connection and try again.',
  serviceFault: 'The sign-in service has a problem. Try again later.',
  // S3: the name.
  nameTitle: 'You play as', nameLine: 'Other players see this name and picture.',
  checkingName: 'Checking your name…',
  playAs: (name: string) => `Play as ${name}`, change: 'Change name or picture',
  nameFailed: 'Could not save your name. Check your connection and try again.',
} as const;

export const figureText = {
  title: 'Your picture', change: 'Change your picture', failed: 'Your picture is not saved. Try again.',
  /** The name of a figure for a screen reader. */
  name: (icon: string, king: boolean) => icon[0].toUpperCase() + icon.slice(1) + (king ? ' King' : ''),
} as const;

export const recoveryText = {
  signedIn: 'Signed in. Turn sent.',
  otherTitle: 'This game is for another account',
  otherLine: (name: string) => `You are signed in as ${name}. Sign in with the account that plays this game.`,
  switch: 'Switch account', switchLine: (name: string) => `We sign out ${name} on this device. Then you sign in with the other account.`, cancel: 'Cancel',
  downTitle: 'Sign-in does not work now',
  downLine: 'Try again in a few minutes.',
  computer: 'Play Bot', tryAgain: 'Try again',
  offline: 'No connection. Your games on this device still work.',
  service: 'The game service does not answer. Your games are safe. Try again in a few minutes.',
  goneTitle: 'This game is not here', goneLine: "The other player's account was deleted, or the game ended.",
  back: 'Home',
} as const;

export const personText = {
  title: 'Play a friend', game: 'Game', time: '3 days per move. Both get the same lineup.',
  again: 'Recent players', invite: 'Send invite', link: 'Get invite link', making: 'Making your game…',
  byName: 'Invite by name',
  field: 'Friend’s name', known: 'Players you know', hint: 'Type at least 2 letters.', none: 'No player has this name.', self: "This is your name. Enter a friend's name.",
  linkField: 'Link', copyLink: 'Copy this link and send it to your friend.',
  // The iOS share sheet can put text and a URL in separate clipboard items. Keep one pasteable message.
  share: (you: string, link: string) => `${you || 'A friend'} invites you to a game of King Down.\n${link}`,
  linkTitle: 'Invite link', shareLink: 'Share link', copy: 'Copy link',
  linkReady: 'You can return to this game from Home.', linkCopied: 'Invite link copied. Send it to your friend.',
  noNextGame: 'No other game waits for you now.',
  inviteSent: (name: string) => `Invite sent. ${name} can accept on Home.`,
  openLimit: 'You have 2 open links. Cancel one in Your games first.',
  openInvites: 'You have 10 open invites. Cancel one in Your games first.',
  inviteLimit: (name: string) => `You sent ${name} 2 invites. Cancel one, or wait.`,
  gameLimit: (count: number, name: string) => `You have ${count} games with ${name}. Finish one of them first.`,
  closed: (name: string) => `${name} does not take invites now.`,
  tooMany: 'Too many tries. Wait a minute and try again.',
} as const;
/** A sent invite or link: Home shows it as a short status line, not as a note that stays (main.ts toast). */
export const passingNote = (message: string) => message === personText.linkCopied || message === personText.linkReady
  || message === personText.noNextGame || message === 'Invite declined.' || /^Invite sent\. .+ can accept on Home\.$/.test(message);
/** "{result}, {when}" of a Play again row, for example "You win, 2 days ago". */
export function againLine(name: string, result: 'won' | 'lost' | 'drawn' | null, ago: number | null): string {
  const words = result === 'won' ? 'You win' : result === 'lost' ? `${name} wins` : result === 'drawn' ? 'Draw' : '';
  const when = ago === null ? '' : `${agoWords(Math.max(0, ago))} ago`;
  return [words, when].filter(Boolean).join(', ');
}

export const landingText = {
  brand: 'King Down', loading: 'Loading the invite…',
  title: (inviter: string) => `${inviter} invites you to a game`, titlePlain: 'A friend invites you to a game',
  line: 'Chess with new pieces. Checkmate wins.', time: '3 days per move', side: (white: boolean) => white ? 'You start as White' : 'You go second as Black',
  join: 'Join game', signIn: 'Sign in to join',
  ended: 'This invite has ended', endedLine: 'It was used, cancelled or too old. Ask for a new one.',
  own: 'This is your invite', ownLine: 'Send this link to a friend. Your friend opens it to join.', again: 'Send the link again', back: 'Home',
  limit: (count: number, inviter: string | null) => `You have ${count} games with ${inviter ?? 'this player'}`, limitLine: 'Finish one of them first.', games: 'Open your games',
  bad: 'This link does not open a game', badLine: 'Part of the link may be missing. Ask your friend to send it again.',
  inviteBack: (inviter: string) => `Invite ${inviter} to a new game`, inviteSent: (inviter: string) => `Invite sent to ${inviter}.`,
  computer: 'Play Bot',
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
  unsaved: 'Your seat stays for this visit. It cannot save on this device.',
  accountNeeded: 'This game needs an account. Sign in to join.',
  otherBrowser: 'Do you play this game already? Open the link in the browser where you joined.',
  gameLimit: 'You have 3 games with no account. Finish one, or sign in to play more.',
  keep: 'Rejoin in this browser.', keepAction: 'Keep this game',
  keepYours: (friends: readonly string[]) => friends.length > 1 ? `Keep your ${friends.length} games` : `Keep your game with ${friends[0]}`,
  whose: (name: string) => `This device is signed in as ${name}. The game moves to that account.`, keepAs: (name: string) => `Keep it as ${name}`,
  saving: 'Saving your seat…', saved: 'Your seat is saved to your account.',
  ownGame: 'This account plays the other side of this game. Sign in with another account to keep it.',
  claimed: 'This seat is saved to another account.', expired: 'This guest seat has expired.',
  pairLimit: (count: number, handle: string) => `You have ${count} games with ${handle}. Finish one, then keep this game.`,
  blocked: 'This seat cannot move to this account.',
  failed: 'Your seat cannot save now. Try again.',
  lostTitle: 'This seat is on another device', lostLine: 'Sign in to play this game.',
  keepTitle: 'Sign in to keep this game', keepLine: 'Your game stays saved.', signInAction: 'Sign in',
  challenge: 'Challenge a friend',
} as const;
