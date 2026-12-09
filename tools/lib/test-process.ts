import { once } from 'node:events';
import { tsWorker } from '../../src/sim/ts-worker';
import { spawn } from 'node:child_process';

/** Leave the event loop free for the loopback server and other independent fixtures. */
export function runAsync(command: string, args: string[], options: { cwd?: string; env: Record<string, string | undefined>; timeout?: number }) {
  return new Promise<{ status: number | null; stdout: string; stderr: string; seconds: number }>((done, reject) => {
    const start = Date.now();
    const child = spawn(command, args, options);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', status => done({ status, stdout, stderr, seconds: (Date.now() - start) / 1000 }));
  });
}

/** Each CPU-bound fixture owns its engine globals. Always release the worker on a fault or a timeout. */
export async function workerResult<T>(entry: URL, data: unknown): Promise<T> {
  const worker = tsWorker(entry, { workerData: data });
  try {
    const [result] = await once(worker, 'message', { signal: AbortSignal.timeout(60_000) });
    return result as T;
  } finally { await worker.terminate(); }
}
