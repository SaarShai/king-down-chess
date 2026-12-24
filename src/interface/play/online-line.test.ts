import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineFailedLine } from './saved';
import { panelText } from './texts';

// Home and the Friend panel share this line: blocked site data, not the connection, stops online play.
describe('onlineFailedLine', () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
  const blocked = () => ({ getItem() { throw new DOMException('denied', 'SecurityError'); }, setItem() { throw new DOMException('denied', 'SecurityError'); } });
  it('blames the connection when storage works', () => {
    vi.stubGlobal('localStorage', store()); vi.stubGlobal('sessionStorage', store());
    expect(onlineFailedLine()).toBe(panelText.onlineFailed);
  });
  it('names site data when local storage is blocked', () => {
    vi.stubGlobal('localStorage', blocked()); vi.stubGlobal('sessionStorage', store());
    expect(onlineFailedLine()).toBe(panelText.siteData);
  });
  it('names site data when only session storage is blocked', () => {
    vi.stubGlobal('localStorage', store()); vi.stubGlobal('sessionStorage', blocked());
    expect(onlineFailedLine()).toBe(panelText.siteData);
  });
});
