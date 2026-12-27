// The build copies these scripts as they are written, and no build step adds a missing browser function. The type check
// does not read them. So a call that is newer than the oldest supported browser (vite.config.ts buildTarget) stops here.
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildTarget } from '../vite.config';

/** Each name is newer than Chrome 111, Firefox 114 or Safari 16.4. A guarded use needs its own exception here. */
const newer = /\b(?:canParse|fromAsync|withResolvers|groupBy|toSorted|toReversed|toSpliced|isWellFormed|toWellFormed|checkVisibility|requestIdleCallback|startViewTransition|showPopover|moveBefore|getOrInsert(?:Computed)?|toBase64|fromBase64|requestClose)\b|\b(?:AbortSignal\.any|URL\.parse|Promise\.try|Iterator\.from|RegExp\.escape|Error\.isError|Math\.sumPrecise)\b|\.(?:union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(|\.(?:values|keys|entries)\(\)\.(?:map|filter|some|every|find|reduce|forEach|flatMap|take|drop|toArray)\(/g;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const inline = (html: string) => Array.from(html.matchAll(/<script\b(?![^>]*\bsrc=)(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/gi), ([, code]) => code).join('\n');
const files = readdirSync(new URL('../public/', import.meta.url), { recursive: true, encoding: 'utf8' }).filter(file => !file.includes('provenance'));
const raw: [string, string][] = [
  ...files.filter(file => /\.m?js$/.test(file)).map((file): [string, string] => [`public/${file}`, read(`public/${file}`)]),
  ...[...files.filter(file => file.endsWith('.html')).map(file => `public/${file}`), 'index.html', 'next.html'].map((file): [string, string] => [file, inline(read(file))]),
  ['vite.config.ts', Array.from(read('vite.config.ts').matchAll(/children: `([\s\S]*?)` ?\}/g), ([, code]) => code).join('\n')],
];

it('covers the worker, the support check, the runtime effects and the page scripts', () => {
  const names = raw.filter(([, code]) => code.trim()).map(([name]) => name);
  for (const name of ['public/sw.js', 'public/browser-support.js', 'next.html', 'vite.config.ts']) expect(names).toContain(name);
  expect(names.some(name => /character-runtime\/effects\/.*\/effect\.js$/.test(name))).toBe(true);
  expect('URL.canParse(url)'.match(newer)).toEqual(['canParse']);
});
it.each(raw)('%s calls no function that the oldest supported browsers miss', (_name, code) => {
  // Raise this list together with the build target.
  expect(buildTarget).toEqual(['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4']);
  expect(code.match(newer) ?? []).toEqual([]);
});
