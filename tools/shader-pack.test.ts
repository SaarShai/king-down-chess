import { runInNewContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { ShaderChunk } from 'three';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { packShaders, shaderPack } from './lib/shader-pack';

async function buildShaders(packed: boolean) {
  const result = await build({
    configFile: false, envDir: false, publicDir: false, logLevel: 'silent',
    plugins: [packed && shaderPack(), {
      name: 'shader-entry',
      resolveId(id) { if (id === 'shader-entry') return '\0shader-entry'; },
      load(id) { if (id === '\0shader-entry') return "import { ShaderChunk } from 'three'; globalThis.shaders = ShaderChunk;"; },
    }],
    build: { write: false, rollupOptions: { input: 'shader-entry', output: { format: 'iife' } } },
  });
  if (!('output' in result)) throw new Error('Expected a single build');
  expect(result.output).toHaveLength(1);
  const entry = result.output[0];
  if (entry.type !== 'chunk') throw new Error('Missing built shader module');
  return entry.code;
}

it('keeps every shader byte for byte without browser decompression support and saves at least 90 KB offline', async () => {
  // This import also brings other Three code. Count only what packing changes.
  const original = await buildShaders(false), packed = await buildShaders(true);
  expect(Buffer.byteLength(original) - Buffer.byteLength(packed)).toBeGreaterThan(90_000);
  expect(gzipSync(packed).length - gzipSync(original).length).toBeLessThan(8_000);
  const browser = { atob, TextDecoder, shaders: undefined };
  runInNewContext(packed, browser);
  expect(browser.shaders).toEqual(ShaderChunk);
});

it('refuses to change the board module if the Three shader format changes', () => {
  expect(() => packShaders('const ShaderChunk = {};')).toThrow('Missing Three shader table');
  expect(() => packShaders('var alphahash_fragment = create();\nconst ShaderChunk = {};')).toThrow('Unexpected Three shader declaration');
});
