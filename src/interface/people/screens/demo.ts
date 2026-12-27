/**
 * The test page of the people screens (`people.html`, docs/specs/people-screens). Each state has an address:
 * `people.html#<state>`. A fixture stands in for the server and the sign-in service: the page signs in nowhere and
 * calls no server. `window.peopleDemo` gives the calls and the faults to the browser checks.
 */
import '../../ui/tokens.css';
import '../../ui/components.css';
import type { Icon } from '../../../account/profile';
import type { JoinPreview } from '../../../match/protocol';
import { INVITE_NOTICES } from '../../../match/invite-notices';
import { OnlineError } from '../../../online/client';
import { button } from '../../ui/kit.js';
import { recoveryText, type Way } from './copy';
import { fakeFriends } from '../fake-friends';
import { chooseFigure, type FigureHost } from './figure';
import { inHall } from '../../play/hall/asked';
import { friendPage, type FriendsHost } from './friends';
import { landingPage, type LandingHost } from './landing';
import { nameSearch, personSheet, playPerson, type PersonHost, type Recent, type Rules } from './person';
import { recoveryPanel, signInAgain } from './recovery';
import { node, peopleSheet } from './sheet';
import { nameSheet, serviceDown, signInSheet, EMAIL_STEP_KEY } from './sign-in';

type Fault = { code: string; status: number; message?: string } | 'network' | 'banned';
const calls: string[] = [], faults = new Map<string, Fault[]>(), copied: string[] = [], shared: ShareData[] = [], toasts: string[] = [];
const query = new URLSearchParams(location.search);
const slow = Number(query.get('wait') ?? 300);
const wait = (ms = slow) => new Promise(done => setTimeout(done, ms));
let seed = 7;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const DAY = 86_400_000, now = Date.parse('2026-11-14T12:00:00Z');
const TOKEN = 'k'.repeat(43), LINK = `${location.origin}/j#${TOKEN}`;
let me: { handle: string | null; icon: Icon | null } | null = { handle: 'alex', icon: 'frost' };
let rules: Rules = 'pieces';
/** The guest seat of the landing: null is a page with no guest path (the iOS app, or main). */
let guestOn: boolean | null = null;
const taken = new Set(['quiet-flame-36']);
const players = ['dana-r', 'danny-k', 'noor-k', 'eli-stone', 'ezra-m'].map((handle, i) => ({ handle, icon: (['frost', 'flame', 'shadow', 'ogre', 'knight'] as Icon[])[i] }));
let recent: Recent[] = [
  { handle: 'dana-r', icon: 'frost', result: 'won', at: new Date(now - 2 * DAY).toISOString() },
  { handle: 'noor-k', icon: 'flame', result: 'drawn', at: new Date(now - 6 * DAY).toISOString() },
  { handle: 'eli-stone', icon: 'shadow', result: 'lost', at: new Date(now - 20 * DAY).toISOString() },
  { handle: 'ezra-m', icon: 'knight', result: 'won', at: new Date(now - 40 * DAY).toISOString() },
];

/** One fixture call: it logs, waits, and throws a fault from the queue. */
async function call<T>(name: string, answer: () => T, ms = slow): Promise<T> {
  calls.push(name); await wait(ms);
  const fault = faults.get(name)?.shift();
  if (fault === 'network') throw new TypeError('Failed to fetch');
  if (fault === 'banned') throw Object.assign(new Error('banned'), { status: 403, code: 'user_banned' });
  if (fault) throw fault.code.startsWith('auth:') ? Object.assign(new Error(fault.code), { status: fault.status }) : new OnlineError(fault.code as never, fault.status, fault.message ?? `Fixture ${fault.code}`);
  return answer();
}
/** Friends: `me` is the player of this page, and each name of the list has an account (`fake-friends.ts`). */
const crowd = [...players.map(player => player.handle), ...Array.from({ length: 30 }, (_, i) => `friend-${i + 1}`)];
const book = fakeFriends(['me', ...crowd], async actor => ({ user_id: `id-${actor}`, handle: actor === 'me' ? me?.handle ?? null : actor, icon: players.find(player => player.handle === actor)?.icon ?? null }));
const served = async <T>(name: string, answer: () => Promise<T>): Promise<T> => { await call(name, () => undefined); return answer().catch(error => { throw new OnlineError(error.code, error.status, error.message); }); };
const befriend = async (...names: string[]) => { for (const name of names) { await book.relate(name, { kind: 'follow', user_id: 'id-me' }); await book.relate('me', { kind: 'follow', handle: name }); } };
const asksMe = (name: string) => book.relate(name, { kind: 'follow', user_id: 'id-me' });
let asking: Awaited<ReturnType<typeof book.requests>> = [];
const friends: FriendsHost = {
  api: {
    friends: ({ handle }) => served(handle ? `friends:${handle}` : 'friends', () => book.page('me', handle)),
    askFriend: player => served(`ask:${player.user_id}`, async () => (await book.relate('me', { kind: 'request_id' in player ? 'accept' : 'follow', ...player }))! as { state: 'friend' | 'asked' }),
    relate: (kind, player) => served(`${kind}:${player.user_id}`, async () => { await book.relate('me', { kind, ...player }); }),
    unrelate: (kind, player) => served(`end:${player.user_id}`, () => book.unrelate('me', { kind, ...player })),
  },
  requests: () => asking,
  changed: () => { calls.push('changed'); },
};
/** The friends page after `before` has made the friends of the state. */
const friendState = (before: () => Promise<unknown>) => () => void before().then(async () => { asking = await book.requests('me'); open(row => { const sheet = peopleSheet(row); void friendPage(sheet, { ...host, friends }, rules, () => sheet.close()); }); });
const preview = (handle: string, icon: Icon): JoinPreview => ({ code: 'ABCDEF', options: { kingPowers: false, cards: false } as JoinPreview['options'], colour: state === 'landing-valid' ? 'white' : 'black', kind: 'friend', creator: { handle, icon }, expires_at: new Date(now + 6 * DAY).toISOString() });

const live = node('p', 'demo-toast'); live.setAttribute('role', 'status'); live.hidden = true;
function toast(text: string) { toasts.push(text); live.textContent = text; live.hidden = false; }
const host: PersonHost & LandingHost & FigureHost = {
  me: () => me,
  get rules() { return rules; }, setRules: value => { rules = value; calls.push(`rules:${value}`); },
  ways: () => call<Way[]>('ways', () => (query.get('ways') ?? 'email,github,google,facebook').split(',') as Way[], 150),
  // The ways that the fixture can offer. `?bound=` sets them apart from `?ways=`, the answer.
  possibleWays: () => (query.get('bound') ?? 'email,github,google,facebook').split(',') as Way[],
  start: way => call(`start:${way}`, () => { me = { handle: null, icon: null }; }),
  sendCode: email => call(`sendCode:${email}`, () => undefined),
  verifyCode: (email, code) => call(`verifyCode:${code}`, () => { if (code !== '123456') throw Object.assign(new Error('bad code'), { status: 400 }); me = { handle: null, icon: null }; void email; }),
  checkName: handle => call(`checkName:${handle}`, () => !taken.has(handle), 100),
  saveName: name => call(`saveName:${name.handle}`, () => { me = { handle: name.handle, icon: name.icon }; }),
  saveFigure: icon => call(`saveFigure:${icon}`, () => { me = { handle: me?.handle ?? null, icon }; }),
  changeName: () => toast('The name editor (S4) opens here. It is not in this stage.'),
  playComputer: () => { calls.push('playComputer'); toast('Play Bot opens here.'); },
  recent: () => call('recent', () => recent, 100),
  known: () => call('known', () => players.slice(0, 3), 100),
  find: text => call(`find:${text}`, () => { const found = players.filter(p => p.handle.startsWith(text)); if (!found.length) throw new OnlineError('NOT_FOUND', 404, INVITE_NOTICES.notFound); return found; }, 100),
  createLink: value => call(`createLink:${value}`, () => LINK, Number(query.get('make') ?? 600)),
  invite: (player, value) => call(`invite:${typeof player === 'string' ? player : player.user_id}:${value}`, () => undefined),
  toast,
  copy: async text => { copied.push(text); return query.get('copy') !== 'fail'; },
  ...(query.has('touch') && { coarse: true, share: async (data: ShareData) => { shared.push(data); if (query.get('share') === 'cancel') throw new DOMException('Share canceled', 'AbortError'); } }),
  storage: sessionStorage, random, now: () => now,
  preview: () => call('preview', () => { if (!me) throw new OnlineError('UNAUTHENTICATED', 401, 'Sign in to play online'); return preview(state === 'landing-own' ? 'alex' : 'jo-m', 'flame'); }),
  join: () => call('join', () => { root.replaceChildren(node('h1', '', 'Joined'), node('p', '', 'The board opens here. The join of the parts wires the game screen.')); }),
  inviteBack: handle => call(`inviteBack:${handle}`, () => undefined),
  toPlay: () => { calls.push('toPlay'); location.hash = ''; },
  href: LINK,
  get guest() {
    return guestOn === null ? undefined : {
      enabled: () => call('guestEnabled', () => guestOn === true, 100),
      join: () => call('guestJoin', () => { root.replaceChildren(node('h1', '', 'Joined as a guest'), node('p', '', 'The board opens here.')); }),
      playBot: () => { calls.push('playBot'); toast('A Bot game starts here.'); },
    };
  },
};
Object.assign(window, { peopleDemo: { calls, faults, copied, shared, toasts, book, fail: (name: string, ...list: Fault[]) => faults.set(name, [...(faults.get(name) ?? []), ...list]), host } });

const root = document.querySelector<HTMLElement>('#people-demo')!;
let state = '';
const STATES: Record<string, () => void> = {
  'person': () => open(row => playPerson(host, row)),
  'person-new': () => { recent = []; open(row => playPerson(host, row)); },
  'person-signed-out': () => { me = null; open(row => playPerson(host, row)); },
  'person-no-name': () => { me = { handle: null, icon: null }; open(row => playPerson(host, row)); },
  'by-name': () => open(row => { const sheet = peopleSheet(row); nameSearch(sheet, host, rules, () => personSheet(sheet, host)); }),
  'friends': friendState(() => befriend('dana-r', 'danny-k', 'noor-k')),
  'friends-none': friendState(async () => {}),
  'friends-many': friendState(() => befriend(...crowd.slice(5))),
  'friends-asked': friendState(async () => { await befriend('dana-r'); await asksMe('eli-stone'); await asksMe('noor-k'); }),
  'friends-failed': friendState(async () => { faults.set('friends', ['network']); }),
  'sign-in': () => { me = null; open(row => signInSheet(peopleSheet(row), host, { kind: 'person' }, () => toast('Signed in.'))); },
  'sign-in-retry': () => { me = null; open(row => signInSheet(peopleSheet(row), host, { kind: 'person' }, () => toast('Signed in.'), 'retry')); },
  'sign-in-expired': () => { me = null; open(row => signInSheet(peopleSheet(row), host, { kind: 'person' }, () => toast('Signed in.'), 'expired')); },
  'sign-in-down': () => { me = null; open(row => serviceDown(peopleSheet(row), host, () => toast('Try again.'))); },
  'code': () => { me = null; sessionStorage.setItem(EMAIL_STEP_KEY, JSON.stringify({ address: 'jo@example.com', at: now - 60_000 })); open(row => signInSheet(peopleSheet(row), host, { kind: 'person' }, () => toast('Signed in.'))); },
  'name': () => { me = { handle: null, icon: null }; open(row => nameSheet(peopleSheet(row), host, name => toast(`Saved ${name.handle}.`))); },
  'figure': () => open(row => chooseFigure(host, row)),
  'figure-new': () => { me = { handle: 'brave-ogre-42', icon: null }; open(row => chooseFigure(host, row)); },
  'again': () => open(row => signInAgain(host, () => toast(recoveryText.signedIn), row)),
  'landing-valid': () => landing(TOKEN),
  'landing-plain': () => { me = null; landing(TOKEN); },
  'landing-own': () => landing(TOKEN),
  'landing-ended': () => { faults.set('preview', [{ code: 'INVITE_UNAVAILABLE', status: 409, message: INVITE_NOTICES.expired }]); landing(TOKEN); },
  'landing-ended-known': () => { faults.set('join', [{ code: 'INVITE_UNAVAILABLE', status: 409, message: INVITE_NOTICES.closed }]); landing(TOKEN); },
  'landing-limit': () => { faults.set('join', [{ code: 'FRIEND_GAME_LIMIT', status: 409, message: INVITE_NOTICES.gameLimit(5, 'jo-m', true) }]); landing(TOKEN); },
  'landing-blocked': () => { faults.set('preview', [{ code: 'INVITE_UNAVAILABLE', status: 404, message: INVITE_NOTICES.unavailable }]); landing(TOKEN); },
  'landing-bad': () => landing('ABCDEF'),
  'landing-service': () => { faults.set('preview', ['network']); landing(TOKEN); },
  'landing-guest': () => { me = null; guestOn = true; landing(TOKEN); },
  'landing-guest-off': () => { me = null; guestOn = false; landing(TOKEN); },
  'landing-guest-signed-in': () => { guestOn = true; landing(TOKEN); },
  'landing-guest-ended': () => { me = null; guestOn = true; faults.set('guestJoin', [{ code: 'INVITE_UNAVAILABLE', status: 409, message: INVITE_NOTICES.expired }]); landing(TOKEN); },
  'landing-guest-closed': () => { me = null; guestOn = true; faults.set('guestJoin', [{ code: 'GUEST_OFF', status: 403, message: 'New guest seats are closed. Sign in to join.' }]); landing(TOKEN); },
  'account': () => panel(recoveryPanel('account', { toPlay: host.toPlay, switchAccount: () => toast('Signed out. The sign-in sheet opens here.'), retry: () => {} }, 'alex')),
  'gone': () => panel(recoveryPanel('gone', { toPlay: host.toPlay, switchAccount: () => {}, retry: () => {} })),
  'down': () => panel(recoveryPanel('down', { toPlay: host.toPlay, switchAccount: () => {}, retry: () => toast('The game reads again.') })),
};
/** A stand-in for Play: the row that opens the sheet. */
function open(start: (row: HTMLElement) => void) {
  const row: HTMLButtonElement = button('Play a friend', { onPress: () => start(row) });
  row.dataset.demoOpen = '';
  root.replaceChildren(node('h1', '', 'King Down'), node('p', 'people-muted', 'Test page: the Play screen is not part of this stage.'), row, live);
  start(row);
}
function landing(fragment: string) { root.replaceChildren(landingPage(host, fragment, inHall() ? () => { calls.push('inviteFriend'); } : undefined), live); }
function panel(element: HTMLElement) { root.replaceChildren(element, live); }
function index() {
  const list = node('ul', 'demo-states');
  for (const name of Object.keys(STATES)) { const item = node('li'), link = node('a', '', name); link.href = `#${name}`; item.append(link); list.append(item); }
  root.replaceChildren(node('h1', '', 'People screens'), node('p', 'people-muted', 'Test page of stage people2. A fixture answers; nothing leaves this page.'), list, live);
}
function route() {
  document.querySelectorAll('dialog').forEach(dialog => dialog.remove());
  state = location.hash.slice(1); live.hidden = true;
  (STATES[state] ?? index)();
}
addEventListener('hashchange', route);
route();
