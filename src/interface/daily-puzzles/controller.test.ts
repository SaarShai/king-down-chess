// The Daily Puzzles run in Node, with a small stub DOM: the game's cues on a wrong move and on a solve, the
// short pause after a solve, the cheer of each puzzle, the keys of the sheets and the words of a share.
// The browser proof of a whole run is tools/verify-daily-puzzles.mjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstState, recordMiss, recordSolve, setDayLabel, setPuzzles, type DailyPuzzleState } from '../../puzzles/daily';
import { dailyHistory } from '../../puzzles/daily-history';
import { solutionTurns } from '../../puzzles/play';
import { NEW_PACK } from '../../puzzles/new-pack';
import { DAILY_NEW } from '../../puzzles/season-1';
import type { TacticPuzzle } from '../../puzzles';
import type { Game } from '../../game';

// The new puzzles that are in no Daily set open by their id, as in a playtest build.
vi.hoisted(() => { vi.stubEnv('VITE_NEW_PUZZLES', '1'); });
const fx = vi.hoisted(() => ({ sound: vi.fn(), pulse: vi.fn() }));
vi.mock('../play/fx', () => fx);
// The paper needs a real page.
vi.mock('../play/task', async original => ({ ...await original<object>(), fitPaper: () => {} }));
vi.mock('../motion/play', async original => ({ ...await original<object>(), knock: () => {} }));
// What the Chronicle hands to the share. The browser check reads the words.
const share = vi.hoisted(() => ({ result: vi.fn(async (_state: unknown, _card: unknown) => 'copied') }));
vi.mock('./share', () => ({ shareDailyResult: share.result }));

const { SOLVED_PAUSE_MS, mountDailyPuzzles, previewSet, solvedView } = await import('./controller');
const { SHARE_FAILED, renderPuzzleChronicle, sealNodes, shareStatus } = await import('./screens');

type Listener = (event: StubEvent) => void;
interface StubEvent { type: string; key?: string; shiftKey?: boolean; defaultPrevented: boolean; preventDefault(): void; stopImmediatePropagation(): void }
const event = (type: string, init: Partial<StubEvent> = {}): StubEvent => {
  const e: StubEvent = { type, defaultPrevented: false, ...init, preventDefault() { e.defaultPrevented = true; }, stopImmediatePropagation() {} };
  return e;
};

class StubNode {
  className = ''; text = ''; id = ''; title = ''; type = ''; tabIndex = 0; inert = false;
  dataset: Record<string, string> = {}; style: Record<string, string> = {};
  children: StubNode[] = []; parent: StubNode | null = null;
  attributes = new Map<string, string>(); listeners = new Map<string, Listener[]>();
  constructor(public tagName: string) {}
  get classList() {
    const names = () => new Set(this.className.split(/\s+/).filter(Boolean));
    return {
      add: (...add: string[]) => { this.className = [...new Set([...names(), ...add])].join(' '); },
      remove: (...drop: string[]) => { this.className = [...names()].filter(n => !drop.includes(n)).join(' '); },
      contains: (name: string) => names().has(name),
    };
  }
  get textContent(): string { return this.text + this.children.map(child => child.textContent).join(''); }
  set textContent(value: string) { this.text = value; this.children = []; }
  get isConnected(): boolean { let at: StubNode | null = this; while (at.parent) at = at.parent; return at === doc.body; }
  append(...nodes: StubNode[]) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  prepend(...nodes: StubNode[]) { for (const node of nodes) node.parent = this; this.children.unshift(...nodes); }
  replaceChildren(...nodes: StubNode[]) { this.children = []; this.text = ''; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  contains(node: unknown): boolean { return node === this || this.children.some(child => child.contains(node)); }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, fn: Listener) { this.listeners.set(type, [...this.listeners.get(type) ?? [], fn]); }
  removeEventListener(type: string, fn: Listener) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter(f => f !== fn)); }
  open = false;
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() { doc.activeElement = this; }
  click() { for (const fn of this.listeners.get('click') ?? []) fn(event('click')); }
  closest() { return null; }
  matches(selector: string): boolean {
    const cls = /^\.([\w-]+)$/.exec(selector);
    if (cls) return this.classList.contains(cls[1]);
    const attr = /^\[data-([\w-]+)\]$/.exec(selector);
    if (attr) return attr[1].replace(/-(\w)/g, (_m, c: string) => c.toUpperCase()) in this.dataset;
    return this.tagName === selector;
  }
  querySelectorAll(selector: string): StubNode[] { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector: string): StubNode | null { return this.querySelectorAll(selector)[0] ?? null; }
}
let doc: { body: StubNode; documentElement: { dataset: Record<string, string> }; activeElement: StubNode | null; createElement(tag: string): StubNode; createElementNS(space: string, tag: string): StubNode; querySelectorAll(selector: string): StubNode[]; listeners: Map<string, Listener[]>; addEventListener(type: string, fn: Listener): void; removeEventListener(type: string, fn: Listener): void };
const key = (name: string) => { const e = event('keydown', { key: name }); for (const fn of doc.listeners.get('keydown') ?? []) fn(e); return e; };
const buttonNamed = (name: string) => doc.body.querySelectorAll('button').find(b => b.querySelector('[data-button-label]')?.textContent === name);

const day = new Date(2026, 10, 30, 12);
let store: Map<string, string>;
beforeEach(() => {
  vi.useFakeTimers();
  fx.sound.mockClear(); fx.pulse.mockClear();
  const listeners = new Map<string, Listener[]>();
  doc = {
    body: new StubNode('body'), documentElement: { dataset: {} }, activeElement: null, createElement: tag => new StubNode(tag), createElementNS: (_space, tag) => new StubNode(tag), listeners,
    querySelectorAll: selector => doc.body.querySelectorAll(selector),
    addEventListener: (type, fn) => { listeners.set(type, [...listeners.get(type) ?? [], fn]); },
    removeEventListener: (type, fn) => { listeners.set(type, (listeners.get(type) ?? []).filter(f => f !== fn)); },
  };
  store = new Map();
  const location = { href: 'https://kingdown.dev/?daily=1' };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, url: URL) => { location.href = String(url); } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
  vi.stubGlobal('navigator', {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A host that records each call; `play` keeps the board of each puzzle that opens. */
function host() {
  const boards: Game[] = [];
  const calls = { notice: [] as string[], solved: [] as string[], announce: [] as string[], home: 0 };
  return {
    boards, calls,
    play: vi.fn(async ({ game }: { game: Game; prompt: string; cardRule?: string }) => { boards.push(game); }),
    notice: (line: string) => { calls.notice.push(line); },
    solved: (line: string, more?: string) => { calls.solved.push(more ? `${line} | ${more}` : line); },
    announce: (line: string) => { calls.announce.push(line); },
    home: () => { calls.home++; },
  };
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const solve = (game: Game, index: number) => { game.playLan(solutionTurns(setPuzzles(1)[index])[0].lans); };
/** The solver's next turn from the puzzle's tree: the first winning action at each node, until the turn ends. */
function treeTurn(game: Game, p: TacticPuzzle) {
  let node = p.tree!;
  for (const h of game.history) node = node.moves[h.lan];
  const mover = game.pos.turn;
  while (game.pos.turn === mover) { const lan = Object.keys(node.moves)[0]; expect(game.playLan([lan])).toBe(1); node = node.moves[lan]; }
}
/** A legal first move that ends the turn, is not in the tree and is not the trap. */
function plainWrong(game: Game, p: TacticPuzzle): string {
  const m = game.legal.find(m => { const lan = game.context.toLan(game.pos, m); return !p.tree!.moves[lan] && lan !== p.trap!.lan && game.context.makeMove(game.pos, m).turn !== game.pos.turn; });
  return game.context.toLan(game.pos, m!);
}

describe('the run on the game page', () => {
  it.each([[1, ['Now mate in 1.']], [7, ['Now mate in 2.', 'Now mate in 1.']]] as const)('set %i: the Crown counts down after each Bot reply, then solves', async (activeSetNumber, countdown) => {
    const state = { ...firstState(), activeSetNumber, puzzleIndex: 2, results: ['clean', 'clean'] };
    store.set('kingdown.dailyPuzzles.v1', JSON.stringify(state));
    const h = host(), run = mountDailyPuzzles(h, () => new Date(2026, 10, 29 + activeSetNumber, 12));
    buttonNamed('Continue · Puzzle 3')!.click();
    const board = h.boards[0], puzzle = setPuzzles(activeSetNumber)[2];
    expect(puzzle.turns).toBe(countdown.length + 1);
    expect(h.play.mock.calls[0][0].prompt).toBe(puzzle.prompt);
    for (const [i, line] of countdown.entries()) {
      treeTurn(board, puzzle);
      const played = board.history.length;
      expect(run.turnDone(board)).toBe(true);
      await flush();
      // The Bot's reply is on the same board, and the narrator counts down.
      expect(board.history.length).toBeGreaterThan(played);
      expect(board.pos.turn).toBe(board.history[0].pos.turn);
      expect(h.play.mock.calls[i + 1][0]).toMatchObject({ game: board, prompt: line });
      // The page says the reply itself (main.ts); a second message here would cut it off.
      expect(h.calls.announce).toEqual([]);
    }
    treeTurn(board, puzzle);
    expect(run.turnDone(board)).toBe(true);
    expect(board.status).toBe('checkmate');
    expect(h.calls.solved).toHaveLength(1);
  });

  it('a wrong move plays the refusal cue and says "Not this move." on the same board', async () => {
    const h = host(), run = mountDailyPuzzles(h, () => day);
    expect(doc.activeElement).toBe(buttonNamed('Start'));
    buttonNamed('Start')!.click();
    await flush();
    const board = h.boards[0];
    expect(fx.sound).not.toHaveBeenCalled();
    board.playLan(['Ae2-d2']);
    expect(run.turnDone(board)).toBe(true);
    expect(fx.sound.mock.calls).toEqual([['no']]);
    expect(fx.pulse.mock.calls).toEqual([['refuse']]);
    await flush();
    expect(h.boards).toEqual([board]);
    expect(board.history).toHaveLength(0);
    expect(h.calls.notice).toEqual(['Not this move.']);
    expect(JSON.parse(store.get('kingdown.dailyPuzzles.v1')!)).toMatchObject({ missed: true, puzzleIndex: 0 });
  });

  it.each([
    [14, 1, ['Ae7-e8']],
    [1, 3, ['Sf6-g6', 'Sg6-g7']],
    [10, 2, ['Lf6xb6']],
    [83, 2, ['Od4-c4']],
    [62, 2, ['Sb3-b2']],
    [5, 2, ['Ab6*d6']],
    [1, 3, ['Sf6-e6']],
    [34, 3, ['a7-a8=Q']],
    [28, 2, ['Ag6*e8']],
    [30, 2, ['Kc2-b3']],
    [29, 2, ['Of5-g6']],
    [38, 3, ['Sa4-b4']],
  ] as const)('set %i puzzle %i takes back only the wrong turn and gives no reason', async (set, index, moves) => {
    location.href = `https://kingdown.dev/?daily=1&set=${set}&puzzle=${index}`;
    const h = host(), run = mountDailyPuzzles(h, () => day);
    const board = h.boards[0];
    for (const move of moves) {
      expect(board.playLan([move])).toBe(1);
      expect(run.turnDone(board)).toBe(true);
      await flush();
    }
    expect(h.calls.notice).toEqual(['Not this move.']);
    // Only the wrong turn goes back: each right turn before it stays, with the Bot's answer.
    expect(h.boards.at(-1)!.history).toHaveLength(2 * (moves.length - 1));
  });

  it.each([
    ['the-better-host', 'Sf8-g7'],
    ['the-smallest-debt', 'Mc8-b8'],
    ['a-clear-invitation', 'Ke1-f1'],
    ['the-sleeping-house', 'Ka8-a7'],
    ['the-empty-berth', 'Sa4-a5'],
    ['all-sales-final', 'Rf6-f7'],
    ['the-house-special', 'Sf4xe5'],
    ['either-occupant', 'Rd4xb4'],
    ['an-even-reckoning', 'g7-g8=Q'],
    ['an-open-shutter', 'Of5-g4'],
    ['the-last-waltz', 'Mh3xg2'],
    ['an-unbroken-line', 'Kh6-g6'],
    ['a-measured-reply', 'Kf5-g5'],
    ['a-long-exhale', 'Lb6-c6'],
    ['table-manners', 'Kf3-e3'],
  ])('%s gives no reason for %s', async (id, move) => {
    location.href = `https://kingdown.dev/?daily=1&id=${id}`;
    const h = host(), run = mountDailyPuzzles(h, () => day);
    expect(h.boards[0].playLan([move])).toBe(1);
    expect(run.turnDone(h.boards[0])).toBe(true);
    await flush();
    expect(h.calls.notice).toEqual(['Not this move.']);
  });

  it('a wrong move gives three words on the paper of the same board: no answer of the Bot, no reason, no clue', async () => {
    location.href = 'https://kingdown.dev/?daily=1&id=the-modest-heir';
    const paper = new StubNode('div'), screen = new StubNode('div'), h = host(), run = mountDailyPuzzles({ ...h, trap: () => ({ screen }) } as unknown as Parameters<typeof mountDailyPuzzles>[0], () => day), game = h.boards[0], start = game.pos;
    paper.className = 'task-words'; screen.append(paper);
    // A draw, the planted mistake and any other move: the words are the same, and the board is ready before any wait.
    for (const lan of ['a7-a8=Q', setPuzzles(34)[2].trap!.lan, plainWrong(game, setPuzzles(34)[2])]) {
      expect(game.playLan([lan]), lan).toBe(1);
      if (game.pos.turn === start.turn) game.playLan(['--']);
      expect(run.turnDone(game), lan).toBe(true);
      expect(paper.children.map(node => node.textContent), lan).toEqual(['Not this move.']);
      expect(screen.dataset.trap).toBe('retry');
      expect(game.pos).toBe(start);
      expect(h.boards).toEqual([game]);
      key('a'); // the next press brings the goal back
      expect(paper.children).toEqual([]);
      expect(screen.dataset.trap).toBeUndefined();
    }
    expect(h.calls.announce).toEqual(Array(3).fill('Not this move.'));
    expect(h.calls.notice).toEqual([]);
  });

  // Each new puzzle on the game page: the planted mistake, the right turn, a wrong turn at each later step, then the end.
  it.each([...NEW_PACK, ...DAILY_NEW].map(p => [p.id, p] as const))('%s: a wrong turn goes back alone, and the right turns solve it', async (id, p) => {
    location.href = `https://kingdown.dev/?daily=1&id=${id}`;
    const h = host(), run = mountDailyPuzzles(h, () => day), last = () => h.boards.at(-1)!, solver = last().pos.turn;
    const place = (game: Game) => game.context.repetitionIdentity(game.pos);
    const end = async (lan: string) => {
      const game = last();
      expect(game.playLan([lan]), lan).toBe(1);
      if (game.pos.turn === solver) return; // a free mark: the turn goes on
      expect(run.turnDone(game), lan).toBe(true);
      await flush();
    };
    const start = place(last());
    await end(p.trap!.lan);
    if (!h.calls.notice.length) await end('--');
    expect(h.calls.notice).toEqual(['Not this move.']);
    expect(place(last())).toBe(start);
    let turns = 0, node = p.tree;
    for (let guard = 0; guard < 12 && !h.calls.solved.length; guard++) {
      const game = last();
      if (!p.sleeps) { node = p.tree; for (const x of game.history) node = node!.moves[x.lan]; }
      if (turns && game.pos.turn === solver && (p.sleeps || game.history.at(-1)!.pos.turn !== solver)) {
        const right = p.sleeps ? [p.solutionLans[turns]] : Object.keys(node!.moves);
        const wrong = game.legal.find(m => { const next = game.context.makeMove(game.pos, m); return !right.includes(game.context.toLan(game.pos, m)) && next.turn !== solver && game.context.status(next) !== 'checkmate' && !(p.goal === 'crown-pawn' && m.promo); });
        if (wrong) {
          const before = place(game), length = game.history.length, said = h.calls.notice.length;
          await end(game.context.toLan(game.pos, wrong));
          expect(h.calls.solved).toEqual([]);
          expect(h.calls.notice).toHaveLength(said + 1);
          expect(place(last()), 'the board before the wrong turn').toBe(before);
          expect(last().history).toHaveLength(length);
        }
      }
      const now = last();
      if (p.sleeps) { await end(p.solutionLans[turns]); turns++; continue; }
      const lan = Object.keys(node!.moves)[0], boards = h.boards.length;
      await end(lan);
      if (h.boards.length !== boards || now.pos.turn !== solver || h.calls.solved.length) turns++;
    }
    expect(h.calls.solved).toHaveLength(1);
    expect(turns).toBe(p.turns);
  });

  it('a wrong move says "Not this move." each time, counts nothing and leaves the puzzle open', async () => {
    // A day saved by the page before, with one heart left.
    store.set('kingdown.dailyPuzzles.v1', JSON.stringify({ ...recordMiss(firstState()), heartsLeft: 1 }));
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Continue · Puzzle 1')!.click();
    const strip = doc.body.querySelector('.kd-daily-hud')!, before = strip.textContent;
    const puzzle = setPuzzles(1)[0], board = h.boards[0];
    board.playLan([puzzle.trap!.lan]);
    expect(run.turnDone(board)).toBe(true);
    await flush();
    expect(h.calls.notice).toEqual(['Not this move.']);
    expect(JSON.parse(store.get('kingdown.dailyPuzzles.v1')!)).toMatchObject({ missed: true, puzzleIndex: 0 });
    expect(strip.textContent).toBe(before);
    expect(doc.body.querySelector('.kd-gauntlet-hearts')).toBeNull();
    board.playLan([puzzle.trap!.lan]);
    expect(run.turnDone(board)).toBe(true);
    await flush();
    expect(h.calls.notice).toEqual(['Not this move.', 'Not this move.']);
    expect(h.boards).toEqual([board]);
    solve(board, 0);
    expect(run.turnDone(board)).toBe(true);
    expect(JSON.parse(store.get('kingdown.dailyPuzzles.v1')!)).toMatchObject({ results: ['retry'], puzzleIndex: 1 });
  });

  it('a solve keeps the board and its explanation until Next puzzle opens the next board once', async () => {
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Start')!.click();
    await flush();
    solve(h.boards[0], 0);
    expect(run.turnDone(h.boards[0])).toBe(true);
    // host.solved plays the win moment and its cue (main.ts puzzleWin): the controller plays none, so it never plays two times.
    expect(fx.sound).not.toHaveBeenCalled();
    expect(fx.pulse).not.toHaveBeenCalled();
    // The narrator of the solved board shows the cheer: the seal line, and the explanation under it.
    expect(h.calls.solved).toEqual([`Seal I · Warm-up: solved. | ${setPuzzles(1)[0].explanation}`]);
    expect(h.calls.announce).toEqual([`Seal I · Warm-up: solved. ${setPuzzles(1)[0].explanation}`]);
    expect(h.calls.notice).toEqual([]);
    const strip = doc.body.children.find(n => n.classList.contains('kd-daily-hud'))!;
    const seals = strip.querySelectorAll('.kd-gauntlet-seal');
    expect(seals.map(s => s.dataset.status)).toEqual(['won-clean', 'locked', 'locked']);
    expect('fresh' in seals[0].dataset).toBe(true);
    const next = buttonNamed('Next puzzle')!;
    expect(doc.activeElement).toBe(next);
    vi.advanceTimersByTime(60_000);
    expect(h.boards).toHaveLength(1);
    next.click();
    next.click();
    await flush();
    expect(h.boards).toHaveLength(2);
    // No message goes over the next board (it covered squares and the King's power, and stayed with reduced motion).
    expect(h.calls.notice).toEqual([]);
  });

  it('a second right answer tells its own finish on the board, in the live region and on the Chronicle', async () => {
    location.href = 'https://kingdown.dev/?daily=1&set=25&puzzle=3';
    const h = host(), run = mountDailyPuzzles(h);
    await flush();
    const board = h.boards[0];
    board.playLan(['Gg5-c1!']);
    run.turnDone(board);
    await flush();
    h.calls.announce.length = 0;
    expect(board.playLan(['Nd4xc2'])).toBe(1);
    run.turnDone(board);
    const head = 'Seal III · Crown: solved.', line = 'Your Knight captures on c2: checkmate.';
    expect(h.calls.solved).toEqual([`${head} | ${line}`]);
    expect(h.calls.announce).toEqual([`${head} ${line}`]);
    vi.advanceTimersByTime(SOLVED_PAUSE_MS);
    expect(doc.body.querySelector('.kd-daily-cheer')!.textContent).toBe(`${head} ${line}`);
  });

  it.each(['finish', 'skip', 'leave'])('the last solve follows the actual checkmate scene on %s', async action => {
    const screen = new StubNode('section'); screen.className = 'play-game';
    doc.body.append(screen);
    location.href = 'https://kingdown.dev/?daily=1&set=1&puzzle=3';
    const h = host();
    h.solved = () => screen.setAttribute('data-finale', 'play');
    const run = mountDailyPuzzles(h);
    const board = h.boards[0];
    for (let turn = 0; turn < 2; turn++) {
      treeTurn(board, setPuzzles(1)[2]);
      run.turnDone(board);
      await flush();
    }
    vi.advanceTimersByTime(action === 'finish' ? 4380 : 100);
    expect(doc.body.querySelector('.kd-daily-chronicle')).toBeNull();
    if (action === 'leave') run.leave();
    screen.removeAttribute('data-finale');
    for (const fn of screen.listeners.get('puzzle-fall') ?? []) fn(event('puzzle-fall'));
    vi.advanceTimersByTime(SOLVED_PAUSE_MS - 1);
    expect(doc.body.querySelector('.kd-daily-chronicle'), 'the checkmate stays in view').toBeNull();
    vi.advanceTimersByTime(1);
    expect(doc.body.querySelectorAll('.kd-daily-chronicle')).toHaveLength(action === 'leave' ? 0 : 1);
    vi.advanceTimersByTime(10_000);
    expect(fx.sound.mock.calls).toEqual(action === 'leave' ? [] : [['streakClear']]);
  });

  it('the last solve waits for a full scene that mounts on the next frame', async () => {
    const screen = new StubNode('section'); screen.className = 'play-game';
    doc.body.append(screen);
    location.href = 'https://kingdown.dev/?daily=1&set=1&puzzle=3';
    const h = host(), skip = new StubNode('button'); skip.className = 'first-skip';
    h.solved = () => screen.append(skip); // puzzleFall (play/first/finale.ts): the mark data-finale comes one frame later
    const run = mountDailyPuzzles(h), board = h.boards[0];
    for (let turn = 0; turn < 2; turn++) { treeTurn(board, setPuzzles(1)[2]); run.turnDone(board); await flush(); }
    screen.setAttribute('data-finale', 'play');
    vi.advanceTimersByTime(4000);
    expect(doc.body.querySelector('.kd-daily-chronicle')).toBeNull();
    for (const fn of screen.listeners.get('puzzle-fall') ?? []) fn(event('puzzle-fall'));
    for (const fn of screen.listeners.get('click') ?? []) fn(event('click')); // a press goes on at once
    expect(doc.body.querySelectorAll('.kd-daily-chronicle')).toHaveLength(1);
  });

  it('the last solve puts its cheer on the Chronicle, and no message stays under it', async () => {
    let s: DailyPuzzleState = recordSolve(recordSolve(firstState(), day), day);
    store.set('kingdown.dailyPuzzles.v1', JSON.stringify(s));
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Continue · Puzzle 3')!.click();
    await flush();
    // A board message (a wrong-move line) can still be on the board when the last solve comes.
    const toast = new StubNode('div'); toast.className = 'kd-toast play-toast'; doc.body.append(toast);
    const board = h.boards[0];
    treeTurn(board, setPuzzles(1)[2]);
    expect(run.turnDone(board)).toBe(true);
    await flush();
    h.calls.announce.length = 0;
    treeTurn(board, setPuzzles(1)[2]);
    expect(run.turnDone(board)).toBe(true);
    const cheer = `Seal III · Crown: solved. ${setPuzzles(1)[2].explanation}`;
    expect(h.calls.notice).toEqual([]);
    expect(h.calls.announce).toEqual([cheer]);
    vi.advanceTimersByTime(SOLVED_PAUSE_MS);
    await flush();
    expect(h.calls.notice).toEqual([]);
    expect(doc.body.querySelector('.play-toast')).toBeNull();
    const sheet = doc.body.querySelector('.kd-daily-chronicle')!;
    expect(sheet.querySelector('.kd-daily-cheer')!.textContent).toBe(cheer);
    expect(doc.activeElement).toBe(buttonNamed('Share result'));
    // The Chronicle that opens again later has no cheer.
    run.leave();
    s = JSON.parse(store.get('kingdown.dailyPuzzles.v1')!);
    mountDailyPuzzles(host(), () => day);
    expect(doc.body.querySelector('.kd-daily-chronicle')!.querySelector('.kd-daily-cheer')).toBeNull();
    expect(s.results).toEqual(['clean', 'clean', 'clean']);
  });

  it('the planted trap shows no reason of its own', async () => {
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Start')!.click();
    await flush();
    const puzzle = setPuzzles(1)[0], board = h.boards[0];
    expect(board.playLan([puzzle.trap!.lan])).toBe(1);
    expect(run.turnDone(board)).toBe(true);
    await flush();
    expect(h.calls.notice).toEqual(['Not this move.']);
    expect(fx.sound.mock.calls).toEqual([['no']]);
    expect(JSON.parse(store.get('kingdown.dailyPuzzles.v1')!)).toMatchObject({ missed: true });
  });

  it('a Black puzzle opens with Black to move and solves', async () => {
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Start')!.click();
    await flush();
    const board = h.boards[0];
    expect(board.pos.turn).toBe(1);
    solve(board, 0);
    expect(run.turnDone(board)).toBe(true);
    expect(board.status).toBe('checkmate');
    expect(h.calls.solved).toHaveLength(1);
  });

  it('the only save: the draw solves the puzzle', async () => {
    store.set('kingdown.dailyPuzzles.v1', JSON.stringify(recordSolve(firstState(), day)));
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Continue · Puzzle 2')!.click();
    const board = h.boards[0];
    expect(setPuzzles(1)[1].goal).toBe('only-save');
    solve(board, 1);
    expect(run.turnDone(board)).toBe(true);
    expect(board.status).toBe('draw50');
    expect(h.calls.solved).toHaveLength(1);
  });

  it('a ?set= link previews that set in memory: the stored run stays as it is', async () => {
    const saved = JSON.stringify(recordMiss(firstState()));
    store.set('kingdown.dailyPuzzles.v1', saved);
    location.href = 'https://kingdown.dev/?daily=1&set=7';
    const h = host(), run = mountDailyPuzzles(h, () => day);
    expect(doc.body.querySelector('.kd-daily-day')!.textContent).toBe(setDayLabel(7));
    buttonNamed('Start')!.click();
    const board = h.boards[0];
    expect(board.history).toEqual([]);
    expect(h.play.mock.calls[0][0].prompt).toBe(setPuzzles(7)[0].prompt);
    board.playLan([plainWrong(board, setPuzzles(7)[0])]);
    expect(run.turnDone(board)).toBe(true);
    await flush();
    expect(store.get('kingdown.dailyPuzzles.v1')).toBe(saved);
    expect([...store.keys()]).toEqual(['kingdown.dailyPuzzles.v1']);
    // Leave drops the preview value with the Daily value.
    run.leave();
    expect(location.href).toBe('https://kingdown.dev/');
  });

  it('reads a set from 1 to 83 with no lead zero', () => {
    expect([1, 7, 83].map(n => previewSet(`?daily=1&set=${n}`))).toEqual([1, 7, 83]);
    for (const value of ['0', '84', '07', '-1', '2.5', 'x', '']) expect(previewSet(`?daily=1&set=${value}`), value).toBeNull();
    expect(previewSet('?daily=1')).toBeNull();
  });

  it.each([
    ['the-vacant-room', /^Bot can bring back its Rook\.$/],
    ['a-second-horizon', /^Bot can bring back its Beast\.$/],
    ['same-address', /^Tap a card to read its rule\.$/],
    ['a-place-in-line', /^Sacrifice .*pawn.*Beast/],
    ['in-passing', /^Sacrifice .*pawn.*Archer or Paladin/],
    ['negative-space', /^Earlier rules\. Control .*capture/i],
    ['a-measured-reply', /^Earlier rules: your King also reaches 2 squares ahead or back\.$/],
    ['a-place-for-each', /^Hop .*1 piece/],
    ['table-for-two', /^Earlier rules\. Tap a card to read its rule\.$/],
  ] as const)('opens %s with a card rule and no winning card or square', (id, line) => {
    location.href = 'https://kingdown.dev/?daily=1&id=' + id;
    const h = host(), run = mountDailyPuzzles(h, () => day);
    const { cardRule, game } = h.play.mock.calls[0][0];
    expect(cardRule).toMatch(line);
    expect(cardRule).not.toMatch(/\b[a-h][1-8]\b/);
    expect(game.history).toHaveLength(0);
    run.leave();
  });

  it('offers a rule for every hand in the pack without naming target squares', async () => {
    const { SEASON_1 } = await import('../../puzzles/season-1');
    const { puzzleGame } = await import('../../puzzles/play');
    const { dailyCardRule } = await import('./card-rule');
    for (const p of SEASON_1) {
      const game = puzzleGame(p);
      const line = dailyCardRule(game), hand = game.rules.hands[game.pos.turn];
      // The puzzles with Death Touch keep its longer reach, and say so before all else.
      const earlier = game.rules.kings.some(king => king?.power === 'DeathTouch');
      expect(!!line?.startsWith('Earlier rules'), p.id).toBe(earlier);
      const tip = earlier && !line!.startsWith('Earlier rules. ') ? undefined : line?.replace('Earlier rules. ', '');
      if (earlier && !tip) expect(line, p.id).toMatch(/^Earlier rules: (your|Bot’s) King also reaches 2 squares ahead or back\.$/);
      if (!hand.length && tip) expect(tip, p.id).toMatch(/^Bot can bring back its (Rook|Beast)\.$/);
      else expect(!!tip, p.id).toBe(!!hand.length);
      // The choice between two cards is part of the puzzle.
      if (hand.length > 1) expect(tip, p.id).toBe('Tap a card to read its rule.');
      if (tip) expect(tip, p.id).not.toMatch(/\b[a-h][1-8]\b|Hop · Hop/i);
    }
  });

  it('keeps ordinary opening guidance when the solver has no cards', () => {
    location.href = 'https://kingdown.dev/?daily=1&id=glass-needle';
    const h = host(), run = mountDailyPuzzles(h, () => day);
    expect(h.play.mock.calls[0][0].cardRule).toBeFalsy();
    run.leave();
  });

  it('a ?id= link opens that single puzzle at once (including the reserve) without touching storage', async () => {
    const saved = JSON.stringify(recordMiss(firstState()));
    store.set('kingdown.dailyPuzzles.v1', saved);
    location.href = 'https://kingdown.dev/?daily=1&id=table-for-two';
    const h = host(), run = mountDailyPuzzles(h, () => day);
    await flush();
    expect(doc.body.querySelector('.kd-daily-start')).toBeNull();
    expect(h.boards).toHaveLength(1);
    expect(store.get('kingdown.dailyPuzzles.v1')).toBe(saved);
    run.leave();
    expect(location.href).toBe('https://kingdown.dev/');
  });

  it('a ?set=N&puzzle=K link opens seal K at once and ?set=N lets the folio pick any seal', async () => {
    location.href = 'https://kingdown.dev/?daily=1&set=24&puzzle=3';
    const h = host(), run = mountDailyPuzzles(h, () => day);
    await flush();
    expect(h.play.mock.calls[0][0].prompt).toBe(setPuzzles(24)[2].prompt);
    run.leave();
    expect(location.href).toBe('https://kingdown.dev/');

    location.href = 'https://kingdown.dev/?daily=1&set=12';
    const h2 = host(), run2 = mountDailyPuzzles(h2, () => day);
    doc.body.querySelectorAll('.kd-daily-trail-pick')[1].click();
    await flush();
    expect(h2.play.mock.calls[0][0].prompt).toBe(setPuzzles(12)[1].prompt);
    run2.leave();
  });

  it('an answer=1 link shows the whole written answer and leaves the run and the board alone', async () => {
    location.href = 'https://kingdown.dev/?daily=1&set=27&puzzle=2&answer=1';
    const answer = vi.fn((_record: Game, _turns: readonly number[]) => true), h = host(), run = mountDailyPuzzles({ ...h, answer }, () => day);
    await flush();
    const [record, turns] = answer.mock.calls[0];
    expect(turns).toEqual([1, 2, 3]); expect(record.status).toBe('checkmate'); expect(record).not.toBe(h.boards[0]);
    expect(h.boards[0].history).toHaveLength(0); expect(h.calls.solved).toEqual([]);
    run.leave();
    expect(location.href).toBe('https://kingdown.dev/');
  });

  it('the Daily folio has three static steps, with buttons reserved for previews', () => {
    const ordinary = mountDailyPuzzles(host(), () => day);
    const trail = doc.body.querySelector('.kd-daily-trail-progress')!;
    expect(trail.tagName).toBe('ol');
    expect(trail.children.map(step => [step.tagName, step.getAttribute('aria-current')])).toEqual([
      ['li', 'step'], ['li', null], ['li', null],
    ]);
    expect(trail.querySelectorAll('button')).toHaveLength(0);
    ordinary.leave();

    location.href = 'https://kingdown.dev/?daily=1&set=12';
    const preview = mountDailyPuzzles(host(), () => day);
    expect(doc.body.querySelector('.kd-daily-trail-preview')!.querySelectorAll('button')).toHaveLength(3);
    key('Tab');
    key('Tab');
    expect(doc.activeElement).toBe(doc.body.querySelector('.kd-daily-trail-pick'));
    preview.leave();
  });

  it('Escape closes a sheet also when the focus is on the page body, and the listener goes with the sheet', () => {
    const h = host();
    mountDailyPuzzles(h, () => day);
    doc.activeElement = doc.body;
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(h.calls.home).toBe(1);
    expect(doc.body.querySelector('.kd-daily-start')).toBeNull();
    expect(doc.listeners.get('keydown')).toEqual([]);
    expect(key('Escape').defaultPrevented).toBe(false);
  });

  it('Tab stays on the two actions of a sheet', () => {
    mountDailyPuzzles(host(), () => day);
    const begin = buttonNamed('Start'), back = buttonNamed('Close');
    expect(doc.activeElement).toBe(begin);
    key('Tab');
    expect(doc.activeElement).toBe(back);
    key('Tab');
    expect(doc.activeElement).toBe(begin);
  });
});

describe('a Daily left open across local midnight', () => {
  const before = () => new Date(2026, 10, 30, 23, 59, 59, 900);
  const tick = () => vi.advanceTimersByTime(100);
  const saved = () => JSON.parse(store.get('kingdown.dailyPuzzles.v1')!);

  it.each([0, 1, 3])('refreshes the sheet with %i seals and removes its listener on exit', solved => {
    vi.setSystemTime(before());
    let seed = firstState();
    for (let i = 0; i < solved; i++) seed = recordSolve(seed, day);
    dailyHistory().save(seed);
    const run = mountDailyPuzzles(host());
    vi.advanceTimersByTime(99);
    expect(saved().activeSetNumber).toBe(1);
    vi.advanceTimersByTime(1);
    expect(saved().activeSetNumber).toBe(2);
    expect(doc.body.querySelector('.kd-daily-day')!.textContent).toBe(setDayLabel(2));
    expect(doc.body.querySelector('.kd-daily-hud')).toBeNull();
    expect(doc.activeElement).toBe(buttonNamed('Start'));
    expect(dailyHistory().read(1)).toEqual(seed);
    run.leave();
    expect(doc.listeners.get('visibilitychange')).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the board, its Next puzzle pause and the result for their original number', async () => {
    vi.setSystemTime(before());
    const h = host(), run = mountDailyPuzzles(h);
    buttonNamed('Start')!.click();
    solve(h.boards[0], 0);
    run.turnDone(h.boards[0]);
    tick();
    expect(doc.activeElement).toBe(buttonNamed('Next puzzle'));
    expect(h.boards).toHaveLength(1);
    buttonNamed('Next puzzle')!.click();
    solve(h.boards[1], 1);
    run.turnDone(h.boards[1]);
    buttonNamed('Next puzzle')!.click();
    const board = h.boards[2];
    for (let i = 0; i < 2; i++) {
      treeTurn(board, setPuzzles(1)[2]);
      run.turnDone(board);
      await flush();
    }
    vi.advanceTimersByTime(SOLVED_PAUSE_MS);
    const result = doc.body.querySelector('.kd-daily-chronicle')!;
    expect(result.textContent).toContain('Daily #1');
    expect(result.textContent).not.toContain('tomorrow');
    expect(dailyHistory().read(1)).toMatchObject({ completedOnDate: '2026-11-30', streak: 1 });
    buttonNamed('Open Daily #2')!.click();
    expect(saved()).toMatchObject({ activeSetNumber: 2, puzzleIndex: 0, streak: 1 });
    expect(doc.body.querySelector('.kd-daily-hud')).toBeNull();
    run.leave();
  });

  it('does not switch a puzzle under a player and leaves a later tab on the new set', () => {
    vi.setSystemTime(before());
    const h = host(), run = mountDailyPuzzles(h);
    buttonNamed('Start')!.click();
    tick();
    expect(h.boards).toHaveLength(1);
    expect(doc.body.querySelector('.kd-daily-start')).toBeNull();
    const other = dailyHistory();
    other.save(recordMiss(other.open(new Date())));
    solve(h.boards[0], 0);
    run.turnDone(h.boards[0]);
    // The dated save holds the miss. The older tab only knows the original trio.
    expect(dailyHistory().read(2)).toMatchObject({ activeSetNumber: 2, order: 'review', missed: true });
    expect(saved()).toMatchObject({ activeSetNumber: 2, missed: false, results: [] });
    expect(dailyHistory().read(1)?.results).toEqual(['clean']);
    run.leave();
  });

  /** Solve the Crown of set `n` on the board, then wait for the Chronicle. */
  async function crown(run: ReturnType<typeof mountDailyPuzzles>, board: Game, n: number) {
    for (let i = 0; i < 9 && !doc.body.querySelector('.kd-daily-chronicle'); i++) {
      treeTurn(board, setPuzzles(n)[2]);
      expect(run.turnDone(board)).toBe(true);
      await flush();
      if (dailyHistory().solved(n)) vi.advanceTimersByTime(SOLVED_PAUSE_MS);
    }
    return doc.body.querySelector('.kd-daily-chronicle')!;
  }
  const finished = (s: DailyPuzzleState, results: DailyPuzzleState['results'] = ['clean', 'clean', 'clean']) => {
    for (const result of results) s = recordSolve(result === 'retry' ? recordMiss(s) : s, day);
    return s;
  };

  it('counts the day that another tab ends after midnight', async () => {
    const other = dailyHistory(), noon = (n: number) => new Date(2026, 10, 29 + n, 12);
    for (let n = 1; n <= 5; n++) other.save(finished(other.open(noon(n))));
    const late = other.open(noon(6));
    other.save(late);
    vi.setSystemTime(new Date(2026, 11, 6, 0, 1));
    other.save({ ...firstState(7), puzzleIndex: 2, results: ['clean', 'clean'] });
    const h = host(), run = mountDailyPuzzles(h);
    buttonNamed('Continue · Puzzle 3')!.click();
    other.save(finished(late), false);
    expect(other.read(6)).toMatchObject({ completedOnDate: '2026-12-05', streak: 6 });
    const result = await crown(run, h.boards[0], 7);
    expect(result.textContent).toContain('7-day streak');
    expect(saved()).toMatchObject({ activeSetNumber: 7, streak: 7 });
    buttonNamed('Share result')!.click(); await flush();
    // The text with its link goes alone: no picture (owner, 26 December).
    expect(share.result).toHaveBeenLastCalledWith(expect.objectContaining({ activeSetNumber: 7, streak: 7 }), expect.objectContaining({ blob: null }), expect.anything());
    expect(result.querySelector('.kd-daily-share-status')!.textContent).toBe('Result copied.');
    run.leave();
  });

  it.each([
    ['better', ['clean', 'clean', 'clean'], 'First try'],
    ['worse', ['retry', 'retry', 'retry'], 'Solved'],
  ] as const)('shows and shares the stored result when another tab ends the same set with a %s one', async (_name, results, firstTry) => {
    vi.setSystemTime(day);
    const h = host(), run = mountDailyPuzzles(h);
    buttonNamed('Start')!.click();
    const stored = finished(firstState(), [...results]);
    dailyHistory().save(stored);
    // The board of this tab stays in play: one miss, then its three solves.
    if (firstTry === 'First try') {
      h.boards[0].playLan([plainWrong(h.boards[0], setPuzzles(1)[0])]);
      expect(run.turnDone(h.boards[0])).toBe(true);
      await flush();
    }
    for (const index of [0, 1]) {
      const board = h.boards.at(-1)!;
      solve(board, index);
      expect(run.turnDone(board)).toBe(true);
      buttonNamed('Next puzzle')!.click();
    }
    const result = await crown(run, h.boards.at(-1)!, 1);
    expect(result.querySelectorAll('.kd-daily-big-seal-words').map(node => node.children[1].textContent)).toEqual([firstTry, firstTry, firstTry]);
    buttonNamed('Share result')!.click(); await flush();
    expect(share.result).toHaveBeenLastCalledWith(stored, expect.objectContaining({ blob: null }), expect.anything());
    expect(dailyHistory().read(1)).toEqual(stored);
    run.leave();
  });

  it('refreshes a sleeping page after travel and follows a clock moved back', () => {
    const wake = () => { for (const fn of doc.listeners.get('visibilitychange') ?? []) fn(event('visibilitychange')); };
    vi.setSystemTime(day);
    mountDailyPuzzles(host());
    vi.setSystemTime(new Date(2026, 11, 4));
    wake();
    expect(saved().activeSetNumber).toBe(5);
    buttonNamed('Earlier sets')!.click();
    vi.setSystemTime(new Date(2026, 11, 5));
    wake();
    expect(doc.body.querySelectorAll('.kd-daily-date')).toHaveLength(5);
    vi.setSystemTime(day);
    wake();
    expect(saved().activeSetNumber).toBe(1);
    expect(buttonNamed('Earlier sets')).toBeUndefined();
  });

  it('does not turn an owner preview into a stored Daily at midnight', () => {
    vi.setSystemTime(before());
    location.href = 'https://kingdown.dev/?daily=1&set=7';
    mountDailyPuzzles(host());
    tick();
    expect(doc.body.querySelector('.kd-daily-day')!.textContent).toBe(setDayLabel(7));
    expect(store.size).toBe(0);
  });
});

describe('earlier Daily sets', () => {
  const date = new Date(2026, 11, 4, 19);
  const rows = () => doc.body.querySelectorAll('.kd-daily-date');
  const done = () => recordSolve(recordSolve(recordSolve(firstState(), day), day), day);

  it('opens a short list from Start, marks only progress and returns to the same set', () => {
    const history = dailyHistory();
    history.save(done());
    history.save(recordMiss(recordSolve(firstState(3), date)));
    history.save(recordMiss(firstState(4)));
    mountDailyPuzzles(host(), () => date);
    expect(buttonNamed('Start')).toBe(doc.activeElement);
    key('Tab');
    expect(buttonNamed('Earlier sets')).toBe(doc.activeElement);
    buttonNamed('Earlier sets')!.click();
    expect(rows().map(row => row.dataset.number)).toEqual(['4', '3', '2', '1']);
    expect(rows().map(row => row.getAttribute('aria-label'))).toEqual([
      'Daily #4, 3 Dec 2026, continue puzzle 1',
      'Daily #3, 2 Dec 2026, continue puzzle 2',
      'Daily #2, 1 Dec 2026',
      'Daily #1, 30 Nov 2026, solved',
    ]);
    expect(rows()[1].querySelectorAll('.kd-daily-small-seal')).toHaveLength(3);
    expect(rows()[2].textContent).not.toMatch(/[×✓]/);
    expect(rows()[3].textContent).toContain('✓');
    rows()[1].click();
    expect(buttonNamed('Continue · Puzzle 2')).toBe(doc.activeElement);
    key('Escape');
    // From an earlier day the list begins with today, and the focus is on the day that was open.
    expect(rows().map(row => row.dataset.number)).toEqual(['5', '4', '3', '2', '1']); expect(rows()[0].getAttribute('aria-label')).toBe('Daily #5, Today');
    expect(doc.activeElement).toBe(rows()[2]);
    key('Escape');
    expect(doc.body.querySelector('.kd-daily-day')!.textContent).toBe(setDayLabel(5));
    expect(doc.listeners.get('keydown')).toHaveLength(1);
  });

  it('resumes an old set from a completed Daily without changing its result, share or streak', async () => {
    const history = dailyHistory(), partial = recordMiss(recordSolve(firstState(), day));
    history.save(partial);
    let fifth = history.open(date);
    for (let i = 0; i < 3; i++) fifth = recordSolve(fifth, date);
    history.save(fifth);
    const before = store.get('kingdown.dailyPuzzles.v1');
    const h = host(), run = mountDailyPuzzles(h, () => date);
    expect(doc.body.querySelector('.kd-daily-chronicle')).toBeTruthy();
    buttonNamed('Earlier sets')!.click();
    rows().at(-1)!.click();
    buttonNamed('Continue · Puzzle 2')!.click();
    solve(h.boards[0], 1);
    expect(run.turnDone(h.boards[0])).toBe(true);
    expect(dailyHistory().read(1)).toMatchObject({ puzzleIndex: 2, results: ['clean', 'retry'] });
    buttonNamed('Next puzzle')!.click();
    const board = h.boards.at(-1)!;
    for (let i = 0; i < 2; i++) {
      treeTurn(board, setPuzzles(1)[2]);
      expect(run.turnDone(board)).toBe(true);
      await flush();
    }
    vi.advanceTimersByTime(SOLVED_PAUSE_MS);
    expect(doc.body.querySelector('.kd-daily-chronicle')!.textContent).toContain('30 Nov 2026');
    expect(doc.body.querySelector('.kd-daily-chronicle')!.textContent).not.toMatch(/tomorrow|streak/i);
    expect(dailyHistory().read(1)).toMatchObject({ results: ['clean', 'retry', 'clean'], streak: 0 });
    expect(store.get('kingdown.dailyPuzzles.v1')).toBe(before);
    buttonNamed('Earlier sets')!.click();
    buttonNamed('Back to Daily')!.click();
    expect(doc.body.querySelector('.kd-daily-chronicle')!.textContent).toContain('Daily #5');
    expect(dailyHistory().open(date)).toEqual(fifth);
  });

  it('lets a player replay a solved earlier set without replacing the original score', async () => {
    dailyHistory().save(done());
    const h = host(), run = mountDailyPuzzles(h, () => date);
    buttonNamed('Earlier sets')!.click();
    rows()[3].click();
    buttonNamed('Play again')!.click();
    await flush();
    expect(h.boards[0].playLan(['Ae2-d2'])).toBe(1);
    run.turnDone(h.boards[0]);
    expect(dailyHistory().read(1)).toEqual(done());
    run.leave();
    expect(doc.listeners.get('keydown')).toEqual([]);
  });

  it('can reach set one in another month and returns focus to that same row', () => {
    mountDailyPuzzles(host(), () => new Date(2027, 1, 21));
    buttonNamed('Earlier sets')!.click();
    expect(rows()).toHaveLength(31);
    buttonNamed('Show more')!.click();
    buttonNamed('Show more')!.click();
    expect(rows()).toHaveLength(83);
    expect(buttonNamed('Show more')).toBeUndefined();
    rows()[82].click();
    expect(doc.body.querySelector('.kd-gauntlet-title')?.textContent).toBe('Daily #1');
    key('Escape');
    expect(doc.activeElement?.dataset.number).toBe('1');
  });

  it('keeps day one and the in-memory preview free of the earlier list', () => {
    const first = mountDailyPuzzles(host(), () => day);
    expect(buttonNamed('Earlier sets')).toBeUndefined();
    first.leave();
    location.href = 'https://kingdown.dev/?daily=1&set=3';
    mountDailyPuzzles(host(), () => date);
    expect(buttonNamed('Earlier sets')).toBeUndefined();
  });
});

describe('the strip and the Chronicle', () => {
  it('says on the last card that a device with a full storage keeps no result', () => {
    const done = recordSolve(recordSolve(recordSolve(firstState(), day), day), day), next = () => doc.body.querySelector('.kd-daily-next')!.textContent;
    let full = true;
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { if (full) throw new Error('full'); }, removeItem: () => {} });
    dailyHistory().save(done);
    const first = mountDailyPuzzles(host(), () => day);
    expect(next()).toBe('This device cannot save your result.');
    first.leave();
    full = false; // The next visit writes it.
    const second = mountDailyPuzzles(host(), () => day);
    expect(next()).toBe('3 new puzzles tomorrow.');
    second.leave();
    // A set that ended after midnight offers the new one in place of the line. A lost result still says so.
    for (const unsaved of [false, true]) {
      const card = renderPuzzleChronicle(done, { onShare: async () => {}, onHome() {}, next: { label: 'Open Daily #2', open() {} }, unsaved });
      expect((card.element as unknown as StubNode).querySelector('.kd-daily-next')?.textContent).toBe(unsaved ? 'This device cannot save your result.' : undefined);
    }
  });

  it('the strip in the pause after a solve keeps the solved seal title, with the seal in wax', () => {
    const s = recordSolve(firstState(), day);
    expect(sealNodes(solvedView(s, 0)).map(n => n.status)).toEqual(['won-clean', 'locked', 'locked']);
    expect(solvedView(s, 0).puzzleIndex).toBe(0);
    const done = recordSolve(recordSolve(s, day), day);
    expect(solvedView(done, 2)).toBe(done);
  });

  it('the share status names each leg that worked, in one short line', () => {
    expect(shareStatus(null)).toBe('');
    expect(shareStatus({ done: 'shared', copied: false, saved: false })).toBe('Shared.');
    expect(shareStatus({ done: 'downloaded', copied: true, saved: true })).toBe('Picture saved. Result copied.');
    expect(shareStatus({ done: 'downloaded', copied: false, saved: true })).toBe('Picture saved.');
    expect(shareStatus({ done: 'copied', copied: true, saved: false })).toBe('Result copied.');
    for (const line of ['Picture saved. Result copied.', SHARE_FAILED]) expect(line.length).toBeLessThanOrEqual(32);
  });

  it('a share brings the focus back to the sheet and reports a failure', async () => {
    let fail = false;
    const s = recordSolve(recordSolve(recordMiss(recordSolve(firstState(), day)), day), day);
    const view = renderPuzzleChronicle(s, { onShare: async () => { if (fail) throw new Error('no'); return { done: 'downloaded', copied: true, saved: true }; }, onHome() {} });
    doc.body.append(view.element as unknown as StubNode);
    view.focus();
    const share = buttonNamed('Share result')!, status = doc.body.querySelector('.kd-daily-share-status')!;
    doc.activeElement = doc.body; // WebKit: a clicked button does not take the focus
    share.click();
    await flush();
    expect(status.textContent).toBe('Picture saved. Result copied.');
    expect(status.dataset.spoken, 'the button says it on the screen, so the page keeps its height').toBe('');
    expect(doc.activeElement).toBe(share);
    fail = true;
    share.click();
    await flush();
    expect(status.textContent).toBe(SHARE_FAILED);
    expect(status.dataset.spoken, 'a failure shows').toBeUndefined();
  });
});
