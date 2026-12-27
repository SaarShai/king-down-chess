import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { unpackNet } from '../src/ai/nnue/net-unpack';
import { NET_B64 } from '../src/ai/nnue/weights';
import { NET3_B64 } from '../src/ai/nnue/weights-v3';
import { packNet, packWeights } from './lib/net-pack';

const text = (values: number[]) => { const bytes = Buffer.alloc(values.length * 2); values.forEach((v, i) => bytes.writeInt16LE(v, i * 2)); return bytes.toString('base64'); };

it('gives both Bot nets back letter for letter, and stores them in less than 205,000 letters', () => {
  const v1 = packNet(NET_B64), v3 = packNet(NET3_B64, NET_B64, 32);
  expect(unpackNet(v1, 50017) === NET_B64).toBe(true);
  expect(unpackNet(v3, 57673, NET_B64, 32) === NET3_B64).toBe(true);
  expect(v1.length + v3.length).toBeLessThan(205_000);
});

it('keeps each possible number, also at the ends of the range and against a base that is shorter or starts later', () => {
  const ends = [0, -1, 1, 32767, -32768, -32767, 255, -256, ...Array.from({ length: 90 }, (_, i) => (i * 7919 % 65536) - 32768)];
  const base = [32767, -32768, 5, -5, 0, 1000, -1000];
  expect(unpackNet(packNet(text(ends)), ends.length)).toBe(text(ends));
  for (const at of [0, 3]) expect(unpackNet(packNet(text(ends), text(base), at), ends.length, text(base), at)).toBe(text(ends));
});

it('packs the blob of each weights file and leaves the rest of the file', () => {
  for (const name of ['weights.ts', 'weights-v3.ts'] as const) {
    const source = readFileSync(`src/ai/nnue/${name}`, 'utf8'), packed = packWeights(name, source, NET_B64);
    expect(packed).toMatch(/export const NET3?_B64: string = unpackNet\('[A-Za-z0-9+/=]+', \d+(?:, NET_B64, 32)?\);/);
    expect(packed).toContain("KIND = 'residual';"); expect(packed.length).toBeLessThan(source.length);
  }
  expect(() => packWeights('weights.ts', 'export const NET_KIND = 1;', '')).toThrow('has no NET_B64');
});
