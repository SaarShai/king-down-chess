import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyIndexSchema, legacyQueuePath, legacyRunId, machineLabels, pendingRuns, type LegacyRunIndex } from '../src/balance/legacy-run-index';

export function extractLegacyRunIndex(text: string, source: LegacyRunIndex['source']): LegacyRunIndex {
  const runs = new Map<string, LegacyRunIndex['runs'][string]>();
  let sectionDate = source.date;
  for (const [i, line] of text.split('\n').entries()) {
    if (line.startsWith('## ')) sectionDate = /\b\d{4}-\d{2}-\d{2}\b/.exec(line)?.[0] ?? source.date;
    if (!line.startsWith('|')) continue;
    const [, first, machineCell = '', , games = ''] = line.split('|');
    const ids = first.replace(/`|\*|\(.*?\)/g, '').trim().split(/,\s*/).filter(id => legacyRunId.test(id) && id !== 'rule-set');
    if (!ids.length) continue;
    const labels = machineLabels.filter(label => new RegExp(`\\b${label}\\b`, 'i').test(machineCell));
    const machine = labels.length === 1 ? labels[0] : undefined;
    const commit = /\b([a-f0-9]{7,40})\b/.exec(line)?.[1];
    if (commit && !machineCell.includes(commit)) throw new Error(`Unreviewed commit candidate outside the machine/commit column at line ${i + 1}.`);
    const target = Number(/([\d,]+)\s*$/.exec(games.trim())?.[1]?.replace(/,/g, '')) || undefined;
    for (const id of ids) {
      const entry = runs.get(id) ?? { line: i + 1, sectionDate, ...(machine ? { machine } : {}) };
      if (entry.machine !== machine) delete entry.machine;
      if (!entry.commit && commit) entry.commit = commit;
      if (!entry.target && target && pendingRuns.has(id)) entry.target = target;
      runs.set(id, entry);
    }
  }
  return legacyIndexSchema.parse({ source, runs: Object.fromEntries(runs) });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const revision = process.argv[2];
  if (!revision || !/^[a-f0-9]{40}$/.test(revision)) throw new Error('Pass the full Git revision of the reviewed legacy queue.');
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
  const date = git('show', '-s', '--format=%cs', revision).trim();
  const index = extractLegacyRunIndex(git('show', `${revision}:${legacyQueuePath}`), { path: legacyQueuePath, revision, date });
  const runs = Object.entries(index.runs).map(([id, run]) => {
    const fields = Object.entries(run).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(', ');
    return `    ${JSON.stringify(id)}: {${fields}}`;
  });
  process.stdout.write(`{\n  "source": ${JSON.stringify(index.source)},\n  "runs": {\n${runs.join(',\n')}\n  }\n}\n`);
}
