// The web build stores the two Bot nets smaller (src/ai/nnue/net-unpack.ts): net v1 packed, and net v3, which began as net
// v1, as the difference from it. The plugin reads the source files at each build and refuses a blob that does not come
// back exactly.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { BLOCK, LONG, unpackNet } from '../../src/ai/nnue/net-unpack.ts';

/** The place of net v1 in a v3 blob: after the 8 integers of its own header and the 24 of the v2 header. */
const AT = 32;
const FILES = { 'weights.ts': 'NET_B64', 'weights-v3.ts': 'NET3_B64' } as const;
const file = (name: string) => fileURLToPath(new URL(`../../src/ai/nnue/${name}`, import.meta.url));
const line = (name: string) => new RegExp(`(export const ${name}: string = )'([A-Za-z0-9+/=]+)';`);

export function packNet(b64: string, base = '', at = 0): string {
  const read = (text: string) => { const bytes = Buffer.from(text, 'base64'); return Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2)); };
  const older = read(base), folded = read(b64).map((value, i) => { const d = (value - (older[i - at] ?? 0)) << 16 >> 16; return d < 0 ? -2 * d - 1 : 2 * d; });
  const code = (n: number, low: number) => n >> low < LONG ? '1'.repeat(n >> low) + '0' + (low ? (n & (1 << low) - 1).toString(2).padStart(low, '0') : '') : '1'.repeat(LONG) + n.toString(2).padStart(16, '0');
  const size = (n: number, low: number) => n >> low < LONG ? (n >> low) + 1 + low : LONG + 16;
  let bits = '';
  for (let i = 0; i < folded.length; i += BLOCK) {
    const block = folded.slice(i, i + BLOCK), sizes = Array.from({ length: 16 }, (_, low) => block.reduce((sum, n) => sum + size(n, low), 0));
    const low = sizes.indexOf(Math.min(...sizes));
    bits += low.toString(2).padStart(4, '0') + block.map(n => code(n, low)).join('');
  }
  return Buffer.from(bits.match(/.{1,8}/g)!.map(byte => parseInt(byte.padEnd(8, '0'), 2))).toString('base64');
}

/** The source of one weights file with its blob packed. */
export function packWeights(name: keyof typeof FILES, source: string, v1: string): string {
  const found = line(FILES[name]).exec(source), b64 = found?.[2];
  if (!b64) throw new Error(`net pack: ${name} has no ${FILES[name]}`);
  const own = name === 'weights.ts', count = Buffer.from(b64, 'base64').length / 2;
  const packed = own ? packNet(b64) : packNet(b64, v1, AT), back = own ? unpackNet(packed, count) : unpackNet(packed, count, v1, AT);
  if (back !== b64) throw new Error(`net pack: ${name} does not come back exactly`);
  return `import { unpackNet } from './net-unpack';\n${own ? '' : "import { NET_B64 } from './weights';\n"}`
    + source.replace(found![0], () => `${found![1]}unpackNet('${packed}', ${count}${own ? '' : `, NET_B64, ${AT}`});`);
}

export const netPack = (): Plugin => ({
  name: 'net-pack', apply: 'build', enforce: 'pre',
  transform(source, id) {
    const name = /\/src\/ai\/nnue\/(weights(?:-v3)?\.ts)$/.exec(id.replaceAll('\\', '/'))?.[1] as keyof typeof FILES | undefined;
    if (name) return { code: packWeights(name, source, line('NET_B64').exec(readFileSync(file('weights.ts'), 'utf8'))![2]), map: null };
  },
});
