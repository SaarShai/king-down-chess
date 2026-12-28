// The shader text is part of the board module. Keep the import synchronous, with no extra
// request or dependency on the browser's DecompressionStream. Three ships its own inflater.
import { deflateRawSync } from 'node:zlib';
import { inflateSync } from 'three/addons/libs/fflate.module.js';
import type { Plugin } from 'vite';

const modulePath = '/three/build/three.module.js';
export function packShaders(source: string) {
  const start = source.indexOf('var alphahash_fragment = '), end = source.indexOf('const ShaderChunk = {');
  if (start < 0 || end <= start) throw new Error('Missing Three shader table');
  const shaders: string[] = [];
  const lines = source.slice(start, end).trim().split(/(?:\r?\n)+/).map(line => {
    const match = /^((?:var|const) [\w$]+ = )(".*");$/.exec(line);
    if (!match) throw new Error('Unexpected Three shader declaration');
    const index = shaders.push(JSON.parse(match[2])) - 1;
    return match[1] + 'kdShaders[' + index + '];';
  });
  const text = JSON.stringify(shaders), data = deflateRawSync(text, { level: 9 }).toString('base64');
  if (new TextDecoder().decode(inflateSync(Buffer.from(data, 'base64'))) !== text) throw new Error('Three shaders changed during packing');
  return source.slice(0, start) + `import { inflateSync as kdInflate } from 'three/addons/libs/fflate.module.js';
const kdShaders = (() => {
  const text = atob('${data}'), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(kdInflate(bytes)));
})();
` + lines.join('\n') + '\n' + source.slice(end);
}

export const shaderPack = (): Plugin => ({
  name: 'shader-pack', apply: 'build', enforce: 'pre',
  transform(source, id) {
    if (id.endsWith(modulePath)) return { code: packShaders(source), map: null };
  },
});
