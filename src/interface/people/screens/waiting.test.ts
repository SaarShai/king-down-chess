import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { waitingActions } from './waiting';

// The page parts that the waiting actions use: text, children, the label of a button and its press.
class Part extends EventTarget {
  children: Part[] = []; dataset: Record<string, string> = {}; attrs = new Map<string, string>(); parent?: Part;
  hidden = false; isConnected = true; className = ''; id = ''; #text = '';
  classList = { add() {}, toggle() {}, contains: () => false };
  get textContent(): string { return this.#text + this.children.map(child => child.textContent).join(''); }
  set textContent(value: string) { this.#text = value; this.children = []; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  removeAttribute(name: string) { this.attrs.delete(name); }
  append(...parts: (Part | string)[]) { for (const part of parts) { if (typeof part === 'string') this.#text += part; else { part.parent = this; this.children.push(part); } } }
  replaceChildren(...parts: Part[]) { this.children = []; this.append(...parts); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  focus() {}
  querySelector(selector: string): Part | null {
    const wanted = (part: Part) => selector === '[data-button-label]' ? 'buttonLabel' in part.dataset : selector === '.kd-reason' && part.className.includes('kd-reason');
    for (const child of this.children) { const found = wanted(child) ? child : child.querySelector(selector); if (found) return found; }
    return null;
  }
}
beforeEach(() => { vi.stubGlobal('document', { createElement: () => new Part(), createElementNS: () => new Part() }); });
afterEach(() => vi.unstubAllGlobals());

it('offers no way back while a cancel has no answer, because the game can still close', async () => {
  const block = new Part(), cancel = vi.fn<() => Promise<boolean | 'pending'>>();
  waitingActions(block as unknown as HTMLElement, { address: 'https://kingdown.test/#join=a', replace: async () => {}, cancel });
  const named = (name: string) => block.children.find(part => part.querySelector('[data-button-label]')?.textContent === name);
  const press = async (name: string) => { named(name)!.dispatchEvent(new Event('click')); await new Promise(done => setTimeout(done, 0)); };
  await press('Cancel match');
  expect(named('Keep match')).toBeTruthy();

  cancel.mockResolvedValueOnce(false);
  await press('Yes, cancel');
  expect(block.textContent).toContain('Could not cancel.');
  expect(named('Keep match'), 'nothing is saved, so the game can stay').toBeTruthy();

  cancel.mockResolvedValueOnce('pending');
  await press('Yes, cancel');
  expect(block.textContent).toContain('The match can still end.');
  expect(named('Keep match')).toBeUndefined();
  await press('Try again');
  expect(cancel).toHaveBeenCalledTimes(3);
});
