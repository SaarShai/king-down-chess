import { readFileSync } from 'node:fs';
import { lessonText } from '../lesson-words';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { firstVisit, introDone, playDetail, resumeLabel } from './home';
import { createDraft, DEFAULT_OPTIONS, quickDraft, startOf } from './new-game';
import { homeSeats, pickKing, setFeatures } from './setup-rules';
import { KINGS } from '../../rules/engine';
import { opponentLines, powerLines, setupLine, text } from './texts';
import { storedTrail } from '../learn/trail';
import { openState, recordSolve } from '../../puzzles/daily';

afterEach(() => vi.unstubAllGlobals());

const source = readFileSync(new URL('./home.ts', import.meta.url), 'utf8');
const css = ['menus.css', 'paper-skin-screens.css'].map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');

it.each([true, false])('keeps the opening pose while the sky is ready but the kings are not (phone %s)', async phone => {
  const { unveil } = await import('./title/sky');
  const painting = phone ? '/interface/dusk-phone.webp' : '/interface/dusk.webp';
  let ready!: () => void;
  const queue = new Promise<void>(resolve => { ready = resolve; });
  const reveal = vi.fn(), masks = new Map<string, string>();
  const scene = { isConnected: true, closest: () => null, style: { setProperty: masks.set.bind(masks) },
    querySelector: () => ({ append: vi.fn() }), setAttribute: reveal };
  vi.stubGlobal('matchMedia', () => ({ matches: phone }));
  vi.stubGlobal('Image', class {
    src = '';
    decode() { return this.src === painting ? queue : Promise.resolve(); }
  });
  try {
    const opening = unveil(scene as unknown as HTMLElement);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(reveal).not.toHaveBeenCalled();
    ready();
    await opening;
    for (const side of ['ivory', 'onyx']) expect(masks.get('--' + side + '-mask')).toContain('data:image/svg+xml');
    expect(reveal).toHaveBeenCalledWith('data-sky', '');
  } finally { vi.unstubAllGlobals(); }
});

it('a first visit keeps guided Play separate from New match until a full setup starts', () => {
  for (const playOpens of [0, 1, 'battle'] as const) {
    expect(firstVisit({ playOpens, people: [] })).toBe(true);
    // A guest who comes back without the link finds the match on Home, not the exercise.
    expect(firstVisit({ playOpens, people: [{} as never] })).toBe(false);
  }
  expect(firstVisit({ playOpens: 'match', people: [] })).toBe(false);
  expect(source).toContain('if (firstVisit(view.data)) view.data.onSetup?.(view.seats().draft, true);');
  expect(source).toContain('view.data.onQuick(stone()!, !!d.onAsk, true)');
  // A stored choice would end the way of a new player: Play would open a full match and not the exercise.
  expect(source).toContain('if (!firstVisit(view.data)) view.data.onSetup?.(next.draft, chosen);');
});

it('can start a fresh match with both features before the first exercise', () => {
  const first = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' });
  for (const order of [['cards', 'powers'], ['powers', 'cards']] as const) {
    let seats = homeSeats(first, false);
    for (const feature of order) seats = setFeatures(seats, [feature], true).seats;
    const draft = quickDraft(seats.draft), game = startOf(draft);
    expect(draft.setup).toBe('both');
    expect(game.rules.hands[0]).toHaveLength(4);
    expect(game.rules.hands[1]).toEqual(game.rules.hands[0]);
    expect(game.rules.kings.every(Boolean)).toBe(true);
  }
});

it('keeps Skip and leaves match settings alone until the player makes a choice on Home', () => {
  // Home gives the next seats their names by itself. That is no choice, and a stored type ends the way of a new player.
  expect(source).toContain('keep(seats, false);');
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8'), arrow = main.match(/^ {4}onSetup: (\(draft, chosen\) => \{.+\}),$/m)![1], kept: string[] = [];
  const hear = runInNewContext(`let next, beforeTry, setup, level, sideChoice, options; ${arrow}`, { warmHomeMatch: () => {}, keepOptions: () => kept.push('options'), store: (key: string) => kept.push(key), GAME_KEY: 'type', OPTIONS_KEY: 'options', LEVEL_KEY: 'level' });
  const draft = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: DEFAULT_OPTIONS });
  hear(draft, false); expect(kept).toEqual([]);
  hear(draft, true); expect(kept.sort()).toEqual(['level', 'options', 'type']);
});

it('says each power in the short words of the match, and the powers of the Bot from your side', () => {
  for (const power of Object.values(KINGS).flat()) {
    expect(powerLines[power], power).toBeTruthy();
    // "You" is never the owner of the Bot's power, and nobody there is "the enemy".
    expect(opponentLines[power], power).toMatch(/Bot/); expect(opponentLines[power], power).not.toMatch(/\byou\b|\benem/i);
    expect(setupLine(power, true)).toBe(powerLines[power]);
    if (!['Mercy', 'DeathTouch', 'Darkness'].includes(power)) expect(setupLine(power, false)).toBe(opponentLines[power]);
  }
  for (const own of [true, false]) expect(setupLine('Mercy', own)).toContain('captures only pawns and Guards');
  // His scroll has one line for these two; the set-up has room for the whole rule.
  expect(setupLine('DeathTouch', false)).toBe('Bot’s King captures pieces next to him without moving.');
  expect(setupLine('Darkness', false)).toBe('Bot’s King moves 1 or 2 squares. His pawns also move diagonally, capture only ahead.');
});

it('the newest wish wins: a king who cannot join cards is chosen, and Cards goes off', () => {
  const start = homeSeats(createDraft({ setup: 'both', level: 'casual', sideChoice: 'light', options: DEFAULT_OPTIONS }), false);
  expect(pickKing(start, true, 'Frost')).toBeNull();
  const next = pickKing(setFeatures(start, ['cards'], false).seats, true, 'Frost')!;
  expect(next.draft.setup).toBe('powers'); expect(next.draft.game.rules.kings[0]?.king).toBe('Frost');
  const setup = readFileSync(new URL('./home-setup.ts', import.meta.url), 'utf8');
  expect(setup).toContain("pickKing(why ? setFeatures(host.seats(), ['cards'], false).seats : host.seats(), own, king, power)");
  // The page says it before the tap: the line of the kings stands from the start, and a tap on a king brings no other line.
  expect(setup).toContain("alone = spare ? words.kingsAlone(cardless(draft()).map(kingDisplayName)) : '';");
  expect(setup).toContain("told = power ? why : '';"); expect(setup).toContain("'home-line home-told', told || alone");
  expect(setup).not.toMatch(/refuse|cannot play with cards/);
});

it('one gold fill on a page: with an invite Accept is gold and Play is iron', () => {
  expect(source).toContain("start.dataset.invited = ''; accept.classList.add('home-accept');");
  const oak = readFileSync(new URL('./oak/home.css', import.meta.url), 'utf8');
  expect(oak).toMatch(/\.home-start\[data-invited\] \.home-quick \{ & \.play-gold \{ background: var\(--g-iron\)/);
  // A chosen level or time is a gold frame, never a second gold plate beside Done.
  expect(oak).toMatch(/\.home-choice \.kd-segments :is\(\.level-thumb, \.kd-bolt\)[^{]*\{ background: none; border-image-source: none;/);
});

it('names the bot and shows the chosen powers and clock under Play, including the increment', () => {
  expect(playDetail({ level: 'casual', setup: 'pieces' })).toBe('Friendly Bot · You start');
  expect(playDetail({ level: 'clever', setup: 'both' }, 'fast')).toBe('Focused Bot · With powers and cards · 3 min + 3 s');
  expect(playDetail({ level: 'club', setup: 'cards' }, 'off')).toBe('Fierce Bot · ' + text.withCards);
});

it('the preview card is the Continue button: its name says the action, the opponent, the state and the turn', () => {
  expect(resumeLabel(text.computer, 'Your turn', 4)).toBe(`${text.resume}: ${text.computer} · Your turn · Move 4`);
  expect(resumeLabel('Ada', 'Their turn · 2 days', 11)).toBe(`${text.resume}: Ada · Their turn · 2 days · Move 11`);
  // One control: the card is a real button with the game on it; there is no separate Continue button.
  expect(source).toMatch(/el\('button', 'home-card home-resume'\); resume\.type = 'button';/);
  expect(source).not.toMatch(/home-continue|button\(text\.resume/);
  expect(css).not.toMatch(/home-continue/);
});

it('the wide preview follows the player setting and keeps symbols for small multi-game boards', () => {
  // A square of the small board is 11 pixels: symbols read there, figures do not.
  expect(source).toContain('miniBoard(preview, art.symbol)');
  expect(source).not.toMatch(/art\.figure\(|mini-painted/);
  expect(css).not.toMatch(/mini-painted/);
});

it('keeps Daily Puzzles and Gauntlet in the utilities and the signed-in games in their strip', () => {
  expect(source).toContain('home-topbar-modes');
  expect(source).toContain('home-daily-btn');
  expect(source).toContain("button('Daily Puzzles'");
  expect(source).not.toContain("dailyBtn.setAttribute('aria-label'");
  expect(source).toContain("dailyBtn.setAttribute('aria-describedby'");
  expect(source).toContain('home-gauntlet-btn');
  expect(source).toMatch(/gauntletBtn\.hidden = !gauntletEnabled\(\)/);
  expect(source).not.toContain('home-guide-btn');
  expect(source).toContain('home-strip');
  // The door to New game keeps its name; the match that Play starts is only in the description of Play.
  expect(source).not.toContain('home-match');
  expect(source).toContain("quick.setAttribute('aria-description', playDetail(");
  expect(source).not.toContain('home-summary');
  const menus = readFileSync(new URL('./menus.ts', import.meta.url), 'utf8');
  expect(menus).not.toMatch(/settings-learn|Field Guide/);
  // Learn is the one door to the exercises, the Guide and the film.
  expect(source).toContain('modes.append(friend, dailyBtn, learn, gauntletBtn)');
  expect(source).not.toContain("button('Guide'");
  expect(source).not.toContain("button('Intro'");
  expect(source).toContain("button('Learn', { onPress: () => d.onLearn() })");
  const fg = readFileSync(new URL('./field-guide/page.ts', import.meta.url), 'utf8');
  expect(fg).toContain("lessonText('rule/guide')!.line.split(', ')");
  expect(lessonText('rule/guide')!.line.split(', ')).toEqual(['Pieces', 'Kings', 'Cards', 'Rules']);
  expect(fg).not.toContain("'Start'");
});

it('shows Practice progress even before the first Learn visit without writing a campaign save', () => {
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem });
  expect(storedTrail(0)).toBeUndefined();
  expect([1, 2, 3].map(n => storedTrail(n)?.tag)).toEqual(['1/22', '2/22', '3/22']);
  expect(setItem).not.toHaveBeenCalled();
});

it('marks a later Daily only after a visit and clears the dot on opening, before the first move', async () => {
  const { storedDailyProgress } = await import('./home');
  const { dailyHistory } = await import('../../puzzles/daily-history');
  const saved = new Map<string, string>(), setItem = vi.fn((key: string, value: string) => saved.set(key, value));
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem });
  const first = new Date(2026, 11, 19), later = new Date(2026, 11, 23);
  const history = dailyHistory();
  expect(await storedDailyProgress(first)).toBeUndefined();
  history.open(first); // A preview reads the set without saving it.
  expect(await storedDailyProgress(later)).toBeUndefined();
  expect(setItem).not.toHaveBeenCalled();
  history.save(history.open(first));
  expect(await storedDailyProgress(first)).toBeUndefined();
  expect(await storedDailyProgress(later)).toEqual({ ready: true });
  history.save(history.open(later));
  expect(await storedDailyProgress(later)).toBeUndefined();
  expect(await storedDailyProgress(new Date(2026, 11, 18))).toBeUndefined();
});

it('says the puzzles are ready to a player who never opened Daily, after a first match or exercise', async () => {
  const { storedDailyProgress } = await import('./home');
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  const day = new Date(2026, 11, 26);
  expect(await storedDailyProgress(day)).toBeUndefined();
  saved.set('kingdown.progress', JSON.stringify({ games: 1 }));
  expect(await storedDailyProgress(day)).toEqual({ ready: true });
  saved.clear(); saved.set('kingdown.three-seals.v1', '1');
  expect(await storedDailyProgress(day)).toEqual({ ready: true });
});

it('counts the days in a row that end today or yesterday, and none after a missed day', async () => {
  const { storedDailyStreak } = await import('../daily-puzzles/home-progress');
  const { dailyHistory } = await import('../../puzzles/daily-history');
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  const day = (d: number) => new Date(2026, 11, d), history = dailyHistory();
  const solve = (d: number) => history.save(recordSolve(recordSolve(recordSolve(history.open(day(d)), day(d)), day(d)), day(d)));
  expect(storedDailyStreak(day(26))).toBe(0);
  solve(26);
  expect(storedDailyStreak(day(26))).toBe(1);
  solve(27);
  expect(storedDailyStreak(day(27))).toBe(2);
  expect(storedDailyStreak(day(28))).toBe(2); // yesterday's run is still alive
  history.save(history.open(day(28))); // opening a set keeps the count
  expect(storedDailyStreak(day(28))).toBe(2);
  expect(storedDailyStreak(day(30))).toBe(0);
});

it('says the streak in words, asks to keep it before the set is done, and is silent without one', async () => {
  const { dailyLine } = await import('../daily-puzzles/home-progress');
  expect(dailyLine(2, { ready: true })).toEqual({ streak: '2 days in a row.', puzzles: '3 new puzzles.' });
  expect(dailyLine(5, undefined)).toEqual({ streak: '5 days in a row.', puzzles: '' });
  expect(dailyLine(5, { label: '1/3' })).toEqual({ streak: '5 days in a row.', puzzles: '' });
  expect(dailyLine(3, { until: 1 })).toEqual({ streak: '3 days in a row.', puzzles: 'New Daily puzzles tomorrow.' });
  for (const streak of [0, 1]) {
    expect(dailyLine(streak, { ready: true })).toEqual({ streak: '', puzzles: '3 new puzzles are ready.' });
    expect(dailyLine(streak, { until: 1 })).toEqual({ streak: '', puzzles: 'New Daily puzzles tomorrow.' });
    expect(dailyLine(streak, undefined)).toEqual({ streak: '', puzzles: '' });
  }
});

it('does not infer a Daily visit from damaged storage', async () => {
  const { storedDailyProgress } = await import('./home');
  vi.stubGlobal('localStorage', { getItem: () => '{' });
  expect(await storedDailyProgress(new Date(2026, 11, 23))).toBeUndefined();
});

it('shows the Daily tick and partial seal for their local date only', async () => {
  const { storedDailyProgress } = await import('./home');
  const date = new Date(2026, 11, 22, 23, 59), midnight = new Date(2026, 11, 23);
  let run = openState(null, date);
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'kingdown.dailyPuzzles.v1' ? JSON.stringify(run) : null });
  expect(await storedDailyProgress(date)).toBeUndefined();
  run = recordSolve(run, date);
  expect(await storedDailyProgress(date)).toEqual({ label: '1/3' });
  expect(await storedDailyProgress(midnight)).toEqual({ ready: true });
  run = recordSolve(recordSolve(run, date), date);
  expect(await storedDailyProgress(date)).toEqual({ until: midnight.getTime() });
  expect(await storedDailyProgress(midnight)).toEqual({ ready: true });
});

it.each([false, true])('keeps the Daily progress on Home if the device refuses writes (reads blocked: %s)', async blocked => {
  const { storedDailyProgress } = await import('./home');
  const { dailyHistory } = await import('../../puzzles/daily-history');
  const date = new Date(2026, 11, 22, 23, 59), midnight = new Date(2026, 11, 23);
  const refuse = () => { throw new Error('storage refused'); };
  vi.stubGlobal('localStorage', { getItem: blocked ? refuse : () => null, setItem: refuse });
  const history = dailyHistory();
  const first = recordSolve(history.open(date), date);
  history.save(first);
  expect(await storedDailyProgress(date)).toEqual({ label: '1/3' });
  history.save(recordSolve(recordSolve(first, date), date));
  expect(await storedDailyProgress(date)).toEqual({ until: midnight.getTime() });
  expect(await storedDailyProgress(midnight)).toEqual({ ready: true });
});

it('keeps the valley edges covered at the limits of pointer travel and tilt', async () => {
  const { lean } = await import('./title/wind');
  expect(lean(0, 0).west).toBe(-lean(0, 0).east);
  for (const side of [-1, 1]) {
    const edge = lean(side, side);
    expect(lean(20 * side, 20 * side)).toEqual(edge);
    expect(Math.abs(edge.ledge)).toBeLessThan(.65);
    expect(Math.max(edge.west, -edge.east)).toBeLessThan(4.5);
    expect(edge.rise).toBeLessThan(2);
  }
});

it('returns each flock to the far side behind the shoulders, never in plain sight', async () => {
  const { flight } = await import('./title/flight');
  for (const near of [true, false]) {
    const wrap = near ? 13 - 2.8 : 18 - 5.2;
    for (let index = 0; index < (near ? 5 : 7); index++) {
      for (const at of [wrap - .001, wrap + .001]) expect(flight(at, index, near).opacity).toBe(0);
      expect(flight(4, index, near).opacity).toBeGreaterThan(.8);
    }
  }
});

it('Home offers the film only to a player who has not seen it and has no progress', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
  const none = { resume: null, people: [] };
  expect(introDone(none)).toBe(false);
  expect(introDone({ ...none, resume: {} } as never)).toBe(true);
  expect(introDone({ ...none, people: [{}] } as never)).toBe(true);
  for (const key of ['kingdown.film-seen', 'kingdown.learn.v1', 'kingdown.dailyPuzzles.v1', 'kingdown.gauntlet.run.v1']) {
    store.set(key, '1'); expect(introDone(none), key).toBe(true); store.clear();
  }
});
it('Home offers Sign in beside Settings only to a signed-out player of a build with sign-in', () => {
  expect(source).toMatch(/signIn\.hidden = !d\.account\?\.canSignIn;\s*end\.append\(signIn, settingsBtn\)/);
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main).toContain('onSignIn: accountSignIn');
  const rule = main.match(/^const authStored = .+$/m)![0] + main.match(/^const storedSession = .+$/m)![0] + main.match(/^const canSignIn = [\s\S]+?;$/m)![0].replaceAll('import.meta.env', 'env');
  const offered = (peopleStatus: string, people?: object, stored: string | null = null, env: object = { VITE_SUPABASE_URL: 'https://example.supabase.co' }) =>
    runInNewContext(rule + 'canSignIn()', { peopleStatus, people, env, AUTH_KEY: 'kingdown.auth', localStorage: { getItem: (key: string) => key === 'kingdown.auth' ? stored : null } });
  expect(offered('ready', { canSignIn: true, signedIn: false })).toBe(true);
  expect(offered('ready', { canSignIn: true, signedIn: true })).toBe(false);
  expect(offered('ready', { canSignIn: false, signedIn: false })).toBe(false);
  expect(offered('checking')).toBe(false);
  // The account code did not load. Sign in tries again, but a player with a stored session is not told that he is signed out.
  expect(offered('failed')).toBe(true);
  expect(offered('failed', undefined, '{"access_token":"a"}')).toBe(false);
  expect(offered('failed', undefined, null, {})).toBe(false);
});

it('keeps the full Home and its Practice button under a status note', () => {
  // A note is not a row: it takes nothing away. A kept game is a row of the list.
  expect(source).toContain('cover = !waits && !listed;');
  expect(source).toContain("rows.push({ mine: false, deadline: null, state: 'finished', row: offer });");
});

it('keeps the top buttons of Home clear in the Home Screen app of an iPhone, where iOS fades the top of a page that scrolls', () => {
  // This sheet starts Home afresh (all: revert) outside the layers, so the rule holds only here, after it.
  const table = readFileSync(new URL('./table-home.css', import.meta.url), 'utf8'), rule = '@media (display-mode: standalone) { .play-home { position: sticky; top: 0; } }';
  expect(table.indexOf(rule)).toBeGreaterThan(table.indexOf('.play-home {\n  all: revert;'));
  expect(table.lastIndexOf('position: relative; z-index: 1; min-height: 100vh')).toBeLessThan(table.indexOf(rule));
});
