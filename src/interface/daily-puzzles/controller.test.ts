// The Daily Puzzles run in Node, with a small stub DOM: the game's cues on a wrong move and on a solve, the
// short pause after a solve, the cheer of each puzzle, the keys of the sheets and the words of a share.
// The browser proof of a whole run is tools/verify-daily-puzzles.mjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstState, recordMiss, recordSolve, setPuzzles, type DailyPuzzleState } from '../../puzzles/daily';
import { solutionTurns } from '../../puzzles/play';
import type { Game } from '../../game';

const fx = vi.hoisted(() => ({ sound: vi.fn(), pulse: vi.fn() }));
vi.mock('../play/fx', () => fx);
// The share card needs a real canvas: the browser check draws it.
vi.mock('./share', () => ({ renderDailyShareCard: async () => ({ canvas: null, blob: null, text: '', filename: '' }), shareDailyResult: async () => 'copied' }));

const { CHEER_PAUSE_MS, SOLVED_PAUSE_MS, WRONG_MOVE, mountDailyPuzzles, solvedView } = await import('./controller');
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
  focus() { doc.activeElement = this; }
  click() { for (const fn of this.listeners.get('click') ?? []) fn(event('click')); }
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
let doc: { body: StubNode; documentElement: { dataset: Record<string, string> }; activeElement: StubNode | null; createElement(tag: string): StubNode; querySelectorAll(selector: string): StubNode[]; listeners: Map<string, Listener[]>; addEventListener(type: string, fn: Listener): void; removeEventListener(type: string, fn: Listener): void };
const key = (name: string) => { const e = event('keydown', { key: name }); for (const fn of doc.listeners.get('keydown') ?? []) fn(e); return e; };
const buttonNamed = (name: string) => doc.body.querySelectorAll('button').find(b => b.querySelector('[data-button-label]')?.textContent === name);

const day = new Date(Date.UTC(2026, 10, 30, 12));
let store: Map<string, string>;
beforeEach(() => {
  vi.useFakeTimers();
  fx.sound.mockClear(); fx.pulse.mockClear();
  const listeners = new Map<string, Listener[]>();
  doc = {
    body: new StubNode('body'), documentElement: { dataset: {} }, activeElement: null, createElement: tag => new StubNode(tag), listeners,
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
    play: vi.fn(async ({ game }: { game: Game; prompt: string }) => { boards.push(game); }),
    notice: (line: string) => { calls.notice.push(line); },
    solved: (line: string, more?: string) => { calls.solved.push(more ? `${line} | ${more}` : line); },
    announce: (line: string) => { calls.announce.push(line); },
    home: () => { calls.home++; },
  };
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const solve = (game: Game, index: number) => { game.playLan(solutionTurns(setPuzzles(1)[index])[0].lans); };

describe('the run on the game page', () => {
  it.each([22, 23])('set %i counts down to mate in one after the Bot reply', async activeSetNumber => {
    const state = { ...firstState(), activeSetNumber, puzzleIndex: 1, results: ['clean'] };
    store.set('kingdown.dailyPuzzles.v1', JSON.stringify(state));
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Resume Puzzle 2')!.click();
    const board = h.boards[0], puzzle = setPuzzles(activeSetNumber)[1];
    expect(h.play.mock.calls[0][0].prompt).toMatch(/^Mate in 2\./);
    const [first, reply, last] = solutionTurns(puzzle);
    board.playLan(first.lans);
    expect(run.turnDone(board)).toBe(true);
    await flush();
    expect(h.play.mock.calls[1][0]).toMatchObject({
      game: board,
      prompt: h.play.mock.calls[0][0].prompt.replace(/^Mate in 2\./, 'Now mate in 1.'),
    });
    expect(board.history.map(turn => turn.lan)).toEqual([...first.lans, ...reply.lans]);
    expect(h.calls.announce).toEqual(['The Bot replies. Your turn.']);
    board.playLan(last.lans);
    expect(run.turnDone(board)).toBe(true);
    expect(h.calls.solved).toHaveLength(1);
  });

  it('a wrong move plays the refusal cue, costs a heart and shows the message on the new board', async () => {
    const h = host(), run = mountDailyPuzzles(h, () => day);
    expect(doc.activeElement).toBe(buttonNamed('Begin Puzzles'));
    buttonNamed('Begin Puzzles')!.click();
    await flush();
    const board = h.boards[0];
    expect(fx.sound).not.toHaveBeenCalled();
    board.playLan(['g2-g3']);
    expect(run.turnDone(board)).toBe(true);
    expect(fx.sound.mock.calls).toEqual([['no']]);
    expect(fx.pulse.mock.calls).toEqual([['refuse']]);
    await flush();
    expect(h.boards).toHaveLength(2);
    expect(h.calls.notice).toEqual([WRONG_MOVE]);
    expect(JSON.parse(store.get('kingdown.dailyPuzzles.v1')!)).toMatchObject({ heartsLeft: 1, missed: true, puzzleIndex: 0 });
  });

  it('a solve calls the host win moment once with the cheer for the narrator, stamps the seal at once, and the next board opens with no message', async () => {
    expect(SOLVED_PAUSE_MS).toBeLessThanOrEqual(1000);
    expect(CHEER_PAUSE_MS).toBeGreaterThanOrEqual(2000);
    expect(CHEER_PAUSE_MS).toBeLessThanOrEqual(3000);
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Begin Puzzles')!.click();
    await flush();
    solve(h.boards[0], 0);
    expect(run.turnDone(h.boards[0])).toBe(true);
    // host.solved plays the win moment and its cue (main.ts puzzleWin): the controller plays none, so it never plays two times.
    expect(fx.sound).not.toHaveBeenCalled();
    expect(fx.pulse).not.toHaveBeenCalled();
    // The narrator of the solved board shows the cheer: the seal line, and the explanation under it.
    expect(h.calls.solved).toEqual([`Seal I · Warm-up: solved clean. | ${setPuzzles(1)[0].explanation}`]);
    expect(h.calls.announce).toEqual([`Seal I · Warm-up: solved clean. ${setPuzzles(1)[0].explanation}`]);
    expect(h.calls.notice).toEqual([]);
    const strip = doc.body.children.find(n => n.classList.contains('kd-daily-hud'))!;
    const seals = strip.querySelectorAll('.kd-gauntlet-seal');
    expect(seals.map(s => s.dataset.status)).toEqual(['won-clean', 'locked', 'locked']);
    expect('fresh' in seals[0].dataset).toBe(true);
    vi.advanceTimersByTime(CHEER_PAUSE_MS - 1);
    expect(h.boards).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await flush();
    expect(h.boards).toHaveLength(2);
    // No message goes over the next board (it covered squares and the King's power, and stayed with reduced motion).
    expect(h.calls.notice).toEqual([]);
  });

  it('the last solve puts its cheer on the Chronicle, and no message stays under it', async () => {
    let s: DailyPuzzleState = recordSolve(recordSolve(firstState(), day), day);
    store.set('kingdown.dailyPuzzles.v1', JSON.stringify(s));
    const h = host(), run = mountDailyPuzzles(h, () => day);
    buttonNamed('Resume Puzzle 3')!.click();
    await flush();
    // A board message (a wrong-move line) can still be on the board when the last solve comes.
    const toast = new StubNode('div'); toast.className = 'kd-toast play-toast'; doc.body.append(toast);
    solve(h.boards[0], 2);
    expect(run.turnDone(h.boards[0])).toBe(true);
    const cheer = `Seal III · Crown: solved clean. ${setPuzzles(1)[2].explanation}`;
    expect(h.calls.notice).toEqual([]);
    expect(h.calls.announce).toEqual([cheer]);
    vi.advanceTimersByTime(SOLVED_PAUSE_MS);
    await flush();
    expect(h.calls.notice).toEqual([]);
    expect(doc.body.querySelector('.play-toast')).toBeNull();
    const sheet = doc.body.querySelector('.kd-daily-chronicle')!;
    expect(sheet.querySelector('.kd-daily-cheer')!.textContent).toBe(cheer);
    expect(doc.activeElement).toBe(buttonNamed('Share Result'));
    // The Chronicle that opens again later has no cheer.
    run.leave();
    s = JSON.parse(store.get('kingdown.dailyPuzzles.v1')!);
    mountDailyPuzzles(host(), () => day);
    expect(doc.body.querySelector('.kd-daily-chronicle')!.querySelector('.kd-daily-cheer')).toBeNull();
    expect(s.results).toEqual(['clean', 'clean', 'clean']);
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
    const begin = buttonNamed('Begin Puzzles'), back = buttonNamed('Back to Home');
    expect(doc.activeElement).toBe(begin);
    key('Tab');
    expect(doc.activeElement).toBe(back);
    key('Tab');
    expect(doc.activeElement).toBe(begin);
  });
});

describe('the strip and the Chronicle', () => {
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
    const share = buttonNamed('Share Result')!, status = doc.body.querySelector('.kd-daily-share-status')!;
    doc.activeElement = doc.body; // WebKit: a clicked button does not take the focus
    share.click();
    await flush();
    expect(status.textContent).toBe('Picture saved. Result copied.');
    expect(doc.activeElement).toBe(share);
    fail = true;
    share.click();
    await flush();
    expect(status.textContent).toBe(SHARE_FAILED);
  });
});
