import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { TestProject } from 'vitest/node';
import setup from './test-board-setup';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

it('builds once for selected board suites, even when discovery found other files', async () => {
  const guard = 'tools/test-lock-guard.test.ts';
  const board = ['board', 'board-drafts', 'board-input', 'ios-size', 'motion', 'motion-concepts',
    'preview-size', 'real-host', 'ui-style'].map(suite => `tools/plugin-${suite}.test.ts`);
  const all = [guard, ...board];
  for (const [selected, watch, builds] of [
    [[guard], false, 0], [[guard], true, 1], [undefined, false, 1], [[], false, 1],
    ...board.map(file => [[file], false, 1] as const), [all, false, 1],
  ] as const) {
    const provide = vi.fn();
    const project = {
      vitest: { config: { watch }, state: selected && { getPaths: () => selected } },
      globTestFiles: async () => ({ testFiles: all }),
      provide,
    } as unknown as TestProject;
    vi.mocked(execFileSync).mockClear();
    const clean = await setup(project);
    try {
      expect(execFileSync, `watch=${watch} files=${selected}`).toHaveBeenCalledTimes(builds);
      expect(provide).toHaveBeenCalledTimes(builds);
      if (builds) expect(provide).toHaveBeenCalledWith('boardFolder', expect.any(String));
    } finally { clean?.(); }
    if (builds) expect(existsSync(provide.mock.calls[0][1])).toBe(false);
  }
});
