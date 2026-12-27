import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let mounted = true;
const waitTick = () => new Promise(resolve => setTimeout(resolve, 0));

class MockNode {
  className = '';
  textContent = '';
  type = '';
  tabIndex = 0;
  get isConnected() { return mounted; }
  children: MockNode[] = [];
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  listeners = new Map<string, ((event: unknown) => void)[]>();
  replacedWith?: MockNode;
  classList = {
    add: (...names: string[]) => {
      this.className = `${this.className} ${names.join(' ')}`.trim();
    },
    contains: (name: string) => this.className.split(/\s+/).includes(name),
  };
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  remove() {}
  append(...nodes: (MockNode | string)[]) {
    this.children.push(...nodes.filter((n): n is MockNode => n instanceof MockNode));
  }
  replaceChildren(...nodes: MockNode[]) { this.children = nodes; }
  replaceWith(node: MockNode) { this.replacedWith = node; }
  addEventListener(type: string, fn: (event: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  querySelector(selector: string): MockNode | null {
    if (selector === '[data-button-label]') return this.findAll(n => 'buttonLabel' in n.dataset)[0] ?? null;
    if (selector === '.kd-reason') return this.findAll(n => n.classList.contains('kd-reason'))[0] ?? null;
    return null;
  }
  matches() { return false; }
  closest() { return null; }
  click() {
    for (const fn of this.listeners.get('click') ?? []) fn({ preventDefault() {}, stopImmediatePropagation() {} });
  }
  findAll(pred: (n: MockNode) => boolean): MockNode[] {
    const out: MockNode[] = pred(this) ? [this] : [];
    for (const c of this.children) out.push(...c.findAll(pred));
    return out;
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('document', {
    createElement: () => new MockNode(),
    createElementNS: () => new MockNode(),
    querySelectorAll: () => [],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('./field-guide/page');
});

it('keeps a usable Back button while loading and when the Guide chunk fails offline', async () => {
  const loader = vi.fn().mockRejectedValue(new Error('offline')), reload = vi.fn();
  vi.doMock('./field-guide/page', () => loader());
  vi.stubGlobal('location', { reload });

  const { guidePage } = await import('./guide-host');
  const onBack = vi.fn();
  const host = guidePage(undefined, undefined, () => {}, () => {}, { backLabel: 'Home', onBack }) as unknown as MockNode;

  // Loading state exposes the Back button right away.
  const backLoading = host.findAll(n => n.classList.contains('guide-back'));
  expect(backLoading).toHaveLength(1);
  expect(backLoading[0].getAttribute('aria-label')).toBe('Back to Home');
  backLoading[0].click();
  expect(onBack).toHaveBeenCalledTimes(1);

  // Failed dynamic import (offline / dropped network) preserves the Back button beside Try again.
  await waitTick();
  const status = host.findAll(n => n.getAttribute('role') === 'status');
  expect(status[0].textContent).toBe('The Guide could not open.');
  const backOffline = host.findAll(n => n.classList.contains('guide-back'));
  expect(backOffline).toHaveLength(1);
  backOffline[0].click();
  expect(onBack).toHaveBeenCalledTimes(2);

  // This page keeps the failure (no script in Safari, no styles elsewhere), so the next try loads the page again.
  expect(reload).not.toHaveBeenCalled();
  const buttons = host.findAll(n => n.classList.contains('kd-button'));
  const retry = buttons.find(b => !b.classList.contains('guide-back'));
  expect(retry).toBeDefined();
  retry!.click();
  await waitTick();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(loader).toHaveBeenCalledTimes(1);
});

it('never loads the page again over a match or a puzzle: the rules come without the demos', async () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  vi.doMock('./field-guide/page', () => Promise.reject(new Error('gone')));
  const { guidePage } = await import('./guide-host');
  const host = guidePage(undefined, undefined, () => {}, () => {}, { backLabel: 'Game' }) as unknown as MockNode;
  host.closest = () => new MockNode() as never;
  await waitTick();
  expect(host.findAll(n => n.className === 'guide-rule-copy')).toHaveLength(1);
  // Only the way back to the match: a second try could not give the demos here.
  expect(host.findAll(n => n.classList.contains('kd-button')).every(n => n.classList.contains('guide-back'))).toBe(true);
  expect(reload).not.toHaveBeenCalled();
});

it('a second visit after a dropped line loads the page again by itself', async () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  vi.doMock('./field-guide/page', () => Promise.reject(new Error('gone')));
  const { guidePage } = await import('./guide-host');
  guidePage(undefined, undefined, () => {}, () => {}, { backLabel: 'Home' });
  await waitTick();
  expect(reload).not.toHaveBeenCalled();
  // The new Guide starts to load before it stands on the page.
  mounted = false;
  guidePage(undefined, undefined, () => {}, () => {}, { backLabel: 'Home' });
  mounted = true;
  await waitTick();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('the offline Guide gives the rules of the game that is played, not old numbers', async () => {
  vi.doMock('./field-guide/page', () => Promise.reject(new Error('offline')));
  vi.stubGlobal('navigator', { onLine: false });
  const [{ guidePage, plainRule }, { learningEntry }, { GameRules }, { gameConfig }, { KINGS, LETTERS }] = await Promise.all([
    import('./guide-host'), import('./learning'), import('../../game-rules'), import('../../rules/game-config'), import('../../rules/engine')]);
  const play = new GameRules(gameConfig('play').rules('both', [null, null], [[], []]));
  const host = guidePage(undefined, undefined, () => {}, () => {}, { backLabel: 'Home' }) as unknown as MockNode;
  await waitTick();
  const picker = host.findAll(n => n.attrs.get('aria-label') === 'Guide topic')[0] as MockNode & { value: string };
  const line = host.findAll(n => n.attrs.get('aria-live') === 'polite')[0], kind = host.findAll(n => /Always|use|King|Power|Card/.test(n.textContent) && !n.children.length);
  expect(picker).toBeTruthy(); expect(kind.length).toBeGreaterThan(0);
  for (const id of Object.values(KINGS).flat()) {
    picker.value = 'power/' + id;
    for (const change of picker.listeners.get('change')!) change({});
    expect(line.textContent, id).toBe(plainRule(learningEntry({ kind: 'power', id }, play)));
  }
  // The words of the game: no "step", "rank" or "take", a capital for each piece, a digit for each distance.
  for (let type = 1; type <= 12; type++) {
    picker.value = 'piece/' + LETTERS[type];
    for (const change of picker.listeners.get('change')!) change({});
    expect(line.textContent, LETTERS[type]).toMatch(/^[A-Z].{20,}\.$/);
    expect(line.textContent, LETTERS[type]).not.toMatch(/\b(steps?|rank|takes?|taken|king|queen|guard|one square|two squares|its own)\b/);
  }
});

it('hears a Guide that cannot load while it warms up', async () => {
  const lost = vi.fn(); process.on('unhandledRejection', lost);
  vi.doMock('./field-guide/page', () => Promise.reject(new Error('offline')));
  const { warmGuide } = await import('./guide-host'); warmGuide(); await waitTick(); await waitTick();
  process.off('unhandledRejection', lost); expect(lost).not.toHaveBeenCalled();
  // In the build a second function of `then` stands inside the loader of the style file, and never hears that file fail. `catch` stays outside.
  expect(readFileSync(new URL('./guide-host.ts', import.meta.url), 'utf8')).not.toMatch(/import\('\.\/field-guide\/page'\)\.then/);
});
