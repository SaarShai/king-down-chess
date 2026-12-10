import { button, icon } from '../ui/kit.js';
import type { Color, Rules } from '../../rules/engine';
import type { DraftTurn } from './turn';
import { panelText, text } from './texts';
import { miniBoard, savedPreview, replayMiniBoard, stateText, type SavedPreview } from './mini-board';
import { gauntletEnabled, type NewGameDraft } from './new-game';
import { typeName, type GameType, type Level } from './saved';
import { homeLogo } from './home-logo';
import { ease, reducedMotion, tween } from './fx';
import { WIDE_HOME, homeReveal } from './home-reveal';
import { loadProgress } from './progress';
import { RELEASED_CARDS } from '../../content/cards';
import { computerPortrait, profilePortrait } from '../people/host/portrait';
import { deadlineLine, gameOrder, type HomeInvite, type PersonGame } from '../people/host/games';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
  const node = document.createElement(tag); node.className = className; node.textContent = content; return node;
};
/**
 * A status of parts ("Their move · 3 days") breaks only after a "·": each part is a `.text-part` box (menus.css). A part that alone
 * is wider than its line wraps inside. The text stays "A · B".
 */
export function statusParts<T extends HTMLElement>(node: T, parts: readonly string[]): T {
  const shown = parts.flatMap(part => part.split(' · ')).filter(Boolean);
  node.replaceChildren(...shown.flatMap((part, i) => {
    const box = el('span', 'text-part', part);
    // The "·" stays with the last word of its part: no line starts with it, also when the part wraps inside.
    if (i < shown.length - 1) { const cut = part.lastIndexOf(' ') + 1; box.textContent = part.slice(0, cut); box.append(el('span', '', part.slice(cut) + ' ·')); }
    return i ? [' ', box] : [box];
  }));
  return node;
}
export const homeText = {
  yourGame: 'Your game', turn: 'Turn',
  types: { pieces: text.noPowers, powers: text.powersNote, cards: text.cardsNote, both: text.bothNote },
  startGame: 'Start game', side: 'Your side',
  // Launch decision 46: the levels stay; each line is true (runs/launch/opponent/report.md).
  levels: { casual: 'Best for a first game.', clever: 'Much stronger than Friendly. It makes some mistakes.', club: 'The strongest level. Much stronger than Focused.' } as Record<Level, string>,
} as const;
export { typeName };
export const cardSummary = (pool: readonly string[]) => panelText.cardPoolLine(RELEASED_CARDS.filter(card => pool.includes(card.id)).map(card => card.name));
export const levelName = (level: Level) => `${text[level]} ${text.computer}`;
/** The setup line on Play: level, game type and side choice. */
/** The Home line of the next game. New Game has no side choice, so the line names no side. */
export const summaryLine = (c: { level: Level; setup: GameType }) => `${text[c.level]} · ${typeName[c.setup]}`;

export interface Art {
  /** The rest still of a piece type of one side; the king follows the rules of its game. */
  figure(type: number, side: Color, rules: Pick<Rules, 'kings'>): HTMLImageElement;
  /** The symbol picture of a piece code, in its army colours. */
  symbol(code: number): string;
  card(k: number): HTMLImageElement;
}
export interface PlayData {
  gamesList?: { expanded: boolean };
  resume: { draft: DraftTurn; level: Level; player: Color } | null;
  next: NewGameDraft;
  status: string;
  people: PersonGame[];
  invites?: HomeInvite[];
  onPersonGame(id: string): void;
  onAcceptInvite?(id: string): void;
  onDeclineInvite?(id: string): void;
  onInvitePlayer?(id: string, source: HTMLElement): void;
  onDismissInvite?(id: string): void;
  offer(fallback: HTMLButtonElement): HTMLElement | null;
  onContinue(source: HTMLButtonElement): void;
  onChange(source: HTMLButtonElement): void;
  onNewGame?(source: HTMLButtonElement): void;
  onLearn?(source: HTMLAnchorElement): void;
  /** Supply the resume action only for an eligible run, or pass eligibility alongside the handler. */
  resumeGauntlet?: boolean | ((source: HTMLButtonElement) => void);
  onResumeGauntlet?(source: HTMLButtonElement): void;
  dailyResumeLabel?: string;
  onDaily(source: HTMLButtonElement): void;
  onGauntlet(source: HTMLButtonElement): void;
  onSettings(source: HTMLButtonElement): void;
  onSignIn(source: HTMLButtonElement): void;
  showSignIn: boolean;
  account?: { signedIn: boolean; name?: string; avatar?: string | null };
  previews: Map<string, string>;
}
/** The name of the preview card, which continues the game: the action, the opponent, the state and the turn. */
export const resumeLabel = (name: string, status: string, turn: number) => `${text.resume}: ${name} · ${status} · ${homeText.turn} ${turn}`;
/** Show three quiet rows until the player asks for the rest. */
export const gamesListView = (count: number, expanded: boolean) => ({ collapsed: count > 3 && !expanded, shown: expanded ? count : Math.min(3, count) });

function createHome() {
  const home = el('section', 'play-home'), hero = el('div', 'home-hero'), brand = el('header', 'home-brand');
  // The title is the helmet-and-sword logo. After the film the sword slices through the helmet (home-logo.ts).
  const logo = homeLogo(text.title), title = logo.element;
  const wordmark = el('span', 'home-wordmark', text.title);
  wordmark.setAttribute('aria-hidden', 'true');
  brand.append(title);
  const artwork = el('div', 'home-art');
  hero.append(artwork, brand, wordmark); home.append(hero);
  const reveal = homeReveal(artwork, () => fitHome(home), logo.play, () => nameClear(home, artwork)), fit = new ResizeObserver(() => fitHome(home));
  return { element: home, focus: () => title.focus({ preventScroll: true }), reveal: { ...reveal, dispose() { fit.disconnect(); logo.dispose(); reveal.dispose(); } }, fit };
}
/** The phone layout of menus.css: the top buttons lie over the top edge of the painting. */
const BAR_ON_ART = '(max-width: 599px) and (max-aspect-ratio: 5/4)';
/** A piece name of the Home film starts this far below the top of the art: 8 px under the top buttons. 0: no button lies over the art. */
function nameClear(home: HTMLElement, art: HTMLElement) {
  const bar = matchMedia(BAR_ON_ART).matches && home.querySelector('.home-topbar');
  return bar ? bar.getBoundingClientRect().bottom + 8 - art.getBoundingClientRect().top : 0;
}
/** The wide layout keeps the kings clear: it has the wide picture, and the actions start below the kings and end inside the window. Else Home splits. */
function fitHome(home: HTMLElement) {
  // Only the wide layout reads the class. A narrow frame keeps it, so a resize to wide changes no width in the size observer.
  const frame = home.querySelector<HTMLElement>('.home-art')!.dataset.frame, narrow = !!frame && frame !== 'wide';
  home.classList.toggle('home-split', narrow);
  if (narrow || !matchMedia(WIDE_HOME).matches) return;
  // The 16:9 painting covers the window; the kings end at 30% of its height.
  const kings = .34 * Math.max(innerHeight, innerWidth * 9 / 16);
  const bar = home.querySelector('.home-topbar')?.getBoundingClientRect(), start = home.querySelector('.home-start')?.getBoundingClientRect();
  // The card sits above the utility buttons (menus.css): the card is the first of the actions and the buttons are the last.
  // The order is a CSS decision, so each of the two is tested.
  if (bar && start && (Math.min(bar.top, start.top) < kings || Math.max(bar.bottom, start.bottom) > innerHeight)) home.classList.add('home-split');
}

async function storedDailyResumeLabel(): Promise<string | undefined> {
  try {
    // Only load the Daily save reader when this device has a save.
    if (!localStorage.getItem('kingdown.dailyPuzzles.v1')) return;
    const { loadDailyPuzzles, isComplete, PUZZLES_PER_SET } = await import('../../puzzles/daily-save');
    const run = loadDailyPuzzles();
    if (run && !isComplete(run) && (run.puzzleIndex > 0 || run.missed)) return `Seal ${run.puzzleIndex + 1} of ${PUZZLES_PER_SET}`;
  } catch { /* An unreadable save leaves the button with its usual label. */ }
}

export function playScreen(d: PlayData, art: Art, previous?: ReturnType<typeof createHome>) {
  const games = [...d.people].sort(gameOrder);
  const signedIn = !!d.account?.signedIn;
  const running = games.filter(game => game.state === 'playing' && game.preview);
  // Owner, 2026-12-04: a signed-in player sees every running game as a card in one scrolling strip, then + New Game.
  const strip = signedIn && (!!d.resume || running.length > 0);
  const primary = strip || d.resume ? undefined : running[0];
  const view = previous ?? createHome(), home = view.element;
  const topbar = el('nav', 'home-topbar'), end = el('div', 'home-topbar-end');
  topbar.setAttribute('aria-label', 'Utilities');
  const modes = el('div', 'home-topbar-modes');
  const dailyBtn = button('Daily Puzzles', { onPress: () => d.onDaily(dailyBtn) });
  dailyBtn.classList.add('home-top-btn', 'home-daily-btn');
  const dailyDescription = el('span', '', 'Open the daily chess puzzles');
  dailyDescription.id = 'home-daily-description'; dailyDescription.hidden = true;
  dailyBtn.append(dailyDescription);
  dailyBtn.setAttribute('aria-describedby', dailyDescription.id);
  const showDailyResume = (label?: string) => {
    if (!label) return;
    const progress = el('span', 'home-daily-progress', label);
    progress.id = 'home-daily-progress'; progress.setAttribute('aria-hidden', 'true');
    dailyBtn.append(progress);
    dailyBtn.setAttribute('aria-describedby', `${dailyDescription.id} ${progress.id}`);
  };
  if (d.dailyResumeLabel === undefined) void storedDailyResumeLabel().then(showDailyResume);
  else showDailyResume(d.dailyResumeLabel);
  const gauntletBtn = button('Gauntlet', { onPress: () => d.onGauntlet(gauntletBtn) });
  gauntletBtn.classList.add('home-top-btn', 'home-gauntlet-btn');
  const resumeRun = typeof d.resumeGauntlet === 'boolean'
    ? d.resumeGauntlet && (d.onResumeGauntlet ?? d.onGauntlet)
    : d.resumeGauntlet ?? d.onResumeGauntlet;
  gauntletBtn.hidden = !gauntletEnabled() || !!resumeRun;
  modes.append(dailyBtn, gauntletBtn);
  const signIn: HTMLButtonElement = button(text.signIn, { kind: 'quiet', onPress: () => d.onSignIn(signIn) });
  signIn.classList.add('home-top-btn', 'home-sign-in');
  signIn.setAttribute('aria-haspopup', 'dialog');
  signIn.hidden = !d.showSignIn;
  const settingsBtn = button(text.settings, { onPress: () => d.onSettings(settingsBtn) });
  settingsBtn.classList.add('home-top-btn', 'home-settings-btn');
  settingsBtn.setAttribute('aria-label', text.settingsLabel);
  settingsBtn.setAttribute('aria-haspopup', 'dialog');
  const sliders = icon('more');
  sliders.removeAttribute('data-icon');
  sliders.querySelector('path')!.setAttribute('d', 'M4 7h5m4 0h7M11 4v6M4 17h9m4 0h3M15 14v6');
  settingsBtn.replaceChildren(d.account?.signedIn ? profilePortrait(d.account.name ?? 'Player', d.account.avatar ?? null) : sliders);
  end.append(signIn, settingsBtn); topbar.append(modes, end);
  home.querySelector('.home-topbar')?.remove();
  // After the hero: the first Tab from the title goes to the utilities.
  home.querySelector('.home-hero')!.after(topbar);


  const start = el('div', 'home-start');
  const inStrip = new Set(strip ? running.map(game => game.id) : []);
  const rows: { mine: boolean; deadline: string | null; state: PersonGame['state']; invite?: boolean; row: HTMLElement }[] = [];
  for (const game of games) {
    if (game === primary || inStrip.has(game.id)) continue;
    const row = el('button', 'home-game-row'); row.type = 'button'; row.dataset.game = game.id; row.dataset.mine = String(game.mine);
    const left = game.state === 'playing' ? deadlineLine(game.deadline) : '';
    const name = el('strong', '', game.name); name.title = game.name;
    row.append(profilePortrait(game.name, game.avatar), name, statusParts(el('span'), [game.status, left]), icon('next'));
    row.addEventListener('click', () => d.onPersonGame(game.id));
    rows.push({ ...game, row });
  }
  for (const invite of d.invites ?? []) {
    const row = el('div', 'home-game-row home-invite-row'); row.dataset.invite = invite.id; row.dataset.inviteKind = invite.kind;
    const copy = el('div', 'home-game-copy'); copy.append(el('strong', '', invite.name), statusParts(el('span'), invite.line.split(' · ')));
    const actions = el('div', 'home-invite-actions');
    if (invite.kind === 'incoming') actions.append(
      button('Accept', { onPress: () => d.onAcceptInvite?.(invite.id) }),
      button('Decline', { onPress: () => d.onDeclineInvite?.(invite.id) }),
    );
    else actions.append(button('Dismiss', { onPress: () => d.onDismissInvite?.(invite.id) }));
    if (invite.kind === 'incoming' && d.onInvitePlayer) {
      const player: HTMLButtonElement = button('Player options', { onPress: () => d.onInvitePlayer!(invite.id, player) }); actions.append(player);
    }
    row.append(profilePortrait(invite.name, invite.avatar), copy, actions);
    rows.push({ mine: invite.kind === 'incoming', deadline: null, state: invite.kind === 'incoming' ? 'setup' : 'finished', invite: true, row });
  }
  // Play opens the New Game screen, where the player chooses the opponent and the army (owner, 2026-12-04).
  const hasGame = !!(strip || d.resume || primary);
  const newGame = button(strip ? `+ ${text.newGame}` : hasGame ? text.newGame : text.play, {
    kind: hasGame ? 'quiet' : 'main', onPress: () => (d.onNewGame ?? d.onChange)(newGame),
  });
  newGame.classList.add(hasGame ? 'home-side-new' : 'home-hero-new');
  newGame.setAttribute('aria-haspopup', 'dialog');
  let main = newGame;
  /** One running game as a card. The card is the Continue control: a button holds phrasing content only, so the parts are spans. */
  const gameCard = (game: PersonGame | undefined, wide: boolean) => {
    const local = game ? null : d.resume!, preview = local ? savedPreview(local.draft, local.player) : game!.preview!;
    const name = local ? text.computer : game!.name;
    const face = local ? el('img', 'profile-portrait') : profilePortrait(name, game!.avatar);
    if (face instanceof HTMLImageElement && local) { face.src = computerPortrait(local.level); face.alt = ''; }
    const seat = el('span', 'home-seat'), copy = el('span', 'home-game-copy'), state = el('span', 'home-state');
    copy.append(el('strong', 'home-seat-name', name));
    if (local) copy.append(el('span', '', text[local.level]));
    // A person game splits its status at the "·", as the rows do (ticket 17, points 5 and 6).
    const statusText = local ? stateText[preview.state] : game!.status;
    const status = local ? el('strong', '', statusText) : statusParts(el('strong'), [statusText]);
    status.dataset.mine = String(local ? preview.state !== 'computer' : game!.mine);
    // The chevron after the state says that the card opens the game, as on the game rows.
    const line = el('span', 'home-state-line'); line.append(status, icon('next'));
    state.append(line, el('span', '', `${homeText.turn} ${preview.turn}`));
    seat.append(face, copy, state);
    // Symbols, not figures: a painted figure is a smudge in a 20 px square.
    const board = miniBoard(preview, art.symbol);
    const resume = el('button', 'home-card home-resume'); resume.type = 'button';
    resume.setAttribute('aria-label', resumeLabel(name, statusText, preview.turn));
    if (local) resume.dataset.saved = 'computer';
    else resume.dataset.game = game!.id;
    resume.addEventListener('click', () => {
      expandCard(resume);
      if (local) d.onContinue(resume); else d.onPersonGame(game!.id);
    });
    resume.append(board, seat);
    // The wide card says its action in large words: it is the one Play or Continue control of a guest Home.
    if (wide) resume.append(el('span', 'home-resume-cta', text.resume));
    rememberMove(d.previews, local ? 'computer' : game!.id, preview, board);
    return resume;
  };
  if (strip) {
    const shelf = el('div', 'home-strip');
    shelf.setAttribute('role', 'group'); shelf.setAttribute('aria-label', text.yourGames);
    const cards = [...d.resume ? [gameCard(undefined, false)] : [], ...running.map(game => gameCard(game, false))];
    for (const card of cards) card.classList.add('home-strip-card');
    shelf.dataset.count = String(cards.length);
    shelf.append(...cards); start.append(shelf);
    main = cards[0];
  } else if (d.resume || primary) {
    main = gameCard(primary, true); main.classList.add('home-resume-wide'); start.append(main);
  } else {
    const card = el('div', 'home-welcome'), firstGame = !loadProgress().games;
    card.append(newGame, el('p', 'home-intro', firstGame ? 'Chess with new pieces. Shoot from a distance.' : text.intro));
    if (firstGame) {
      const learn = el('a', 'home-text-action', 'Try the Archer');
      learn.href = '?learn=1';
      const open = d.onLearn;
      if (open) learn.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); open(learn);
      });
      card.append(learn);
    }
    start.append(card);
  }
  const secondary = el('div', 'home-secondary-actions');
  if (hasGame) secondary.append(newGame);
  if (resumeRun) {
    const resume = button('Resume Gauntlet', { kind: 'quiet', onPress: () => resumeRun(resume) });
    secondary.append(resume);
  }
  if (!strip && secondary.childElementCount) start.append(secondary);
  if (rows.length) {
    rows.sort(gameOrder);
    const state = d.gamesList ?? { expanded: false }, list = el('ul', 'home-game-list');
    list.id = 'your-games'; list.setAttribute('aria-label', text.yourGames);
    const draw = () => {
      const { collapsed, shown } = gamesListView(rows.length, state.expanded); list.dataset.collapsed = String(collapsed);
      list.replaceChildren(...rows.map(({ row }, i) => {
        const li = el('li'); li.hidden = i >= shown; li.append(row); return li;
      }));
    };
    if (d.resume && rows.some(row => row.mine)) start.append(el('p', 'group-title', 'Waiting on you'));
    draw(); start.append(list);
    if (rows.length > 3 && !state.expanded) {
      const all = button(text.showAllGames, { icon: 'down', onPress: () => {
        state.expanded = true; draw(); all.remove(); (rows[3].row.querySelector('button') ?? rows[3].row).focus();
      } });
      all.classList.add('all-games'); all.setAttribute('aria-controls', list.id); start.append(all);
    }
  }
  if (strip) start.append(secondary);
  if (d.status) start.append(el('p', 'home-note', d.status));
  const offer = d.offer(main); if (offer) start.append(offer);
  home.dataset.state = main === newGame ? 'new' : 'saved';
  home.querySelector('.home-start')?.remove();
  home.append(start);
  view.fit.disconnect(); view.fit.observe(home); view.fit.observe(start);
  return view;
}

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

function expandCard(card: HTMLElement): void {
  if (reducedMotion() || document.querySelector('.home-growing-card')) return;
  const box = card.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const scaleX = innerWidth / box.width, scaleY = innerHeight / box.height;
  const copy = card.cloneNode(true) as HTMLElement;
  copy.classList.add('home-growing-card'); copy.inert = true; copy.setAttribute('aria-hidden', 'true');
  // The copy is a picture: no selector of the live card finds it.
  copy.classList.remove('home-resume'); delete copy.dataset.saved; delete copy.dataset.game; copy.removeAttribute('aria-label');
  // Outside the panel the copy would take the default card padding: keep the source's, so the content does not jump.
  const style = getComputedStyle(card);
  Object.assign(copy.style, {
    margin: '0', padding: style.padding, gap: style.gap, gridTemplateColumns: style.gridTemplateColumns,
    left: `${box.left}px`, top: `${box.top}px`,
    width: `${box.width}px`, height: `${box.height}px`,
  });
  copy.style.setProperty('--preview', style.getPropertyValue('--preview'));
  document.body.append(copy);
  const draw = (k: number) => {
    copy.style.transform = `translate(${-box.left * k}px, ${-box.top * k}px) scale(${1 + (scaleX - 1) * k}, ${1 + (scaleY - 1) * k})`;
    copy.style.opacity = String(1 - k ** 3);
  };
  draw(0);
  tween(260, draw, { curve: ease.EASE, done: () => copy.remove() });
}
