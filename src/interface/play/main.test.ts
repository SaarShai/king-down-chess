import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { readingText, text } from './texts';

const file = new URL('./main.ts', import.meta.url);
const source = readFileSync(file, 'utf8');
const declarations = parseSync(file.pathname, source).program.body;

it('wires Home actions to Bot setup, Learn and the saved Gauntlet', () => {
  expect(source).toMatch(/onNewGame: source => openNewGame\(source, \{ opponent: 'computer' \}\)/);
  expect(source).toContain("onLearn: afterWarmup => shell.go({ place: 'play', practice: 'learn', afterWarmup })");
  expect(source).toContain('afterWarmup: route.afterWarmup');
  expect(source).toContain("onDaily: () => shell.go({ place: 'play', practice: 'daily' })");
  expect(source).toContain('resumeGauntlet: resumableGauntletRun');
  expect(source).toContain("onResumeGauntlet: () => location.assign('?gauntlet=1')");
});

// Exercise the play screen's handlers with their live state, without mounting a renderer.
function bind(names: string[], scope: object) {
  const code = declarations.filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? ''))
    .map(node => source.slice(node.start, node.end)).join('\n');
  runInNewContext(transformSync(file.pathname, code).code, scope);
}

it('clears Gauntlet eligibility and invalidates a pending check when its save disappears', () => {
  const getItem = vi.fn(() => null);
  const scope = { localStorage: { getItem }, resumableGauntletRaw: 'saved', resumableGauntletRun: true, resumableGauntletCheck: 1 };
  bind(['refreshResumableGauntlet'], scope);
  const page = scope as typeof scope & { refreshResumableGauntlet(): void };
  page.refreshResumableGauntlet();
  expect(getItem).toHaveBeenCalledWith('kingdown.gauntlet.run.v1');
  expect(page).toMatchObject({ resumableGauntletRaw: null, resumableGauntletRun: false, resumableGauntletCheck: 2 });
  page.refreshResumableGauntlet();
  expect(page.resumableGauntletCheck).toBe(2);
});

it('keeps Control and its cancel action visible while reading Mercy, including a partially selected target', () => {
  const noop = () => {};
  const control = () => ({ dataset: {}, focus: vi.fn() });
  const card = { name: 'Control', key: 'control', side: 0, card: 0, subject: { kind: 'card', id: 'Control' }, control: control() };
  const passive = { name: 'Mercy', key: null, side: 0, card: null, subject: { kind: 'power', id: 'Mercy' }, control: control(), short: 'King moves one or two squares.' };
  const draft = { armed: 'control' as string | null, arm() { this.armed = null; }, position: { board: [] } };
  const scope = {
    draft, armedResource: () => draft.armed ? card : null, player: 0, cpu: () => 1, shown: card,
    selected: 12, inspected: 12, reading: 'normal', notice: '', gameHelp: null, arrangement: null, thinking: false,
    ended: false, saveBlocked: () => false, onlineActive: false, form: 'compact', choice: [], playingAction: null,
    checkLines: () => ({ mine: false, lines: [] }), game: { context: {}, rules: {} }, controls: { help: { textContent: '' }, setSlip: vi.fn() },
    armedCost: () => 'Uses turn', armedStep: () => 'Choose a target.', fault: null,
    skipBoard: noop, clearChoice: noop, update: noop, cue: noop, announce: vi.fn(), readingText, text, turnState: () => '',
    line: (_kind: string, words: string) => words, refusalReason: () => null, lockedLine: () => null, writer: { warning: '' },
    alwaysOnLabel: () => 'Always on', cancelLine: () => 'You cancel the card.',
    button: (label: string, { onPress }: { onPress(): void }) => ({ label, onPress, setAttribute: vi.fn(), classList: { add: noop } }),
    subjectModel: (model: { headTools: unknown[] }, _subject: unknown, _side: number, action: unknown) => {
      model.headTools = [action]; return { short: { textContent: passive.short } };
    },
  };
  bind(['pressResource', 'readerModel', 'cancelArmed', 'updateTurnSlip'], scope);
  const page = scope as typeof scope & {
    pressResource(res: typeof passive): void;
    readerModel(): { title: string; primary: string[] };
    updateTurnSlip(): void;
  };
  page.pressResource(passive);
  expect(page.announce).toHaveBeenLastCalledWith(expect.stringContaining('Control is still armed.'));
  expect([page.selected, page.inspected, draft.armed]).toEqual([12, 12, 'control']);
  const { title, primary } = page.readerModel();
  expect(title).toBe('Control armed');
  expect(primary).toContain('Mercy · Always on');
  page.updateTurnSlip();
  const [entry, detail, cancel] = page.controls.setSlip.mock.lastCall!;
  expect([entry, detail]).toEqual(['Control · Uses turn', 'Choose a target.']);
  expect(cancel.label).toBe('Cancel');
  expect(cancel.setAttribute).toHaveBeenCalledWith('aria-label', 'Cancel Control');
  cancel.onPress();
  expect(draft.armed).toBeNull();
  expect(card.control.focus).toHaveBeenCalled();
});

it('pins the solver and the current Daily goal in the seal strip when a round opens', () => {
  const goal = { textContent: '', style: { minHeight: '' } };
  const hud = { querySelector: vi.fn().mockReturnValueOnce(null).mockReturnValue(goal), appendChild: vi.fn((node: typeof goal) => node) };
  const scope = {
    document: { querySelector: (selector: string) => selector === '.kd-daily-hud' ? hud : null },
    el: () => goal, playPuzzle: vi.fn(), studyPrefix: /^(?:Now )?mate in (\d+)(?: turns?)?\.\s*/i,
  };
  bind(['playDailyPuzzle', 'studyGoal'], scope);
  const play = (scope as typeof scope & { playDailyPuzzle(round: unknown): void }).playDailyPuzzle;
  for (const [side, prompt, expected] of [[1, 'Force mate within one turn.', 'Black · Checkmate in 1'], [0, 'Now mate in 2.', 'White · Checkmate in 2']] as const) {
    const round = { game: { pos: { turn: side } }, prompt };
    goal.style.minHeight = '70px';
    play(round);
    expect(goal.style.minHeight).toBe('');
    expect(goal.textContent).toBe(expected);
    expect(scope.playPuzzle).toHaveBeenLastCalledWith(round);
  }
  expect(hud.appendChild).toHaveBeenCalledTimes(1);
});

it('focuses the newest history turn and preserves scroll when that turn redraws', () => {
  const turn = { tabIndex: 0, focus: vi.fn() }, scope = {};
  const history = { querySelector: (selector: string) => selector === 'h4' ? turn : null };
  bind(['focusLastTurn'], scope);
  const focus = (scope as { focusLastTurn(body: unknown, preventScroll?: boolean): void }).focusLastTurn;
  focus(history); focus(history, true);
  expect(turn.tabIndex).toBe(-1);
  expect(turn.focus.mock.calls).toEqual([[{ preventScroll: false }], [{ preventScroll: true }]]);
});

it('limits letter shortcuts to the board, hand and turn controls and leaves editors and modal dialogs alone', () => {
  class Target {
    constructor(private readonly ancestors: string[]) {}
    closest(query: string) { return query.split(', ').some(selector => this.ancestors.includes(selector)) ? this : null; }
  }
  let dialog = false;
  const undoOrReplay = vi.fn(), setSound = vi.fn(), scope = {
    Element: Target, HTMLElement: Target, document: { body: { dataset: { page: 'game' } }, querySelector: () => dialog },
    settings: () => ({ setSound }), showGameMessage: vi.fn(), sound: true, undoOrReplay,
  };
  bind(['gameKey'], scope);
  const press = (key: string, ...ancestors: string[]) => {
    const event = { key, target: new Target(ancestors), preventDefault: vi.fn() };
    (scope as typeof scope & { gameKey(e: typeof event): void }).gameKey(event);
    return event.preventDefault;
  };
  for (const target of ['.play-grid', '.play-own', '.play-turn']) {
    expect(press('Z', target)).toHaveBeenCalled();
    expect(press('m', target)).toHaveBeenCalled();
  }
  for (const key of ['z', 'M']) {
    expect(press(key, 'header')).not.toHaveBeenCalled();
    expect(press(key, '.game-menu')).not.toHaveBeenCalled();
    expect(press(key, 'input', '.play-turn')).not.toHaveBeenCalled();
  }
  dialog = true;
  expect(press('m', '.play-grid')).not.toHaveBeenCalled();
  expect(undoOrReplay).toHaveBeenCalledTimes(3);
  expect(setSound).toHaveBeenCalledTimes(3);
});

it('commits from the grid once on Shift+Enter only when the staged turn is ready', () => {
  const click = vi.fn(), scope = { controls: { finish: { dataset: { turnState: 'ready' }, click } }, arrangement: null, draft: { length: 0 } };
  bind(['key'], scope);
  const page = scope as typeof scope & { key(event: object): void };
  const event = { key: 'Enter', shiftKey: true, preventDefault: vi.fn() };
  page.key(event);
  scope.draft.length = 1;
  page.key({ ...event, shiftKey: false });
  page.key({ ...event, repeat: true });
  page.key(event);
  scope.controls.finish.dataset.turnState = 'disabled';
  page.key(event);
  expect(click).toHaveBeenCalledOnce();
  expect(event.preventDefault).toHaveBeenCalledTimes(4);
});

it('keeps the dusk theme with each board style and a renderer fallback', () => {
  const meta = { content: '' }, root = { dataset: {} as Record<string, string> }, figure = { style: { visibility: 'hidden' }, src: '/ui/pixel/king-frost-w.webp', getAttribute: () => '/ui/pixel/king-frost-w.webp' };
  const scope = {
    document: { documentElement: root, querySelector: (selector: string) => selector === 'meta[name="theme-color"]' ? meta : null, querySelectorAll: () => [figure] },
    storeBoardStyle: vi.fn(), boardOverride: () => null, hasWebGL2: () => true,
    shownBoardStyle: (_query: string, choice: string) => choice, setPixelArt: vi.fn(), warmPixel: vi.fn(), paperLoad: 0, boardStyle: 'paper',
    paperSkinHandle: {}, paperSkin: { dispose: vi.fn() }, skinReady: vi.fn(), PAPER_FAILED_KEY: 'paper-failed',
    sessionStorage: { setItem: vi.fn(), removeItem: vi.fn() },
  };
  bind(['setPageSkin', 'applyBoardStyle', 'setBoardStyle', 'boardEngineFailed'], scope);
  const page = scope as typeof scope & { setBoardStyle(style: string): void; applyBoardStyle(): void; boardEngineFailed(failed: string): void };
  page.setBoardStyle('classic');
  expect([root.dataset.skin, meta.content]).toEqual([undefined, '#071c22']);
  page.setBoardStyle('paper');
  expect([root.dataset.skin, meta.content]).toEqual(['paper', '#071c22']);
  expect(root.dataset.boardStyle).toBe('paper');
  page.boardEngineFailed('paper');
  expect(root.dataset.boardStyle).toBe('classic');
  expect([root.dataset.skin, meta.content]).toEqual([undefined, '#071c22']);
  expect(page.storeBoardStyle.mock.calls).toEqual([['classic'], ['paper']]);
  expect(page.warmPixel).toHaveBeenCalledTimes(2); // each choice asks; it loads files for Pixel only
  expect(page.sessionStorage.setItem).toHaveBeenCalledWith('paper-failed', '1');
  // Pixel keeps the paper page. A failed pixel board draws Painted on this page only: the next load tries Pixel again.
  page.sessionStorage.setItem.mockClear();
  page.boardStyle = 'pixel'; page.applyBoardStyle();
  expect(root.dataset.boardStyle).toBe('pixel');
  expect([root.dataset.skin, meta.content, page.setPixelArt.mock.lastCall]).toEqual(['paper', '#071c22', [true]]);
  page.boardEngineFailed('paper'); // an old paper board fails after the change to Pixel: the page stays
  expect(page.boardStyle).toBe('pixel');
  page.sessionStorage.setItem.mockClear();
  page.boardEngineFailed('pixel');
  expect([root.dataset.skin, meta.content, page.setPixelArt.mock.lastCall, page.boardStyle, figure.src, figure.style.visibility]).toEqual([undefined, '#071c22', [false], 'classic', '/ui/pieces/king-frost-w.webp', '']);
  expect(page.sessionStorage.setItem).not.toHaveBeenCalled();
  expect(page.storeBoardStyle).toHaveBeenCalledTimes(2);
});

it('loads the pixel files after home shows, after the choice, and again for a new offline worker, only for a player who chose Pixel', () => {
  const source = readFileSync('src/interface/play/main.ts', 'utf8');
  const body = source.slice(source.indexOf('function warmPixel() {'), source.indexOf("import('../../render/pixel/PixelBoard')"));
  expect(body).toContain("if (boardStyle !== 'pixel') return;"); expect(body).toContain("controller?.postMessage({ type: 'kingdown-keep-pixel' })");
  expect(source).toMatch(/idle\(\(\) => \{[^\n]*warmPixel\(\); \}\);/);
  expect(source).toContain("navigator.serviceWorker?.addEventListener('controllerchange', warmPixel)");
});
