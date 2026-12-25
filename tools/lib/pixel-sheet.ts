// The Pixel sheet as the page downloads it: `virtual:pixel-sheet`, made from src/render/pixel/atlas.webp and atlas.json at
// each build, so a change to the art needs no second step. The form is described in src/render/pixel/sheet-pack.ts.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import sharp from 'sharp';
import type { Plugin } from 'vite';
import { unpackFrames } from '../../src/render/pixel/frames-unpack.ts';
import { draw, drawings, type Drawing, type Frame } from '../../src/render/pixel/sheet-pack.ts';

const at = (name: string) => fileURLToPath(new URL(`../../src/render/pixel/${name}`, import.meta.url));

/** The bytes of one part before the deflate. */
export function packPart(list: readonly Drawing[], frames: Record<string, Frame>, pixels: Uint8Array, width: number): Buffer {
  const dots = new DataView(pixels.buffer, pixels.byteOffset), colours = new Map<number, number>([[0, 0]]), values = [0];
  // The number of a colour in this sheet; a clear pixel is 0. A pair of them, white and black, is one number too.
  const colour = (x: number, y: number) => {
    const at = (y * width + x) * 4, value = pixels[at + 3] ? dots.getUint32(at, true) : 0;
    if (!colours.has(value)) { colours.set(value, values.length); values.push(value); }
    return colours.get(value)!;
  };
  const PAIR = 2 ** 24, two = (number: number) => [number & 255, number >> 8 & 255], four = (value: number) => [...two(value), ...two(value >>> 16)];
  const palettes: { drawings: number[][]; numbers: Map<number, number> }[] = [];
  for (const [key, dark] of list) {
    const [x, y, w, h] = frames[key], [bx, by] = dark ? frames[dark] : [x, y], pairs: number[] = [];
    for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) pairs.push(colour(x + col, y + row) * PAIR + colour(bx + col, by + row));
    const last = palettes.at(-1), all = new Set([0, ...(last?.numbers.keys() ?? []), ...pairs]);
    // One byte for each pixel: a drawing whose colours do not fit starts the next palette.
    const own = last && all.size <= 256 ? last : { drawings: [], numbers: new Map<number, number>() };
    if (own !== last) palettes.push(own);
    own.drawings.push(pairs); own.numbers = new Map([...own === last ? all : new Set([0, ...pairs])].map((pair, number) => [pair, number]));
  }
  const parts = [two(palettes.length)];
  for (const { drawings, numbers } of palettes) {
    if (numbers.size > 65536) throw new Error(`A Pixel drawing has ${numbers.size - 1} colours; two bytes hold 65535.`);
    parts.push(two(drawings.length), two(numbers.size - 1));
    for (const pair of [...numbers.keys()].slice(1)) parts.push(four(values[Math.floor(pair / PAIR)]), four(values[pair % PAIR]));
  }
  for (const { drawings, numbers } of palettes) for (const pairs of drawings) parts.push(pairs.flatMap(pair => numbers.size > 256 ? two(numbers.get(pair)!) : [numbers.get(pair)!]));
  return Buffer.concat(parts.map(part => Buffer.from(part)));
}

/** The frame list in the short form of src/render/pixel/frames-unpack.ts, or undefined when that form cannot hold it. */
export function packFrames(frames: Record<string, Frame>, width: number): string | undefined {
  const keys = Object.keys(frames), size = (i: number) => frames[keys[i]].slice(2), black = (name: string) => name.replace(/(^|-)white(-|$)/, '$1black$2');
  const groups: string[] = [];
  let last: unknown[] = [];
  for (let i = 0; i < keys.length;) {
    const run = (from: number, name: string) => { let n = 0; while (n < keys.length && keys[from + n] === name.replace('#', `${n}`)) n++; return n; };
    const name = keys[i].replace(/-0$/, '-#'), numbered = name !== keys[i], count = numbered ? run(i, name) : 1, dark = black(name);
    const twin = dark !== name && (numbered ? run(i + count, dark) === count : keys[i + 1] === dark)
      && Array.from({ length: count }, (_, n) => `${size(i + n)}` === `${size(i + count + n)}`).every(Boolean);
    const list = Array.from({ length: count }, (_, n) => { const now = size(i + n), text = now.map((value, at) => value === last[at] ? '' : value).join(','); last = now; return text; });
    const [x, , w] = frames[keys[i]], [bx, , bw] = i ? frames[keys[i - 1]] : [0, 0, -1];
    groups.push(`${x === 0 && bx + bw + 1 + w <= width && i ? '/' : ''}${twin ? name.replace(/(^|-)white(-|$)/, '$1*$2') : name}:${list.join(';')}`);
    i += count * (twin ? 2 : 1);
  }
  const text = groups.join('|');
  return JSON.stringify(unpackFrames(text, width)) === JSON.stringify(frames) ? text : undefined;
}

/** Both parts of the sheet in the repository, packed. */
export async function packSheet(level = 9) {
  const { frames, width, height } = JSON.parse(readFileSync(at('atlas.json'), 'utf8')) as { frames: Record<string, Frame>; width: number; height: number };
  const { data, info } = await sharp(at('atlas.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height) throw new Error(`atlas.json says ${width} x ${height}; atlas.webp is ${info.width} x ${info.height}.`);
  const part = (name: 'standing' | 'rest') => deflateRawSync(packPart(drawings(frames, name), frames, data, info.width), { level, memLevel: 9 });
  const sheet = { standing: part('standing'), rest: part('rest') }, back = new Uint8Array(data.length);
  for (const name of ['standing', 'rest'] as const) draw(new Uint8Array(inflateRawSync(sheet[name])), drawings(frames, name), frames, new Uint32Array(back.buffer), width);
  // A build with one wrong pixel stops here. A clear pixel has no colour.
  for (const [key, [x, y, w, h]] of Object.entries(frames)) for (let row = y; row < y + h; row++) for (let i = (row * width + x) * 4; i < (row * width + x + w) * 4; i += 4) {
    if (back[i + 3] !== data[i + 3] || data[i + 3] && (back[i] !== data[i] || back[i + 1] !== data[i + 1] || back[i + 2] !== data[i + 2])) throw new Error(`${key} does not come back from the packed Pixel sheet.`);
  }
  return sheet;
}

export function pixelSheet(): Plugin {
  let build = false, packed: ReturnType<typeof packSheet> | undefined;
  const sheet = () => packed ??= packSheet(build ? 9 : 1), url = '/src/render/pixel/atlas.bin';
  return {
    name: 'pixel-sheet',
    configResolved(config) { build = config.command === 'build'; },
    resolveId: { order: 'pre', handler(id, importer) {
      if (id === 'virtual:pixel-sheet') return '\0pixel-sheet';
      if (build && importer && /(?:^|\/)atlas\.json$/.test(id) && resolve(dirname(importer), id) === at('atlas.json')) return '\0pixel-frames';
    } },
    async load(id) {
      if (id === '\0pixel-frames') {
        const { frames, ...rest } = JSON.parse(readFileSync(at('atlas.json'), 'utf8')) as { frames: Record<string, Frame>; width: number }, text = packFrames(frames, rest.width);
        const list = text ? `unpackFrames(${JSON.stringify(text)}, ${rest.width})` : JSON.stringify(frames);
        return `import { unpackFrames } from ${JSON.stringify(at('frames-unpack.ts'))};\nexport default { ...${JSON.stringify(rest)}, frames: ${list} };\n`;
      }
      if (id !== '\0pixel-sheet') return;
      if (build) packed = undefined;
      for (const name of ['atlas.webp', 'atlas.json']) this.addWatchFile(at(name));
      const { standing, rest } = await sheet();
      // The name keeps it with the Pixel files of the offline worker (public/sw.js, STYLE_FILES). It is no program: the ending is
      // the one binary type for plain bytes that the release tools of each older version know. With a new type (.bin), an older
      // version could not be published again: tools/deploy-keep-assets.mjs stops at a live file of an unknown type.
      const sheetUrl = build ? `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name: 'atlas.wasm', source: rest })}` : JSON.stringify(url);
      return `export const standing = ${JSON.stringify(standing.toString('base64'))};\nexport const sheetUrl = ${sheetUrl};\n`;
    },
    configureServer(server) {
      server.watcher.on('change', path => { if (/[\\/]pixel[\\/]atlas\.(?:webp|json)$/.test(path)) packed = undefined; });
      server.middlewares.use(url, (_req, res, next) => { sheet().then(({ rest }) => { res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Cache-Control', 'no-cache'); res.end(rest); }, next); });
    },
  };
}
