import { asCloseX, button, closeX, icon } from '../ui/kit.js';
import type { Color, Rules } from '../../rules/engine';
import type { DraftTurn } from './turn';
import { kingLabel, panelText, text } from './texts';
import { miniBoard, savedPreview, replayMiniBoard, stateText, type SavedPreview } from './mini-board';
import { customSetupEnabled, gauntletEnabled, type NewGameDraft } from './new-game';
import { homeSetup, type HomeChoice } from './home-setup';
import './crowns/crowns.css';
import { homeCrowns } from './crowns/display';
import { easeWords } from './crowns/ease';
import { chooseRival, crownsOn, crownsWon, waitingRival } from './crowns/road';
import { rematchKing } from './rivals';
import { changeSeats, homeSeats, pickKing, seatKing, type Seats } from './setup-rules';
import { levelName, typeName, type GameType, type Level } from './saved';
import type { storedTrail } from '../learn/trail';
import { SEAL_COUNT, sealsEarned } from './seals';
import { loadProgress } from './progress';
import { sealTable } from './seal-table';
import { watchDailyProgress } from '../daily-puzzles/home-progress';
import { valley } from './title/valley';
import { mark } from './insignia';
import { SPEED_TIMES, type SpeedPreset } from './solo-clock';
import { reducedMotion } from './fx';
import { revealPoster, revealVariant, revealVideo } from './home-reveal';
import { RELEASED_CARDS } from '../../content/cards';
import { profilePortrait } from '../people/host/portrait';
import { pieceArt } from './piece-art';
import { PLAIN_KINGS } from '../../rules/rules';
import { cardOrder, deadlineLine, gameOrder, type HomeInvite, type PersonGame } from '../people/host/games';
import { hallAsked, homeStands, leaveHall, lineOf, loseHall, onHall, theHall, theLineup } from './hall/asked';
import type { Layers } from './page/frame';
import { friendsOn } from '../people/friends';
import { pixel } from '../motion/play';
import { friendText } from '../people/screens/copy';

export { dailyOpened, storedDailyProgress } from '../daily-puzzles/home-progress';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
  const node = document.createElement(tag); node.className = className; node.textContent = content; return node;
};
/**
 * A status of parts ("Their move · 3 days") breaks only between two parts: each part is a `.text-part` box (menus.css). A part that alone
 * is wider than its line wraps inside. The parts have a gap between them, and a reader hears "A, B".
 */
export function statusParts<T extends HTMLElement>(node: T, parts: readonly string[]): T {
  const shown = parts.flatMap(part => part.split(' · ')).filter(Boolean);
  node.replaceChildren(...shown.flatMap((part, i) => {
    const box = el('span', 'text-part', part);
    // A gap stands between two parts, no "·": it would stay alone at the end of a line. A reader hears a pause.
    return i ? [el('span', 'kd-sr', ', '), box] : [box];
  }));
  return node;
}
export const homeText = {
  yourGame: 'Your match', move: 'Move',
  types: { pieces: text.noPowers, powers: text.powersNote, cards: text.cardsNote, both: text.bothNote },
  startGame: 'Start match', side: 'Your side',
  // Launch decision 46: the levels stay; each line is true (runs/launch/opponent/report.md).
  levels: { casual: 'Best for a first match.', clever: 'A tougher opponent that still makes mistakes.', club: 'The strongest opponent.' } as Record<Level, string>,
} as const;
export { levelName, typeName };
export const cardSummary = (pool: readonly string[]) => panelText.cardPoolLine(RELEASED_CARDS.filter(card => pool.includes(card.id)).map(card => card.name));
/** The shortcut always starts with the person on White. */
export const summaryLine = (c: { level: Level; setup: GameType }) => `${text[c.level]} · ${c.setup === 'pieces' ? 'You start' : typeName[c.setup]}`;

/** The line under Play doubles as the way to change this match. */
export function playDetail(next: { level: Level; setup: GameType }, speed?: SpeedPreset, whole?: SpeedPreset) {
  const mode = next.setup === 'pieces' ? 'You start' : typeName[next.setup];
  return [levelName(next.level), mode, ...[speed, whole].map(time => time && time !== 'off' ? SPEED_TIMES[time].words : '')].filter(Boolean).join(' · ');
}

export interface Art {
  openPuzzleGuide?(type: number, source: HTMLElement): void;
  /** The rest still of a piece type of one side; the king follows the rules of its game. */
  figure(type: number, side: Color, rules: Pick<Rules, 'kings'>): HTMLImageElement;
  /** The symbol picture of a piece code, in its army colours. */
  symbol(code: number): string;
  /** Respect the player's piece setting on a full-width preview. */
  rest?(code: number, kings?: Rules['kings']): string;
  readonly figures?: boolean;
  card(k: number): HTMLImageElement;
}
export interface PlayData {
  gamesList?: { expanded: boolean };
  resume: { draft: DraftTurn; level: Level; player: Color } | null;
  next: NewGameDraft;
  status: string;
  people: PersonGame[];
  invites?: HomeInvite[];
  /** A new request from the same player is still a different question. */
  requestId?: string;
  onPersonGame(id: string): void;
  onAcceptInvite?(id: string): void | Promise<void>;
  onDeclineInvite?(id: string): void | Promise<void>;
  /** The answer to a player who asks to be friends. */
  onAnswerFriend?(id: string, yes: boolean): void;
  onInvitePlayer?(id: string, source: HTMLElement): void;
  onDismissInvite?(id: string): void;
  offer(fallback: HTMLButtonElement): HTMLElement | null;
  onContinue(source: HTMLButtonElement): void;
  onChange(source: HTMLButtonElement): void;
  /** The match on the page changed: keep it. It is the match that Play starts. */
  /** `chosen`: false when Home itself gives the seats their names, so the player has chosen nothing. */
  onSetup?(next: NewGameDraft, chosen: boolean): void;
  /** The history of the browser for the pages before a match (before/before.ts). Without it the plain page opens. */
  layers?: Layers;
  /** A choice opened in the wood: Back of the browser calls `close`. Null: it closed. */
  onChoice?(close: (() => void) | null): void;
  onNewGame?(source: HTMLButtonElement): void;
  onLearn(afterWarmup?: boolean): void;
  onSeal?(index: number): void;
  onGuide(): void;
  onFriend(source: HTMLButtonElement): void;
  /** `asked`: the player has said already that the saved match may end. */
  onQuick(source: HTMLButtonElement, asked?: boolean, full?: boolean): void;
  /** Asks whether the saved match may end, over the page that stands. With no saved match `go` comes at once. */
  onAsk?(go: () => void): void;
  playOpens?: number | 'battle' | 'match';
  /** Supply the resume action only for an eligible run, or pass eligibility alongside the handler. */
  resumeGauntlet?: boolean | ((source: HTMLButtonElement) => void);
  onResumeGauntlet?(source: HTMLButtonElement): void;
  dailyResumeLabel?: string;
  onDaily(source: HTMLButtonElement): void;
  onGauntlet(source: HTMLButtonElement): void;
  onSettings(source: HTMLButtonElement): void;
  /** `canSignIn`: the player is signed out, and this build has sign-in. */
  account?: { signedIn: boolean; canSignIn?: boolean; name?: string; icon?: string | null };
  onSignIn?(source: HTMLButtonElement): void;
  previews: Map<string, string>;
}
/** The name of the preview card, which continues the game: the action, the opponent, the state and the turn. */
export const resumeLabel = (name: string, status: string, move: number) => `${text.resume}: ${name} · ${status} · ${homeText.move} ${move}`;
/** Show three quiet rows until the player asks for the rest. */
export const gamesListView = (count: number, expanded: boolean) => ({ collapsed: count > 3 && !expanded, shown: expanded ? count : Math.min(3, count) });

/** One shelf. Each swipe moves a whole group so a split name never has to stand for a game. */
function activeShelf(cards: HTMLButtonElement[], previous: HTMLElement | null) {
  const shelf = el('div', 'home-strip');
  shelf.id = 'active-games';
  shelf.setAttribute('role', 'group');
  shelf.setAttribute('aria-label', text.yourGames);
  shelf.dataset.count = String(cards.length);
  const pages: HTMLDivElement[] = [];
  for (let i = 0; i < cards.length; i += 3) {
    const page = el('div', 'home-strip-page');
    page.append(...cards.slice(i, i + 3)); pages.push(page); shelf.append(page);
  }
  if (pages.length === 1) return [shelf];
  const header = el('div', 'home-strip-head'), count = el('strong', '');
  count.setAttribute('aria-live', 'polite');
  let page = 0;
  const pageButton = (direction: -1 | 1) => {
    const control = el('button', 'table-secondary');
    control.type = 'button';
    control.setAttribute('aria-label', direction < 0 ? 'Previous matches' : 'Next matches');
    control.setAttribute('aria-controls', shelf.id);
    control.append(mark(direction < 0 ? 'back' : 'next'));
    control.addEventListener('click', () => {
      const target = pages[page + direction];
      if (target) shelf.scrollTo({ left: target.offsetLeft, behavior: reducedMotion() ? 'instant' : 'smooth' });
    });
    return control;
  };
  const back = pageButton(-1), more = pageButton(1);
  function sync(index: number) {
    page = index;
    const first = index * 3 + 1, last = Math.min(cards.length, first + 2);
    const range = first === last ? first : `${first}–${last}`;
    count.replaceChildren(text.yourGames + ' ', el('span', '', `${range} of ${cards.length}`));
    back.setAttribute('aria-disabled', String(page === 0));
    more.setAttribute('aria-disabled', String(page === pages.length - 1));
  }
  header.append(count, back, more);
  shelf.addEventListener('scroll', () => {
    const next = Math.round(shelf.scrollLeft / pages[1].offsetLeft);
    if (Number.isFinite(next) && next !== page && pages[next]) sync(next);
  }, { passive: true });
  // A background refresh keeps the first visible match, even if a new match enters ahead of it.
  const active = previous && [...previous.children].find(child => Math.abs((child as HTMLElement).offsetLeft - previous.scrollLeft) < previous.clientWidth / 2);
  const idOf = (card?: Element | null) => (card as HTMLElement | null)?.dataset.game ?? (card as HTMLElement | null)?.dataset.saved;
  const id = idOf(active?.firstElementChild);
  const at = id ? Math.max(0, cards.findIndex(card => idOf(card) === id)) : 0;
  sync(Math.floor(at / 3));
  if (page) requestAnimationFrame(() => { if (shelf.isConnected) shelf.scrollLeft = pages[page].offsetLeft; });
  return [header, shelf];
}

const FILM_KEY = 'kingdown.film-seen';
let filmSeen = false;
/** Home offers the film until the player has seen or skipped it, or has any saved progress. */
export function introDone(d: Pick<PlayData, 'resume' | 'people'>): boolean {
  if (filmSeen || d.resume || d.people.length || sealsEarned() || loadProgress().games) return true;
  try { return [FILM_KEY, 'kingdown.learn.v1', 'kingdown.dailyPuzzles.v1', 'kingdown.gauntlet.run.v1'].some(key => localStorage.getItem(key) !== null); }
  catch { return false; }
}

/** The film is a choice. Opening a board never competes with a movie download. */
export function showFilm() {
  const dialog = el('dialog', 'table-film'), video = el('video');
  dialog.setAttribute('aria-label', 'Meet the pieces');
  const shape = revealVariant(innerWidth, innerHeight);
  video.poster = revealPoster(shape); video.src = revealVideo(shape);
  video.muted = true; video.playsInline = true; video.controls = true;
  const close = el('button', 'film-back', 'Back'); close.prepend(mark('back'));
  close.addEventListener('click', () => dialog.close());
  const status = el('p', 'film-notice');
  video.addEventListener('error', () => { status.textContent = 'The film is unavailable. You can still play.'; });
  dialog.addEventListener('close', () => {
    // A film that did not load is not seen: Home offers it again.
    if (!video.error) { filmSeen = true; try { localStorage.setItem(FILM_KEY, '1'); } catch { /* This page remembers. */ } }
    video.pause(); dialog.remove();
  }, { once: true });
  dialog.append(video, status, close); document.body.append(dialog); dialog.showModal();
  void video.play().catch(() => {});
  return dialog;
}

/** The kings, army and cards of a draft: two drafts with the same words are the same match. */
const matchKey = ({ setup, level, player, back, options, rules }: NewGameDraft) => JSON.stringify([setup, level, player, back, options, rules.kings, rules.hands]);

/** Keep the navigation mounted when only the inbox changes. Each press reads the current Home. */
function navigation(d: PlayData) {
  const topbar = el('nav', 'home-topbar'), end = el('div', 'home-topbar-end');
  topbar.setAttribute('aria-label', 'Utilities');
  const modes = el('nav', 'home-topbar-modes');
  modes.setAttribute('aria-label', 'More ways to play');
  const friend = button('Friend', { onPress: () => d.onFriend(friend) });
  friend.setAttribute('aria-label', 'Play a friend');
  friend.setAttribute('aria-haspopup', 'dialog');
  friend.classList.add('home-friend'); friend.prepend(mark('duel'));
  const learn = button('Learn', { onPress: () => d.onLearn() }); learn.classList.add('home-learn'); learn.prepend(mark('crown'));
  const dailyBtn = button('Daily Puzzles', { onPress: () => d.onDaily(dailyBtn) });
  dailyBtn.classList.add('home-top-btn', 'home-daily-btn');
  const dailyDescription = el('span', '', 'Open the daily chess puzzles');
  dailyDescription.id = 'home-daily-description'; dailyDescription.hidden = true;
  dailyBtn.append(dailyDescription);
  dailyBtn.setAttribute('aria-describedby', dailyDescription.id);
  const gauntletBtn = button('Gauntlet', { onPress: () => d.onGauntlet(gauntletBtn) });
  gauntletBtn.classList.add('home-top-btn', 'home-gauntlet-btn');
  const dayName = dailyBtn.querySelector<HTMLElement>('[data-button-label]')!;
  dayName.textContent = 'Daily';
  dayName.append(el('span', 'kd-sr', ' Puzzles'));
  dailyBtn.prepend(mark('calendar'));
  modes.append(friend, dailyBtn, learn, gauntletBtn);
  const settingsBtn = button(text.settings, { onPress: () => d.onSettings(settingsBtn) });
  settingsBtn.classList.add('home-top-btn', 'home-settings-btn');
  settingsBtn.setAttribute('aria-label', text.settingsLabel);
  settingsBtn.setAttribute('aria-haspopup', 'dialog');
  const signIn = button(text.signIn, { onPress: () => d.onSignIn?.(signIn) });
  signIn.classList.add('home-signin'); signIn.setAttribute('aria-haspopup', 'dialog');
  signIn.hidden = !d.account?.canSignIn;
  end.append(signIn, settingsBtn); topbar.append(end);
  function update(next: PlayData) {
    if (next !== d) signIn.hidden = !next.account?.canSignIn;
    d = next;
    settingsBtn.replaceChildren(d.account?.signedIn ? profilePortrait(d.account.name ?? 'Player', d.account.icon ?? null) : mark('settings'));
    if (d.account?.signedIn) settingsBtn.append(mark('settings'));
    if (!end.contains(settingsBtn)) end.replaceChildren(signIn, settingsBtn);
  }
  return { topbar, end, modes, learn, dailyBtn, dailyDescription, gauntletBtn, update };
}

function createHome(d: PlayData, art: Art) {
  const learn = () => view.data.onLearn(true), quick: PlayData['onQuick'] = source => view.data.onQuick(source);
  const home = el('section', 'play-home'), horizon = el('div', 'horizon'), title = el('h1', 'table-title');
  const picture = el('img'); picture.alt = text.title; picture.src = '/interface/title.svg';
  const lettering = el('span', 'title-letters');
  lettering.append(picture, el('span', 'title-foil'));
  title.tabIndex = -1; title.append(lettering);
  horizon.append(title, el('p', 'home-tagline', 'Chess, like it was never meant to be played.'));
  const dock = el('div', 'home-stage');
  let rivalChosen = false;
  const seated = (draft: NewGameDraft) => homeSeats(draft, rivalChosen, waitingRival(draft.setup));
  let seats = seated(d.next);
  const keep = (changed: Seats, chosen = true) => {
    const waiting = waitingRival(changed.draft.setup);
    if (!waiting) rivalChosen ||= !changed.botRandom;
    const next = waiting ? changeSeats({ ...changed, botRandom: false }, { options: { ...changed.draft.options, opponentKing: waiting } }) : changed;
    seats = next; view.data.next = next.draft;
    // A first visit keeps the guided Play button until the player starts a full match.
    if (!firstVisit(view.data)) view.data.onSetup?.(next.draft, chosen);
    home.querySelector('.home-quick[aria-description]')?.setAttribute('aria-description', playDetail(next.draft, next.draft.options.speed, next.draft.options.whole));
  };
  const setup = homeSetup({
    seats: () => seats, change: next => keep(next), card: art.card, levelLine: level => homeText.levels[level],
    waiting: () => {
      const { shown } = view; if (!shown) return null;
      const kings = shown.kings ?? [null, null], own = shown.player, other = (own ^ 1) as Color;
      return { own: kings[own]?.king ?? PLAIN_KINGS[own], other: kings[other]?.king ?? PLAIN_KINGS[other], side: own };
    },
    first: () => !view.fresh && firstVisit(view.data),
    page: () => !behind() ? null : view.waits || firstVisit(view.data) ? 'play' : 'done',
    start: source => {
      if (!firstVisit(view.data)) { quick(source); return; }
      view.data.onSetup?.(view.seats().draft, true);
      view.data.onQuick(source, false, true);
    },
    opened: choice => {
      const was = !!home.dataset.choice;
      if (choice) home.dataset.choice = choice; else delete home.dataset.choice;
      // From one choice to the next it stays one layer of the history, and the page of the games has it already.
      if (was !== !!choice && !view.lifted) view.data.onChoice?.(choice ? shut : null);
      // Behind the hall no second Home stands under a choice: Done, the X, Escape and Back all go to the hall. The choice ends its own work first.
      if (!choice && behind()) queueMicrotask(leave);
    },
  });
  /** The hall is away, and a page of the next match or of the games stands in its place. */
  const behind = () => homeStands() && (view.fresh || view.lifted);
  function leave() {
    if (view.gone || home.dataset.choice || !behind()) return;
    view.fresh = false; drop(); playScreen(view.data, art, view);
    home.querySelector<HTMLElement>('[data-stone=line]')?.focus({ preventScroll: true });
  }
  /** Back of the browser. A match that starts calls it too: then the page stays as it is until it goes. */
  const shut = () => queueMicrotask(() => { if (!view.gone && !setup.close()) leave(); });
  /** The page of the games ends, and its layer of the history with it. */
  function drop() { if (view.lifted) { view.lifted = false; view.shelf.index = 0; view.shelf.invite = undefined; view.data.onChoice?.(null); } }
  const nav = navigation(d);
  home.append(nav.topbar, horizon, setup.duel, dock);
  dock.append(setup.element, nav.modes);
  const stopValley = valley(home);
  let stopDaily: (() => void) | undefined;
  // Preserve a half-played seal when a background account refresh replaces the buttons.
  let table: ReturnType<typeof sealTable> | undefined;
  let readTrail: typeof storedTrail | undefined;
  // Escape goes one step back: from an open choice to the match, and from a new match to the one that waits.
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !home.isConnected || document.querySelector('dialog[open]')) return;
    if (setup.close()) { event.preventDefault(); event.stopPropagation(); } else if (behind()) { event.preventDefault(); leave(); } else if (view.fresh) { event.preventDefault(); view.back(); }
  };
  document.addEventListener('keydown', escape);
  // A touch can generate a click on the replacement *after* its original button has gone.
  // Suppress both the focus from that mouse down and the action. Keyboard clicks have detail 0.
  let touched: Element | null | undefined;
  const action = (event: Event) => (event.target as Element).closest('button, a');
  home.addEventListener('pointerdown', event => {
    if (event.isPrimary) touched = event.pointerType === 'touch' ? action(event) : undefined;
  }, true);
  home.addEventListener('pointercancel', () => { touched = undefined; }, true);
  const checkTouch = (event: MouseEvent) => {
    if (event.detail && touched !== undefined && touched !== action(event)) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
    if (event.type === 'click') touched = undefined;
  };
  home.addEventListener('mousedown', checkTouch, true);
  home.addEventListener('click', checkTouch, true);
  // A door of Home leaves no open choice behind it.
  home.addEventListener('click', event => { if ((event.target as Element).closest('.home-topbar, .home-topbar-modes')) setup.close(); }, true);
  // A phone that turns, or a window that gets very small, has another Home (hall/asked.ts).
  const fits = hallAsked() ? onHall(() => {
    if (!home.isConnected) return;
    setup.close(); view.fresh = false; drop(); playScreen(view.data, art, view);
  }) : undefined;
  const view = { element: home, nav, dailyLabel: d.dailyResumeLabel,
    line: undefined as { key: HTMLButtonElement; games: boolean } | undefined,
    request: undefined as string | undefined,
    focus: () => title.focus({ preventScroll: true }), dock, data: d, setup,
    /** A match waits, and the player looks at the next one. */
    fresh: false,
    /** The games and invites that wait stand in the place of the hall. */
    lifted: false, behind, leave, drop, shut,
    shelf: { index: 0, invite: undefined as string | undefined, clear: undefined as (() => void) | undefined },
    /** A match waits, also while the player looks at the next one: a new one ends it. */
    waits: false,
    /** The seats of the next match, for the pages before it. */
    seats: () => seats, keep,
    /** Home is closed for good. */
    gone: false,
    /** The match whose kings stand on the page. Null: the next one. */
    shown: null as SavedPreview | null,
    back() { view.fresh = false; playScreen(view.data, art, view); home.querySelector<HTMLElement>('.home-side-new, .home-change')?.focus({ preventScroll: true }); },
    /** The data of the page is new: the match on it is the one that Play starts. */
    next() {
      seats = seated(view.data.next);
      if (matchKey(seats.draft) !== matchKey(view.data.next)) keep(seats, false);
    },
    dispose() { view.gone = true; view.shelf.clear?.(); fits?.(); stopValley(); stopDaily?.(); document.removeEventListener('keydown', escape); },
    daily(...args: Parameters<typeof watchDailyProgress>) {
      stopDaily?.();
      stopDaily = watchDailyProgress(...args);
    },
    challenge(modes: HTMLElement, bar: HTMLElement, seal?: PlayData['onSeal']) {
      const earned = sealsEarned();
      if (table && earned > Number(table.element.dataset.earned)) {
        table.element.remove(); table = undefined;
      }
      const ongoing = table && dock.contains(table.element);
      const open = () => {
        if (seal && earned < SEAL_COUNT) { seal(earned === 1 && readTrail?.(earned)?.beast ? 2 : earned); return; }
        if (!table) {
          table = sealTable(art, learn, quick);
          if (readTrail) table.setTrail(readTrail);
        }
        home.dataset.table = 'seal';
        if (!dock.contains(table.element)) dock.prepend(table.element);
        bar.prepend(table.pause);
        table.open(() => {
          table?.element.remove();
          table?.pause.remove();
          home.dataset.table = 'cover';
          const finished = Number(table?.element.dataset.earned) === SEAL_COUNT;
          trigger.hidden = finished;
          // Practice is no longer on Home (Learn starts the same exercises): the focus returns to Learn.
          (trigger.isConnected && !finished ? trigger : modes.querySelector<HTMLElement>('.home-learn'))?.focus({ preventScroll: true });
        });
      };
      const trigger = button('Practice', { onPress: open });
      trigger.classList.add('home-practice');
      trigger.prepend(mark('learn'));
      trigger.hidden = earned === SEAL_COUNT;
      // Learn starts with the same exercises, so Practice stays only while its table is open.
      if (ongoing) open();
    },
    async showTrail(button: HTMLButtonElement) {
      try {
        // New players do not load the campaign to render the cover.
        if (!sealsEarned() && !localStorage.getItem('kingdown.learn.v1')) return;
        const { storedTrail } = await import('../learn/trail');
        if (!home.contains(button)) return;
        const read = (earned: number) => {
          const progress = storedTrail(earned);
          if (progress) {
            const resume = earned === SEAL_COUNT && !progress.done;
            button.title = progress.done ? `All ${progress.total} solved!` : `${progress.tag} solved${resume ? '. Continue in Learn.' : ''}`;
            button.setAttribute('aria-label', 'Learn, ' + button.title.replace('/', ' of '));
            const score = button.querySelector('.home-learn-count') ?? el('span', 'home-learn-count');
            score.replaceChildren(button.querySelector('.table-icon')!, progress.tag);
            button.prepend(score);
                        if (progress.done) button.dataset.complete = 'true';
          }
          return progress;
        };
        readTrail = read;
        if (table) table.setTrail(read);
        else read(sealsEarned());
      } catch { /* Keep Home playable with no storage or a missing campaign. */ }
    },
  };
  view.daily(nav.modes, nav.dailyBtn, nav.dailyDescription, d.dailyResumeLabel);
  return view;
}
/** Play opens an exercise or the short battle: there is no match to choose yet. A match against a person wins over it: a guest finds it again here. */
export const firstVisit = (d: Pick<PlayData, 'playOpens' | 'people'>) => !d.people.length && (d.playOpens === 0 || d.playOpens === 1 || d.playOpens === 'battle');

export function playScreen(d: PlayData, art: Art, previous?: ReturnType<typeof createHome>) {
  const games = [...d.people].sort(gameOrder);
  const signedIn = !!d.account?.signedIn;
  const hall = theHall(), painted = !!hall && friendsOn() && pixel();
  const running = painted ? [] : games.filter(game => game.state === 'playing' && game.preview);
  // Owner, 2026-12-04: a signed-in player sees every running game as a card in one scrolling strip, then + New Game.
  const strip = signedIn && (!!d.resume || running.length > 0);
  const primary = strip || d.resume ? undefined : running[0];
  const view = previous ?? createHome(d, art), home = view.element;
  view.data = d; view.next();
  view.shelf.clear?.(); view.shelf.clear = undefined;
  const oldRequest = home.querySelector<HTMLElement>(':scope > .hall-request');
  view.nav.update(d);
  const { topbar, end, modes, learn, dailyBtn, dailyDescription, gauntletBtn } = view.nav;
  const resumeRun = typeof d.resumeGauntlet === 'boolean'
    ? d.resumeGauntlet && (d.onResumeGauntlet ?? d.onGauntlet)
    : d.resumeGauntlet ?? d.onResumeGauntlet;
  gauntletBtn.hidden = !gauntletEnabled() || !!resumeRun;
  if (view.dailyLabel !== d.dailyResumeLabel) {
    view.dailyLabel = d.dailyResumeLabel;
    view.daily(modes, dailyBtn, dailyDescription, d.dailyResumeLabel);
  }

  const start = el('div', 'home-start');
  const inStrip = new Set(strip ? running.map(game => game.id) : []);
  const rows: { mine: boolean; deadline: string | null; state: PersonGame['state']; invite?: boolean; row: HTMLElement }[] = [];
  for (const game of games) {
    if (game === primary || inStrip.has(game.id)) continue;
    const row = el('button', 'home-game-row'); row.type = 'button'; row.dataset.game = game.id; row.dataset.mine = String(game.mine && game.state !== 'finished');
    if (game.offer) row.dataset.offer = game.offer;
    const left = game.state === 'playing' ? deadlineLine(game.deadline) : '';
    const name = el('strong', '', game.name); name.title = game.name;
    row.append(profilePortrait(game.name, game.icon), name, statusParts(el('span'), [game.status, left]), icon('next'));
    row.addEventListener('click', () => d.onPersonGame(game.id));
    rows.push({ ...game, row });
  }
  let request: HTMLElement | undefined;
  for (const invite of d.invites ?? []) {
    const row = el('div', 'home-game-row home-invite-row'); row.dataset.invite = invite.id; row.dataset.inviteKind = invite.kind;
    const who = el('strong', '', invite.name), incoming = invite.kind === 'incoming', asks = invite.kind === 'friend'; if (incoming || asks) who.append(' ', el('span', 'home-invites', asks ? friendText.asks : 'invites you'));
    const copy = el('div', 'home-game-copy'); copy.append(who); if (invite.line) copy.append(statusParts(el('span'), invite.line.split(' · ')));
    const actions = el('div', 'home-invite-actions');
    if (incoming) {
      // A person waits, the Bot does not: the first invite has the gold, and Play is plain iron while it stands here (home.css).
      const accept = button('Accept', { onPress: () => d.onAcceptInvite?.(invite.id) });
      if (!start.dataset.invited && !view.fresh) { start.dataset.invited = ''; accept.classList.add('home-accept'); }
      actions.append(accept, button('Decline', { onPress: () => d.onDeclineInvite?.(invite.id) }));
    }
    // A request can stand here for 30 days, so it never takes the gold from Play.
    else if (asks) {
      const answer = (yes: boolean) => { if (row.isConnected) view.data.onAnswerFriend?.(invite.id, yes); };
      actions.append(button(friendText.accept, { onPress: () => answer(true) }), button(friendText.notNow, { onPress: () => answer(false) }));
    }
    else actions.append(button('Dismiss', { onPress: () => d.onDismissInvite?.(invite.id) }));
    if ((incoming || asks) && d.onInvitePlayer) {
      const player: HTMLButtonElement = button('Report or block', { icon: 'more', iconOnly: true, onPress: () => { if (row.isConnected) view.data.onInvitePlayer?.(invite.id, player); } }); actions.append(player);
    }
    row.append(profilePortrait(invite.name, invite.icon), copy, actions);
    if (asks && painted && !view.fresh && !request) { request = row; continue; }
    rows.push({ mine: invite.kind === 'incoming', deadline: null, state: invite.kind === 'incoming' ? 'setup' : 'finished', invite: true, row });
  }
  const hasGame = !!(strip || d.resume || primary);
  if (!hasGame && !rows.length && !hall) view.fresh = false;
  view.waits = hasGame;
  /** A running game stands at the place of the tiles and the plates. New match brings them back. */
  const waits = hasGame && !view.fresh;
  const fresh = () => {
    const plain = (choice?: HomeChoice) => {
      if (view.gone || !home.isConnected) return;
      if (!choice && firstVisit(d)) { (d.onNewGame ?? d.onChange)(newGame); return; }
      view.fresh = true; playScreen(d, art, view); if (hall) view.setup.open(choice ?? 'other'); else home.querySelector<HTMLElement>('.home-quick')?.focus({ preventScroll: true }); };
    const stone = () => home.querySelector<HTMLButtonElement>('[data-stone=line]');
    if (!homeStands() || !d.layers || !stone()) { plain(); return; }
    void beforePages().then(({ openBefore }) => openBefore({
      seats: view.seats, change: view.keep, from: stone(), layers: d.layers, plain,
      closed: () => { if (!view.gone) playScreen(view.data, art, view); },
      ask: d.onAsk, leaves: () => { home.dataset.dark = ''; },
      start: () => {
        // The dark hall covers the match until it stands (motion/door.ts). Its light comes back when no match begins, for example after a question.
        const light = () => { if (!home.isConnected) return; if (stone()?.ariaBusy === 'true' && !document.querySelector('dialog[open]')) setTimeout(light, 300); else delete home.dataset.dark; };
        if (firstVisit(view.data)) view.data.onSetup?.(view.seats().draft, true);
        playScreen(view.data, art, view); view.data.onQuick(stone()!, !!d.onAsk, true); setTimeout(light, document.querySelector('dialog[open]') ? 0 : 900);
      },
    })).catch(() => false).then(open => { if (!open && !view.gone && homeStands()) plain(); });
  };
  const newGame = button(waits || firstVisit(d) ? 'New match' : text.newGame, { onPress: () => { if (waits) fresh(); else (d.onNewGame ?? d.onChange)(newGame); } });
  newGame.classList.add(waits ? 'home-side-new' : 'home-hero-new');
  let main = newGame;
  /** One running game as a card. The card is the Continue control: a button holds phrasing content only, so the parts are spans. */
  const gameCard = (game: PersonGame | undefined, wide: boolean) => {
    const local = game ? null : d.resume!, preview = local ? savedPreview(local.draft, local.player) : game!.preview!;
    const side: Color = local?.player ? 0 : 1, name = local ? kingLabel(local.draft.game.rules.kings[side]?.king, side) : game!.name;
    const face = local ? el('img', 'profile-portrait') : profilePortrait(name, game!.icon);
    if (face instanceof HTMLImageElement && local) {
      const king = local.draft.game.rules.kings[side]?.king ?? PLAIN_KINGS[side];
      face.classList.add('home-king-face'); face.src = pieceArt(`king-${king.toLowerCase()}-${side ? 'b' : 'w'}`); face.alt = '';
    }
    const seat = el('span', 'home-seat'), copy = el('span', 'home-game-copy'), state = el('span', 'home-state');
    const seatName = el('strong', 'home-seat-name', name);
    // Keep the full handle on the card and in the button name when Pixel shortens the visible line.
    if (game && pixel()) seatName.title = name;
    else if (name.includes('_')) seatName.replaceChildren(...name.split(/(?<=_)/).flatMap((part, i) => i ? [el('wbr'), part] : [part]));
    // Fifteen letters without a break are wider than the card of a phone in title letters (pixel/home.css).
    if (/[^\s_-]{15}/.test(name)) seatName.dataset.long = '';
    copy.append(seatName);
    if (local) copy.append(el('span', '', text[local.level]));
    // A person game splits its status at the "·", as the rows do (ticket 17, points 5 and 6).
    const statusText = !local ? game!.status : preview.state === 'computer' ? `${name}’s turn` : stateText[preview.state];
    const status = local ? el('strong', '', statusText) : statusParts(el('strong'), [statusText]);
    status.dataset.mine = String(local ? preview.state !== 'computer' : game!.mine);
    // The chevron after the state says that the card opens the game, as on the game rows.
    const line = el('span', 'home-state-line'); line.append(status, icon('next'));
    const left = game?.mine && game.state === 'playing' ? deadlineLine(game.deadline) : '';
    // The one card of a match with the Bot has no name over it: its last line names the rival.
    const last = el('span', '', left ? left + ' left' : local && wide ? name + ', ' : `${homeText.move} ${preview.move}`);
    if (!left && local && wide) last.append(el('span', 'home-move', `move ${preview.move}`));
    state.append(line, last);
    seat.append(face, copy, state);
    // Symbols, not figures: a square of this board is 11px.
    const board = miniBoard(preview, art.symbol);
    view.shown ??= preview;
    const resume = el('button', 'home-card home-resume'); resume.type = 'button';
    resume.setAttribute('aria-label', resumeLabel(name, statusText, preview.move) + (left ? ', ' + left + ' left' : ''));
    if (local) resume.dataset.saved = 'computer';
    else resume.dataset.game = game!.id;
    if (game?.offer) resume.dataset.offer = game.offer;
    resume.addEventListener('click', () => {
      if (local) d.onContinue(resume); else d.onPersonGame(game!.id);
    });
    resume.append(board, seat);
    // The wide card says its action in large words: it is the one Play or Continue control of a guest Home.
    if (wide) {
      resume.append(el('span', 'home-resume-cta', text.resume));
    }
    rememberMove(d.previews, local ? 'computer' : game!.id, preview, board);
    return resume;
  };
  view.shown = null;
  if (waits && (!strip || running.length + Number(!!d.resume) === 1 && (painted || !rows.length))) {
    // One match: its small board and its words, New match beside them, and the gold Continue.
    const box = el('div', 'home-waits');
    main = gameCard(strip ? running[0] : primary, true); main.classList.add('home-resume-wide');
    box.append(main, newGame); start.append(box);
  } else if (waits) {
    start.classList.add('home-with-live');
    const cards = cardOrder(running, !!d.resume).map(game => gameCard(game, false));
    for (const card of cards) card.classList.add('home-strip-card');
    // The first match that waits for the player has the gold edge.
    cards.find(card => card.querySelector('[data-mine=true]'))?.setAttribute('data-next', '');
    const live = el('div', 'home-live');
    live.append(...activeShelf(cards, view.dock.querySelector('.home-strip')));
    start.append(live);
    main = cards[0];
  } else {
    const actions = el('div', 'home-play-actions');
    // Play opens an exercise or the short battle on a first visit: its name says so to a screen reader.
    const quick = button('Play', { kind: 'main', onPress: () => {
      const now = performance.now();
      void import('../../render/pixel/frame-sound').then(audio => audio.pressPlay(now)).catch(() => {});
      d.onQuick(quick);
    } });
    quick.classList.add('home-quick', 'table-primary');
    quick.setAttribute('aria-label', d.playOpens === 0 ? 'Play the Archer exercise' : d.playOpens === 1 ? 'Play the Beast exercise'
      : d.playOpens === 'battle' ? 'Play a short battle against the Bot' : text.playBot);
    if (!firstVisit(d)) quick.setAttribute('aria-description', playDetail(view.data.next, view.data.next.options.speed, view.data.next.options.whole));
    quick.prepend(el('span', 'play-gold'));
    actions.append(quick); main = quick;
    // The painted Home has its own New match stone. The plain Home uses the existing setup button.
    if (customSetupEnabled() || firstVisit(d) && !hall) { newGame.classList.add('table-secondary'); newGame.setAttribute('aria-haspopup', 'dialog'); newGame.append(mark('setup')); actions.append(newGame); }
    start.append(actions);
  }
  const secondary = el('div', 'home-secondary-actions');
  if (waits && !newGame.parentElement) secondary.append(newGame);
  // A kept game is one more row: a press opens it, the X answers "Not now".
  const offer = d.offer(main);
  if (offer) {
    const later = offer.querySelectorAll<HTMLButtonElement>('.kd-button')[1]; if (later) asCloseX(later, later.textContent!);
    rows.push({ mine: false, deadline: null, state: 'finished', row: offer });
  }
  // Rows stand at the place of the plates: Play starts the match of the two kings above, and this shows its choices.
  if (!waits && rows.length && !view.fresh && !firstVisit(d)) {
    const change = button('Change match', { kind: 'quiet', onPress: fresh }); change.classList.add('home-change');
    start.querySelector('.home-play-actions')!.append(change);
  }
  if (resumeRun) {
    const resume = button('Resume Gauntlet', { kind: 'quiet', onPress: () => resumeRun(resume) });
    secondary.append(resume);
  }
  if (!strip && secondary.childElementCount) start.append(secondary);
  if (rows.length && !view.fresh) {
    // With no running board the rows stand over Play, at the place of the tiles, in both tap and reading order.
    const before = waits ? null : start.querySelector('.home-play-actions');
    rows.sort(gameOrder);
    const state = d.gamesList ?? { expanded: false }, list = el('ul', 'home-game-list');
    list.id = 'your-games'; list.setAttribute('aria-label', text.yourGames);
    const draw = () => {
      const { collapsed, shown } = gamesListView(rows.length, state.expanded); list.dataset.collapsed = String(collapsed);
      list.replaceChildren(...rows.map(({ row }, i) => {
        const li = el('li'); li.hidden = i >= shown; li.append(row); return li;
      }));
    };
    draw(); start.insertBefore(list, before);
    if (rows.length > 3 && !state.expanded) {
      const all = button(text.showAllGames, { icon: 'down', onPress: () => {
        state.expanded = true; draw(); all.remove(); (rows[3].row.querySelector('button') ?? rows[3].row).focus();
      } });
      all.classList.add('all-games'); all.setAttribute('aria-controls', list.id); start.insertBefore(all, before);
    }
  }
  if (strip && secondary.childElementCount) start.append(secondary);
  if (d.status) start.prepend(el('p', 'home-note', d.status));
  home.dataset.state = waits ? 'saved' : 'new';
  const { dock } = view;
  if (!rows.length && !home.dataset.choice) view.drop();
  const listed = rows.length > 0 && !view.fresh, cover = !waits && !listed;
  home.dataset.table = cover ? 'cover' : listed || strip && waits && !main.classList.contains('home-resume-wide') ? 'games' : 'return';
  if (!cover) dock.querySelector('.seal-table')?.remove();
  dock.querySelector('.home-start')?.remove();
  dock.insertBefore(start, view.line?.key ?? modes);
  view.setup.update();
  view.setup.element.hidden ||= waits || listed;
  home.toggleAttribute('data-fresh', view.fresh); home.toggleAttribute('data-visit', firstVisit(d) && !waits && !view.fresh);
  const behind = view.behind();
  if (behind) home.dataset.page = view.fresh ? 'match' : 'games'; else delete home.dataset.page;
  if (behind) end.replaceChildren(closeX('Back to Home', view.leave));
  else if (view.fresh) end.replaceChildren(closeX(hasGame ? 'Back to your match' : 'Back to your matches', () => view.back()));
  // Several running games need their cards, and an open exercise its table: they keep the plain Home.
  const one = !waits || main.classList.contains('home-resume-wide');
  if (hall && one && !behind && !dock.querySelector('.seal-table')) {
    const next = view.data.next, invites = (d.invites ?? []).filter(invite => invite.kind === 'incoming').map(invite => invite.name);
    const lift = () => { view.lifted = true; view.data.onChoice?.(view.shut); playScreen(view.data, art, view); home.querySelector<HTMLElement>('.home-game-list button')?.focus({ preventScroll: true }); };
    const word = lineOf({ invites, rows: rows.length, waits, first: firstVisit(d), rival: kingLabel(seatKing(next, false), 1) });
    const eligible = !waits && !rows.length && !invites.length && !firstVisit(d) && (next.setup === 'powers' || next.setup === 'both');
    const easier = eligible && next.setup === 'powers' ? easeWords(seatKing(next, false), next.level) : '';
    const firstCrown = eligible && crownsOn() && !crownsWon().length;
    const again = !easier && !firstCrown && !waits && !rows.length && !invites.length && !firstVisit(d) ? rematchKing() : undefined;
    const challenge = easier || (firstCrown ? `Win the ${kingLabel(seatKing(next, false), 1)}’s crown` : again ? `The ${kingLabel(again, 1)} wants a rematch.` : '');
    /** The king who asks takes his seat first. One who cannot play with your cards stays away, and the page before the match opens as it is. */
    const meet = () => {
      const seats = again && seatKing(view.seats().draft, false) !== again ? pickKing(view.seats(), false, again) : null;
      if (seats) { chooseRival(seats.draft.options.opponentKing!); view.keep(seats); }
      fresh();
    };
    // Another invite changes the inscription, but the action is still Your games.
    // Switching between setup and games must retire the old key, even at the same coordinates.
    const games = !!rows.length, separate = !!word && (!waits || games);
    if (!separate || view.line?.games !== games) { view.line?.key.remove(); view.line = undefined; }
    let line = word ? newGame : null;
    if (separate) {
      if (!view.line) {
        const key = button(challenge || word);
        key.classList.add('home-line-key');
        dock.insertBefore(key, modes);
        view.line = { key, games };
      }
      line = view.line.key;
      line.onclick = games ? lift : meet;
      line.querySelector('[data-button-label]')!.textContent = challenge || word;
      if (!games && !firstVisit(d)) line.setAttribute('aria-label', `${challenge || word}, ${levelName(next.level)}. Change the match`);
      else line.removeAttribute('aria-label');
    }
    void beforePages().catch(() => {}); // a press on the second stone must not wait for them
    const seats = waits || firstVisit(d) ? null : view.seats(), lineup = theLineup(), stands = !!lineup?.standsLineup(seats);
    hall.layHall(home, { main, mainWord: waits ? text.resume : 'Play', line, lineWord: challenge || word, level: challenge || waits || rows.length || firstVisit(d) ? '' : text[next.level], lineup: stands });
    const identity = request && JSON.stringify([request.dataset.invite, d.requestId, request.querySelector('strong')?.textContent, !!d.onInvitePlayer, home.dataset.hall]);
    if (!request || identity !== view.request) {
      oldRequest?.remove();
      if (request) hall.showRequest(home, request);
      view.request = identity;
    }
    lineup?.layLineup(home, stands ? seats : null, view.keep);
    hall.hallMissing(() => { if (view.gone || !theHall()) return; loseHall(); playScreen(view.data, art, view); });
    // "Your picture" waits for its door on the page of the player. Until then only this address opens it, for a look.
    if (d.layers && !shown && new URLSearchParams(globalThis.location?.search ?? '').get('show') === 'picture') { shown = true; const { layers } = d; void import('./before/picture').then(({ openPicture }) => openPicture({ from: main, layers })).catch(() => {}); }
  } else {
    oldRequest?.remove(); view.request = undefined;
    view.line?.key.remove(); view.line = undefined;
    leaveHall(home); theLineup()?.layLineup(home, null, view.keep);
  }
  homeCrowns(home);
  if (painted && behind && view.lifted) {
    // The normal list remains usable if the painting cannot load. Closing Home cancels a late import.
    let left = false;
    view.shelf.clear = () => { left = true; };
    void import('./hall/friend-games').then(({ gamesPage }) => {
      if (!left) view.shelf.clear = gamesPage(home, d, art, games, view.leave, view.shelf);
    }).catch(() => {});
  }
  if (cover) view.challenge(modes, topbar, d.onSeal);
  void view.showTrail(learn);
  return view;
}

let shown = false;
/** The pages before a match come with the hall, and only with it. */
const beforePages = () => import('./before/before');

function rememberMove(played: Map<string, string>, id: string, preview: SavedPreview, board: HTMLElement) {
  const last = preview.last;
  if (!last) return;
  const key = `${last.before.ply}:${last.before.board.join(',')}:${last.move.from}:${last.move.to}`;
  if (played.get(id) === key) return;
  requestAnimationFrame(() => {
    if (!board.isConnected || played.get(id) === key) return;
    played.set(id, key); replayMiniBoard(board, preview);
  });
}
