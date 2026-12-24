// npx tsx tools/lesson-clips/draft.mts <outdir> [clip ids]: draws the lesson clips without a browser. For each clip: a silent mp4, a strip of
// stills, the three stills of reduced motion, and the numbers: longest freeze, largest jump, seam of the loop, one frame alone = in order.
// KD_BARE=1 leaves the words out, for a reviewer. capture.mjs does the same in a real browser and must give the same pictures.
import sharp from 'sharp';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SoftCanvas, softDocument } from './soft-canvas.mjs';
import { CLIPS } from '../../src/interface/clips/clips';
import { compile } from '../../src/interface/clips/script';
import { clipView, picturesOf, stillsOf } from '../../src/interface/clips/draw';

(globalThis as unknown as { document: unknown }).document = softDocument;
const root = join(import.meta.dirname, '../..'), [out, ...only] = process.argv.slice(2), STEP = 40, bare = process.env.KD_BARE === '1';
const load = async (path: string) => { const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height } as unknown as CanvasImageSource; };
const todo = CLIPS.filter(c => !only.length || only.includes(c.id));
const sheet = await load(join(root, 'src/render/pixel/atlas.webp')), pictures = new Map<string, CanvasImageSource>();
for (const name of new Set(todo.flatMap(picturesOf))) pictures.set(name, await load(join(root, name.startsWith('card-') ? 'public/ui/pixel-art' : 'src/interface/clips/art', `${name}.webp`)));
for (const d of ['clips', 'strips', 'stills', 'blind']) mkdirSync(join(out, d), { recursive: true });

type Raw = { data: Buffer; w: number; h: number };
const sheetOf = (frames: Raw[], wide: number, path: string) => {
  const { w, h } = frames[0], rows = Math.ceil(frames.length / wide);
  return sharp({ create: { width: wide * (w + 8) + 8, height: rows * (h + 8) + 8, channels: 4, background: { r: 12, g: 15, b: 19, alpha: 1 } } })
    .composite(frames.map((f, i) => ({ input: f.data, raw: { width: w, height: h, channels: 4 as const }, left: 8 + i % wide * (w + 8), top: 8 + Math.floor(i / wide) * (h + 8) }))).png().toFile(path);
};
const differ = (a: Raw, b: Raw) => { let k = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) k++; return 400 * k / a.data.length; };

const started = Date.now();
async function one(clip: (typeof CLIPS)[number]) {
  const canvas = new SoftCanvas(), script = compile(clip), view = clipView(canvas as unknown as HTMLCanvasElement, script, { sheet, picture: name => pictures.get(name) }, { words: !bare }), { width: w, height: h } = view;
  const at = (t: number, still = false): Raw => { view.renderAt(t, still); return { data: Buffer.from(canvas.data), w, h }; };
  const frames: Raw[] = []; for (let t = 0; t < clip.ms; t += STEP) frames.push(at(t));
  let still = STEP, freeze = STEP, freezeAt = 0, jump = 0, jumpAt = 0;
  frames.forEach((f, i) => { if (!i) return; const d = differ(frames[i - 1], f); if (d) still = STEP; else if ((still += STEP) > freeze) { freeze = still; freezeAt = i * STEP; } if (d > jump) { jump = d; jumpAt = i * STEP; } });
  const pure = [7, 91, 33, 60, 2].every(i => { const n = Math.min(i, frames.length - 1); at((i * 977) % clip.ms); return !differ(at(n * STEP), frames[n]); });
  const ff = spawn('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(1000 / STEP), '-i', 'pipe:0', '-vf', `scale=${Math.floor(w * 1.5) * 2}:${Math.floor(h * 1.5) * 2}:flags=neighbor`,
    '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-threads', '2', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(out, 'clips', `${clip.id}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(ff, 'close'); ff.stdin.end(Buffer.concat(frames.map(f => f.data)));
  // The reviewer's pages: twelve stills each, about a quarter of a second apart, with the moments of each hit among them.
  const pick = new Set<number>(); for (let i = 0; i < frames.length - 12; i += 7) pick.add(i);
  for (const hit of view.hits) { const k = Math.floor(hit / STEP), near = [...pick].sort((a, b) => Math.abs(a - k) - Math.abs(b - k))[0]; pick.delete(near); pick.add(Math.max(0, k - 1)); pick.add(k + 2); }
  const chosen = [...pick].sort((a, b) => a - b).map(i => frames[i]), pages: Promise<unknown>[] = [];
  for (let p = 0; p < chosen.length; p += 12) pages.push(sheetOf(chosen.slice(p, p + 12), 4, join(out, 'blind', `${clip.id}-${p / 12 + 1}.png`)));
  const [[code]] = await Promise.all([closed, sheetOf(frames.filter((_, i) => i % 6 === 0), 6, join(out, 'strips', `${clip.id}.png`)), sheetOf(stillsOf(script).map(t => at(t, true)), 3, join(out, 'stills', `${clip.id}.png`)), ...pages]);
  if (code) throw new Error(`ffmpeg ended with ${code} for ${clip.id}`);
  const sum = createHash('sha1'); for (const f of frames) sum.update(f.data);
  return { id: clip.id, seconds: clip.ms / 1000, 'longest freeze ms': freeze, 'freeze at': freezeAt, 'largest jump %': +jump.toFixed(1), 'jump at': jumpAt, 'seam %': +differ(frames.at(-1)!, frames[0]).toFixed(1), 'alone = in order': pure, bytes: JSON.stringify(clip).length, sum: sum.digest('hex').slice(0, 10) };
}
const table: Awaited<ReturnType<typeof one>>[] = [], queue = [...todo];
await Promise.all([0, 1, 2].map(async () => { for (let c; (c = queue.shift());) table.push(await one(c)); }));
table.sort((a, b) => todo.findIndex(c => c.id === a.id) - todo.findIndex(c => c.id === b.id)); console.table(table);
writeFileSync(join(out, 'numbers.json'), JSON.stringify(table, null, 1)); console.log(`${Date.now() - started} ms`);
