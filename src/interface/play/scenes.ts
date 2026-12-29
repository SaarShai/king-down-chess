/**
 * The test page of the play screen (`play-scenes.html?scene=<name>`). Each scene is a state of the play screen: the
 * page writes the scene's records into a memory store, loads the play screen, presses the scene's controls, then sets
 * `document.body.dataset.sceneReady`. The memory store stands in for `localStorage` and `sessionStorage`, so the
 * player's saved game and sign-in on this origin stay as they are. An empty memory cache store stands in for `caches`, and
 * the page has no `navigator.serviceWorker`, so the origin's caches and service workers stay as they are. `fetch` answers `/api` from the scene data and
 * refuses all else: the page sends no request to the game server or to a different host.
 * Add a scene: one entry in SCENES (records, steps, the selector that shows the state).
 */
import { PAGE_ENGINE } from '../../account-game/engine-identity';
import { memoryStorage } from '../people/fake-server';
import { rulesOf } from './saved';
import { panelText, text } from './texts';

type Step = string | { control: string };
interface Scene { save?: object; /** One match is over: Home shows its switches and plates. */ played?: boolean; online?: object; games?: Record<string, object>; invitations?: object[]; steps?: Step[]; top?: boolean; ready: string; readyText?: string }
// White to move; the opponent's queen mates on h4 (the "fool's mate").
const LOST = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w - - 1 3';
const SOLO = { back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', rules: { kings: [null, null], hands: [[], []] }, pace: 'off' };
const HAND = ['IceWall', 'Haste', 'Salvation', 'MirrorB'] as const;
const SOLO_BOTH = { ...SOLO, sound: false, rules: rulesOf('both',
  [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'DeathTouch' }], [[...HAND], [...HAND]]) };
// The rules reject a hand with a spendable power. Use the same position with Powers only to arm Freeze.
const SOLO_POWERS = { ...SOLO, sound: false, rules: rulesOf('powers',
  [{ king: 'Frost', power: 'Freeze' }, { king: 'Shadow', power: 'DeathTouch' }], [[], []]) };
// The longest card names in one hand.
const LONG_HAND = { ...SOLO, sound: false, rules: rulesOf('both',
  [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Mud', power: 'March' }], [['Salvation', 'EarthQuake', 'FireStarter', 'IceWall'], [...HAND]]) };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';
// The online reader checks the wire position against the replay. These rules have no castling rights.
const YOUR_MOVE = { status: 'playing', turn: 0, action: 'ready', engine_fingerprint: PAGE_ENGINE, in_check: false, fen: START, rules: SOLO_BOTH.rules,
  kings: SOLO_BOTH.rules.kings, hands: SOLO_BOTH.rules.hands, history: { initial_fen: START, actions: [] },
  deadline_at: new Date(Date.now() + 2.5 * 86_400_000).toISOString(),
  opponent: { handle: 'test-b', icon: 'frost', avatar: null, computer: false, deleted: false, last_seen_ms: 0 } };
const THEIR_MOVE = { ...YOUR_MOVE, turn: 1, action: 'waiting',
  fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1 l', history: { initial_fen: START, actions: ['e2-e4'] } };
const BOARD = '.play-game:has(.play-grid:not([inert])):has(.play-own .play-power)';
const WITH_HAND = `${BOARD}:has(.play-hand > .play-card:nth-child(4):last-child)`;
const knight = { control: '.play-square[data-square="6"]' };
// The saved game's card on Home is the Continue button; its name also holds the opponent and the state.
const resume = { control: '.home-resume[data-saved="computer"]' };
// With ?custom=1 New game opens the whole sheet. Without it, the choices of a Bot match stand on Home.
const NEW_GAME = { control: '.home-hero-new, .home-side-new' };
const tile = (name: 'powers' | 'cards' | 'clock') => ({ control: `.home-tile[data-tile=${name}]` });
const plate = (seat: 'own' | 'other') => ({ control: `.home-plate[data-seat=${seat}]` });
// One fold of the sheet holds the clock, the powers, the cards and More options.
const FOLD = { control: '.setup-options:not([open]) > summary' };
// The words at the foot when it is your turn.
const TURN = 'Your turn', FOOT = '.play-foot';
// Learn on Home has a door to each section of the Guide. A section or entry change draws a new book; the
// old one leaves with .shell-departing.
const LEARN = { control: '.home-learn' }, BOOK = '.field-guide:not(.shell-departing)';
const ROW_0 = '00000000-0000-4000-8000-0000000000a0', ROW_A = '00000000-0000-4000-8000-0000000000a1', ROW_B = '00000000-0000-4000-8000-0000000000a2', ROW_C = '00000000-0000-4000-8000-0000000000a3', ROW_D = '00000000-0000-4000-8000-0000000000a4';
// Ticket 17: a claim game (the friend's time is up), a result that the friend won, and a "Their move" game.
const RESULT_GAMES = {
  [ROW_C]: { ...THEIR_MOVE, game_id: ROW_C, deadline_at: new Date(Date.now() - 60_000).toISOString(), opponent: { ...THEIR_MOVE.opponent, handle: 'bold-ogre-97' } },
  [ROW_D]: { ...THEIR_MOVE, game_id: ROW_D, status: 'finished', action: 'done', result: { winner: 1, reason: 'resignation' }, deadline_at: null, opponent: { ...THEIR_MOVE.opponent, handle: 'quiet-bishop-7' } },
  [ROW_A]: { ...THEIR_MOVE, game_id: ROW_A, opponent: { ...THEIR_MOVE.opponent, handle: 'midnight-rook-42' } },
};
const INVITATION = { revision: 1, invite_id: '00000000-0000-4000-8000-0000000000b1', game_id: '00000000-0000-4000-8000-0000000000b2', direction: 'incoming',
  recipient_id: '00000000-0000-4000-8000-000000000002', player: { user_id: '00000000-0000-4000-8000-0000000000b3', handle: 'brave-knight-31', icon: 'frost', avatar: null },
  options: null, expires_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), state: 'open' };
const LOSS = { status: 'finished', result: { winner: 1, reason: 'checkmate' }, fen: LOST, rematch_offer: null };
const SCENES: Record<string, Scene> = {
  'online-loss': { online: LOSS, ready: '.play-result' },
  'online-loss-offer': { online: { ...LOSS, rematch_offer: 1 }, ready: '.play-result' },
  // The opponent resigns, then offers a rematch: five controls under the result.
  'online-win-offer': { online: { ...LOSS, result: { winner: 0, reason: 'resignation' }, rematch_offer: 1, opponent: THEIR_MOVE.opponent }, ready: '.play-result' },
  // The server gave a badge for this match: its statue lands on the way Home (shelf/matches.ts).
  'online-win-badge': { online: { ...LOSS, result: { winner: 0, reason: 'resignation' }, outcome: { rating_before: null, rating: null, provisional: false, badges: [{ badge: 'stranger_match', earned_at: new Date().toISOString() }] }, opponent: THEIR_MOVE.opponent }, ready: '.play-result' },
  'online-win-wait': { online: { ...LOSS, result: { winner: 0, reason: 'resignation' }, rematch_offer: 0, opponent: THEIR_MOVE.opponent }, ready: '.play-result' },
  'online-draw-offer': { online: { ...YOUR_MOVE, draw_offer: 1 }, ready: '.play-game[data-online-action="true"]' },
  // The opponent's move time ends: Claim win.
  'online-end': { online: { ...THEIR_MOVE, abort_open: true, deadline_at: new Date(Date.now() - 60_000).toISOString() }, ready: '.online-actions[data-claim=end]' },
  'online-claim': { online: { ...THEIR_MOVE, deadline_at: new Date(Date.now() - 60_000).toISOString() }, ready: '.online-status .online-actions .kd-button' },
  // The opponent takes a pawn, and it is your turn.
  'online-captured': { online: { ...YOUR_MOVE, fen: 'rnbqkbnr/ppp1pppp/8/8/4p3/P7/1PPP1PPP/RNBQKBNR w - - 0 3 lP',
    history: { initial_fen: START, actions: ['e2-e4', 'd7-d5', 'a2-a3', 'd5xe4'] } },
    ready: '.play-game:has(.play-hand > .play-card:nth-child(4):last-child) .play-reader .turn-clock' },
  'solo-result': { save: SOLO, steps: [resume, text.menu, text.resign, text.resign], ready: '.play-result' },
  // The Rook mates on the back rank (a3-a8); the King takes the last pawn (a1xb2): insufficient material.
  'solo-win': { save: { ...SOLO, back: '', fen: '7k/6pp/8/8/8/R7/8/6MK w - - 0 1', moves: [] },
    steps: [resume, { control: '.play-square[data-square="16"]' }, { control: '.play-square[data-square="56"]' }, text.finish], ready: '.play-result' },
  'solo-draw': { save: { ...SOLO, back: '', fen: 'k7/8/8/8/8/8/1p6/K7 w - - 0 1', moves: [] },
    steps: [resume, { control: '.play-square[data-square="0"]' }, { control: '.play-square[data-square="9"]' }, text.finish], ready: '.play-result' },
  'solo-turn': { save: SOLO_BOTH, steps: [resume],
    ready: `${WITH_HAND}[data-state="ready"]:has(.play-turn) ${FOOT}`, readyText: TURN },
  // The list of all moves, one on each line, and the board one move back.
  'solo-list': { save: { ...SOLO_BOTH, moves: ['e2-e4', 'd7-d5', 'a2-a3', 'd5xe4'] }, steps: [resume, { control: '.match-scroll .scroll-toggle' }], ready: `${WITH_HAND} .match-scroll[data-open] .scroll-move[aria-current]` },
  'solo-look-back': { save: { ...SOLO_BOTH, moves: ['e2-e4', 'd7-d5', 'a2-a3', 'd5xe4'] }, steps: [resume, 'Look back'], ready: `${WITH_HAND}[data-looking] .play-board` },
  'solo-pawns': { save: { ...SOLO, rules: rulesOf('powers',
      [{ king: 'Shadow', power: 'Darkness' }, { king: 'Mud', power: 'March' }], [[], []]) },
    steps: [resume], ready: `${BOARD}[data-state="ready"] ${FOOT}`, readyText: TURN },
  'solo-long-hand': { save: LONG_HAND, steps: [resume],
    ready: `${WITH_HAND}[data-state="ready"]:has(.play-turn) ${FOOT}`, readyText: TURN },
  // The Bot takes a pawn.
  'solo-captured': { save: { ...SOLO_BOTH, moves: ['e2-e4', 'd7-d5', 'a2-a3', 'd5xe4'] }, steps: [resume],
    ready: `${WITH_HAND}[data-state="ready"] ${FOOT}`, readyText: TURN },
  'online-your-move': { online: YOUR_MOVE,
    ready: '.play-game:has(.play-hand > .play-card:nth-child(4):last-child) .play-reader .turn-clock' },
  'online-their-move': { online: THEIR_MOVE, ready: '.play-game[data-online]:has(.play-hand > .play-card:nth-child(4):last-child) .match-scroll' },
  // You wait, and another game waits for you.
  'online-next-game': { online: THEIR_MOVE, games: { [ROW_A]: { ...YOUR_MOVE, game_id: ROW_A, opponent: { ...THEIR_MOVE.opponent, handle: 'midnight-rook-42' } } },
    ready: '.play-next-game:not([hidden])' },
  'solo-piece-reader': { save: SOLO_BOTH, steps: [resume, knight],
    ready: `${WITH_HAND} .play-reader:has(.learn-short) .play-title`, readyText: 'Knight' },
  'solo-card-reader': { save: SOLO_BOTH, steps: [resume, { control: '.play-hand .play-card:first-child' }],
    ready: `${WITH_HAND}[data-armed="ward"] .play-reader:has(.play-title) .learn-short`, readyText: 'Your piece cannot be captured next turn. You can still move.' },
  'solo-staged': { save: SOLO_BOTH, steps: [resume, knight, { control: '.play-square[data-square="21"]' }],
    ready: `${WITH_HAND}[data-state="draft"] .play-turn:has(button:first-child:not([aria-disabled="true"]):not([data-mode="replay"])) [data-turn-state="ready"]`,
    readyText: text.finish },
  'solo-power-armed': { save: SOLO_POWERS, steps: [resume, { control: '.play-own .play-power' }],
    ready: `${BOARD}[data-armed="freeze"] .play-reader:has(.play-title) .learn-short`, readyText: 'An enemy piece misses its next turn. You can still move.' },
  'menu': { save: SOLO, steps: [resume, text.menu], ready: 'dialog.game-menu-dialog[open]' },
  // The choices of a match against the Bot stand on Home (owner, 25 December): two plates, two switches, the clock. A first visit has none of them.
  'new-game': { played: true, ready: '.play-home .home-tile[data-tile=cards]' },
  'setup-both': { played: true, steps: [tile('powers'), tile('cards')], ready: '.play-home .home-tile[data-tile=cards][aria-checked="true"]' },
  'setup-powers': { played: true, steps: [tile('powers'), plate('own')], ready: '.home-choice [data-king]' },
  'setup-bot': { played: true, steps: [tile('powers'), tile('cards'), plate('other')], ready: '.home-choice [data-king]' },
  'setup-clock': { played: true, steps: [tile('clock')], ready: '.home-choice [role="radio"]' },
  'setup-cards': { steps: [NEW_GAME, FOLD, { control: '.setup-feature-edit' }], ready: '.setup-overlay:not([hidden]) [data-choice="cards"]' },
  'home-signed-out': { ready: '.play-home[data-state="new"] .home-settings-btn' },
  'home-saved': { save: SOLO, ready: '.play-home[data-state="saved"] .home-resume[data-saved="computer"]' },
  // Signed in, with person games: each running game is a card in one strip (owner, 2026-12-04); long names in the cards.
  'home-many': {
    games: Object.fromEntries(['silent-castle-48', 'white-rook-91', 'brave-king-83', 'quiet-bishop-97', 'midnight-rook-42', 'swift-guard-86', 'wwwwwwwwwwwwwwwwwwww'].map((handle, index) => {
      const game_id = ROW_0.slice(0, -1) + index;
      return [game_id, { ...THEIR_MOVE, game_id, opponent: { ...THEIR_MOVE.opponent, handle } }];
    })),
    ready: '.play-home .home-strip[data-count="7"]',
  },
  'home-games': { games: { [ROW_0]: { ...YOUR_MOVE, game_id: ROW_0 }, [ROW_A]: { ...THEIR_MOVE, game_id: ROW_A, opponent: { ...THEIR_MOVE.opponent, handle: 'midnight-rook-42' } },
    [ROW_B]: { ...THEIR_MOVE, game_id: ROW_B, opponent: { ...THEIR_MOVE.opponent, handle: 'swift-guard-86' } } },
    ready: `.play-home .home-strip[data-count="3"] .home-resume[data-game="${ROW_B}"]` },
  // Ticket 17, with a saved computer game: the saved game, the claim game and the "Their move" game are cards in the strip.
  // The result that the friend won is a row, and an incoming invitation shows its line ("Invites you to a game · Pieces · 3 days").
  // The list folds only with more than 3 rows, so these 2 rows have no fold.
  'home-results': { save: SOLO, games: RESULT_GAMES, invitations: [INVITATION],
    ready: `.play-home:has(.home-invite-row):has(.home-strip[data-count="3"]) .home-game-row[data-game="${ROW_D}"]` },
  // The same games with no saved computer game: the claim game is the first card of the strip, and its status has two parts.
  'home-claim': { games: RESULT_GAMES, invitations: [INVITATION],
    ready: `.play-home:has(.home-invite-row):has(.home-game-row[data-game="${ROW_D}"]) .home-resume[data-game] .home-state strong > .text-part` },
  'setup-more': { steps: [NEW_GAME, FOLD, panelText.more], ready: '.setup-overlay:not([hidden]) [data-choice="more"]' },
  'setup-piece-pool': { steps: [NEW_GAME, FOLD, panelText.more, panelText.pool],
    ready: '.setup-overlay:not([hidden]) .pool-list .pool-row' },
  'setup-friend': { steps: ['Play a friend'], ready: 'dialog.new-game-panel[open] .setup-friend-foot:not([hidden])' },
  // Home has its own "Sign in", so this step names the one in Settings.
  'sign-in-home': { steps: [text.settingsLabel, { control: '.settings-account [aria-haspopup="dialog"]' }], ready: 'dialog.account-sign-in:modal .people-ways button:nth-child(2)' },
  // The three sections of the Guide. New pieces and The six Kings show an entry; Live cards shows the list first.
  'guide-pieces': { steps: [LEARN, 'Pieces'], ready: `${BOOK} .fg-rail[data-section="piece"] ~ .fg-folio` },
  'guide-cards': { steps: [LEARN, 'Cards'], ready: `${BOOK} .fg-spread[data-card="list"] .fg-rail[data-section="card"]` },
  'guide-kings': { steps: [LEARN, 'Kings'], ready: `${BOOK} .fg-rail[data-section="power"] ~ .fg-folio` },
  'guide-card-detail': { steps: [LEARN, 'Cards', { control: `${BOOK} .fg-rail[data-section="card"] button` }],
    ready: `${BOOK} .fg-spread[data-card="detail"] .fg-card-head h2` },
  'settings': { steps: [text.settingsLabel], ready: 'dialog.settings-sheet[open] .settings-account [aria-haspopup="dialog"]' },
};

const GAME = '00000000-0000-4000-8000-000000000001', ME = '00000000-0000-4000-8000-000000000002';
const now = new Date().toISOString(), later = new Date(Date.now() + 365 * 86_400_000);
const view = (scene: object) => ({ game_id: GAME, rating_policy: 'casual', revision: 7, created_at: now, abort_open: false, seat: 0, kind: 'friend', speed: 'daily', days_per_move: 3, turn: 0, action: 'done', in_check: true, legal: [], last_commands: [], draw_offer: null, rematch_allowed: true, rematch_game_id: null, deadline_at: null, server_now: now,
  opponent: { handle: 'wwwwwwwwwwwwwwwwwwww', icon: 'frost', avatar: null, computer: false, deleted: false, last_seen_ms: 0 }, ...scene });
const session = { access_token: 'scene-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(later.getTime() / 1000), refresh_token: 'scene-refresh',
  user: { id: ME, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: now } };

const name = new URLSearchParams(location.search).get('scene') ?? '', scene = SCENES[name];
const store = memoryStorage(), tab = memoryStorage();
Object.defineProperty(window, 'localStorage', { value: store, configurable: true });
Object.defineProperty(window, 'sessionStorage', { value: tab, configurable: true });
// The online client deletes old `kingdown-` caches before a send; a scene has no cache to delete.
Object.defineProperty(window, 'caches', { value: { keys: async () => [], delete: async () => false }, configurable: true });
Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
// The sign-in client tells the other tabs of this origin about a session; a scene tells them nothing.
Object.defineProperty(window, 'BroadcastChannel', { value: undefined, configurable: true });
const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const answer = (url: URL, method: string) => {
  const path = url.pathname;
  if (method === 'GET' && path.startsWith('/api/games/') && scene?.games?.[path.slice(11)]) return json(view(scene.games[path.slice(11)]));
  if (method === 'GET' && path === `/api/games/${GAME}`) return json(view(scene?.online ?? {}));
  if (path === '/api/me/settings') return json({ settings: {}, me: { handle: 'alex', icon: 'flame' } });
  if (path === '/api/me/games') {
    const games = Object.values(scene?.games ?? {}).map(view);
    return json(url.searchParams.has('invitations') ? { games, invitations: scene?.invitations ?? [], next_before: null } : games);
  }
  if (path === '/api/me/record') return json({ handle: 'alex', icon: 'flame', record: {}, notices: [], blocks: [], history: [], next_before: null });
  if (method === 'POST' && path.endsWith('/seen')) return json(null, 204);
  return json({ code: 'NOT_FOUND', message: 'Not in the scene' }, 404);
};
const load = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  if (method === 'GET' && url.origin === import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '') && url.pathname === '/auth/v1/settings') {
    return json({ external: { google: true, github: true, email: true } });
  }
  // The sheet of the Pixel figures is a file of the site. Without it a scene shows stand-ins: no kneeling king and no blows.
  if (method === 'GET' && url.origin === location.origin && /\/atlas[^/]*\.(?:bin|wasm)$/.test(url.pathname)) return load(input, init);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) throw new TypeError('Failed to fetch');
  return answer(url, method);
};

const shown = (node: Element) => node.checkVisibility({ visibilityProperty: true }) && !node.closest('[inert]');
const frame = () => new Promise(done => requestAnimationFrame(done));
async function find(test: () => Element | undefined) { for (;;) { const node = test(); if (node) return node; await frame(); } }
// The state is on the screen when its moves end (a loop, such as an idle figure, never ends).
const settled = async () => { for (let list; (list = document.getAnimations().filter(a => a.playState !== 'finished' && a.effect?.getTiming().iterations !== Infinity)).length;) await Promise.allSettled(list.map(a => a.finished)); };
/** Press a named button or the control at a specific place, such as a square. */
const press = async (step: Step) => {
  const named = typeof step === 'string';
  const controls = named ? 'button:not([role]), button[role="button"], button[role="tab"], button[role="radio"]' : step.control;
  (await find(() => [...document.querySelectorAll<HTMLElement>(controls)].find(b =>
    shown(b) && (!named || (b.getAttribute('aria-label') ?? b.textContent?.trim()) === step))) as HTMLElement).click();
};

if (!scene) {
  const list = document.createElement('ul');
  for (const key of Object.keys(SCENES)) { const link = document.createElement('a'); link.href = `?scene=${key}`; link.textContent = key; list.append(document.createElement('li')); list.lastElementChild!.append(link); }
  document.querySelector('#app')!.replaceChildren(Object.assign(document.createElement('h1'), { textContent: 'Play screen scenes' }), list);
} else {
  sessionStorage.setItem('kingdown.title-seen', '1');
  localStorage.setItem('kingdown.solo-launch-seen', '1');
  if (scene.played) localStorage.setItem('kingdown.progress', JSON.stringify({ games: 1 }));
  if (scene.save) {
    // Scenes that show a saved match beside online games belong to the signed-in player.
    if (scene.games || scene.online) localStorage.setItem('kingdown.sync-owner', JSON.stringify({ userId: ME }));
    localStorage.setItem('kingdown.save', JSON.stringify(scene.save));
  }
  if (scene.games) localStorage.setItem('kingdown.auth', JSON.stringify(session));
  if (scene.online) { localStorage.setItem('kingdown.auth', JSON.stringify(session)); history.replaceState(null, '', `${location.search}#online=${GAME}`); }
  await import('./main');
  for (const step of scene.steps ?? []) { await press(step); await frame(); await settled(); }
  if (scene.top) { (document.activeElement as HTMLElement | null)?.blur(); for (const node of [document.scrollingElement, ...document.querySelectorAll('*')]) if (node?.scrollTop) node.scrollTop = 0; }
  await find(() => [...document.querySelectorAll(scene.ready)].find(node =>
    shown(node) && (scene.readyText == null || node.textContent?.trim() === scene.readyText)));
  await document.fonts.ready; await settled(); await frame(); await frame();
  document.body.dataset.sceneReady = name;
}
export {};
