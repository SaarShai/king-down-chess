/**
 * The default folder of reports and emitted artifacts (OUT of the build spec).
 *
 * `KINGDOWN_RULES_MATRIX_OUT` names it. Without the variable it is
 * `runs/tools/rules-matrix-and-fuzzer` under the nearest ancestor folder that holds `runs/tools`,
 * and a folder in the system temporary directory when no ancestor has one. No test reads it.
 */
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'rules-matrix-and-fuzzer';

export function outDir(): string {
  const named = process.env.KINGDOWN_RULES_MATRIX_OUT;
  if (named) return named;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(dir, 'runs', 'tools'))) return join(dir, 'runs', 'tools', NAME);
    const up = dirname(dir);
    if (up === dir) return join(tmpdir(), `kingdown-${NAME}`);
    dir = up;
  }
}
