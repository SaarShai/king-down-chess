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
let page: { activeElement: Part | null; createElement(tag: string): Part };
beforeEach(() => { page = { activeElement: null, createElement: tag => new Part(tag) }; vi.stubGlobal('document', page); });
afterEach(() => { vi.unstubAllGlobals(); });

/** `sides`: who played each turn, the oldest first. Turn n leaves the board of step n. */
function match(sides = [true, false, true, false]) {
  const make = (side: boolean, i: number): ScrollTurn => ({ step: i + 1, own: side, who: side ? 'You' : 'Shadow King', code: 1, words: `Pawn to e${i + 1}`, check: '' });
  const state = { turns: sides.map(make).reverse(), ready: true, over: false, replay: undefined as (() => void) | undefined };
  const host = { turns: () => state.turns, figure: () => new Part('img') as unknown as HTMLElement, ready: () => state.ready, show: vi.fn(), home: vi.fn(), replay: () => state.replay, over: () => state.over, changed: vi.fn() };
  const screen = new Part('div'), scroll = matchScroll(screen as unknown as HTMLElement, host);
  const root = scroll.element as unknown as Part, foe = scroll.foe as unknown as Part;
  scroll.update();
  const log = root.named('scroll-log'), moves = () => log.querySelectorAll('button'), marked = () => log.querySelector('[aria-current]')?.dataset.step;
  return { state, host, screen, scroll, root, foe, log, moves, marked, mine: root.named('scroll-mine'), earlier: root.named('scroll-step'), later: root.named('scroll-newer'), toggle: root.named('scroll-toggle'),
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
  const { root, foe, mine, toggle, scroll } = match([]);
  expect(mine.textContent).toBe('Each move is written here');
  expect([foe.hasAttribute('data-empty'), root.hasAttribute('data-empty'), toggle.disabled, foe.disabled]).toEqual([true, true, true, true]);
  root.fire('click');
  expect(scroll.open).toBe(false);
});

it('opens with a press on either scroll or its arrow, and closes with a press on the paper', () => {
  const { root, foe, toggle, log, screen, scroll } = match();
  for (const opener of [root, foe, toggle]) {
    opener.fire('click');
    expect([scroll.open, screen.hasAttribute('data-scroll-open'), log.inert, toggle.getAttribute('aria-expanded'), foe.getAttribute('aria-expanded')]).toEqual([true, true, false, 'true', 'true']);
    log.fire('click');
    expect([scroll.open, screen.hasAttribute('data-scroll-open'), log.inert]).toEqual([false, false, true]);
  }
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

it('closes the log when a new turn comes, and leaves the focus where it is', () => {
  const m = match();
  m.toggle.fire('click');
  const elsewhere = new Part('button'); elsewhere.focus();
  m.play(true);
  expect([m.scroll.open, page.activeElement]).toEqual([false, elsewhere]);
  expect(m.moves()).toHaveLength(5);
});

it('opens a closed scroll with the arrow and goes one move back; the arrows then walk to both ends', () => {
  const { earlier, later, root, host, scroll, marked } = match([true, false, true]);
  earlier.fire('click');
  expect([scroll.open, marked()]).toEqual([true, '2']);
  expect(host.show.mock.calls).toEqual([[2]]);
  root.fire('keydown', 'ArrowLeft');
  expect([marked(), earlier.disabled]).toEqual(['1', true]);
  root.fire('keydown', 'ArrowLeft'); // no older move
  expect(marked()).toBe('1');
  root.fire('keydown', 'ArrowRight');
  expect([marked(), later.disabled]).toEqual(['2', false]);
  later.fire('click');
  expect([scroll.looking, scroll.open, marked(), later.disabled]).toEqual([false, true, '3', true]);
  expect(host.home).toHaveBeenCalledOnce();
});

it('gives the focus to the other arrow at both ends, so the keyboard keeps its place', () => {
  const { earlier, later, marked } = match([true, false, true]);
  earlier.focus(); earlier.fire('click');
  expect([marked(), page.activeElement]).toEqual(['2', earlier]);
  earlier.fire('click');
  expect([marked(), page.activeElement]).toEqual(['1', later]);
  later.fire('click');
  expect([marked(), page.activeElement]).toEqual(['2', later]);
  later.fire('click');
  expect([marked(), page.activeElement]).toEqual(['3', earlier]);
});

it('keeps the past open when the arrow reaches the first move and is off before its own press goes up', () => {
  const { earlier, scroll, marked } = match([true, false]);
  earlier.fire('click');
  expect([earlier.disabled, scroll.open, scroll.looking, marked()]).toEqual([true, true, true, '1']);
});

it('marks only a piece that you lost, and gives a long line two rows', () => {
  const { state, scroll, foe, mine } = match([true, false]);
  state.turns = state.turns.map(turn => ({ ...turn, words: 'Rook captures Queen' })); scroll.update();
  expect(foe.querySelectorAll('b').map(part => part.textContent)).toEqual(['Queen']);
  expect(mine.querySelectorAll('b')).toEqual([]);
  expect([foe.textContent, mine.textContent]).toEqual(['Rook captures Queen', 'Rook captures Queen']);
  expect(foe.named('scroll-words').dataset.long).toBe('');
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
  state.ready = false; scroll.update(); // the turn ended by time: the game draws its own board
  expect(scroll.looking).toBe(false);
  expect(host.home).not.toHaveBeenCalled();
});

it('reads each row as it was played, and starts a new row when a side plays twice', () => {
  const places = (sides: boolean[]) => match(sides).moves().map(move => move.style.gridArea);
  expect(places([true, false, true, false])).toEqual(['1 / 1', '1 / 2', '2 / 1', '2 / 2']);
  expect(places([false, true, false])).toEqual(['1 / 1', '1 / 2', '2 / 1']); // the rival began
  expect(places([true, false, false, true])).toEqual(['1 / 1', '1 / 2', '2 / 2', '3 / 1']);
});

it('stands open where the layout has room: nothing to open or close, and a move still shows the past', () => {
  const { scroll, root, foe, log, moves, host, marked, screen } = match();
  scroll.stand(true);
  expect([scroll.open, log.inert, foe.disabled]).toEqual([false, false, true]);
  root.fire('click');
  expect([scroll.open, screen.hasAttribute('data-scroll-open')]).toEqual([false, false]);
  moves()[0].fire('click');
  expect([scroll.looking, marked()]).toEqual([true, '1']);
  log.fire('click');
  expect([scroll.looking, marked()]).toEqual([false, '4']);
  root.fire('keydown', 'ArrowUp');
  expect(host.show).toHaveBeenLastCalledWith(3);
  root.fire('keydown', 'Escape');
  expect(host.home).toHaveBeenCalledTimes(2);
  scroll.stand(false);
  expect(log.inert).toBe(true);
});

it('offers Replay only at the newest moment, and closes the log for it', () => {
  const m = match(), replay = m.root.named('scroll-replay'), play = vi.fn();
  expect(replay.hidden).toBe(true);
  m.state.replay = play; m.scroll.update();
  expect(replay.hidden).toBe(false);
  m.toggle.fire('click'); m.moves()[0].fire('click');
  expect(replay.hidden).toBe(true);
  m.moves()[3].fire('click'); replay.fire('click');
  expect([play.mock.calls.length, m.scroll.open]).toEqual([1, false]);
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
