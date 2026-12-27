import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { endsOpening } from './path';
import { NOT_THIS_MOVE } from '../wrong-move';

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

it('says the goal of an exercise, and first the result of the one before it', async () => {
  const open = outer.body.body.find((node: any) => node.type === 'FunctionDeclaration' && node.id.name === 'open');
  const say = async (index: number, origin: 'play' | 'learn', miss = false) => {
    const announce = vi.fn(), scope: any = { missed: false, NOT_THIS_MOVE, extra: undefined, closed: false, initial: 0, origin, screen: undefined, portrait: () => '',
      round: { index, seal: { goal: ['Capture the Queen', 'Checkmate in 1'][index] }, instruction: 'Tap it.' }, host: { play: async () => {}, announce } };
    await runInNewContext(transformSync(file.pathname, source.slice(open.start, open.end)).code + `\nopen(${JSON.stringify(miss)});`, scope);
    return announce.mock.lastCall![0];
  };
  expect(await say(0, 'play')).toBe('Capture the Queen. Tap it.');
  expect(await say(1, 'play')).toBe('Queen captured. Next: Checkmate in 1. Tap it.');
  expect(await say(1, 'learn')).toBe('Checkmate in 1. Tap it.');
  expect(await say(1, 'play', true)).toBe('Not this move.');
});

it('names where Skip and the last button go', () => {
  expect(source).toContain("past.setAttribute('aria-label', 'Skip to the battle');");
  expect(source).toContain("next.replaceChildren(host.bot ? 'Fight the Shadow King' : 'Home', mark('next'))");
});

it('gives the title of a scene its room on an iPhone SE in Safari, so "Capture the Queen" is whole', () => {
  const css = readFileSync(new URL('./practice.css', import.meta.url), 'utf8');
  // The row is as wide as the board (249 px of 375): Skip, the title and Menu fit, the round portrait does not.
  expect(css).toMatch(/@media \(max-width: 360px\), \(max-width: 400px\) and \(max-height: 575px\) \{\s*\.play-game\[data-seal\] \.play-opp \{ gap: 4px; \}\s*\.play-game\[data-seal\] \.play-opp \.play-seat-ring \{ display: none; \}/);
  // Two lines of large text must stay on the screen: upright 46 px of header, sideways 58 px. The upright rule comes last.
  const base = css.indexOf('font: 700 clamp(1rem, 4.6vw, 1.4rem)/1.1'), low = css.indexOf('@media (max-height: 480px) { .play-game[data-seal] .play-opp .play-opponent-name { font-size: min(1.4rem, 3vw, 24px); } }');
  expect(low).toBeGreaterThan(base);
  const small = css.indexOf('@media (max-height: 480px) and (max-width: 700px) { .play-game[data-seal] .play-opp .play-opponent-name { font-size: min(1.1rem, 18px); } }');
  expect(small).toBeGreaterThan(low);
  expect(css.indexOf('.play-opponent-name { font-size: min(1rem, 18px); }')).toBeGreaterThan(small);
});

it('puts the diagram of a scene away while the Guide speaks in its place', () => {
  const css = readFileSync(new URL('./practice.css', import.meta.url), 'utf8');
  expect(css).toContain('.play-game[data-seal]:is([data-finale], [data-guide-index]) .first-chain { visibility: hidden; }');
});
