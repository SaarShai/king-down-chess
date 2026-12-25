import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const waitTick = () => new Promise(resolve => setTimeout(resolve, 0));

class MockNode {
  className = '';
  textContent = '';
  type = '';
  tabIndex = 0;
  isConnected = true;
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
  const realPage = new MockNode();
  realPage.className = 'field-guide';
  const loader = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ fieldGuide: () => realPage, closeGuidePanel: () => {} });
  vi.doMock('./field-guide/page', () => loader());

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

  // Retrying reloads the Guide chunk when back online.
  const buttons = host.findAll(n => n.classList.contains('kd-button'));
  const retry = buttons.find(b => !b.classList.contains('guide-back'));
  expect(retry).toBeDefined();
  retry!.click();
  await waitTick();
  expect(host.replacedWith).toBe(realPage);
});

it('the offline Guide gives the rules of the game that is played, not old numbers', async () => {
  vi.doMock('./field-guide/page', () => Promise.reject(new Error('offline')));
  vi.stubGlobal('navigator', { onLine: false });
  const [{ guidePage }, { learningEntry }, { GameRules }, { gameConfig }, { KINGS }] = await Promise.all([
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
    expect(line.textContent, id).toBe(learningEntry({ kind: 'power', id }, play).full);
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

it.each([['no sheet', null], ['the empty sheet of WebKit', { cssRules: [] }], ['the closed sheet of Chromium', { get cssRules() { throw new DOMException('closed', 'SecurityError'); } }]])('asks again for a style file that failed, before the Guide opens: %s', async (_, sheet) => {
  const load = vi.fn(async () => ({ fieldGuide: () => new MockNode(), closeGuidePanel: () => {} })); vi.doMock('./field-guide/page', () => load());
  const asked: { onload(): void; onerror(): void; remove(): void }[] = [], head: unknown[] = [];
  const failed = { sheet, remove: vi.fn(), cloneNode: () => ({ remove: vi.fn() }), after: (link: never) => { asked.push(link); } };
  head.push({ sheet: { cssRules: [{}] } }, failed); Object.assign(document, { querySelectorAll: (of: string) => of.endsWith('[href*="/page-"]') ? head : [] }); // the Guide's own file only: a lost file of the look must not shut the Guide
  const { guidePage } = await import('./guide-host'), host = guidePage(undefined, undefined, () => {}, () => {}, { backLabel: 'Home' }) as unknown as MockNode;
  await waitTick(); expect(asked).toHaveLength(1); expect(load).not.toHaveBeenCalled();
  asked[0].onerror(); await waitTick(); expect(host.findAll(n => n.getAttribute('role') === 'status')[0].textContent).toBe('The Guide could not open.');
  host.findAll(n => n.classList.contains('kd-button')).find(b => !b.classList.contains('guide-back'))!.click();
  await waitTick(); expect(asked).toHaveLength(2); asked[1].onload(); await waitTick(); await waitTick();
  expect(failed.remove).toHaveBeenCalled(); expect(host.replacedWith).toBeTruthy();
});
