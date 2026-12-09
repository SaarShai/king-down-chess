import { accessSync, constants, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { findModelNames } from './lib/model-names.mjs';

const root = join(import.meta.dirname, '..');
const link = /\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g;
const token = /\b(?:pk1_|sk1_|KGAT_|ghp_|github_pat_)[\w-]{8,}\b/;
const credential = /\b[A-Z_]*(?:API_KEY|PASSWORD|SECRET|TOKEN)\s*=\s*['"]?[A-Za-z0-9_+/=-]{24,}/;
const toolTag = /^\s*<\/?(?:[a-z]+:)?(?:invoke|parameter|function_calls|function_results|tool_use|tool_result)\b[^>]*>\s*$/i;
const engineLine = /\bsrc\/rules\/engine\.ts(?::\d+|#L\d+)/;

function relativeLinkFaults(body: string, targetExists: (path: string) => boolean): string[] {
  let fence = '';
  return body.split('\n').flatMap((line, i) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && line.trim() === marker) fence = '';
      return [];
    }
    if (fence) return [];
    return [...line.replace(/`+[^`]+`+/g, '').matchAll(link)].flatMap(match => {
      const target = match[1] ?? match[2];
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return [];
      const path = target.split(/[?#]/, 1)[0].replace(/^\//, '');
      return !path || targetExists(decodeURI(path)) ? [] : [`${i + 1}: ${target}`];
    });
  });
}

function leakFaults(file: string, body: string): string[] {
  return body.split('\n').flatMap((line, i) => {
    const reason = token.test(line) || credential.test(line) ? 'credential-like value'
      : toolTag.test(line) ? 'tool-call markup' : null;
    return reason ? [`${file}:${i + 1}: ${reason}`] : [];
  });
}

const rootDocs = readdirSync(root, { withFileTypes: true })
  .filter(file => file.isFile() && file.name.endsWith('.md')).map(file => file.name);
const read = (file: string) => readFileSync(join(root, file), 'utf8');

it('finds broken local file links, including links whose target has spaces', () => {
  const body = ['[bad](absent.md#section)', '[good](<some%20file.md>)', '[remote](https://example.org)', '```', '[sample](missing.md)', '```'].join('\n');
  expect(relativeLinkFaults(body, path => path === 'some file.md')).toEqual(['1: absent.md#section']);
});

it('relative links in root documents point to files or folders', () => {
  const faults = rootDocs.flatMap(file => relativeLinkFaults(read(file), target => existsSync(join(root, target)))
    .map(fault => `${file}:${fault}`));
  expect(faults).toEqual([]);
});

it('flags likely leaks without including values in the diagnostic', () => {
  const fake = ['sk1_', 'placeholder12345'].join('');
  expect(leakFaults('sample.md', [fake, `API_KEY=${'x'.repeat(24)}`, '<invoke name="command">'].join('\n'))).toEqual([
    'sample.md:1: credential-like value',
    'sample.md:2: credential-like value',
    'sample.md:3: tool-call markup',
  ]);
});

it('live root and operations docs contain no credentials, tool output or model names', () => {
  const docs = [...rootDocs, ...['docs/COMPUTE.md', 'docs/HOSTING.md'].filter(file => existsSync(join(root, file)))];
  const faults = docs.flatMap(file => {
    const body = read(file);
    return [...leakFaults(file, body), ...findModelNames(body).map(({ line }) => `${file}:${line}: model name`)];
  });
  expect(faults).toEqual([]);
});

it('repository hooks have executable permissions', () => {
  for (const file of ['.githooks/pre-commit', '.githooks/prepare-commit-msg', '.githooks/commit-msg', '.githooks/pre-push',
    '.claude/hooks/cloud-setup.sh', '.claude/hooks/session-facts.mjs', '.claude/hooks/tool-gate.mjs']) {
    expect(() => accessSync(join(root, file), constants.X_OK), file).not.toThrow();
  }
});

it('the live guide does not cite engine line numbers', () => {
  if (rootDocs.includes('CANON.md')) expect(engineLine.test(read('CANON.md'))).toBe(false);
});
