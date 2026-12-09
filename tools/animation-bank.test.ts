import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { afterEach, expect, it } from 'vitest';
import { ghostScore, matteFringe, measureFrame, readFrame, registerFrame } from './anim/frames.mjs';
import { geometryFromManifest, edgeFor } from './anim/geometry.mjs';
import { midpointPlan, planTiming } from './anim/plan.mjs';
import { makeBank } from './anim/bank.mjs';
import { promote } from './anim/promote.mjs';
import { matchesRest } from './anim/movement.mjs';
import { runGates } from './anim/gates.mjs';

let dir = '';
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

it('fails a matte rim but passes a clean dark edge near the matte', () => {
  const makeFrame = (interior: number[], edge: number[]) => {
    const width = 48, height = 48, data = Buffer.alloc(width * height * 4);
    for (let y = 8; y < 40; y++) for (let x = 8; x < 40; x++) {
      const rim = x === 8 || x === 39 || y === 8 || y === 39;
      const p = (y * width + x) * 4;
      data.set([...(rim ? edge : interior), rim ? 128 : 255], p);
    }
    const image = { data, width, height }, measure = measureFrame(image);
    return { file: 'fixture', method: 'authored', sources: [], metadata: { channels: 4 }, measure,
      fringe: matteFringe(image, measure), ghost: ghostScore(image), sha256: 'a'.repeat(64), timeMs: 0 };
  };
  const halo = makeFrame([180, 160, 140], [44, 52, 46]);
  const dark = makeFrame([50, 60, 55], [50, 60, 55]);
  const haloCheck = (frame: typeof halo) => runGates({ bank: { pivot: [24, 39] }, frames: [frame, { ...frame, timeMs: 15 }],
    geometry: { pivot: [24, 39] }, plan: { frameCount: 2, durationMs: 15, frameMs: 15 } }).checks.find(check => check.name === 'matte-halo');
  expect(haloCheck(halo)?.ok).toBe(false);
  expect(halo.fringe.ratio).toBeGreaterThan(0.3);
  expect(haloCheck(dark)?.ok).toBe(true);
  expect(dark.fringe.ratio).toBe(0);
});

/** A 96x96 key with a 60 px tall blob whose lowest row is one pixel above the pivot. */
async function key(path: string, shift: number, colour: [number, number, number]) {
  const size = 96, data = Buffer.alloc(size * size * 4);
  for (let y = 20; y < 80; y++) for (let x = 30 + shift; x < 66 + shift; x++) {
    const offset = (y * size + x) * 4;
    data[offset] = colour[0]; data[offset + 1] = colour[1]; data[offset + 2] = colour[2]; data[offset + 3] = 255;
  }
  await sharp(data, { raw: { width: size, height: size, channels: 4 } }).png().toFile(path);
  return digest(await readFile(path));
}

async function fixture() {
  dir = await mkdtemp(join(tmpdir(), 'animation-bank-'));
  const keys = join(dir, 'keys');
  await mkdir(keys);
  const hashes: string[] = [];
  hashes.push(await key(join(keys, '000.png'), 0, [40, 90, 200]));
  hashes.push(await key(join(keys, '001.png'), 2, [60, 100, 210]));
  hashes.push(await key(join(keys, '002.png'), 4, [80, 110, 220]));
  const endpoints = Object.fromEntries(hashes.map((hash, index) => [hash, { bank: `fixture-${index}`, role: index === 0 ? 'first' : 'last', facing: index === 0 ? 'SE' : 'S' }]));
  const geometry = { character: 'pawn', army: 'white', canvas: [96, 96], pivot: [48, 80], bodyHeightPx: 60, boardScale: null, authority: { kind: 'fixture', path: join(dir, 'authority.json'), sha256: 'a'.repeat(64) }, endpoints };
  const geometryPath = join(dir, 'geometry.json');
  await writeFile(geometryPath, JSON.stringify(geometry));
  return { keys, geometry, geometryPath, hashes };
}

it('plans a dyadic timing and a parent-first midpoint order', () => {
  const plan = planTiming({ durationMs: 120, frameMs: 15 }, 3);
  expect(plan).toMatchObject({ frameCount: 9, keyIndexes: [0, 4, 8], steps: 4, hold: false });
  expect(() => planTiming({ durationMs: 100, frameMs: 15 }, 3)).toThrow('multiple of frameMs');
  expect(() => planTiming({ durationMs: 90, frameMs: 15 }, 3)).toThrow('power-of-two');
  expect(() => planTiming({ durationMs: 105, frameMs: 15 }, 2)).toThrow('power-of-two');
  const midpoints = midpointPlan([0, 4, 8]);
  expect(midpoints.map(point => point.index)).toEqual([2, 1, 3, 6, 5, 7]);
  for (const point of midpoints) {
    expect(point.left).toBeLessThan(point.index);
    expect(point.right).toBeGreaterThan(point.index);
  }
  expect(edgeFor('turn', 'SE-S')).toEqual({ from: 'SE', to: 'S', facing: 'S' });
  expect(() => edgeFor('idle', 'SE-S')).toThrow('Only a turn');
});

it('reads locked geometry and endpoints from the runtime manifest', async () => {
  dir = await mkdtemp(join(tmpdir(), 'animation-geometry-'));
  const manifest = {
    schemaVersion: 1, sourceToRuntimeScale: 0.5,
    banks: [
      { id: 'white-idle', character: 'pawn', army: 'white', kind: 'idle', facing: 'SE', canvasSize: [48, 48], pivot: [24, 40], bodyHeightPx: 30, registrationHeightPx: 30, frames: [{ sourceSha256: 'b'.repeat(64) }, { sourceSha256: 'b'.repeat(64) }] },
      { id: 'white-turn-SE-S', character: 'pawn', army: 'white', kind: 'turn', from: 'SE', to: 'S', facing: 'S', canvasSize: [48, 48], pivot: [24, 40], bodyHeightPx: 30, registrationHeightPx: 30, frames: [{ sourceSha256: 'b'.repeat(64) }, { sourceSha256: 'c'.repeat(64) }] },
    ],
  };
  const path = join(dir, 'manifest.json');
  await writeFile(path, JSON.stringify(manifest));
  const geometry = await geometryFromManifest(path, 'pawn', 'white');
  expect(geometry.canvas).toEqual([96, 96]);
  expect(geometry.pivot).toEqual([48, 80]);
  expect(geometry.bodyHeightPx).toBe(60);
  expect(geometry.authority.sha256).toBe(digest(await readFile(path)));
  expect(geometry.endpoints['b'.repeat(64)]).toMatchObject({ bank: 'white-idle', facing: 'SE' });
  expect(geometry.endpoints['c'.repeat(64)]).toMatchObject({ bank: 'white-turn-SE-S', role: 'last', facing: 'S' });
  await expect(geometryFromManifest(path, 'rook', 'white')).rejects.toThrow('no bank');
});

it('keeps a locked key on every pixel and registers a smaller key to the pivot', async () => {
  const { geometryPath, keys } = await fixture();
  const geometry = JSON.parse(await readFile(geometryPath, 'utf8'));
  const locked = await readFrame(join(keys, '000.png'));
  const kept = await registerFrame(locked, geometry);
  expect(kept.transform.identity).toBe(true);
  expect(kept.frame.data.equals(locked.data)).toBe(true);
  const measured = measureFrame(locked);
  expect(measured.bottom).toBe(79);
  expect(Math.abs(measured.contentHeight - geometry.bodyHeightPx)).toBeLessThanOrEqual(2);

  const smallPath = join(dir, 'small.png');
  await sharp({ create: { width: 48, height: 48, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp(join(keys, '000.png')).resize(48, 48, { kernel: 'nearest' }).toBuffer(), top: 0, left: 0 }]).png().toFile(smallPath);
  const scaled = await registerFrame(await readFrame(smallPath), geometry);
  expect(scaled.transform.identity).toBe(false);
  const after = measureFrame({ ...scaled.frame, width: 96, height: 96 });
  expect(Math.abs(after.bottom - geometry.pivot[1])).toBeLessThanOrEqual(1);
  expect(Math.abs(after.contentHeight - geometry.bodyHeightPx)).toBeLessThanOrEqual(2);
  expect(Math.abs(after.footCenterX - geometry.pivot[0])).toBeLessThanOrEqual(1);
});

it('makes a candidate bank through the gates with a stub in-betweener', async () => {
  const { keys, geometryPath, geometry } = await fixture();
  const stub = join(dir, 'stub.mjs');
  await writeFile(stub, `import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const base = dirname(process.argv[2]);
for (const frame of plan.frames) { const out = resolve(base, frame.output); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, readFileSync(resolve(base, frame.left))); }
writeFileSync(resolve(base, 'report.json'), JSON.stringify({ frames: plan.frames.length }));
`);
  const output = join(dir, 'out');
  const result = await makeBank({ character: 'pawn', army: 'white', kind: 'turn', facing: 'SE-S', keys, geometry: geometryPath, output, infer: `node ${stub}`, timing: { durationMs: 60, frameMs: 15 }, preview: false });
  expect(result.gates).toBe('pass');
  expect(result.frames).toBe(5);
  const bank = JSON.parse(await readFile(result.candidate, 'utf8'));
  expect(bank).toMatchObject({ id: 'white-turn-SE-S', status: 'candidate', kind: 'turn', from: 'SE', to: 'S', facing: 'S', durationMs: 60, canvasSize: [96, 96], pivot: [48, 80] });
  expect(bank.frames.map((frame: any) => frame.method)).toEqual(['authored', 'rife', 'authored', 'rife', 'authored']);
  const gates = JSON.parse(await readFile(join(output, 'gates.json'), 'utf8'));
  expect(gates.status).toBe('pass');
  expect(gates.checks.map((check: any) => check.name)).toEqual(['rgba', 'exterior', 'matte-halo', 'ghost', 'geometry', 'endpoints', 'timing', 'provenance']);
  const provenance = JSON.parse(await readFile(join(output, 'provenance.json'), 'utf8'));
  expect(provenance.frames[1].sources).toEqual([bank.frames[0].sha256, bank.frames[2].sha256]);

  const broken = await makeBank({ character: 'pawn', army: 'white', kind: 'turn', facing: 'SE-S', keys, geometryRecord: { ...geometry, endpoints: {} }, output: join(dir, 'broken'), infer: `node ${stub}`, timing: { durationMs: 60, frameMs: 15 }, preview: false }).catch(error => error);
  expect(broken.message).toContain('Gates failed');
  expect(broken.gates.failing.join(' ')).toContain('endpoints');
});

it('screens ghost limbs and holds the nearest clean frame with its hash', async () => {
  const { keys, geometryPath } = await fixture();
  const source = await readFrame(join(keys, '000.png'));
  for (let y = 30; y < 50; y++) for (let x = 5; x < 15; x++) source.data[(y * 96 + x) * 4 + 3] = 128;
  const blob = join(dir, 'blob.png');
  await sharp(source.data, { raw: { width: 96, height: 96, channels: 4 } }).png().toFile(blob);
  const stub = join(dir, 'ghost-stub.mjs');
  await writeFile(stub, `import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8')), base = dirname(process.argv[2]);
for (const frame of plan.frames) { const out = resolve(base, frame.output); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, readFileSync(frame.output.endsWith('001.png') ? ${JSON.stringify(blob)} : resolve(base, frame.left))); }
writeFileSync(resolve(base, 'report.json'), '{}');`);
  const options = { character: 'pawn', army: 'white', kind: 'turn', facing: 'SE-S', keys, geometry: geometryPath, infer: `node ${stub}`, timing: { durationMs: 60, frameMs: 15 }, preview: false };
  const plain = await makeBank({ ...options, output: join(dir, 'plain') }).catch(error => error);
  expect(plain.gates.checks.find((check: any) => check.name === 'ghost')).toMatchObject({ ok: false, metrics: { worst: 'frames/001.png' } });
  const result = await makeBank({ ...options, output: join(dir, 'hold'), ghostRepair: 'hold' });
  expect(result.gates).toBe('pass');
  const bank = JSON.parse(await readFile(result.candidate, 'utf8'));
  expect(bank.frames[1]).toMatchObject({ method: 'hold', sha256: bank.frames[0].sha256, sources: [bank.frames[0].sha256] });
  const report = JSON.parse(await readFile(join(dir, 'hold', 'gates.json'), 'utf8'));
  expect(report.checks.find((check: any) => check.name === 'ghost').ok).toBe(true);
  const provenance = JSON.parse(await readFile(join(dir, 'hold', 'provenance.json'), 'utf8'));
  expect(provenance.frames[1]).toMatchObject({ method: 'hold', transform: null });
});

it('allows soft art present in authored frames and measures the exact radius', () => {
  const width = 32, height = 32;
  // A 10x10 opaque core (100 px). Ghost score counts far semi-transparent pixels per core pixel.
  const soft = (ghostPixels: number) => {
    const data = Buffer.alloc(width * height * 4);
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) data[(y * width + x) * 4 + 3] = 255;
    data[(10 * width + 7) * 4 + 3] = 128; // exactly 3 px from the core: near, so it does not count
    data[(10 * width + 6) * 4 + 3] = 128; // exactly 4 px from the core: the first ghost
    for (let i = 1; i < ghostPixels; i++) data[((10 + i) * width + 2) * 4 + 3] = 128; // 8 px clear of the core
    return { data, width, height };
  };
  const frame = (ghostPixels: number, method: string, timeMs = 0) => {
    const image = soft(ghostPixels), measure = measureFrame(image);
    return { file: `${method}-${ghostPixels}`, method, sources: [], metadata: { channels: 4 }, measure,
      fringe: matteFringe(image, measure), ghost: ghostScore(image), sha256: 'a'.repeat(64), timeMs };
  };
  expect(ghostScore(soft(1))).toBe(0.01); // only the 4 px pixel counts
  const authored = frame(10, 'authored');
  expect(authored.ghost).toBe(0.1);
  const softInbetween = frame(12, 'rife', 15);
  expect(softInbetween.ghost).toBe(0.12);
  const plan = { frameCount: 3, durationMs: 30, frameMs: 15 };
  const passes = runGates({ bank: { pivot: [16, 19] }, frames: [authored, softInbetween, { ...authored, timeMs: 30 }],
    geometry: { pivot: [16, 19] }, plan });
  expect(passes.checks.find(check => check.name === 'ghost').ok).toBe(true);
  const ghostedInbetween = frame(14, 'rife', 15);
  expect(ghostedInbetween.ghost).toBeGreaterThan(authored.ghost + 0.035);
  const fails = runGates({ bank: { pivot: [16, 19] }, frames: [authored, ghostedInbetween, { ...authored, timeMs: 30 }],
    geometry: { pivot: [16, 19] }, plan });
  expect(fails.checks.find(check => check.name === 'ghost').ok).toBe(false);
});

it('keeps the shipped movement rest at its pivot and scale on a padded canvas', async () => {
  const { keys, geometry, hashes } = await fixture();
  await writeFile(join(keys, '002.png'), await readFile(join(keys, '000.png')));
  const pose = await readFrame(join(keys, '001.png'));
  pose.data[(40 * pose.width) * 4] = 200;
  pose.data[(40 * pose.width) * 4 + 3] = 255;
  await sharp(pose.data, { raw: { width: pose.width, height: pose.height, channels: 4 } }).png().toFile(join(keys, '001.png'));
  const manifest = join(dir, 'runtime.json');
  const runtime = { sourceToRuntimeScale: 0.5, banks: [{ id: 'turn', character: 'pawn', army: 'white', kind: 'turn', from: 'SE', to: 'S', canvasSize: [48, 48], pivot: [24, 40], registrationHeightPx: 35, boardScale: null, frames: [{ sourceSha256: hashes[0] }, { sourceSha256: hashes[2] }] }] };
  await writeFile(manifest, JSON.stringify(runtime));
  const authority = { kind: 'runtime-manifest', path: manifest, sha256: digest(await readFile(manifest)) };
  const stub = join(dir, 'stub.mjs');
  await writeFile(stub, `import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8')), base = dirname(process.argv[2]);
for (const frame of plan.frames) { const out = resolve(base, frame.output); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, readFileSync(resolve(base, frame.left))); }
writeFileSync(resolve(base, 'report.json'), '{}');`);
  const output = join(dir, 'movement');
  const options = { character: 'pawn', army: 'white', kind: 'movement', facing: 'SE', keys, geometryRecord: { ...geometry, bodyHeightPx: 85, authority }, output, infer: `node ${stub}`, timing: { durationMs: 60, frameMs: 15 }, preview: false };
  const result = await makeBank(options);
  expect(result.gates).toBe('pass');
  const bank = JSON.parse(await readFile(result.candidate, 'utf8'));
  const rest = await readFrame(join(keys, '000.png'));
  const first = await readFrame(join(output, bank.frames[0].url));
  const last = await readFrame(join(output, bank.frames.at(-1).url));
  const placed = measureFrame(await readFrame(join(output, bank.frames[2].url)));
  const offset = [bank.pivot[0] - 48, bank.pivot[1] - 80];
  expect(bank.bodyHeightPx).toBe(70);
  expect(bank.canvasSize[0]).toBeGreaterThan(96);
  expect(offset.every((n: number) => n % 2 === 0)).toBe(true);
  expect(placed.borderOpaque).toBe(0);
  expect(placed.contentWidth).toBeGreaterThan(65);
  expect(placed.contentHeight).toBe(60);
  expect(bank.direction).toBe('SE');
  expect(matchesRest(first, rest, offset)).toBe(true);
  expect(matchesRest(last, rest, offset)).toBe(true);
  first.data[((offset[1] + 20) * first.width + offset[0] + 30) * 4] ^= 1;
  expect(matchesRest(first, rest, offset)).toBe(false);
  await expect(makeBank({ ...options, facing: 'N', output: join(dir, 'wrong-facing') })).rejects.toThrow('not a shipped N endpoint');
  await writeFile(join(keys, '001.png'), await readFile(join(keys, '000.png')));
  runtime.banks[0].pivot = [30, 40];
  await writeFile(manifest, JSON.stringify(runtime));
  const changedAuthority = { ...authority, sha256: digest(await readFile(manifest)) };
  const identical = await makeBank({ ...options, geometryRecord: { ...geometry, pivot: [60, 80], bodyHeightPx: 70, authority: changedAuthority }, output: join(dir, 'identical') });
  const identicalBank = JSON.parse(await readFile(identical.candidate, 'utf8'));
  const middle = await readFrame(join(dir, 'identical', identicalBank.frames[2].url));
  const firstIdentical = await readFrame(join(dir, 'identical', identicalBank.frames[0].url));
  expect(middle.data.equals(firstIdentical.data)).toBe(true);
  expect(measureFrame(middle).footCenterX).toBe(measureFrame(firstIdentical).footCenterX);

  const gateFrame = { file: 'key', method: 'authored', sources: [hashes[0]], restMatch: false, metadata: { channels: 4 }, measure: { borderOpaque: 0, alphaMin: 0, alphaMax: 255, bottom: 100, footCenterX: 110 }, fringe: { ratio: 0 }, ghost: 0, sha256: hashes[0], timeMs: 0 };
  const gateReport = runGates({ bank: { pivot: [50, 100] }, frames: [gateFrame, { ...gateFrame, timeMs: 15 }], geometry, movement: { pivot: [50, 100], baseline: 100, footCenterX: 100, rest: { sha256: hashes[0] }, endpoint: {} }, plan: { frameCount: 2, durationMs: 15, frameMs: 15 } });
  expect(gateReport.checks.find((check: any) => check.name === 'geometry').ok).toBe(false);
  await expect(promote(identical.candidate, { manifest, catalog: join(dir, 'unused'), dryRun: true })).resolves.toMatchObject({ dryRun: true });
  identicalBank.pivot[0] += 2;
  await writeFile(identical.candidate, JSON.stringify(identicalBank));
  await expect(promote(identical.candidate, { manifest, catalog: join(dir, 'unused'), dryRun: true })).rejects.toThrow('facing-rest transform changed');
  await writeFile(manifest, JSON.stringify({ ...runtime, extra: true }));
  await expect(promote(identical.candidate, { manifest, catalog: join(dir, 'unused'), dryRun: true })).rejects.toThrow('runtime manifest changed');


});

it('requires the move-specific checks before promoting a painted loop', async () => {
  const { keys, hashes } = await fixture(), folder = join(dir, 'move'), catalog = join(dir, 'catalog'), runtime = join(dir, 'runtime.json');
  await mkdir(folder); await mkdir(catalog);
  const bank = { id: 'white-walk-N', character: 'pawn', army: 'white', kind: 'move', facing: 'N', status: 'candidate', frames: hashes.map((sha256, i) => ({ url: `${i}.png`, sha256 })) };
  for (let i = 0; i < hashes.length; i++) await writeFile(join(folder, `${i}.png`), await readFile(join(keys, `00${i}.png`)));
  await writeFile(join(folder, 'bank.json'), JSON.stringify(bank));
  await writeFile(runtime, JSON.stringify({ sourceToRuntimeScale: 1, banks: [{ character: 'pawn', army: 'white', kind: 'idle', canvasSize: [96,96], pivot: [48,80], registrationHeightPx: 60, frames: [{ sourceSha256: 'a'.repeat(64) }] }] }));
  const checks = ['rgba','exterior','painted-keys','timing','placement','range'].map(name => ({ name, ok: true }));
  await writeFile(join(folder, 'gates.json'), JSON.stringify({ status: 'pass', checks: checks.filter(c => c.name !== 'placement') }));
  await expect(promote(folder, { catalog, manifest: runtime, dryRun: true })).rejects.toThrow('Gate placement did not pass');
  await writeFile(join(folder, 'gates.json'), JSON.stringify({ status: 'pass', checks }));
  await expect(promote(folder, { catalog, manifest: runtime, dryRun: true })).resolves.toMatchObject({ dryRun: true, entry: { kind: 'move' } });
});

it('promotes a green candidate into the frozen catalog under its lock', async () => {
  const { keys, geometryPath, geometry } = await fixture();
  const stub = join(dir, 'stub.mjs');
  await writeFile(stub, `import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const base = dirname(process.argv[2]);
for (const frame of plan.frames) { const out = resolve(base, frame.output); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, readFileSync(resolve(base, frame.left))); }
writeFileSync(resolve(base, 'report.json'), JSON.stringify({ frames: plan.frames.length }));
`);
  const candidate = (await makeBank({ character: 'pawn', army: 'white', kind: 'turn', facing: 'SE-S', keys, geometry: geometryPath, output: join(dir, 'out'), infer: `node ${stub}`, timing: { durationMs: 60, frameMs: 15 }, preview: false })).candidate;

  const catalog = join(dir, 'catalog');
  await mkdir(join(catalog, 'banks'), { recursive: true });
  const idle = { id: 'white-idle', army: 'white', kind: 'idle', canvasSize: [96, 96], pivot: [48, 80], bodyHeightPx: 60, status: 'ready', durationMs: 15, frames: [{ url: '../assets/x.png', sha256: 'd'.repeat(64), timeMs: 0 }] };
  const idleBytes = Buffer.from(`${JSON.stringify(idle)}\n`);
  await writeFile(join(catalog, 'banks', 'idle.json'), idleBytes);
  await writeFile(join(catalog, 'manifest.json'), JSON.stringify({ schemaVersion: 1, purpose: 'fixture', reports: [], entries: [{ character: 'pawn', army: 'white', kind: 'idle', id: 'white-idle', status: 'ready', manifest: 'banks/idle.json', sha256: digest(idleBytes) }] }));
  const runtimePath = join(dir, 'runtime.json');
  const runtime = { sourceToRuntimeScale: 1, banks: [{ ...idle, character: 'pawn' }] };
  await writeFile(runtimePath, JSON.stringify(runtime));
  const options = { catalog, manifest: runtimePath };

  await writeFile(runtimePath, JSON.stringify({ ...runtime, banks: [{ ...runtime.banks[0], pivot: [49, 80] }] }));
  await expect(promote(candidate, options)).rejects.toThrow('Locked geometry changed');
  await writeFile(runtimePath, JSON.stringify(runtime));
  const gatesPath = join(dirname(candidate), 'gates.json');
  const gates = JSON.parse(await readFile(gatesPath, 'utf8'));
  await writeFile(gatesPath, JSON.stringify({ ...gates, checks: gates.checks.filter((check: any) => check.name !== 'ghost') }));
  await expect(promote(candidate, options)).rejects.toThrow('Gate ghost did not pass');
  await writeFile(gatesPath, JSON.stringify(gates));

  const bankText = await readFile(candidate, 'utf8');
  const bank = JSON.parse(bankText);
  const rgb = await sharp({ create: { width: 96, height: 96, channels: 3, background: '#ffffff' } }).png().toBuffer();
  await writeFile(join(dirname(candidate), 'opaque.png'), rgb);
  bank.frames[0] = { ...bank.frames[0], url: 'opaque.png', sha256: digest(rgb) };
  await writeFile(candidate, JSON.stringify(bank));
  await expect(promote(candidate, options)).rejects.toThrow('transparent exterior');
  await writeFile(candidate, bankText);

  const promoted = await promote(candidate, options);
  expect(promoted.entry).toMatchObject({ id: 'white-turn-SE-S', status: 'ready', manifest: expect.stringMatching(/^banks\/[a-f0-9]{64}\.json$/) });
  const manifest = JSON.parse(await readFile(join(catalog, 'manifest.json'), 'utf8'));
  expect(manifest.entries).toHaveLength(2);
  const published = JSON.parse(await readFile(join(catalog, promoted.entry.manifest), 'utf8'));
  expect(published.status).toBe('ready');
  expect(published.frames[0].url).toBe(`../assets/${published.frames[0].sha256}.png`);
  expect(existsSync(join(catalog, 'assets', `${published.frames[0].sha256}.png`))).toBe(true);
  const again = await promote(candidate, options);
  expect(again.bankSha256).toBe(promoted.bankSha256);
  expect(JSON.parse(await readFile(join(catalog, 'manifest.json'), 'utf8')).entries).toHaveLength(2);

  const failing = await makeBank({ character: 'pawn', army: 'white', kind: 'turn', facing: 'SE-S', keys, geometryRecord: { ...geometry, bodyHeightPx: 80 }, output: join(dir, 'bad'), infer: `node ${stub}`, timing: { durationMs: 60, frameMs: 15 }, preview: false }).catch(error => error);
  await expect(promote(join(dir, 'bad'), options)).rejects.toThrow('Gates did not pass');
  expect(failing.gates.status).toBe('fail');
});

it('runs a queued job through dispatch with the real bank command', async () => {
  const { keys, geometryPath } = await fixture();
  const stub = join(dir, 'stub.mjs');
  await writeFile(stub, `import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const base = dirname(process.argv[2]);
for (const frame of plan.frames) { const out = resolve(base, frame.output); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, readFileSync(resolve(base, frame.left))); }
writeFileSync(resolve(base, 'report.json'), JSON.stringify({ frames: plan.frames.length }));
`);
  const queue = join(dir, 'queue.json'), output = join(dir, 'dispatch-out'), timing = join(dir, 'timing.json');
  await writeFile(timing, JSON.stringify({ durationMs: 60, frameMs: 15 }));
  const job = { character: 'pawn', army: 'white', kind: 'turn', facing: 'SE-S', keys, output, timing };
  await writeFile(join(dir, 'job.json'), JSON.stringify(job));
  const env = { ...process.env, KINGDOWN_BANK_GEOMETRY: geometryPath, KINGDOWN_BANK_INFER: `node ${stub}`, KINGDOWN_BANK_PREVIEW: 'off', KINGDOWN_ANIM_MIN_FREE_GIB: '0' };
  const added = spawnSync(process.execPath, ['tools/anim/queue.mjs', 'add', '--queue', queue, '--job', join(dir, 'job.json')], { env, encoding: 'utf8' });
  expect(added.status).toBe(0);
  const run = spawnSync(process.execPath, ['tools/anim/dispatch.mjs', '--queue', queue, '--slots', '1'], { env, encoding: 'utf8' });
  expect(run.status, run.stderr).toBe(0);
  const jobs = JSON.parse(await readFile(queue, 'utf8'));
  expect(jobs[0].status).toBe('candidate');
  expect(existsSync(join(dirname(jobs[0].candidate), 'gates.json'))).toBe(true);
  expect(JSON.parse(await readFile(join(dirname(jobs[0].candidate), 'gates.json'), 'utf8')).status).toBe('pass');
});
