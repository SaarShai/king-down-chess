import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { endsOpening } from './path';

// The exercise screen's real advance() and the words of its buttons, without its drawings.
const file = new URL('./practice.ts', import.meta.url), source = readFileSync(file, 'utf8');
const outer = parseSync(file.pathname, source).program.body.map((node: any) => node.declaration ?? node).find((node: any) => node.id?.name === 'practice') as any;
const advance = outer.body.body.find((node: any) => node.type === 'FunctionDeclaration' && node.id.name === 'advance');

function press(index: number, origin: 'play' | 'learn', bot = true) {
  const host = { bot: bot ? vi.fn() : undefined, home: vi.fn(), next: vi.fn() }, open = vi.fn();
  const scope: any = { closed: false, hold: undefined, origin, endsOpening, host, open, initial: 1, storedTrail: () => null, extra: 1, round: { index }, SealRound: class { constructor(public index: number) {} } };
  runInNewContext(transformSync(file.pathname, source.slice(advance.start, advance.end)).code + '\nadvance();', scope);
  return { battle: host.bot?.mock.calls.length ?? 0, home: host.home.mock.calls.length, next: host.next.mock.calls.length, opened: open.mock.calls.length ? scope.round.index : null };
}

it('leads from Play through exercise 1 and 2 into the battle, never to exercise 3', () => {
  expect(press(0, 'play')).toEqual({ battle: 0, home: 0, next: 0, opened: 1 });
  expect(press(1, 'play')).toEqual({ battle: 1, home: 0, next: 0, opened: null });
  expect(press(1, 'play', false)).toEqual({ battle: 0, home: 1, next: 0, opened: null });
});

it('keeps exercise 3 in Learn, after exercise 2', () => {
  expect(press(1, 'learn')).toEqual({ battle: 0, home: 0, next: 0, opened: 2 });
  expect(press(2, 'learn')).toEqual({ battle: 0, home: 0, next: 1, opened: null });
});

it('names where Skip and the last button go', () => {
  expect(source).toContain("if (skip) { back.setAttribute('aria-label', 'Skip to the battle');");
  expect(source).toContain("next.replaceChildren(host.bot ? 'Fight the Shadow King' : 'Home', mark('next'))");
});
