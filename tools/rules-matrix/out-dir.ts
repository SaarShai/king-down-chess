/**
 * The default folder of reports and emitted artifacts (OUT of the build spec).
 *
 * It is `runs/tools/rules-matrix-and-fuzzer` under the nearest ancestor folder that holds
 * `runs/tools`, and a folder in the system temporary directory when no ancestor has one. A command
 * takes another place through its `--out` option. No test reads it.
 */
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'rules-matrix-and-fuzzer';

export function outDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(dir, 'runs', 'tools'))) return join(dir, 'runs', 'tools', NAME);
    const up = dirname(dir);
    if (up === dir) return join(tmpdir(), `kingdown-${NAME}`);
    dir = up;
  }
}
