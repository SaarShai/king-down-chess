import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { resolveConfig } from 'vite';
import viteConfig from '../../vite.config';
import * as forms from './error-forms.mjs';
const { sourceErrorForms } = forms;

it('scans only on demand and preserves scan failures in both active modes', async () => {
  const scan = vi.spyOn(forms, 'sourceErrorForms');
  try {
    for (const command of ['build', 'serve'] as const) {
      const config = () => viteConfig({ command, mode: command === 'build' ? 'production' : 'development' });
      const active = (value: ReturnType<typeof config>) =>
        resolveConfig({ ...value, configFile: false, envDir: false, logLevel: 'silent' }, command);
      scan.mockClear().mockReturnValue([['First']]);
      const first = config();
      expect(first.build?.rollupOptions?.input).toBeDefined();
      expect(scan).not.toHaveBeenCalled();
      expect((await active(first)).define?.__KINGDOWN_ERROR_FORMS__).toBe('[["First"]]');
      expect(first.define?.__KINGDOWN_ERROR_FORMS__).toBe('[["First"]]');
      expect(scan).toHaveBeenCalledOnce();
      const failure = new Error('Cannot read source error forms');
      scan.mockImplementation(() => { throw failure; });
      await expect(active(config())).rejects.toBe(failure);
    }
  } finally { scan.mockRestore(); }
});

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
