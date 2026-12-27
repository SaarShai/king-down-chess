import { afterEach, beforeEach, expect, it, vi } from 'vitest';

class MockStyle {
  private map = new Map<string, string>();
  transform = '';
  opacity = '';
  translate = '';
  setProperty(k: string, v: string) { this.map.set(k, v); }
  removeProperty(k: string) {
    this.map.delete(k);
    if (k === 'transform') this.transform = '';
    if (k === 'opacity') this.opacity = '';
    if (k === 'translate') this.translate = '';
  }
  getPropertyValue(k: string) {
    if (k === '--dur-reduced-in') return '120ms';
    if (k === '--dur-sheet-in') return '220ms';
    if (k === '--motion-strength') return '2';
    return this.map.get(k) ?? '';
  }
}

class MockNode {
  tagName: string;
  className = '';
  private ownText = '';
  /** As in a page: the words of a node are its own and those of its children. */
  get textContent(): string { return this.ownText + this.children.map(child => child.textContent ?? '').join(''); }
  set textContent(value: string) { this.ownText = value; this.children = []; }
  type = '';
  id = '';
  tabIndex = 0;
  hidden = false;
  inert = false;
  open = false;
  isConnected = true;
  src = '';
  alt = '';
  scrollTop = 0;
  clientHeight = 400;
  rect = { left: 10, top: 10, right: 110, bottom: 110, width: 100, height: 100 };
  parentElement: MockNode | null = null;
  children: MockNode[] = [];
  dataset: Record<string, string> = {};
  style = new MockStyle();
  attrs = new Map<string, string>();
  listeners = new Map<string, ((event: any) => void)[]>();
  classList = {
    add: (...names: string[]) => {
      const next = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const n of names) next.add(n);
      this.className = [...next].join(' ');
    },
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    toggle: (name: string, force?: boolean) => {
      const has = this.classList.contains(name);
      if (force ?? !has) this.classList.add(name);
      else this.className = this.className.split(/\s+/).filter(c => c && c !== name).join(' ');
    },
  };
  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild(): MockNode | null { return this.children.at(-1) ?? null; }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
    if (k === 'class') this.className = String(v);
    if (k === 'role') this.attrs.set('role', String(v));
  }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  toggleAttribute(k: string, on = !this.attrs.has(k)) { if (on) this.attrs.set(k, ''); else this.attrs.delete(k); return on; }
  append(...nodes: (MockNode | string)[]) {
    for (const n of nodes) if (n instanceof MockNode) { n.parentElement = this; this.children.push(n); }
  }
  prepend(...nodes: (MockNode | string)[]) {
    const items = nodes.filter((n): n is MockNode => n instanceof MockNode);
    for (const n of items) n.parentElement = this;
    this.children.unshift(...items);
  }
  before(...nodes: MockNode[]) {
    const row = this.parentElement!;
    for (const n of nodes) n.parentElement = row;
    row.children.splice(row.children.indexOf(this), 0, ...nodes);
  }
  replaceChildren(...nodes: (MockNode | string)[]) {
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(c => c !== this);
    this.parentElement = null;
  }
  addEventListener(type: string, fn: (event: any) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  dispatchEvent(event: any) {
    event.target ??= this;
    event.currentTarget = this;
    event.preventDefault ??= () => { event.defaultPrevented = true; };
    event.stopPropagation ??= () => {};
    let node: MockNode | null = this;
    while (node) {
      for (const fn of node.listeners.get(event.type) ?? []) fn(event);
      if (!event.bubbles) break;
      node = node.parentElement;
    }
    return !event.defaultPrevented;
  }
  click() { this.dispatchEvent({ type: 'click', bubbles: true, detail: 0, clientX: 0, clientY: 0 }); }
  focus() { (globalThis.document as any).activeElement = this; }
  showModal() { this.open = true; }
  scrollIntoView() {}
  scrollTo() {}
  close() { this.open = false; }
  setPointerCapture() {}
  getBoundingClientRect() { return this.rect; }
  contains(node: MockNode | null) {
    for (let cur = node; cur; cur = cur.parentElement) if (cur === this) return true;
    return false;
  }
  matches(selector: string) {
    return selector.split(',').map(s => s.trim()).some(part => {
      if (part === 'button') return this.tagName === 'BUTTON';
      if (part === 'legend') return this.tagName === 'LEGEND';
      if (part === '[tabindex]') return this.attrs.has('tabindex') || this.tabIndex !== 0;
      if (part === '[hidden]') return this.hidden;
      if (part === '[inert]') return this.inert;
      if (part === '[data-button-label]') return 'buttonLabel' in this.dataset;
      if (part === '[aria-checked="true"]') return this.getAttribute('aria-checked') === 'true';
      if (part === '[role="radio"][aria-checked="true"]') return this.getAttribute('role') === 'radio' && this.getAttribute('aria-checked') === 'true';
      if (part === '[role="radio"]') return this.getAttribute('role') === 'radio';
      const df = part.match(/^\[data-focus="(.+)"\]$/);
      if (df) return this.dataset.focus === df[1];
      if (part.startsWith('.')) return this.classList.contains(part.slice(1));
      return false;
    });
  }
  closest(selector: string): MockNode | null {
    for (let cur: MockNode | null = this; cur; cur = cur.parentElement) if (cur.matches(selector)) return cur;
    return null;
  }
  querySelector(selector: string): MockNode | null { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector: string): MockNode[] {
    const out: MockNode[] = [];
    for (const c of this.children) {
      if (c.matches(selector)) out.push(c);
      out.push(...c.querySelectorAll(selector));
    }
    return out;
  }
}

let frameId = 0;
const frames = new Map<number, (time: number) => void>();

function installDom() {
  frames.clear();
  const root = new MockNode('html');
  const doc = {
    documentElement: root,
    activeElement: null as MockNode | null,
    createElement: (tag: string) => new MockNode(tag),
    createElementNS: (_ns: string, tag: string) => new MockNode(tag),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const win = {
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('location', { search: '', href: 'https://kingdown.test/next.html' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('getComputedStyle', () => root.style);
  vi.stubGlobal('matchMedia', win.matchMedia);
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
    const id = ++frameId;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  vi.stubGlobal('CustomEvent', class MockCustomEvent {
    type: string; bubbles: boolean; detail: unknown; defaultPrevented = false;
    constructor(type: string, init?: { bubbles?: boolean; detail?: unknown }) {
      this.type = type; this.bubbles = !!init?.bubbles; this.detail = init?.detail;
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() {}
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  vi.stubGlobal('HTMLDialogElement', undefined);
}

beforeEach(() => {
  vi.resetModules();
  installDom();
});

afterEach(() => vi.unstubAllGlobals());

it('dismissSheet ignores drag-to-backdrop and still closes on zero-rect programmatic clicks', async () => {
  const { dismissSheet } = await import('./menus');
  const dialog = new MockNode('dialog') as unknown as HTMLDialogElement & MockNode;
  dialog.rect = { left: 100, top: 100, right: 300, bottom: 300, width: 200, height: 200 };
  let closed = 0;
  dismissSheet(dialog, () => { closed++; });

  // Drag starting inside box (150, 150) and ending on backdrop (10, 10) must not close.
  dialog.dispatchEvent({ type: 'pointerdown', clientX: 150, clientY: 150 });
  dialog.dispatchEvent({ type: 'click', detail: 1, clientX: 10, clientY: 10 });
  expect(closed).toBe(0);

  // Genuine pointer tap on backdrop (10, 10) closes.
  dialog.dispatchEvent({ type: 'pointerdown', clientX: 10, clientY: 10 });
  dialog.dispatchEvent({ type: 'click', detail: 1, clientX: 10, clientY: 10 });
  expect(closed).toBe(1);

  // Programmatic click in layout-less zero-rect environment closes.
  dialog.rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  dialog.click();
  expect(closed).toBe(2);
});

async function makePanel(overrides: Record<string, unknown> = {}) {
  const { createDraft } = await import('./new-game');
  const { newGamePanel } = await import('./setup-table');
  const views: (() => void)[] = [];
  const data = {
    next: createDraft({ setup: 'both', level: 'casual', sideChoice: 'light' }),
    opponent: 'person' as const,
    remember: vi.fn(),
    replacement: () => undefined,
    openView: vi.fn((show: () => void) => { views.push(show); show(); }),
    backView: vi.fn(() => false),
    people: vi.fn(async () => ({
      me: () => null,
      possibleWays: () => ['email'],
      ways: async () => ['email'],
      requestCode: async () => ({}),
      verifyCode: async () => ({ handle: 'saar' }),
      setHandle: async () => ({}),
      friendGames: async () => [],
      search: async () => [],
      invite: async () => {},
      createLink: async () => 'https://kingdown.test/j/1',
      toast: () => {},
      privacy: 'https://kingdown.test/privacy.html',
      terms: 'https://kingdown.test/terms.html',
    })),
    onInvite: vi.fn(),
    onStart: vi.fn(async () => {}),
    onClose: vi.fn(),
    ...overrides,
  };
  const art = { figure: () => new MockNode('img') as any, symbol: () => '', card: () => new MockNode('img') as any };
  const panel = newGamePanel(data as any, art);
  const root = panel.element as unknown as MockNode;
  return { panel, root, data, views };
}

it('blocks starting people while closing and excludes people when catching a Back close', async () => {
  const { panel, root, data } = await makePanel();
  panel.open(new MockNode('button') as any);

  // Open cards choice sheet, then start closing it.
  root.querySelector('[data-focus="cards"]')!.click();
  const body = root.querySelector('.setup-body')!;
  expect(body.inert).toBe(true);
  root.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });

  // Clicking invite-link during close animation must not deadlock closing/inert.
  root.querySelector('[data-focus="invite-link"]')!.click();
  await Promise.resolve();
  expect(data.people).not.toHaveBeenCalled();

  // Finish the close animation and confirm panel unlocks cleanly.
  for (let i = 0, t = 0; i < 60 && frames.size; i++) {
    const next = [...frames.entries()]; frames.clear();
    for (const [, cb] of next) cb(t += 16);
  }
  expect(body.inert).toBe(false);

  // Open people normally, press Back (back() while depth=0), then catch panelHead mid-close.
  root.querySelector('[data-focus="invite-link"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.setup-sheet')!.dataset.choice).toBe('people'));
  const openCallsBefore = data.openView.mock.calls.length;
  expect(panel.back()).toBe(true);
  const panelHead = root.querySelector('.panel-head')!;
  panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 1, button: 0, clientY: 100, timeStamp: 100 });
  expect(data.openView).toHaveBeenCalledTimes(openCallsBefore);
});

it('starts close animation immediately on swipe and handles pre-popstate catch cleanly', async () => {
  let backCalls = 0;
  const { panel, root, data } = await makePanel({
    opponent: 'computer',
    backView: vi.fn(() => { backCalls++; return true; }),
  });
  panel.open(new MockNode('button') as any);
  root.querySelector('[data-focus="king"]')!.click();

  // Finish opening spring so offset rests at 0.
  for (let i = 0, t = 0; i < 80 && frames.size; i++) {
    const next = [...frames.entries()]; frames.clear();
    for (const [, cb] of next) cb(t += 16);
  }

  const body = root.querySelector('.setup-body')!;
  const panelHead = root.querySelector('.panel-head')!;
  // Fast downward flick triggers backView(true), yet closing starts immediately even before popstate arrives.
  panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 1, button: 0, clientY: 100, timeStamp: 1000 });
  panelHead.dispatchEvent({ type: 'pointermove', pointerId: 1, clientY: 180, timeStamp: 1030 });
  panelHead.dispatchEvent({ type: 'pointerup', pointerId: 1, clientY: 220, timeStamp: 1050 });
  expect(backCalls).toBe(1);

  // Run frames without popstate ever arriving (e.g., cancelled Back): sheet still completes close cleanly.
  for (let i = 0, t = 1050; i < 80 && frames.size; i++) {
    const next = [...frames.entries()]; frames.clear();
    for (const [, cb] of next) cb(t += 16);
  }
  expect(body.inert).toBe(false);

  // Now catch a dismiss swipe BEFORE delayed popstate runs; delayed popstate must not close the caught sheet.
  root.querySelector('[data-focus="king"]')!.click();
  for (let i = 0, t = 2000; i < 80 && frames.size; i++) {
    const next = [...frames.entries()]; frames.clear();
    for (const [, cb] of next) cb(t += 16);
  }
  panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 2, button: 0, clientY: 100, timeStamp: 3000 });
  panelHead.dispatchEvent({ type: 'pointermove', pointerId: 2, clientY: 180, timeStamp: 3030 });
  panelHead.dispatchEvent({ type: 'pointerup', pointerId: 2, clientY: 220, timeStamp: 3050 });
  const openBeforeCatch = data.openView.mock.calls.length;
  panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 3, button: 0, clientY: 230, timeStamp: 3060 });
  expect(panel.back()).toBe(true);
  expect(root.querySelector('.setup-sheet')!.dataset.choice).toBe('king');
  expect(body.inert).toBe(true);
  expect(data.openView.mock.calls.length).toBe(openBeforeCatch + 1);

  // A second pointer while dragging must be ignored; lostpointercapture on the active pointer settles back to rest.
  panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 4, button: 0, clientY: 100, timeStamp: 3100 });
  panelHead.dispatchEvent({ type: 'lostpointercapture', pointerId: 4, clientY: 0, timeStamp: 3110 });
  panelHead.dispatchEvent({ type: 'pointermove', pointerId: 3, clientY: 280, timeStamp: 3120 });
  panelHead.dispatchEvent({ type: 'lostpointercapture', pointerId: 3, clientY: 0, timeStamp: 3130 });
  for (let i = 0, t = 3130; i < 80 && frames.size; i++) {
    const next = [...frames.entries()]; frames.clear();
    for (const [, cb] of next) cb(t += 16);
  }
  expect(root.querySelector('.setup-sheet')!.style.transform).toBe('');
});

it('does not leak pendingBack after a swipe dismiss under reduced motion', async () => {
  const { setFxMotion } = await import('./fx');
  let backCalls = 0;
  const { panel, root } = await makePanel({
    opponent: 'computer',
    backView: vi.fn(() => { backCalls++; return true; }),
  });
  panel.open(new MockNode('button') as any);
  const body = root.querySelector('.setup-body')!;
  const panelHead = root.querySelector('.panel-head')!;

  setFxMotion('normal', true);
  try {
    root.querySelector('[data-focus="king"]')!.click();
    expect(body.inert).toBe(true);
    // Swipe down cleanly closes synchronously under reduced motion and triggers backView once.
    panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 1, button: 0, clientY: 100, timeStamp: 100 });
    panelHead.dispatchEvent({ type: 'pointermove', pointerId: 1, clientY: 320, timeStamp: 130 });
    panelHead.dispatchEvent({ type: 'pointerup', pointerId: 1, clientY: 320, timeStamp: 150 });
    expect(backCalls).toBe(1);
    expect(body.inert).toBe(false);

    // Delayed popstate sees choice already closed, and subsequent Escape still calls backView(true).
    expect(panel.back()).toBe(false);
    root.querySelector('[data-focus="king"]')!.click();
    root.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    expect(backCalls).toBe(2);
    expect(panel.back()).toBe(true);
  } finally {
    setFxMotion('normal', false);
  }

  // Catching a sheet mid fade-in clears opacity on both panel and scrim cleanly.
  root.querySelector('[data-focus="king"]')!.click();
  const sheetEl = root.querySelector('.setup-sheet')!;
  const scrimEl = root.querySelector('.setup-scrim')!;
  expect(sheetEl.style.opacity).toBe('0');
  panelHead.dispatchEvent({ type: 'pointerdown', pointerId: 9, button: 0, clientY: 100, timeStamp: 4000 });
  expect(sheetEl.style.opacity).toBe('');
  expect(scrimEl.style.opacity).toBe('');
  panelHead.dispatchEvent({ type: 'pointerup', pointerId: 9, clientY: 100, timeStamp: 4020 });
});

it('the powers and the cards have independent switches in the fold of a Bot game', async () => {
  const { createDraft } = await import('./new-game');
  const next = createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' });
  const { panel, root } = await makePanel({ opponent: 'computer', next });
  panel.open(new MockNode('button') as any);
  const table = root.querySelector('.setup-table')!;
  expect(table.dataset.setup).toBe('pieces');
  expect(root.querySelector('[data-focus="fold"]')).toBeNull();
  root.querySelector('[data-focus="powers-switch"]')!.click();
  root.querySelector('[data-focus="cards-switch"]')!.click();
  expect(table.dataset.setup).toBe('both');
  expect(root.querySelector('.setup-cards-name')!.textContent).toBe('Cards');
  const powers = root.querySelector('[data-focus="powers-switch"]')!;
  expect(powers.getAttribute('aria-checked')).toBe('true');
  expect(root.querySelector('[data-focus="cards-switch"]')!.getAttribute('aria-checked')).toBe('true');
  powers.click();
  expect(table.dataset.setup).toBe('cards');
  root.querySelector('[data-focus="cards-switch"]')!.click();
  expect(table.dataset.setup).toBe('pieces');
});

it('the setup table names each seat, says which row both sides get, and says when cards change a chosen king', async () => {
  const { createDraft } = await import('./new-game');
  const { FIRST_DEAL } = await import('../../first-deal');
  const { DEFAULT_OPTIONS, firstArmy } = await import('./new-game');
  const frost = { king: 'Frost', power: 'Freeze' } as const;
  const next = createDraft({ setup: 'powers', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, king: { king: 'Spirit', power: 'Mercy' }, opponentKing: frost } });
  vi.stubGlobal('location', { search: '?custom=1', href: 'https://kingdown.test/next.html?custom=1' });
  const { panel, root } = await makePanel({ opponent: 'computer', next });
  panel.open(new MockNode('button') as any);
  const summary = root.querySelector('.setup-summary')!, change = root.querySelector('.king-change')!;
  // Two kings face to face, each named, each with Change king.
  expect(root.querySelector('[data-focus="king"]')!.getAttribute('aria-label')).toBe('You (White). Change king');
  expect(root.querySelector('[data-focus="opponent"]')!.getAttribute('aria-label')).toBe('Frost King (Black). Change king');
  expect(root.querySelector('[data-focus="cards"]')!.getAttribute('aria-label')).toBe('Edit cards');
  expect(summary.textContent).toBe('Same random lineup');
  expect(change.children).toHaveLength(0);
  // Each sentence is its own span, so a narrow page breaks the line between them.
  const said = (line: MockNode) => line.children.map(part => part.textContent).join(' ');
  const cards = () => root.querySelector('[data-focus="cards-switch"]')!.click();
  cards();
  expect(said(change)).toMatch(/^The Frost King cannot use cards\. You face the (Shadow|Spirit|Earth) King\.$/);
  cards();
  expect(change.children).toHaveLength(0);

  // Both choices can go at one time. The taught first army is not random.
  const both = firstArmy(createDraft({ setup: 'both', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, king: frost, opponentKing: frost } }), true);
  expect(both.back).toBe(FIRST_DEAL);
  const taught = await makePanel({ opponent: 'computer', next: both }), second = taught.root;
  taught.panel.open(new MockNode('button') as any);
  expect(second.querySelector('.setup-summary')!.textContent).toBe('Same lineup');
  expect(said(second.querySelector('.king-change')!)).toMatch(/^Neither king can use cards\. You are the .+ King and face the .+ King\.$/);
});

it('offers the short battle in New game only while clock, powers and cards are off, because it has none of them', async () => {
  const { FIRST_BATTLE } = await import('./first/battle');
  const chosen = await makePanel({ opponent: 'computer' });
  chosen.panel.open(new MockNode('button') as any);
  expect(chosen.root.querySelector('[data-focus="battle"]')).toBeNull();
  const { createDraft } = await import('./new-game');
  const { panel, root, data } = await makePanel({ opponent: 'computer', next: createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' }) });
  panel.open(new MockNode('button') as any);
  root.querySelector('[data-focus="battle"]')!.click();
  await vi.waitFor(() => expect(data.onStart).toHaveBeenCalledOnce());
  expect((data.onStart.mock.calls as any)[0][0].fen).toBe(FIRST_BATTLE.fen);
  const friend = await makePanel();
  friend.panel.open(new MockNode('button') as any);
  expect(friend.root.querySelector('[data-focus="battle"]')).toBeNull();
});

it('New game keeps the row under the switches when its content changes, so nothing moves under the finger', async () => {
  const { createDraft } = await import('./new-game');
  const { panel, root } = await makePanel({ opponent: 'computer', next: createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' }) });
  panel.open(new MockNode('button') as any);
  const row = root.querySelector('.setup-links')!, kept = () => [row.getAttribute('data-keep') != null, !!row.hidden, row.children.length];
  expect(kept()).toEqual([true, false, 1]);
  root.querySelector('[data-focus="powers-switch"]')!.click();
  expect(kept()).toEqual([true, false, 0]);
  // The four cards of the deal take the same room in its place.
  root.querySelector('[data-focus="cards-switch"]')!.click();
  expect(kept()).toEqual([false, true, 0]);
  expect(root.querySelector('.setup-card-strip')).not.toBeNull();
});

it('New game keeps the room of a power that is off, marks your present king in the picker and closes it with one X', async () => {
  const { createDraft, DEFAULT_OPTIONS } = await import('./new-game');
  const flame = { king: 'Flame', power: 'Strike' } as const;
  const { panel, root } = await makePanel({ opponent: 'computer', next: createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, king: flame } }) });
  panel.open(new MockNode('button') as any);
  const power = () => root.querySelector('.setup-seat-power')!;
  expect(power().getAttribute('aria-hidden')).toBe('true');
  // The whole sentence of the clock is spoken. The short rule is drawn, and its line stands there with Off too: nothing moves the switches.
  expect(root.querySelector('.speed-line')!.className).toContain('kd-sr');
  expect(root.querySelector('.speed-rule')!.getAttribute('aria-hidden')).toBe('true');
  // With Powers off every king plays the same: there is nothing to choose. With Powers on the Flame King that waited is back.
  expect(root.querySelector('[data-focus="king"]')).toBeNull();
  root.querySelector('[data-focus="powers-switch"]')!.click();
  root.querySelector('[data-focus="king"]')!.click();
  expect(root.querySelectorAll('.king-choice').filter(choice => choice.getAttribute('aria-pressed') === 'true').map(choice => choice.dataset.king)).toEqual(['Flame']);
  const buttons = root.querySelectorAll('button').filter(button => ['Done', 'Close'].includes(button.getAttribute('aria-label') ?? button.textContent));
  expect(buttons.filter(button => button.classList.contains('kd-x'))).toHaveLength(1);
  expect(buttons.some(button => button.textContent === 'Done')).toBe(false);
});

it.each(['friend', 'link'])('uses the switched draft for a painted %s invitation', async kind => {
  const chooser = await import('./hall/friend-choice');
  vi.spyOn(await import('./hall/friend-page'), 'connectedPage').mockResolvedValue(chooser);
  vi.spyOn(await import('../people/friends'), 'friendsOn').mockReturnValue(true);
  vi.spyOn(await import('../motion/play'), 'pixel').mockReturnValue(true);
  const opened = vi.spyOn(chooser, 'chooseFriend').mockResolvedValue({ leave() {}, element: document.createElement('section') });
  vi.spyOn(await import('../people/screens/person'), 'sendPersonLink').mockImplementation(async (_sheet, host, rules) => { await host.createLink(rules); });
  const invite = vi.fn(async () => {}), createLink = vi.fn(async () => 'https://kingdown.test/j');
  try {
    const { panel, data } = await makePanel({ people: async () => ({ friends: {}, me: () => ({ handle: 'ana' }), invite, createLink }) });
    panel.open(document.createElement('button'));
    await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
    const [, host, rules, actions] = opened.mock.calls[0];
    expect(rules).toBe('both');
    expect(actions.change('powers', false)).toBe('cards');
    expect(actions.change('cards', false)).toBe('pieces');
    const next = actions.change('powers', true);
    expect(next).toBe('powers');
    expect(invite).not.toHaveBeenCalled(); expect(createLink).not.toHaveBeenCalled();
    if (kind === 'friend') {
      await host.invite({ user_id: 'ben' }, next);
      expect(invite).toHaveBeenCalledWith({ user_id: 'ben' }, 'powers', expect.any(Object), expect.any(Function));
    } else {
      actions.link();
      await vi.waitFor(() => expect(createLink).toHaveBeenCalledWith('powers', expect.any(Object), expect.any(Function)));
    }
    expect(data.onInvite).toHaveBeenCalledWith(expect.objectContaining({ setup: 'powers' }));
  } finally { vi.restoreAllMocks(); }
});
