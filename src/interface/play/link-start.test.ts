import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { battleAt, battleDraft, battleGame, BATTLE_LEVEL, FIRST_BATTLE, KINGS_LIGHT } from './first/battle';
import { loadProgress, matchNews, notePlayed, noteSetup, NO_PROGRESS } from './progress';
import { gameType } from './saved';
import { startOf } from './new-game';

// A ?try link opens its puzzle by itself behind a Home that takes taps. The page's real functions run here, with the
// puzzle code, the board code and the pictures held until the test lets them in. Any other name takes any call.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const names = ['start', 'openTry', 'resumeGame', 'endOpening', 'playPuzzle', 'playGauntlet', 'leaveGauntlet', 'endEntry', 'retainedBoard', 'startBattle', 'keepKings', 'firstMatch'];
const functions = parseSync(file.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end));
const homeTap = source.match(/play\.element\.addEventListener\('click', (event => \{[\s\S]+?\n {4}\}), true\)/)![1];
const code = transformSync(file.pathname, `${functions.join('\n')}\nconst homeTap = ${homeTap};`).code;
const soft: any = new Proxy(function () {}, {
  get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? () => [][Symbol.iterator]() : soft,
  set: () => true, apply: () => soft, construct: () => soft,
});
const node = (own: object = {}): any => new Proxy({ dataset: {}, style: {}, ...own } as Record<PropertyKey, any>, { get: (at, key) => key in at ? at[key] : soft });
const gate = () => { let open!: () => void; const wait = new Promise<void>(done => { open = done; }); return { open, wait }; };
const settle = () => new Promise(done => setTimeout(done));
const newGame = () => ({ history: [], status: 'playing', backRank: 'RNBQKBNR', pos: { turn: 0, board: [] }, context: { rules: { kings: [null, null] } }, rules: { kings: [null, null] } });

function page() {
  const puzzleCode = gate(), boardCode = gate(), pictures = gate();
  const match = newGame(), puzzle = newGame(), fresh = newGame();
  const clicks = new Set<(event: object) => void>();
  const home = node({ remove() { on.home = null; } }), on: { home: any } = { home };
  const at: any = {
    starting: 0, generation: 0, gauntletActive: false, gauntletPrompt: null, gauntletOpen: 0, gauntletRun: null, gauntletKeep: null, openingPractice: undefined,
    liveGame: false, inMemory: () => at.liveGame, onlineActive: false, trySpotlight: null, thinking: false, ended: false, setup: 'pieces', level: 'club', player: 0, coords: true, inApp: false, swordAsked: () => false,
    matchArt: Promise.resolve(undefined), boardStyle: 'pixel', pieceView: 'figures', cursor: 0, board: undefined, boardCode: undefined, screen: undefined, game: newGame(), draft: soft,
    document: { body: { dataset: { page: 'home' } }, querySelector: () => null, addEventListener: (_: string, hear: any) => { clicks.add(hear); }, removeEventListener: (_: string, hear: any) => { clicks.delete(hear); } }, location: { href: 'https://kingdown.test/' }, history: { state: null, replaceState() {} },
    shell: { route: { place: 'play' }, go(next: { place: string }) { this.route = next; } },
    root: { querySelector: (name: string) => name === '.play-home' ? on.home : null, querySelectorAll: () => [], append() {}, replaceChildren() { on.home = null; } },
    el: () => node(), DraftTurn: class { legal = []; steps = []; position = { board: [], turn: 0 }; }, startOf: () => fresh, firstSquare: () => 0, cpu: () => 1, cards: () => false,
    readSave: () => ({ save: null }), gameJSON: () => 'same', readStored: () => ({ save: { skill: 'club' }, resume: { game: match, draft: new at.DraftTurn(), player: 0 } }),
    writer: node({ blocked: false, load() {} }), saves: 0, save() { if (!at.gauntletActive) at.saves++; },
    homeView: home, leaveHome() { at.homeView = undefined; }, scene: true, clearTry() { at.scene = false; }, STAYS: 'stays', SHEETS: 'sheets',
    afterSheets: (_: unknown, ready: () => void) => { at.sheetClosed = ready; return () => { at.sheetClosed = undefined; }; }, tryDraftFromSearch: () => soft,
    loadBoardCode: () => boardCode.wait.then(() => { at.boardCode = { mountBoard: () => node({ ready: () => pictures.wait }) }; }),
    loadFinish: () => puzzleCode.wait.then(() => ({ mountFinish: (_: unknown, host: any) => { at.finishHost = host; return { leave() {}, open: () => host.play({ game: puzzle, prompt: 'Checkmate in one.', boss: soft }, false) }; } })),
    // The puzzle's own marks go on the new screen when the match starts (finish/run.ts).
    drama: node({ start() { if (at.gauntletPrompt) at.screen.dataset.seal = 'finish'; } }), screenChange: async () => {}, homeLoadFault() { throw new Error('no fault here'); },
  };
  const scope = new Proxy(at, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
  });
  const real = new Function('page', `with (page) { ${code}; return { start, startBattle, openTry, resumeGame, playPuzzle, homeTap }; }`)(scope);
  const button = node({ matches: () => false }), press = { target: { closest: () => button } };
  const settings = { target: { closest: () => node({ matches: (names: string) => names === 'sheets' }) } };
  const taps = {
    Settings() { real.homeTap(settings); },
    Continue(memory = false) { real.homeTap(press); real.resumeGame(button, memory); return match; },
    Play() { real.homeTap(press); void real.start(undefined, button, { ...newGame(), setup: 'pieces', level: 'club', sideChoice: 'light', options: {}, player: 0 }, { quick: true }); return fresh; },
  };
  /** A press on the page: each listener that waits for one hears it. */
  const click = (button: object) => { for (const hear of [...clicks]) hear({ target: { closest: () => button } }); };
  /** One board stands, Home has gone, and the puzzle's title and its missing save never meet a match. */
  const stands = (game: object) => {
    expect(at.game === match ? 'the match' : at.game === fresh ? 'a new game' : at.game === puzzle ? 'the puzzle' : 'nothing').toBe(game === match ? 'the match' : game === fresh ? 'a new game' : 'the puzzle');
    expect({ home: !!on.home, starting: at.starting, puzzle: at.gauntletActive, title: at.gauntletPrompt, seal: at.screen.dataset.seal, page: at.document.body.dataset.page, route: at.shell.route })
      .toEqual({ home: false, starting: 0, puzzle: game === puzzle, title: game === puzzle ? 'Checkmate in one.' : null, seal: game === puzzle ? 'finish' : undefined, page: 'game', route: { place: 'game' } });
  };
  return { at, real, taps, stands, puzzle, puzzleCode, boardCode, pictures, button, click, clicks, on };
}

const steps = ['puzzleCode', 'boardCode', 'pictures'] as const;

it('keeps the quick clock paused until the king picker uncovers a usable board', async () => {
  const p = page(), board = gate(), uncovered = gate();
  const met = { open: vi.fn(() => uncovered.wait) };
  Object.assign(p.at, { boardPainted: () => board.wait, boardNow: () => 123, fitting: () => true });
  const started = p.real.start(undefined, undefined, {
    game: newGame(), setup: 'pieces', level: 'casual', sideChoice: 'light', options: { speed: 'turn15' }, player: 0,
  }, { met });
  p.boardCode.open(); await settle(); p.pictures.open(); await settle();
  expect(p.at.clock).toBeTruthy();
  expect(met.open).not.toHaveBeenCalled();
  expect(p.at.enteredAt).toBeUndefined();
  board.open(); await settle();
  expect(met.open).toHaveBeenCalledOnce();
  expect(p.at.enteredAt).toBeUndefined();
  uncovered.open(); await started;
  expect(p.at.enteredAt).toBe(123);
});
for (const [first, second] of [['puzzleCode', 'boardCode'], ['boardCode', 'puzzleCode']] as const) for (const tap of ['Continue', 'Play'] as const) {
  it.each([0, 1, 2])(`${tap} on Home wins over a link that still loads: ${first} first, tap after %i of 3 loads`, async loaded => {
    const p = page(), order = [first, second, steps[2]];
    void p.real.openTry(soft);
    for (const step of order.slice(0, loaded)) { p[step].open(); await settle(); }
    const game = p.taps[tap]();
    await settle();
    for (const step of order.slice(loaded)) { p[step].open(); await settle(); }
    p.stands(game);
  });
}

it('opens the puzzle of a link when nobody taps, and gives a second tap on Continue one match', async () => {
  const p = page();
  void p.real.openTry(soft);
  for (const step of steps) { p[step].open(); await settle(); }
  p.stands(p.puzzle);
  const twice = page();
  void twice.real.openTry(soft);
  const match = twice.taps.Continue(); twice.taps.Continue();
  for (const step of steps) { twice[step].open(); await settle(); }
  twice.stands(match);
});

it.each([0, 1, 2])('keeps Home whole for Settings, and opens the scene when the sheet has closed: after %i of 3 loads', async loaded => {
  const p = page();
  void p.real.openTry(soft);
  for (const step of steps.slice(0, loaded)) { p[step].open(); await settle(); }
  p.taps.Settings();
  for (const step of steps.slice(loaded)) { p[step].open(); await settle(); }
  // The account code finds this Home and shows Sign in, and Settings opens only on the Play route.
  expect({ home: !!p.at.homeView, page: p.at.document.body.dataset.page, route: p.at.shell.route.place, puzzle: p.at.gauntletActive })
    .toEqual({ home: true, page: 'home', route: 'play', puzzle: false });
  p.at.sheetClosed(); await settle();
  p.stands(p.puzzle);
  expect(p.at.homeView).toBeUndefined();
});

it.each([['another button', false, { place: 'play' }], ['Settings', true, { place: 'play', practice: 'daily' }]] as const)('gives the place of a Daily puzzle that still loads back to Home: %s', async (_, sheet, route) => {
  // The board code still loads when the player presses Daily again. The route said Daily, so that press and each later one did nothing.
  const p = page();
  Object.assign(p.at, { openingPractice: { close() {} } }); p.at.shell.route = { place: 'play', practice: 'daily' };
  void p.real.playPuzzle({ game: p.puzzle, prompt: 'Checkmate in one.', boss: soft });
  if (sheet) p.taps.Settings(); else p.real.homeTap({ target: { closest: () => p.button } });
  expect({ puzzle: p.at.gauntletActive, route: p.at.shell.route }).toEqual({ puzzle: false, route });
  p.boardCode.open(); await settle();
  expect(p.at.document.body.dataset.page).toBe('home');
});

it('leaves the loading board alone when the player taps the busy PLAY again', async () => {
  const p = page(), busy = node({ matches: () => false, getAttribute: (name: string) => name === 'aria-disabled' ? 'true' : null });
  void p.real.openTry(soft);
  for (const step of steps) { p.real.homeTap({ target: { closest: () => busy } }); p[step].open(); await settle(); }
  p.real.homeTap({ target: { closest: () => busy } });
  p.stands(p.puzzle);
});

it('a rematch after a reload keeps the king of the Bot', async () => {
  const p = page(), mine = { king: 'Holy', power: 'Mercy' }, bot = { king: 'Shadow', power: 'DeathTouch' }, rulesOn = vi.fn(() => ({}));
  // After a reload the stored options name the player's king alone.
  Object.assign(p.at, { rulesOn, playedOptions: { king: mine }, game: { ...newGame(), backRank: 'QRNAKBBS', rules: { kings: [mine, bot] } } });
  p.boardCode.open(); void p.real.start(); await settle();
  expect(rulesOn).toHaveBeenCalledExactlyOnceWith('QRNAKBBS', soft, Math.random, { king: mine, opponentKing: bot }, 1);
});

it('forgets the scene when the player closes Settings and starts a match', async () => {
  const p = page();
  void p.real.openTry(soft);
  p.taps.Settings();
  expect(p.at.scene).toBe(true); // A reload opens it.
  const match = p.taps.Continue();
  expect(p.at.sheetClosed).toBeUndefined();
  expect(p.at.scene).toBe(false);
  for (const step of steps) { p[step].open(); await settle(); }
  p.stands(match);
});

it('never continues the puzzle as the match that Home kept in memory', async () => {
  const p = page();
  void p.real.openTry(soft);
  p.puzzleCode.open(); p.boardCode.open(); await settle();
  const match = p.taps.Continue(true); // The puzzle has taken the place of that match, so the stored one opens.
  p.pictures.open(); await settle();
  p.stands(match);
});

it('lets one board stand when the player presses an exercise and Continue', async () => {
  const open = (p: ReturnType<typeof page>) => void p.real.playPuzzle({ game: p.puzzle, prompt: 'Checkmate in one.', boss: soft });
  const before = page(); // Continue waits for the board code when the exercise opens.
  before.taps.Continue(); open(before);
  const after = page(); // The exercise has the page, and its pictures still load.
  open(after); after.boardCode.open(); await settle(); after.taps.Continue();
  for (const p of [before, after]) { p.boardCode.open(); await settle(); p.pictures.open(); await settle(); p.stands(p.puzzle); }
});

it('yields a Continue that still waits to a newer press on another control, and to nothing else', async () => {
  const other = (disabled: string | null) => node({ getAttribute: () => disabled });
  const newer = page(); newer.taps.Continue(); newer.click(other(null));
  newer.boardCode.open(); await settle(); newer.pictures.open(); await settle();
  expect({ home: !!newer.on.home, page: newer.at.document.body.dataset.page, listeners: newer.clicks.size }).toEqual({ home: true, page: 'home', listeners: 0 });
  const match = newer.taps.Continue(); await settle(); // The next Continue opens the match.
  newer.stands(match);
  for (const press of [(p: ReturnType<typeof page>) => p.click(p.button), (p: ReturnType<typeof page>) => p.click(other('true'))]) {
    const same = page(), kept = same.taps.Continue(); press(same);
    same.boardCode.open(); await settle(); same.pictures.open(); await settle();
    same.stands(kept);
  }
});

it('opens a battle at its own level and side, and leaves the choices of the next full match alone', async () => {
  const p = page(), stored: string[] = [], own = { powers: 'own' };
  Object.assign(p.at, { battleAt, startOf, BATTLE_LEVEL, battleDraft, level: 'expert', gameLevel: 'expert', sideChoice: 'dark', setup: 'cards', options: own, player: 1, beforeTry: null, store: (key: string) => stored.push(key) });
  const started = p.real.start(undefined, undefined, battleDraft({}));
  p.boardCode.open(); await settle(); p.pictures.open(); await started;
  expect({ level: p.at.level, gameLevel: p.at.gameLevel, side: p.at.sideChoice, setup: p.at.setup, options: p.at.options, player: p.at.player, battle: p.at.screen.dataset.battle })
    .toEqual({ level: 'expert', gameLevel: BATTLE_LEVEL, side: 'dark', setup: 'cards', options: own, player: 0, battle: battleDraft({}) && battleAt(p.at.game)!.id });
  expect(stored).toEqual([]);
});

it('remembers the battle when it opens, not at a press whose board code did not load', async () => {
  const p = page(), load = p.at.loadBoardCode, faults: string[] = [];
  Object.assign(p.at, { battleAt, startOf, BATTLE_LEVEL, FIRST_BATTLE, battleDraft, accepted: () => ({}), beforeTry: null, fought: false, homeLoadFault: () => faults.push('note'), loadBoardCode: () => Promise.reject(new Error('line')) });
  p.real.startBattle(p.button); await settle();
  expect({ fought: p.at.fought, home: !!p.on.home, faults }).toEqual({ fought: false, home: true, faults: ['note'] });
  p.at.loadBoardCode = load;
  p.real.startBattle(p.button); p.boardCode.open(); await settle(); p.pictures.open(); await settle();
  expect({ fought: p.at.fought, home: !!p.on.home, battle: p.at.screen.dataset.battle, retried: p.at.retried }).toEqual({ fought: true, home: false, battle: FIRST_BATTLE.id, retried: false });
  p.real.startBattle(undefined, FIRST_BATTLE, { keepBoard: true, arrival: 'short' }); await settle();
  expect(p.at.retried).toBe(true); // "Try again"
});

it('starts the second battle as news and never as a match with powers, and stores no choice', async () => {
  const data = new Map<string, string>(), storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
  vi.stubGlobal('localStorage', storage);
  try {
    const p = page(), stored: string[] = [];
    const skips: string[] = [];
    Object.assign(p.at, { keepOptions: () => stored.push('options'), battleSkip: () => { skips.push(p.at.screen.dataset.battle); return []; }, storedGameType: () => 'pieces', SIDE_KEY: 'side', LEVEL_KEY: 'level', OPTIONS_KEY: 'options',
      battleAt, startOf, BATTLE_LEVEL, FIRST_BATTLE, battleDraft, gameType, matchNews, notePlayed, noteSetup, localStorage: storage, GAME_KEY: 'kingdown.game', people: undefined, matchPlayed: false,
      accepted: () => ({}), beforeTry: null, options: {}, changeDraft: () => 'changed', store: (key: string) => stored.push(key) });
    p.real.startBattle(p.button, KINGS_LIGHT); p.boardCode.open(); await settle(); p.pictures.open(); await settle();
    expect({ battle: p.at.screen.dataset.battle, news: p.at.matchIsNew, setup: p.at.setup, king: p.at.options.king, rival: p.at.options.opponentKing })
      .toEqual({ battle: KINGS_LIGHT.id, news: 'powers', setup: 'powers', king: KINGS_LIGHT.kings![0], rival: KINGS_LIGHT.kings![1] });
    // The first king of the Gauntlet asks this record which power a new player has.
    expect({ stored, progress: loadProgress(storage, '') }).toEqual({ stored: [], progress: NO_PROGRESS });
    // Skip has a place in the first battle alone: on a phone the rival's power stands there.
    expect(skips).toEqual([]);
    p.real.startBattle(undefined, FIRST_BATTLE); await settle();
    expect(skips).toEqual([FIRST_BATTLE.id]);
    // Continue: the second battle is news before its first move, and never again in the middle of it.
    const again = async (moves: number) => { const game = battleGame(KINGS_LIGHT); await p.real.start({ game: Object.assign(game, { history: Array(moves).fill({ pos: game.pos }) }), draft: new p.at.DraftTurn(), level: 'casual', player: 0 }); return [p.at.screen.dataset.battle, p.at.matchIsNew]; };
    expect([await again(0), await again(2)]).toEqual([[KINGS_LIGHT.id, 'powers'], [KINGS_LIGHT.id, undefined]]);
    // The first whole army stores its game type with the player's first turn, not at the start. A choice in New game, and one with cards, is stored at once.
    const whole = (setup: string, quick = true) => { stored.length = 0; return p.real.start(undefined, undefined, { ...newGame(), game: newGame(), setup, level: 'casual', sideChoice: 'light', options: {}, player: 0 }, { quick }); };
    Object.assign(p.at, { startOf: newGame }); await whole('powers'); expect(stored).toEqual(['side', 'level', 'options']);
    await whole('both'); expect(stored).toContain('kingdown.game');
    await whole('powers', false); expect(stored).toContain('kingdown.game'); // from New game
  } finally { vi.unstubAllGlobals(); }
  // And no battle counts at its end.
  const ends = source.split('\n').filter(row => /^ {2}(if \(!gauntletActive && !battleAt\(game\)|if \(!battleAt\(game\)\) countOffer)/.test(row) && /countGame\(|countOffer\(/.test(row));
  expect(ends).toHaveLength(2); // the one way to count a match (recordFinishedMatch), and the offer of a level
  for (const row of ends) expect(row).toContain('!battleAt(game)');
});

it.each([true, false])('opens a short battle after a shared puzzle only for a newcomer (%s)', async isNew => {
  const p = page(), practiceBot = vi.fn();
  Object.assign(p.at, { practiceBot, newcomer: () => isNew });
  void p.real.openTry(soft); p.puzzleCode.open(); await settle();
  p.at.finishHost.bot();
  expect(practiceBot).toHaveBeenCalledWith(isNew);
});
