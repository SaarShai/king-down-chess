import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { matchScroll, type ScrollTurn } from './scroll';

/** The parts of a page element that the scrolls use. An event goes up from the element to its parents, as on a page. */
class Part {
  parent: Part | null = null; children: (Part | string)[] = [];
  className = ''; id = ''; type = ''; disabled = false; hidden = false; inert = false;
  dataset: Record<string, string> = {}; style: Record<string, string> & { setProperty(name: string, value: string): void } = Object.assign(Object.create({ setProperty(this: Record<string, string>, name: string, value: string) { this[name] = value; } }), {});
  scrollTop = 0; scrollHeight = 400; clientHeight = 100; offsetTop = 0; offsetHeight = 30;
  private attributes = new Map<string, string>(); private listeners: [string, (event: unknown) => void][] = [];
  constructor(readonly tag: string) {}
  get textContent(): string { return this.children.map(child => typeof child === 'string' ? child : child.textContent).join(''); }
  set textContent(words: string) { this.replaceChildren(words); }
  append(...parts: (Part | string)[]) { for (const part of parts) { if (typeof part !== 'string') part.parent = this; this.children.push(part); } }
  replaceChildren(...parts: (Part | string)[]) { this.children = []; this.append(...parts); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  toggleAttribute(name: string, on: boolean) { if (on) this.attributes.set(name, ''); else this.attributes.delete(name); }
  addEventListener(kind: string, act: (event: unknown) => void) { this.listeners.push([kind, act]); }
  get all(): Part[] { return this.children.flatMap(child => typeof child === 'string' ? [] : [child, ...child.all]); }
  querySelectorAll(tag: string) { return this.all.filter(part => part.tag === tag); }
  querySelector(attribute: string) { return this.all.find(part => part.hasAttribute(attribute.slice(1, -1))) ?? null; }
  contains(target: unknown) { return target === this || this.all.includes(target as Part); }
  closest() { let part: Part | null = this; while (part && part.tag !== 'button') part = part.parent; return part; }
  focus() { page.activeElement = this; }
  fire(kind: string, key = '') {
    let held = false, part: Part | null = this;
    const event = { target: this, key, preventDefault: vi.fn(), stopPropagation() { held = true; } };
    for (; part && !held; part = part.parent) part.listeners.forEach(([name, act]) => { if (name === kind) act(event); });
    return event;
  }
  named(name: string) { return this.all.find(part => part.className.split(' ').includes(name))!; }
}
let page: { activeElement: Part | null; createElement(tag: string): Part; createElementNS(space: string, tag: string): Part };
beforeEach(() => { page = { activeElement: null, createElement: tag => new Part(tag), createElementNS: (_, tag) => new Part(tag) }; vi.stubGlobal('document', page); });
afterEach(() => { vi.unstubAllGlobals(); });

/** `sides`: who played each turn, the oldest first. Turn n leaves the board of step n. */
function match(sides = [true, false, true, false]) {
  const make = (side: boolean, i: number): ScrollTurn => ({ step: i + 1, own: side, who: side ? 'You' : 'Shadow King', code: 1, words: `Pawn to e${i + 1}`, check: '' });
  const state = { turns: sides.map(make).reverse(), ready: true, choosing: false, busy: false, free: true, over: false, replay: undefined as (() => void) | undefined };
  const host = { turns: () => state.turns, figure: () => new Part('img') as unknown as HTMLElement, ready: () => state.ready, choosing: () => state.choosing, busy: () => state.busy, free: () => state.free, show: vi.fn(), home: vi.fn(), replay: () => state.replay, over: () => state.over, changed: vi.fn() };
  const screen = new Part('div'), scroll = matchScroll(screen as unknown as HTMLElement, host);
  const root = scroll.element as unknown as Part, foe = scroll.foe as unknown as Part, foot = scroll.foot as unknown as Part;
  scroll.update();
  const log = root.named('scroll-log'), moves = () => log.querySelectorAll('button').filter(part => part.className === 'scroll-move'), marked = () => log.querySelector('[aria-current]')?.dataset.step;
  /** The buttons that stand in the foot now. */
  const plates = () => foot.children.filter((part): part is Part => typeof part !== 'string' && !part.hidden).map(part => part.textContent);
  return { state, host, screen, scroll, root, foe, foot, plates, log, moves, marked, mine: root.named('scroll-mine'), first: foot.named('foot-first'), later: foot.named('foot-later'), now: foot.named('foot-now'), toggle: root.named('scroll-toggle'),
    play(own: boolean) { state.turns = [make(own, state.turns.length), ...state.turns]; scroll.update(); } };
}

it('shows the last move of each side on the two closed scrolls', () => {
  const { root, foe, mine, log, scroll } = match([true, false, true]);
  expect(foe.textContent).toBe('Pawn to e2');
  expect(mine.textContent).toBe('Pawn to e3');
  expect(foe.getAttribute('aria-label')).toBe('Shadow King: Pawn to e2. All moves');
  // The newest of the two is marked as new.
  expect([root.hasAttribute('data-new'), foe.hasAttribute('data-new')]).toEqual([true, false]);
  expect([scroll.open, log.inert]).toEqual([false, true]);
});

it('says so before the first move, and does not open an empty log', () => {
  const { root, foe, mine, toggle, scroll, plates } = match([]);
  expect(mine.textContent).toBe('No move yet');
  expect([foe.hasAttribute('data-empty'), root.hasAttribute('data-empty'), toggle.disabled, foe.disabled]).toEqual([true, true, true, true]);
  root.fire('click');
  expect([scroll.open, plates()]).toEqual([false, []]);
});

it('opens with a press on either scroll, and closes with a press on the paper', () => {
  const { root, foe, toggle, log, screen, scroll } = match();
  for (const opener of [root, foe, toggle]) {
    opener.fire('click');
    expect([scroll.open, screen.hasAttribute('data-scroll-open'), log.inert, toggle.getAttribute('aria-expanded'), foe.getAttribute('aria-expanded')]).toEqual([true, true, false, 'true', 'true']);
    log.fire('click');
    expect([scroll.open, screen.hasAttribute('data-scroll-open'), log.inert]).toEqual([false, false, true]);
  }
});

it('keeps both move lists out of a Salvation choice and restores them when the choice ends', () => {
  const { state, host, screen, scroll, root, foe, toggle, log } = match();
  const review = vi.fn(() => false);
  Object.assign(host, { page: review });
  state.choosing = true; state.ready = false; scroll.update();
  expect([foe.disabled, toggle.disabled]).toEqual([true, true]);
  for (const opener of [foe, toggle, root]) opener.fire('click');
  expect(review).not.toHaveBeenCalled();
  expect(host.changed).not.toHaveBeenCalled();
  expect([scroll.open, screen.hasAttribute('data-scroll-open'), log.inert]).toEqual([false, false, true]);
  state.choosing = false; state.ready = true; scroll.update();
  expect([foe.disabled, toggle.disabled]).toEqual([false, false]);
  foe.fire('click');
  expect(review).toHaveBeenCalledOnce();
  expect(scroll.open).toBe(true);
  state.choosing = true; state.ready = false; scroll.update();
  expect(scroll.open).toBe(false);
});

it.each([
  ['a press on the paper', (m: ReturnType<typeof match>) => { m.log.fire('click'); }],
  ['the marked move', (m: ReturnType<typeof match>) => { m.moves()[1].fire('click'); }],
  ['Escape', (m: ReturnType<typeof match>) => { m.moves()[1].fire('keydown', 'Escape'); }],
  ['the newest move', (m: ReturnType<typeof match>) => { m.moves()[3].fire('click'); }],
  ['a new turn', (m: ReturnType<typeof match>) => { m.play(true); }],
])('shows an older move, and %s brings the match back', (_, leave) => {
  const m = match();
  m.toggle.fire('click');
  m.moves()[1].fire('click');
  expect(m.host.show).toHaveBeenLastCalledWith(2);
  expect([m.scroll.looking, m.screen.dataset.looking, m.marked()]).toEqual([true, 'true', '2']);
  expect(m.moves().map(move => move.hasAttribute('data-later'))).toEqual([false, false, true, true]);
  // Both closed lines tell the same moment: the last move of each side up to there.
  expect([m.mine.textContent, m.foe.textContent]).toEqual(['Pawn to e1', 'Pawn to e2']);
  expect(m.host.home).not.toHaveBeenCalled();
  leave(m);
  expect(m.host.home).toHaveBeenCalledOnce();
  expect([m.scroll.looking, m.screen.dataset.looking]).toEqual([false, undefined]);
  expect(m.marked()).toBe(String(m.state.turns[0].step));
});

it('makes room for the result when the match ends under an open list or a look back', () => {
  for (const from of ['list', 'past']) {
    const m = match(); if (from === 'list') m.toggle.fire('click'); else m.first.fire('click');
    expect(m.scroll.open).toBe(true);
    m.state.over = true; m.scroll.update();
    expect([from, m.scroll.open, m.scroll.looking, m.screen.hasAttribute('data-scroll-open'), m.plates()]).toEqual([from, false, false, false, expect.not.arrayContaining(['Close', 'Earlier'])]);
  }
});

it('folds without a word to the host, from the list and from the past', () => {
  const m = match(), told = m.host.changed;
  m.toggle.fire('click'); told.mockClear();
  m.scroll.fold();
  expect([m.scroll.open, m.screen.hasAttribute('data-scroll-open')]).toEqual([false, false]);
  m.first.fire('click'); expect(m.scroll.looking).toBe(true); told.mockClear();
  m.scroll.fold();
  expect([m.scroll.looking, m.screen.dataset.looking]).toEqual([false, undefined]);
  expect(m.host.home).toHaveBeenCalled(); expect(told).not.toHaveBeenCalled();
});

it('closes the log when a new turn comes, and leaves the focus where it is', () => {
  const m = match();
  m.toggle.fire('click');
  const elsewhere = new Part('button'); elsewhere.focus();
  m.play(true);
  expect([m.scroll.open, page.activeElement]).toEqual([false, elsewhere]);
  expect(m.moves()).toHaveLength(5);
});

it('goes one move back with Look back, walks with Earlier and Later, and Now brings the match', () => {
  const { first, later, now, plates, host, scroll, marked, screen } = match([true, false, true]);
  expect(plates()).toEqual(['Look back']);
  first.fire('click');
  // The board shows the past at once; the list stays closed.
  expect([scroll.open, scroll.looking, screen.hasAttribute('data-scroll-open'), marked()]).toEqual([true, true, false, '2']);
  expect([plates(), screen.dataset.back]).toEqual([['Earlier', 'Later', 'Now'], 'past']);
  first.fire('click');
  expect([marked(), first.disabled]).toEqual(['1', true]);
  later.fire('click');
  expect([marked(), first.disabled]).toEqual(['2', false]);
  now.fire('click');
  expect([scroll.looking, marked(), plates()]).toEqual([false, '3', ['Look back']]);
  expect(host.home).toHaveBeenCalledOnce();
  first.fire('click'); later.fire('click'); // later than the past is the match itself
  expect([scroll.looking, marked(), host.home.mock.calls.length]).toEqual([false, '3', 2]);
});

it('walks with the arrow keys of the keyboard too', () => {
  const { first, foot, root, marked, scroll } = match([true, false, true]);
  first.fire('click'); foot.fire('keydown', 'ArrowLeft');
  expect(marked()).toBe('1');
  root.fire('keydown', 'ArrowLeft'); // no older move
  expect(marked()).toBe('1');
  root.fire('keydown', 'ArrowRight'); expect(marked()).toBe('2');
  foot.fire('keydown', 'Escape');
  expect([scroll.open, marked()]).toEqual([false, '3']);
});

it('has Close in the foot while the list is open, and the way back when a move of it is shown', () => {
  const { toggle, first, plates, moves, scroll, screen } = match();
  toggle.fire('click');
  expect([plates(), screen.dataset.back]).toEqual([['Close'], 'list']);
  moves()[1].fire('click');
  expect(plates()).toEqual(['Earlier', 'Later', 'Now']);
  moves()[3].fire('click');
  expect(plates()).toEqual(['Close']);
  first.fire('click');
  expect([scroll.open, plates()]).toEqual([false, ['Look back']]);
});

it('leaves the foot to Undo, Home and a notice, and to a board that is busy', () => {
  const { state, scroll, plates, screen } = match();
  state.free = false; scroll.update();
  expect([plates(), screen.dataset.back]).toEqual([[], undefined]);
  state.free = true; state.ready = false; scroll.update();
  expect(plates()).toEqual([]);
  state.ready = true; scroll.update();
  expect([plates(), screen.dataset.back]).toEqual([['Look back'], 'rest']);
  expect(match([true]).plates()).toEqual([]); // one move: there is no older board
});

it('keeps the keyboard on a button of the foot at both ends', () => {
  const { first, later, marked } = match([true, false, true]);
  first.focus(); first.fire('click');
  expect([marked(), page.activeElement]).toEqual(['2', first]);
  first.fire('click');
  expect([marked(), page.activeElement]).toEqual(['1', later]);
  later.fire('click');
  expect([marked(), page.activeElement]).toEqual(['2', later]);
  later.fire('click');
  expect([marked(), page.activeElement]).toEqual(['3', first]);
});

it('marks only a piece that you lost, and writes a long line smaller', () => {
  const { state, scroll, foe, mine } = match([true, false]);
  state.turns = state.turns.map(turn => ({ ...turn, words: 'Rook captures Queen' })); scroll.update();
  expect(foe.querySelectorAll('b').map(part => part.textContent)).toEqual(['Queen']);
  expect(mine.querySelectorAll('b')).toEqual([]);
  expect([foe.textContent, mine.textContent]).toEqual(['Rook captures Queen', 'Rook captures Queen']);
  const size = (words: string) => { state.turns = state.turns.map(turn => ({ ...turn, words })); scroll.update(); return foe.named('scroll-words').dataset.long; };
  expect(['Pawn captures Knight on e5', 'Freeze on f5, then Pawn to e4', 'Knight captures Pawn on e5, then Queen to h5 with Haste'].map(size)).toEqual([undefined, '', 'very']);
});

it('opens nothing from the rival’s scroll after the end of the match', () => {
  const { state, scroll, foe } = match();
  state.over = true; scroll.update();
  expect(foe.disabled).toBe(true);
});

it('shows no other moment while the board is busy, and goes back to the match when it becomes busy', () => {
  const { state, toggle, moves, host, scroll } = match();
  toggle.fire('click');
  state.ready = false; moves()[0].fire('click');
  expect(host.show).not.toHaveBeenCalled();
  state.ready = true; moves()[0].fire('click');
  expect(scroll.looking).toBe(true);
  state.ready = false; state.busy = true; scroll.update(); // a move plays: it draws its own board
  expect(scroll.looking).toBe(false);
  expect(host.home).not.toHaveBeenCalled();
});

it.each([['closed', false], ['open', true]])('puts the board of the match back when your time ends in the past, the list %s', (_, open) => {
  const { state, first, toggle, moves, host, scroll, screen } = match();
  if (open) { toggle.fire('click'); moves()[0].fire('click'); } else first.fire('click');
  expect(scroll.looking).toBe(true);
  state.ready = false; scroll.update(); // an online turn ended by time: no move plays, so nobody else draws the board
  expect([scroll.looking, screen.dataset.looking, host.home.mock.calls.length]).toEqual([false, undefined, 1]);
  scroll.update();
  expect(host.home).toHaveBeenCalledOnce();
});

it('has one move on each line, the oldest first, and tells whose it is', () => {
  const { moves, mine, foe } = match([true, false, false, true]);
  expect(moves().map(move => [move.style.gridRow, move.dataset.side])).toEqual([['1', 'mine'], ['2', 'theirs'], ['3', 'theirs'], ['4', 'mine']]);
  expect([mine.textContent, foe.textContent]).toEqual(['Pawn to e4', 'Pawn to e3']);
});

it('has a play sign at his last line, only at the newest moment, and closes the list for it', () => {
  const m = match([true, false, true]), sign = m.log.named('scroll-replay'), play = vi.fn();
  expect([sign.hidden, sign.style.gridRow]).toEqual([true, '2']);
  m.state.replay = play; m.scroll.update();
  expect(sign.hidden).toBe(false);
  m.toggle.fire('click'); m.moves()[0].fire('click');
  expect(sign.hidden).toBe(true);
  m.moves()[2].fire('click'); sign.fire('click');
  expect([play.mock.calls.length, m.scroll.open]).toEqual([1, false]);
});

it('names the power behind a move on his scroll and to a screen reader, not in the list', () => {
  const m = match([true, false]);
  m.state.turns = m.state.turns.map((turn, i) => i ? turn : { ...turn, why: 'Darkness: he can move 2 squares.' }); m.scroll.update();
  expect(m.foe.textContent).toBe('Pawn to e2 Darkness: he can move 2 squares.');
  expect(m.foe.getAttribute('aria-label')).toBe('Shadow King: Pawn to e2. Darkness: he can move 2 squares. All moves');
  expect(m.moves()[1].textContent).toBe('Pawn to e2');
});

it('keeps the keyboard on the marked line while the arrow keys walk through the list', () => {
  const m = match([true, false, true, false]), sign = m.log.named('scroll-replay');
  m.state.replay = vi.fn(); m.scroll.update();
  m.toggle.fire('click'); sign.focus(); sign.fire('keydown', 'ArrowUp');
  expect([sign.hidden, page.activeElement === m.moves()[2], m.marked()]).toEqual([true, true, '3']);
  m.moves()[2].fire('keydown', 'ArrowUp');
  expect([page.activeElement === m.moves()[1], m.marked()]).toEqual([true, '2']);
});

it('brings the match back at once when a reply is about to play, and says nothing to the page', () => {
  const m = match();
  m.scroll.present(); expect(m.host.home).not.toHaveBeenCalled();
  m.toggle.fire('click'); m.moves()[1].fire('click'); m.host.changed.mockClear();
  m.scroll.present();
  expect([m.scroll.looking, m.screen.dataset.looking]).toEqual([false, undefined]);
  expect(m.host.home).toHaveBeenCalledOnce(); expect(m.host.changed).not.toHaveBeenCalled();
  m.play(false);
  expect([m.scroll.open, m.marked()]).toEqual([false, '5']);
});
it('never shows through Home while the match loads behind it', () => {
  // The match waits with visibility: hidden (main.ts). A part that says "visible" would show; "inherit" waits with it.
  expect(readFileSync(new URL('./oak/scroll.css', import.meta.url), 'utf8')).not.toMatch(/visibility:\s*visible/);
});
