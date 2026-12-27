import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineHost } from './index';

// Joined review finding 1: with blocked storage the account code threw before the sign-in return was read,
// and the provider's fields (?code=, sb_flow_id, tokens) stayed in the address.
describe('a sign-in return with blocked storage', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  afterEach(() => { vi.unstubAllGlobals(); if (real) Object.defineProperty(globalThis, 'localStorage', real); else delete (globalThis as { localStorage?: unknown }).localStorage; });
  const base = { rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} } as never;
  const at = (href: string) => { const replaceState = vi.fn(); vi.stubGlobal('location', new URL(href)); vi.stubGlobal('history', { state: null, replaceState }); vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); return replaceState; };
  it('clears the return fields from the address before storage throws', () => {
    const replaceState = at('https://kingdown.dev/next.html?try=beast&code=fake&sb_flow_id=abcdefgh#access_token=x');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
    try { onlineHost(base); } catch { /* the caller shows the site-data line */ }
    expect(replaceState).toHaveBeenCalledWith(null, '', '/next.html?try=beast');
  });
  it('leaves a return that can still work alone', () => {
    const replaceState = at('https://kingdown.dev/next.html?code=real&sb_flow_id=abcdefgh');
    const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
    vi.stubGlobal('sessionStorage', store()); // Node 24 has none; the guest seat reads it.
    onlineHost({ ...(base as object), storage: store(), tab: store() } as never);
    expect(replaceState).not.toHaveBeenCalled();
  });
});
