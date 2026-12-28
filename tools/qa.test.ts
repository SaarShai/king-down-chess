import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

// Run the QA report code with fixed case results. This needs no browser.
const qa = readFileSync(new URL('./qa.mjs', import.meta.url), 'utf8');
const report = qa.slice(qa.indexOf('const results = [];'), qa.indexOf('const CODE ='));
const finish = qa.split('await browser.close();')[1];

it.each([true, false])('fails the QA run when a case fails: pass=%s', ok => {
  const log = vi.fn(), exit = vi.fn();
  runInNewContext(`${report}\npass('one', true, 'first');\npass('two', ${ok}, 'second');\n${finish}`, { console: { log }, process: { exit } });
  expect(exit).toHaveBeenCalledWith(ok ? 0 : 1);
  expect(log.mock.calls.map(([line]) => line)).toEqual([
    'PASS one — first', `${ok ? 'PASS' : 'FAIL'} two — second`,
    `\nPASS one\n${ok ? 'PASS' : 'FAIL'} two`, `qa: ${ok ? 2 : 1} PASS, ${ok ? 0 : 1} FAIL`,
  ]);
});

// Run the whole case list without importing browser code. A failed navigation
// records the selected case without entering its game scenario.
async function run(only?: string, page: object = { goto() { throw new Error('offline'); } }, fault?: 'launch' | 'page') {
  const log = vi.fn(), error = vi.fn(), close = vi.fn();
  const closeContext = vi.fn();
  const newContext = vi.fn(() => ({ addInitScript() {}, newPage() { if (fault === 'page') throw new Error('no page'); return page; }, close: closeContext }));
  const launch = vi.fn(async () => { if (fault === 'launch') throw new Error('no browser'); return { newContext, close }; });
  const stopped = new Error('process.exit');
  const exit = vi.fn((_: number) => { throw stopped; });
  const body = qa.slice(qa.indexOf('const BASE ='));
  const result = runInNewContext(`(async () => { ${body} })()`, {
    process: { env: { QA_ONLY: only }, exit }, console: { log, error },
    oldBoard: () => '', launch, trapErrors: () => [], assertNoErrors() {},
  });
  if (fault === 'launch') await expect(result).rejects.toThrow('no browser');
  else await expect(result).rejects.toBe(stopped);
  return {
    code: exit.mock.calls[0]?.[0], cases: newContext.mock.calls.length, contextsClosed: closeContext.mock.calls.length,
    launches: launch.mock.calls.length, closes: close.mock.calls.length, log, error,
  };
}

it.each(['strike: a pawn', 'Strike:'])('fails before launch for an unmatched QA_ONLY=%s', async only => {
  const result = await run(only);
  expect(result).toMatchObject({ code: 1, cases: 0, launches: 0, closes: 0 });
  expect(result.error).toHaveBeenCalledWith(expect.stringMatching(/^FAIL .*QA_ONLY/));
});

it('keeps a matching failure and skips unrelated cases', async () => {
  const result = await run('strike: an armed knight');
  expect(result).toMatchObject({ code: 1, cases: 1, launches: 1, closes: 1 });
  expect(result.log).toHaveBeenCalledWith(expect.stringMatching(/^FAIL strike: an armed knight .* — offline$/));
});

it('preserves the launch error and releases a context when page creation fails', async () => {
  const id = 'choice survives';
  expect(await run(id, undefined, 'launch')).toMatchObject({ launches: 1, cases: 0, closes: 0 });
  const result = await run(id, undefined, 'page');
  expect(result).toMatchObject({ code: 1, cases: 1, launches: 1, contextsClosed: 1, closes: 1 });
  expect(result.log).toHaveBeenCalledWith(expect.stringMatching(/^FAIL .* — no page$/));
});

it('accepts a passing substring match', async () => {
  const result = await run('choice survives', {
    goto() {}, waitForFunction() {},
    evaluate: () => Array(2).fill({ king: 'Mud', power: 'March' }),
  });
  expect(result).toMatchObject({ code: 0, cases: 1, launches: 1, closes: 1 });
  expect(result.log).toHaveBeenLastCalledWith('qa: 1 PASS, 0 FAIL');
});

it.each([
  { only: undefined, cases: 17 }, { only: '', cases: 17 }, { only: 'paladin', cases: 2 },
])('runs all matches for QA_ONLY=$only', async ({ only, cases }) => {
  const result = await run(only);
  expect(result).toMatchObject({ code: 1, cases, launches: 1, closes: 1 });
  expect(result.log).toHaveBeenLastCalledWith(`qa: 0 PASS, ${cases} FAIL`);
});
