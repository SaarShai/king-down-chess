import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext { boardFolder: string }
}

const builtBoard = /^plugin-(?:board(?:-drafts|-input)?|ios-size|motion(?:-concepts)?|preview-size|real-host|ui-style)\.test\.ts$/;

// Each invocation owns the build, including an explicit file or CI shard. Workers only read it.
export default async function setup(project: TestProject) {
  // Watch can expand the selection after setup. Fall back to discovery if the runner lacks selected paths.
  const selected = project.vitest.config.watch ? undefined : project.vitest.state?.getPaths?.();
  const files = selected?.length ? selected : (await project.globTestFiles()).testFiles;
  if (!files.some(file => builtBoard.test(basename(file)))) return;
  const folder = mkdtempSync(join(tmpdir(), 'kingdown-test-board-'));
  const clean = () => rmSync(folder, { recursive: true, force: true });
  try {
    execFileSync(process.execPath, ['tools/plugin-ui-build.mjs', folder], { stdio: 'pipe', timeout: 30_000 });
    project.provide('boardFolder', folder);
  } catch (error) { clean(); throw error; }
  return clean;
}
