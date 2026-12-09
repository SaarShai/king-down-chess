import { lstatSync } from 'node:fs';

if (lstatSync('node_modules', { throwIfNoEntry: false })?.isSymbolicLink()) {
  console.error('node_modules links to shared packages. Remove the link before you install a private copy.');
  process.exitCode = 1;
}
