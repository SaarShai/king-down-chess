// node tools/lesson-clips/build.mjs <out.html>: the mock-up page of the lesson clips as one file, which opens without a server.
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const out = resolve(process.argv[2] ?? 'lesson-clips.out.html'), root = resolve(import.meta.dirname, '../..');
const made = await build({ root, configFile: false, publicDir: false, logLevel: 'error',
  build: { write: false, minify: true, target: 'safari16.4', assetsInlineLimit: 1e8, modulePreload: false, rolldownOptions: { input: resolve(root, 'src/interface/clips/page.ts'), output: { codeSplitting: false } } } });
const code = [made].flat().flatMap(r => r.output).find(f => f.type === 'chunk').code;
const page = readFileSync(resolve(root, 'lesson-clips.html'), 'utf8').replace(/<script type="module" src="[^"]*"><\/script>/, () => `<script type="module">${code.replaceAll('</script', '<\\/script')}</script>`);
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, page);
const bare = code.replace(/data:[\w/+-]+;base64,[A-Za-z0-9+/=]+/g, '');
console.log(`${out}: ${Math.round(page.length / 1024)} KB with its art, code ${Math.round(bare.length / 1024)} KB (${Math.round(gzipSync(bare).length / 1024)} KB gzip)`);
