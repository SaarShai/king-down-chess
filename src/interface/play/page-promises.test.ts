import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { gameConfig } from '../../rules/game-config';
import { toFen } from '../../rules/setup';

// What docs/RULES.md promises about a match with the Bot, read from the page's own code in main.ts.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const js = (text: string) => transformSync(file.pathname, text).code;
const part = (from: string, to: string) => {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`main.ts no longer has: ${from}`);
  return source.slice(start, end + to.length);
};

it('starts the clock of Solo Speed Play only after both opening turns', () => {
  const clockFrame = parseSync(file.pathname, source).program.body.find(node => node.type === 'FunctionDeclaration' && node.id?.name === 'clockFrame')!;
  const code = js(`${part('const bothPlayed = ', ';\n')}\n${source.slice(clockFrame.start, clockFrame.end)}`);
  const started = (turns: readonly number[], turn: number) => {
    const start = vi.fn(), noop = () => {};
    runInNewContext(`${code}\nclockFrame();`, {
      game: { pos: { turn }, history: turns.map(side => ({ pos: { turn: side } })) }, player: 0, performance, clockRuns: () => false, paintClock: noop, wasLow: false, clockNode: null,
      clock: { started: false, start, setRunning: noop, tick: () => ({ low: false, crossed: [], leftMs: 1000, expired: false }) },
    });
    return start.mock.calls.length === 1;
  };
  expect(started([], 0)).toBe(false);
  expect(started([0], 1)).toBe(false);
  expect(started([0, 1], 0)).toBe(true);
  // The Bot opened: the player's own first turn is still free.
  expect(started([1], 0)).toBe(false);
  expect(started([1, 0], 1)).toBe(false);
  expect(started([1, 0, 1], 0)).toBe(true);
});

it('keeps the army of the match before in a rematch with the Bot, and gives the player the other colour', () => {
  const rules = gameConfig('play').rules('pieces', [null, null], [[], []]), previous = new Game('QRNAKBBS', rules);
  previous.play(previous.legal[0]);
  const scope: Record<string, any> = { game: previous, player: 0, cpu: () => 1, Game, toFen, DraftTurn: class { constructor(readonly game: Game) {} }, gameType: () => 'basic', rulesFor: () => rules, playedOptions: {}, draft: null };
  runInNewContext(js(part('const previous = game;', 'draft = new DraftTurn(game);')), scope);
  expect(scope.game).not.toBe(previous);
  expect(scope.game.backRank).toBe('QRNAKBBS');
  expect(scope.game.history).toHaveLength(0);
  expect(scope.player).toBe(1);
});

it('shows the score against that king on the result card', () => {
  const body = { append: vi.fn() }, el = (_tag: string, className = '', text = '') => ({ className, text, children: [] as unknown[], setAttribute() {}, append(...nodes: unknown[]) { this.children.push(...nodes); } });
  runInNewContext(js(part('if (resultScore) {', 'body.append(line);\n    }')), { resultScore: { you: 2, king: 1 }, rivalName: () => 'Frost King', body, el });
  expect(body.append).toHaveBeenCalledOnce();
  expect(body.append.mock.calls[0][0].children.map((node: { text: string }) => node.text)).toEqual(['You 2 · Frost King 1', 'You have won 2 games. The Frost King has won 1.']);
});
