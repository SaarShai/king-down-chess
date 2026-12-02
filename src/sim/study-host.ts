import { execFileSync } from 'node:child_process';
import { hostname, userInfo } from 'node:os';

export function studyHost(machine: string, games: number, workers: number) {
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  if (!positive(games) || !positive(workers)) throw new Error('Invalid game or worker count');
  if (machine === 'local') {
    if (games > 20 || workers > 2) throw new Error('This Mac allows at most 20 games and 2 workers');
    return { machine, hostname: hostname() };
  }
  if (machine !== 'm1' || process.platform !== 'darwin') throw new Error('Unknown study host');
  const read = (command: string, args: string[]) => execFileSync(command, args, { encoding: 'utf8' }).trim();
  const localName = read('/usr/sbin/scutil', ['--get', 'LocalHostName']).toLowerCase();
  const model = read('/usr/sbin/sysctl', ['-n', 'hw.model']);
  if (!['m1', 'macbook-pro-2'].includes(localName) || model !== 'MacBookPro18,2' || userInfo().username !== 'new') {
    throw new Error('Execution host does not match the registered M1');
  }
  if (workers > 4) throw new Error('The M1 allows at most 4 study workers');
  return { machine, hostname: localName, model };
}
