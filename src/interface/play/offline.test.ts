import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { offlineShade } from './offline';

const node = (tag: string) => ({ tag, className: '', children: [] as unknown[], parent: undefined as undefined | { children: unknown[] },
  append(child: { parent: unknown }) { child.parent = this; this.children.push(child); },
  remove() { this.parent!.children = this.parent!.children.filter(child => child !== this); },
  querySelector() { return this.children[0] ?? null; },
  marks: new Set<string>(), hasAttribute(name: string) { return this.marks.has(name); }, toggleAttribute(name: string, on: boolean) { if (on) this.marks.add(name); else this.marks.delete(name); } });
afterEach(() => vi.unstubAllGlobals());

it('darkens the match with one shade while the connection is lost', () => {
  vi.stubGlobal('document', { createElement: node });
  const screen = node('div'), match = screen as unknown as HTMLElement;
  offlineShade(match, false); expect(screen.children).toEqual([]);
  offlineShade(match, true); offlineShade(match, true);
  expect((screen.children as ReturnType<typeof node>[]).map(child => child.className)).toEqual(['offline-shade']);
  expect(screen.marks.has('data-offline')).toBe(true);
  offlineShade(match, false); expect([screen.children, screen.marks.size]).toEqual([[], 0]);
});
it('takes no press, leaves the scroll with the words bright, and every match with a person asks it', () => {
  expect(readFileSync('src/interface/play/offline.css', 'utf8')).toMatch(/\.offline-shade \{[^}]*pointer-events: none;[^}]*\}\n.*> \.match-scroll \{ z-index: 21; \}\n[^\n]*\n.*> \.play-reader \{ z-index: 22 !important; \}/);
  expect(readFileSync('src/interface/play/main.ts', 'utf8')).toContain("offlineShade(screen, !ended && net?.connection === 'offline' && !(swordAsked() && hallFits()));");
});
it('gives the page of a wrong address or an old link, and every page behind a link, the same shade', () => {
  expect(readFileSync('src/interface/pixel/opening.css', 'utf8')).toContain('& body:has(.platform-message) { background: linear-gradient(#011118a6 0 0), #011a20 var(--vista)');
  const people = readFileSync('src/interface/pixel/people.css', 'utf8');
  expect(people).toContain('--px-shade: linear-gradient(#011118a6 0 0);');
  // For the phone and for a wider page. An old or a wrong invitation is a notice; a good one keeps the bright valley.
  expect(people.match(/\.people-landing:is\(\[data-state=bad\], \[data-state=ended\]\)\) \{ background: var\(--px-shade\), url/g)).toHaveLength(2);
  expect(readFileSync('src/interface/people/screens/landing.ts', 'utf8')).toContain('element.dataset.state = state.kind;');
});
