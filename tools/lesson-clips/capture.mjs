// node tools/lesson-clips/capture.mjs <outdir> [clip ids]: for each lesson clip a silent mp4, a strip of stills at four a second,
// the three stills of reduced motion, and the numbers: longest freeze, largest jump, seam of the loop, one frame alone = in order.
// KD_CLIPS is the address of the page that build.mjs makes.
import { chromium } from 'playwright';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [out, ...only] = process.argv.slice(2), STEP = 40, base = process.env.KD_CLIPS;
const bare = process.env.KD_BARE === '1'; // for a reviewer: neutral names, no hand
const browser = await chromium.launch({ args: ['--mute-audio'] });
const run = promisify(execFile), every = +(process.env.KD_EVERY ?? 6), wide = +(process.env.KD_WIDE ?? 6);
async function open() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on('pageerror', e => { console.error('page error:', e.message); process.exitCode = 1; });
  page.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.goto(`${base}?frames${bare ? '&bare' : ''}`); await page.waitForFunction(() => window.clips); return page;
}
const started = Date.now(), pages = [await open()], ids = await pages[0].evaluate(() => window.clips.map(c => c.clip.id)), todo = ids.filter(i => !only.length || only.includes(i)), table = [];
/** Three pages share the clips. */
async function worker(page) { for (let id; (id = todo.shift());) await capture(page, id); }
async function capture(page, id) {
  const dir = join(out, 'frames', id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const r = await page.evaluate(async ({ id, STEP }) => {
    const { view, clip } = window.clips.find(c => c.clip.id === id), canvas = document.querySelector(`#${id} canvas`), g = canvas.getContext('2d', { willReadFrequently: true });
    const n = Math.floor(clip.ms / STEP), png = [], jumps = []; let before = null, first = null, freeze = 0, still = 0, freezeAt = 0;
    const read = t => { view.renderAt(t); return g.getImageData(0, 0, canvas.width, canvas.height).data; };
    const differ = (a, b) => { let k = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) k++; return 400 * k / a.length; };
    for (let i = 0; i < n; i++) { const now = read(i * STEP); png.push(canvas.toDataURL('image/png').slice(22)); if (before) { const d = differ(before, now); jumps.push(d); if (d === 0) { still += STEP; if (still > freeze) { freeze = still; freezeAt = i * STEP; } } else still = 0; } else first = now; before = now; }
    const seam = differ(before, first), top = jumps.indexOf(Math.max(...jumps));
    // One frame drawn alone, after others in a mixed order, is the same picture.
    let pure = true; for (const i of [7, 91, 33, 60, 2]) { const t = Math.min(i, n - 1) * STEP; read((i * 977) % clip.ms); const a = read(t).slice(); read(clip.ms - 80); const b = read(t); if (differ(a, b)) pure = false; }
    return { png, ms: clip.ms, freeze: freeze + STEP, freezeAt, jump: jumps[top], jumpAt: (top + 1) * STEP, seam, pure, w: canvas.width, h: canvas.height, hits: view.hits };
  }, { id, STEP });
  r.png.forEach((p, i) => writeFileSync(join(dir, `${String(i).padStart(4, '0')}.png`), Buffer.from(p, 'base64')));
  mkdirSync(join(out, 'clips'), { recursive: true }); mkdirSync(join(out, 'strips'), { recursive: true });
  const name = bare ? createHash('sha1').update(id + 'clip').digest('hex').slice(0, 6) : id;
  const ff = (...args) => run('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-framerate', String(1000 / STEP), '-i', join(dir, '%04d.png'), ...args]);
  const shots = Math.ceil(r.png.length / every); // a still each 240 ms
  await Promise.all([
    ff('-vf', `scale=${Math.floor(r.w * 3 / 2) * 2}:${Math.floor(r.h * 3 / 2) * 2}:flags=neighbor`, '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(out, 'clips', `${name}.mp4`)),
    ff('-vf', `select='not(mod(n,${every}))',tile=${wide}x${Math.ceil(shots / wide)}:padding=6:margin=6:color=0x0c0f13`, '-frames:v', '1', '-fps_mode', 'passthrough', '-update', '1', join(out, 'strips', `${name}.png`)),
  ]);
  table.push({ id, seconds: r.ms / 1000, 'longest freeze ms': r.freeze, 'at': r.freezeAt, 'largest jump %': +r.jump.toFixed(1), 'jump at': r.jumpAt, 'seam %': +r.seam.toFixed(1), 'alone = in order': r.pure, hits: r.hits.join(' ') });
}
await Promise.all([worker(pages[0]), ...await Promise.all([open(), open()]).then(p => p.map(worker))]);
table.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); console.table(table); console.log(`${Date.now() - started} ms`); writeFileSync(join(out, 'numbers.json'), JSON.stringify(table, null, 1));
await browser.close();
