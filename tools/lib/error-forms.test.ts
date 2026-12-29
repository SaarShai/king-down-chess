import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { sourceErrorForms } from './error-forms.mjs';

it('reads source error literals and replaces template holes without reading tests', () => {
 const dir = mkdtempSync(join(tmpdir(), 'error-forms-'));
 try {
  mkdirSync(join(dir, 'child'));
  writeFileSync(join(dir, 'child/source.ts'), "throw new Error('Fixed error'); throw new TypeError(`bad FEN ${fen}`); throw failure('INVALID_INPUT', 400, 'Bad input'); const error = new Error('Promise fault'); fail('INVALID_INPUT', 400, 'Invalid game setup'); throw failure('DYNAMIC_CODE', 400, value); throw new Error('Fixed error', { cause });");
  writeFileSync(join(dir, 'source.test.ts'), "throw new Error('Private fixture');");
  expect(sourceErrorForms(dir)).toEqual([['bad FEN ', ''], ['Bad input'], ['Fixed error'], ['Invalid game setup'], ['Promise fault']]);
 } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('refuses a form without a word, which would match every message', () => {
 const dir = mkdtempSync(join(tmpdir(), 'error-forms-'));
 try {
  writeFileSync(join(dir, 'source.ts'), "throw new Error(`${status} ${url}`); throw new Error(`${name}: ${value}`); throw new Error(`${a}`); throw new Error(' - '); throw new Error('no'); throw new Error(`Cannot load: ${status} ${url}`);");
  expect(sourceErrorForms(dir)).toEqual([['Cannot load: ', ' ', ''], ['no']]);
 } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('validates every file and reads error calls even with escapes or comments', () => {
 const dir = mkdtempSync(join(tmpdir(), 'error-forms-'));
 try {
  writeFileSync(join(dir, 'identifier.ts'), String.raw`f\u0061il(code, 400, 'Escaped')`);
  writeFileSync(join(dir, 'constructor.ts'), "const e = new /* note */ api.LoadError(code, 'Missing')");
  writeFileSync(join(dir, 'helper.ts'), "if (bad) throw invalid(code, 'Rejected')");
  writeFileSync(join(dir, 'nested.ts'), "const e = new api.LoadError<string>(failure(code, 400, 'Inner'), 'Outer') as unknown");
  writeFileSync(join(dir, 'plain.ts'), "export const text = 'Unrelated'");
  expect(sourceErrorForms(dir)).toEqual([['Escaped'], ['Inner'], ['Missing'], ['Outer'], ['Rejected']]);
  writeFileSync(join(dir, 'plain.ts'), "export const =");
  expect(() => sourceErrorForms(dir)).toThrow('Cannot read source error forms');
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
