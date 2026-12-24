// The Pixel sheet as the page downloads it: `virtual:pixel-sheet`, made from src/render/pixel/atlas.webp and atlas.json at
// each build, so a change to the art needs no second step. The form is described in src/render/pixel/sheet-pack.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import sharp from 'sharp';
import type { Plugin } from 'vite';
import { unpackFrames } from '../../src/render/pixel/frames-unpack.ts';
import { drawings, type Drawing, type Frame } from '../../src/render/pixel/sheet-pack.ts';

const at = (name: string) => fileURLToPath(new URL(`../../src/render/pixel/${name}`, import.meta.url));

/** The bytes of one part before the deflate. */
export function packPart(list: readonly Drawing[], frames: Record<string, Frame>, pixels: Uint8Array, width: number): Buffer {
  const colour = (x: number, y: number) => { const i = (y * width + x) * 4; if (pixels[i + 3] !== 0 && pixels[i + 3] !== 255) throw new Error(`atlas.webp has a half-clear pixel at ${x}, ${y}.`); return pixels[i + 3] ? pixels[i] << 16 | pixels[i + 1] << 8 | pixels[i + 2] : -1; };
  const palettes: { drawings: number; numbers: Map<number, number> }[] = [], body: number[] = [];
  for (const [key, dark] of list) {
    const [x, y, w, h] = frames[key], [bx, by] = dark ? frames[dark] : [x, y], ids: number[] = [];
    for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
      const white = colour(x + col, y + row), black = colour(bx + col, by + row);
      if (white < 0 !== black < 0) throw new Error(`${key} and ${dark} have different outlines.`);
      ids.push(white < 0 ? -1 : white * 0x1000000 + black);
    }
    const used = new Set(ids); used.delete(-1);
    let last = palettes.at(-1);
    // One byte for each pixel: a drawing whose colours do not fit starts the next palette.
    if (!last || [...used].filter(id => !last!.numbers.has(id)).length + last.numbers.size > 255) palettes.push(last = { drawings: 0, numbers: new Map() });
    if (used.size > 255) throw new Error(`${key} has more than 255 colours.`);
    last.drawings++;
    for (const id of ids) { if (id >= 0 && !last.numbers.has(id)) last.numbers.set(id, last.numbers.size + 1); body.push(id < 0 ? 0 : last.numbers.get(id)!); }
  }
  if (palettes.length > 255) throw new Error('atlas.webp has too many colours.');
  const three = (colour: number) => [colour >> 16 & 255, colour >> 8 & 255, colour & 255];
  const head = palettes.flatMap(({ drawings, numbers }) => [drawings & 255, drawings >> 8, numbers.size, ...[...numbers.keys()].flatMap(id => [...three(Math.floor(id / 0x1000000)), ...three(id % 0x1000000)])]);
  return Buffer.concat([Buffer.from([palettes.length, ...head]), Buffer.from(body)]);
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
  return { standing: part('standing'), rest: part('rest') };
}

export function pixelSheet(): Plugin {
  let build = false, packed: ReturnType<typeof packSheet> | undefined;
  const sheet = () => packed ??= packSheet(build ? 9 : 1), url = '/src/render/pixel/atlas.bin';
  return {
    name: 'pixel-sheet',
    configResolved(config) { build = config.command === 'build'; },
    resolveId: { order: 'pre', handler(id) {
      if (id === 'virtual:pixel-sheet') return '\0pixel-sheet';
      if (build && /(?:^|\/)atlas\.json$/.test(id)) return '\0pixel-frames';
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
      // The name keeps it with the Pixel files of the offline worker (public/sw.js, STYLE_FILES).
      const sheetUrl = build ? `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name: 'atlas.bin', source: rest })}` : JSON.stringify(url);
      return `export const standing = ${JSON.stringify(standing.toString('base64'))};\nexport const sheetUrl = ${sheetUrl};\n`;
    },
    configureServer(server) {
      server.watcher.on('change', path => { if (/[\\/]pixel[\\/]atlas\.(?:webp|json)$/.test(path)) packed = undefined; });
      server.middlewares.use(url, (_req, res, next) => { sheet().then(({ rest }) => { res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Cache-Control', 'no-cache'); res.end(rest); }, next); });
    },
  };
}
