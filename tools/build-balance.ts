import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { resultsRoot } from './lib/results-root.mjs';
import { buildDataset, writeDataset, type DatasetOptions, type SourceOverride } from '../src/balance/dataset';
import { buildFramework } from '../src/balance/report';
import { readWorkbook } from '../src/balance/workbook';

const args = process.argv.slice(2);
const options: DatasetOptions = { root: process.cwd(), onProgress: message => console.log(message) };
let output = '', overrideFile = '', workbookFile = '';
for (let i = 0; i < args.length; i++) {
  const flag = args[i], value = args[++i];
  if (!value) throw new Error(`Missing value for ${flag}`);
  if (flag === '--root') options.root = resolve(value);
  else if (flag === '--source') (options.sources ??= []).push(value);
  else if (flag === '--out') output = resolve(value);
  else if (flag === '--overrides') overrideFile = value;
  else if (flag === '--workbook') workbookFile = resolve(value);
  else throw new Error(`Unknown option ${flag}`);
}
const out = output || resolve(options.root, resultsRoot(), 'legacy-balance');
await mkdir(out, { recursive: true, mode: 0o700 });
const destination = await realpath(out);
for (const checkout of new Set([await realpath(options.root), await realpath(resolve(import.meta.dirname, '..'))])) {
  if ((destination === checkout || destination.startsWith(checkout + sep)) &&
      !destination.startsWith(resolve(checkout, 'sim/out') + sep)) {
    throw new Error('Use a private output directory outside the checkout or under sim/out/');
  }
}
if (overrideFile) options.overrides = JSON.parse(await readFile(overrideFile, 'utf8')) as SourceOverride[];
const dataset = await buildDataset(options);
if (new Set(dataset.measurements.map(m => m.id)).size !== dataset.measurements.length) throw new Error('Duplicate measurement IDs. Do not write an ambiguous dataset.');
const workbookPath = workbookFile || resolve(options.root, 'docs/status/king-down-status-2026-10-09.xlsx');
const workbook = readWorkbook(workbookPath, relative(options.root, workbookPath));
dataset.warnings.push('Remote-only M1 sources are not inventoried by this local command. The 2026-10-09 read-only access check cannot resolve its host name.');
const staging = await mkdtemp(resolve(destination, '.build-'));
try {
  buildFramework(options.root, dataset, workbook, staging);
  await writeDataset(dataset, staging);
  for (const file of await readdir(staging)) await rename(resolve(staging, file), resolve(destination, file));
} finally {
  await rm(staging, { recursive: true, force: true });
}
console.log(`Built ${dataset.measurements.length} measurements; ${dataset.sources.length} sources; ${dataset.runs.length} run IDs.`);
