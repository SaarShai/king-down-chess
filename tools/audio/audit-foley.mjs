// Audio gate for public/audio/foley: checks each cue against the foley manifest and exits 1 on any fault.
//   node tools/audio/audit-foley.mjs [--manifest <file> (default tools/audio/foley-manifest.json)] [--offset-lu <n>] [--json <out.json>] [--reel <reel.mp3>]
// Checks: the exact file set; mp3, mono, 44100 Hz, no tags; duration in [minSec, maxSec]; true peak and
// clipping; active loudness within 2.5 LU of targetLufs + offset; mean volume over -32 dB; attack onset
// under maxOnsetMs; total bytes; the A/B takes of one cue are different recordings.
// Active loudness is BS.1770 K-weighted power over the speaking window, the same window as the
// anidoodle sfx kit (sfxCore.ts speakingWindow): 10 ms frames within 10 dB of the loudest frame, the
// contiguous run, 15..500 ms. A gated integrated value needs 400 ms blocks and is not valid for a tick.
// --reel also scores the audition reel with the anidoodle soundcheck metrics (true peak, sample
// peak, mono fold, channel correlation) when that engine and esbuild are on this machine. Its decoder
// up-mixes the mono reel to stereo at -3 dB per channel, so its peak reads 3 dB under the cue peaks.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_RUN = '/Users/za/Documents/king-down/dev/runs/papercraft-juice-audio';
const ANIDOODLE = '/Users/za/Documents/king-down/dev/.agents/skills/anidoodle/engine';
export const argOf = k => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
/** The foley manifest in the repository (a copy of the run's FOLEY_MANIFEST.json), so the gate runs on any machine. */
export const MANIFEST = join(ROOT, 'tools/audio/foley-manifest.json');
export const readManifest = () => JSON.parse(readFileSync(resolve(argOf('--manifest') ?? MANIFEST), 'utf8'));
export const offsetLu = () => Number(argOf('--offset-lu') ?? 0);

/** Mono float samples at the file's own rate (or `sr`), as a player decodes them. */
export const decode = (file, sr) => {
  const rate = sr ?? Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(rate), 'pipe:1'], { maxBuffer: 1 << 29 });
  return { x: new Float32Array(b.buffer, b.byteOffset, b.length / 4), sr: rate };
};

/** BS.1770 K-weighting: the high-shelf pre-filter, then the RLB high-pass, for any sample rate. */
export const kWeight = (x, sr) => {
  const out = new Float64Array(x.length);
  { const G = 3.999843853973347, Q = 0.7071752369554196, fc = 1681.974450955533, K = Math.tan((Math.PI * fc) / sr), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
    const a0 = 1 + K / Q + K * K, b0 = (Vh + (Vb * K) / Q + K * K) / a0, b1 = (2 * (K * K - Vh)) / a0, b2 = (Vh - (Vb * K) / Q + K * K) / a0, a1 = (2 * (K * K - 1)) / a0, a2 = (1 - K / Q + K * K) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; out[i] = y; } }
  { const fc = 38.13547087602444, Q = 0.5003270373238773, K = Math.tan((Math.PI * fc) / sr), a0 = 1 + K / Q + K * K, a1 = (2 * (K * K - 1)) / a0, a2 = (1 - K / Q + K * K) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < out.length; i++) { const xi = out[i], y = xi - 2 * x1 + x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = xi; y2 = y1; y1 = y; out[i] = y; } }
  return out;
};

/** The speaking window [a, b) in samples of K-weighted mono samples `k`. */
const speakingWindow = (k, sr) => {
  const hop = Math.round(0.01 * sr), nf = Math.ceil(k.length / hop), e = new Float64Array(nf);
  for (let f = 0; f < nf; f++) { let s = 0; for (let i = f * hop; i < Math.min(k.length, (f + 1) * hop); i++) s += k[i] * k[i]; e[f] = s; }
  let mx = 0, at = 0; for (let f = 0; f < nf; f++) if (e[f] > mx) { mx = e[f]; at = f; }
  let a = at, b = at; while (a > 0 && e[a - 1] >= mx * 0.1) a--; while (b < nf - 1 && e[b + 1] >= mx * 0.1) b++;
  let s0 = a * hop, s1 = Math.min(k.length, (b + 1) * hop); const min = Math.round(0.015 * sr), max = Math.round(0.5 * sr);
  if (s1 - s0 > max) { const c = at * hop + hop / 2; s0 = Math.max(s0, Math.round(c - max / 2)); s1 = Math.min(s1, s0 + max); }
  if (s1 - s0 < min) s1 = Math.min(k.length, s0 + min);
  return [s0, s1];
};

/** 4x polyphase windowed-sinc true peak (the anidoodle meter), in dBTP. */
const truePeak = x => {
  const O = 4, T = 16, h = [];
  for (let ph = 0; ph < O; ph++) { const row = []; for (let t = 0; t < T; t++) { const u = t - T / 2 + 1 - ph / O, w = 0.5 + 0.5 * Math.cos((Math.PI * u) / (T / 2)); row.push(u === 0 ? 1 : (Math.sin(Math.PI * u) / (Math.PI * u)) * w); } h.push(row); }
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]); if (a > peak) peak = a;
    if (a < peak * 0.5) continue;
    for (let ph = 1; ph < O; ph++) { let s = 0; for (let t = 0; t < T; t++) { const j = i + t - T / 2 + 1; if (j >= 0 && j < x.length) s += x[j] * h[ph][t]; } if (Math.abs(s) > peak) peak = Math.abs(s); }
  }
  return 20 * Math.log10(Math.max(peak, 1e-12));
};

const db = v => 20 * Math.log10(Math.max(v, 1e-12));
/** Every number the gate and the curator use, from decoded samples. */
export const measure = ({ x, sr }) => {
  const k = kWeight(x, sr), [a, b] = speakingWindow(k, sr);
  let s = 0; for (let i = a; i < b; i++) s += k[i] * k[i];
  let peak = 0, sq = 0, clipped = 0; for (const v of x) { const m = Math.abs(v); if (m > peak) peak = m; sq += v * v; if (m >= 0.99997) clipped++; }
  // onset: the first 1 ms frame within 30 dB of the loudest 1 ms frame
  const ms = Math.round(sr / 1000), fr = []; for (let i = 0; i + ms <= x.length; i += ms) { let e = 0; for (let j = i; j < i + ms; j++) e += x[j] * x[j]; fr.push(Math.sqrt(e / ms)); }
  const top = Math.max(...fr), onsetMs = fr.findIndex(r => r >= top * 10 ** (-30 / 20));
  return {
    durationSec: x.length / sr, activeLufs: -0.691 + 10 * Math.log10(Math.max(s / (b - a), 1e-20)), windowMs: Math.round(((b - a) / sr) * 1000),
    truePeakDbtp: truePeak(x), samplePeakDb: db(peak), meanVolumeDb: db(Math.sqrt(sq / x.length)), clipped, onsetMs, peakAtMs: Math.round((fr.indexOf(top) * ms * 1000) / sr),
  };
};

/** The ffmpeg view of one file: format, stream and every tag it holds. */
export const probe = file => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }));
export const ffmpegTruePeak = file => {
  const r = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = [...r.stderr.matchAll(/Peak:\s+(-?[\d.]+|-inf)/g)].at(-1); return m ? Number(m[1] === '-inf' ? -Infinity : m[1]) : NaN;
};

/** Highest normalized cross-correlation of two signals over lags up to `maxLag` samples. */
export const xcorr = (p, q, maxLag) => {
  const n = Math.min(p.length, q.length); let ep = 0, eq = 0; for (let i = 0; i < n; i++) { ep += p[i] * p[i]; eq += q[i] * q[i]; }
  let best = 0; const norm = Math.sqrt(ep * eq) || 1;
  for (let lag = -maxLag; lag <= maxLag; lag += 4) { let s = 0; for (let i = Math.max(0, -lag); i < n && i + lag < n; i++) s += p[i] * q[i + lag]; best = Math.max(best, Math.abs(s) / norm); }
  return best;
};

/** Scores one mp3 against its cue. Returns { row, faults }. */
export const auditCue = (file, cue, fmt, offset = 0) => {
  const faults = [], fail = t => faults.push(`${cue.file}: ${t}`);
  const p = probe(file), st = p.streams?.[0] ?? {}, raw = readFileSync(file);
  if (st.codec_name !== 'mp3') fail(`codec ${st.codec_name}, want mp3`);
  if (st.channels !== fmt.channels) fail(`${st.channels} channels, want ${fmt.channels}`);
  if (Number(st.sample_rate) !== fmt.sampleRate) fail(`${st.sample_rate} Hz, want ${fmt.sampleRate}`);
  const tags = { ...(p.format?.tags ?? {}), ...(st.tags ?? {}) };
  if (Object.keys(tags).length) fail(`holds tags ${Object.keys(tags).join(', ')}`);
  if (raw.subarray(0, 3).toString('latin1') === 'ID3' || (raw.length > 128 && raw.subarray(raw.length - 128, raw.length - 125).toString('latin1') === 'TAG')) fail('holds an ID3 block');
  const kbps = Math.round(Number(st.bit_rate ?? p.format?.bit_rate) / 1000); // the stream rate: the format rate counts the Xing frame, which is large in a short file
  if (Math.abs(kbps - fmt.bitrateKbps) > 4) fail(`${kbps} kbps, want ${fmt.bitrateKbps}`);
  const m = measure(decode(file)), tp = Math.max(m.truePeakDbtp, ffmpegTruePeak(file)), dur = Number(p.format?.duration ?? m.durationSec), target = cue.targetLufs + offset;
  if (!(dur >= cue.minSec && dur <= cue.maxSec)) fail(`duration ${dur.toFixed(3)} s, want ${cue.minSec}..${cue.maxSec}`);
  if (tp > fmt.maxTruePeakDbtp) fail(`true peak ${tp.toFixed(2)} dBTP, want <= ${fmt.maxTruePeakDbtp}`);
  if (m.clipped) fail(`${m.clipped} samples at full scale`);
  if (Math.abs(m.activeLufs - target) > 2.5) fail(`active loudness ${m.activeLufs.toFixed(1)} LUFS, want ${target} +-2.5`);
  if (!(m.meanVolumeDb > -32)) fail(`mean volume ${m.meanVolumeDb.toFixed(1)} dB, want > -32`);
  if (!(m.onsetMs >= 0 && m.onsetMs < fmt.maxOnsetMs)) fail(`onset ${m.onsetMs} ms, want < ${fmt.maxOnsetMs}`);
  return { row: { file: cue.file, durationSec: +dur.toFixed(3), activeLufs: +m.activeLufs.toFixed(1), targetLufs: target, truePeakDbtp: +tp.toFixed(2), meanVolumeDb: +m.meanVolumeDb.toFixed(1), onsetMs: m.onsetMs, clipped: m.clipped, kbps, bytes: raw.length }, faults };
};

/** The anidoodle soundcheck numbers for the reel; null when that engine or esbuild is missing here. */
export const reelCheck = async reel => {
  const src = join(ANIDOODLE, 'src/canvas-core/music/soundcheck.ts');
  if (!existsSync(src)) return null;
  let build; try { ({ build } = await import('esbuild')); } catch { return null; }
  const r = await build({ entryPoints: [src], bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'error' });
  const C = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', reel, '-f', 'f32le', '-ac', '2', '-ar', '48000', 'pipe:1'], { maxBuffer: 1 << 30 });
  const f = new Float32Array(b.buffer, b.byteOffset, b.length / 4), n = f.length / 2, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
  const { measures: m } = C.analyze(L, R, 48000), rows = C.evaluate(m).filter(x => ['truePeak', 'monoLoss', 'corr', 'sideMid'].includes(x.key));
  return { truePeak: m.truePeak, samplePeak: m.samplePeak, monoDrop: m.monoDrop, monoLoss: m.monoLoss, corr: m.corr, sideMid: m.sideMid, bands: m.bands, rows: rows.map(x => ({ key: x.key, status: x.status, text: x.text })) };
};

const main = async () => {
  const man = readManifest(), fmt = man.format, dir = join(ROOT, man.publicDir), offset = offsetLu(), faults = [], rows = [];
  const want = new Set(man.cues.map(c => c.file)), have = existsSync(dir) ? readdirSync(dir).filter(f => !f.startsWith('.')) : [];
  for (const f of want) if (!have.includes(f)) faults.push(`${f}: missing`);
  for (const f of have) if (!want.has(f)) faults.push(`${f}: stray file, not in the manifest`);
  for (const cue of man.cues) { const f = join(dir, cue.file); if (!existsSync(f)) continue; const r = auditCue(f, cue, fmt, offset); rows.push(r.row); faults.push(...r.faults); }
  const total = have.filter(f => want.has(f)).reduce((s, f) => s + statSync(join(dir, f)).size, 0);
  if (total > fmt.maxTotalBytes) faults.push(`total ${total} bytes, want <= ${fmt.maxTotalBytes}`);
  const pairs = [];
  for (const c of man.cues.filter(c => /-a$/.test(c.id))) {
    const other = man.cues.find(d => d.id === c.id.replace(/-a$/, '-b')); if (!other || !existsSync(join(dir, c.file)) || !existsSync(join(dir, other.file))) continue;
    const A = decode(join(dir, c.file)), B = decode(join(dir, other.file)), r = xcorr(A.x, B.x, Math.round(0.05 * A.sr));
    pairs.push({ a: c.file, b: other.file, xcorr: +r.toFixed(3) }); if (r > 0.9) faults.push(`${c.file} and ${other.file}: the same take (cross-correlation ${r.toFixed(2)})`);
  }
  let reel = null; const reelFile = argOf('--reel');
  if (reelFile) {
    reel = await reelCheck(resolve(reelFile));
    if (reel && reel.truePeak > fmt.maxTruePeakDbtp) faults.push(`reel: true peak ${reel.truePeak.toFixed(2)} dBTP`);
    // sideMid is info only: the film profile wants stereo width, and a mono reel reads about -370 dB, the correct state here
    const graded = reel?.rows.filter(x => x.key !== 'sideMid' && x.status === 'FAIL') ?? [];
    if (graded.length) faults.push(`reel: soundcheck ${graded.map(x => x.key).join(', ')}`);
  }
  console.table(rows);
  console.log(`total ${total} bytes of ${fmt.maxTotalBytes}; A/B cross-correlation ${pairs.map(p => `${p.a.replace('.mp3', '')} ${p.xcorr}`).join(', ') || 'none'}${reel ? `; reel soundcheck ${reel.rows.map(x => `${x.key} ${x.key === "sideMid" ? "info (mono)" : x.status}`).join(', ')}` : reelFile ? '; reel soundcheck skipped (no anidoodle engine or esbuild)' : ''}`);
  if (argOf('--json')) writeFileSync(resolve(argOf('--json')), JSON.stringify({ offsetLu: offset, totalBytes: total, rows, pairs, reel, faults }, null, 1) + '\n');
  if (faults.length) { console.error(`FAIL: ${faults.length} fault(s)\n  ` + faults.join('\n  ')); process.exit(1); }
  console.log(`PASS: ${rows.length} cues`);
};
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
