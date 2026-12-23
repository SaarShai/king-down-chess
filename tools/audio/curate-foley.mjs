// Makes the 34 foley cues of public/audio/foley from CC0 field and instrument recordings (Openverse)
// and, for a few tuned UI and spirit cues, modal tone layers. Pass 2 replaced the made horn and bell
// layers with recorded brass and bells. Each phase caches its work in the run folder, so a second
// run sends no query and downloads nothing that is there already.
//   node tools/audio/curate-foley.mjs baseline   measure public/audio/armour -> <out>/armour-baseline.json
//   node tools/audio/curate-foley.mjs fetch      Openverse queries + CC0 previews -> raw-cc0 (--pass 1) or raw-cc0-pass2
//   node tools/audio/curate-foley.mjs screen     ffmpeg/meter numbers for each download -> <raw>/screen.json
//   node tools/audio/curate-foley.mjs master     the RECIPES below -> public/audio/foley/*.mp3
//   node tools/audio/curate-foley.mjs reel       audition reel + provenance -> <out>/
//   node tools/audio/curate-foley.mjs compare    pass 1 then pass 2 of each changed cue -> <out>/pass1-vs-pass2-comparison.mp3
// Options: --out <dir> (default the papercraft-juice-audio lane-g-horns run folder), --manifest <file>,
//   --offset-lu <n> (added to every targetLufs; audit-foley.mjs takes the same flag), --only a,b,
//   --pass 1|2 (the query set for fetch and screen), --raw1/--raw2 <dir>, --reel-name <file>, --pass1 <dir>.
// Downloads are data only: ffmpeg and ffprobe read them by path, nothing in raw-cc0 runs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { decode, measure, readManifest, offsetLu, ROOT, DEFAULT_RUN, argOf } from './audit-foley.mjs';

const OUT = resolve(argOf('--out') ?? join(DEFAULT_RUN, 'lane-g-horns'));
// Pass 1 downloads stay in the wave1a run folder; pass 2 (real brass, bells and steel) goes to the lane-g run folder.
const RAW1 = resolve(argOf('--raw1') ?? join(DEFAULT_RUN, 'wave1a/raw-cc0')), RAW2 = resolve(argOf('--raw2') ?? join(DEFAULT_RUN, 'lane-g-horns/raw-cc0-pass2'));
const PASS = Number(argOf('--pass') ?? 2), RAW = PASS === 1 ? RAW1 : RAW2, STAGE = join(OUT, 'stage');
const REEL_NAME = argOf('--reel-name') ?? '07-audio-audition-reel-pass2.mp3';
const UA = 'KingDownAudioCurator/1.0', API = 'https://api.openverse.org/v1/audio/';
/** Remixed by hand on 2026-12-23 (docs/sounds/LICENSES.md names the layers). The recipes below would bring the old versions back. */
const REMIXED = new Set(['capture-heavy-a', 'capture-heavy-b', 'sword-cleave', 'archer-draw', 'archer-release', 'beast-snarl', 'elem-flame', 'elem-frost',
  'check-horn', 'promote-crown', 'move-card-a', 'ui-clink', 'ui-clink-b', 'ui-pass', 'ui-pass-b', 'ui-rewind']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const writeJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v, null, 1) + '\n'); };

// ---------------------------------------------------------------- baseline
const ebur128 = file => {
  const r = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const last = k => { const m = [...r.stderr.matchAll(new RegExp(`${k}:\\s+(-?[\\d.]+)`, 'g'))].at(-1); return m ? Number(m[1]) : null; };
  return { I: last('I'), TP: last('Peak') };
};
const median = xs => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b), n = s.length >> 1; return s.length & 1 ? s[n] : +((s[n - 1] + s[n]) / 2).toFixed(2); };
const baseline = () => {
  const dir = join(ROOT, 'public/audio/armour'), files = readdirSync(dir).filter(f => f.endsWith('.wav')).sort();
  const rows = files.map(f => {
    const m = measure(decode(join(dir, f))), eb = ebur128(join(dir, f));
    return { file: f, durationSec: +m.durationSec.toFixed(3), activeLufs: +m.activeLufs.toFixed(1), windowMs: m.windowMs, truePeakDbtp: +m.truePeakDbtp.toFixed(1), samplePeakDb: +m.samplePeakDb.toFixed(1), onsetMs: m.onsetMs, ffmpegIntegratedLufs: eb.I, ffmpegTruePeakDbtp: eb.TP };
  });
  const targets = readManifest().cues.map(c => c.targetLufs);
  const out = {
    files: rows.length,
    metric: 'Active loudness: BS.1770 K-weighted power over the speaking window (10 ms frames within 10 dB of the loudest frame, the contiguous run, 15..500 ms). The ffmpeg integrated value gates on 400 ms blocks, so it is not valid for a clip shorter than about 0.6 s (it reads -70 LUFS there).',
    medianActiveLufs: median(rows.map(r => r.activeLufs)), medianTruePeakDbtp: median(rows.map(r => r.truePeakDbtp)), medianFfmpegIntegratedLufs: median(rows.map(r => r.ffmpegIntegratedLufs).filter(v => v > -69)),
    manifestTargetMedianLufs: median(targets), manifestTargetRange: [Math.min(...targets), Math.max(...targets)],
    chosenOffsetLu: offsetLu(),
    offsetReason: 'The quiet foley cues (ui-tick -18, move-card -17, ui-press -17, ui-pass -17) sit within 0.5 LU of the armour median, so the floor already matches the character voices. The impacts and tuned cues are hotter by design. An offset of -3.5 LU puts the median foley cue on the armour median, but it also pushes ui-tick to -21.5 LUFS.',
    rows,
  };
  writeJson(join(OUT, 'armour-baseline.json'), out);
  console.log(`armour: ${rows.length} files, median active ${out.medianActiveLufs} LUFS, median true peak ${out.medianTruePeakDbtp} dBTP, median ffmpeg integrated ${out.medianFfmpegIntegratedLufs} LUFS (clips over 0.6 s)`);
};

// ---------------------------------------------------------------- fetch
// Broad batched queries; `max` is the longest preview (ms) worth a download for that family.
const QUERY_SET = [
  { q: 'sword unsheathe', max: 6000 }, { q: 'sword clash metal', max: 6000 }, { q: 'sword swing whoosh', max: 6000 },
  { q: 'bow arrow', max: 8000 }, { q: 'arrow impact wood', max: 6000 }, { q: 'wood knock impact', max: 6000 },
  { q: 'chess piece', max: 8000 }, { q: 'cardboard paper', max: 8000 }, { q: 'stone scrape drag', max: 8000 },
  { q: 'fire crackle', max: 15000 }, { q: 'ice crack glass', max: 8000 }, { q: 'wind gust', max: 15000 },
  { q: 'mud squelch', max: 10000 }, { q: 'monster growl', max: 8000 }, { q: 'horn brass', max: 10000 },
  { q: 'bell bronze', max: 15000 }, { q: 'coin clink', max: 6000 }, { q: 'page turn paper', max: 8000 },
  // a second pass for the families the first pass left thin (fire, ice, card, thud, steel ring, claw)
  { q: 'fireball whoosh', max: 8000 }, { q: 'ice crack', max: 10000 }, { q: 'card flip', max: 6000 },
  { q: 'wooden thud', max: 6000 }, { q: 'metal ring hit', max: 8000 }, { q: 'claw scratch', max: 6000 },
];
// Pass 2: real brass for the horn cues, real bells for the tolls, and fuller steel and wood bodies for the peaky hits.
const QUERY_SET_2 = [
  { q: 'french horn', max: 15000 }, { q: 'bugle', max: 15000 }, { q: 'trumpet', max: 15000 }, { q: 'hunting horn', max: 15000 },
  { q: 'brass fanfare', max: 20000 }, { q: 'trombone', max: 15000 }, { q: 'medieval horn', max: 15000 }, { q: 'bell chord', max: 20000 },
  { q: 'church bell', max: 20000 }, { q: 'war horn', max: 20000 }, { q: 'brass note', max: 15000 }, { q: 'orchestral brass', max: 20000 },
  { q: 'anvil ring', max: 10000 }, { q: 'shield clang', max: 8000 },
  // the bow draw: a denser creak with a lower crest than the pass 1 take
  { q: 'bow draw', max: 8000 }, { q: 'wood creak', max: 8000 }, { q: 'rope stretch creak', max: 8000 },
];
const PER_QUERY = 12;
const fetchAll = async () => {
  const QUERY_SET_NOW = PASS === 1 ? QUERY_SET : QUERY_SET_2, QUERIES = join(RAW, 'queries'), FILES = join(RAW, 'files');
  mkdirSync(QUERIES, { recursive: true }); mkdirSync(FILES, { recursive: true });
  const index = existsSync(join(RAW, 'candidates.json')) ? JSON.parse(readFileSync(join(RAW, 'candidates.json'), 'utf8')) : {};
  for (const { q, max } of QUERY_SET_NOW) {
    const cache = join(QUERIES, q.replace(/\W+/g, '-') + '.json');
    let body;
    if (existsSync(cache)) body = JSON.parse(readFileSync(cache, 'utf8'));
    else {
      const url = `${API}?${new URLSearchParams({ q, license: 'cc0', page_size: '20', mature: 'false' })}`;
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      const rl = [...res.headers].filter(([k]) => k.startsWith('x-ratelimit')).map(([k, v]) => `${k}=${v}`).join(' ');
      if (!res.ok) { console.error(`query '${q}': HTTP ${res.status} ${rl}`); await sleep(1500); continue; }
      body = await res.json(); writeJson(cache, body); console.log(`query '${q}': ${body.result_count} results ${rl}`);
      await sleep(1500);
    }
    const pick = body.results.filter(r => r.license === 'cc0' && !r.mature && r.duration > 0 && r.duration <= max && /^https:\/\//.test(r.url)).slice(0, PER_QUERY);
    for (const r of pick) {
      const f = join(FILES, `${r.id}.mp3`);
      index[r.id] = { id: r.id, query: q, title: r.title, creator: r.creator, creator_url: r.creator_url, license: r.license, license_version: r.license_version, license_url: r.license_url, foreign_landing_url: r.foreign_landing_url, url: r.url, attribution: r.attribution, provider: r.provider, durationMs: r.duration, tags: (r.tags ?? []).map(t => t.name).slice(0, 12) };
      if (existsSync(f) && statSync(f).size > 0) continue;
      const res = await fetch(r.url, { headers: { 'User-Agent': UA } });
      if (!res.ok) { console.error(`  ${r.id}: HTTP ${res.status}`); delete index[r.id]; continue; }
      const buf = Buffer.from(await res.arrayBuffer()); if (buf.length > 4 << 20) { delete index[r.id]; continue; }
      writeFileSync(f, buf); console.log(`  got ${r.id} ${(r.duration / 1000).toFixed(1)} s ${r.title}`);
      await sleep(300);
    }
  }
  writeJson(join(RAW, 'candidates.json'), index);
  console.log(`${Object.keys(index).length} candidates in ${FILES}`);
};

// ---------------------------------------------------------------- screen
/** Noise floor, dynamic range, hiss share and clipping of one download, from 10 ms frames. */
const screenOne = file => {
  const { x, sr } = decode(file, 44100), hop = 441, fr = [];
  for (let i = 0; i + hop <= x.length; i += hop) { let e = 0; for (let j = i; j < i + hop; j++) e += x[j] * x[j]; fr.push(10 * Math.log10(Math.max(e / hop, 1e-14))); }
  const s = [...fr].sort((a, b) => a - b), floor = s[Math.floor(s.length * 0.1)] ?? -140, top = s.at(-1) ?? -140;
  let clip = 0, peak = 0; for (const v of x) { const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clip++; }
  // hiss: high-passed (8 kHz) share of the energy in the quietest fifth of the frames
  let hp = 0, all = 0, y1 = 0, x1 = 0; const c = Math.exp((-2 * Math.PI * 8000) / sr), quiet = s[Math.floor(s.length * 0.2)] ?? -140;
  for (let f = 0; f < fr.length; f++) { const q = fr[f] <= quiet; for (let j = f * hop; j < (f + 1) * hop; j++) { const y = c * (y1 + x[j] - x1); x1 = x[j]; y1 = y; if (q) { hp += y * y; all += x[j] * x[j]; } } }
  const m = measure({ x, sr });
  return { durationSec: +(x.length / sr).toFixed(2), peakDb: +(20 * Math.log10(Math.max(peak, 1e-9))).toFixed(1), floorDb: +floor.toFixed(1), rangeDb: +(top - floor).toFixed(1), hissShare: all > 0 ? +(hp / all).toFixed(2) : 0, clipped: clip, activeLufs: +m.activeLufs.toFixed(1), firstPeakMs: m.peakAtMs };
};
const screen = () => {
  const FILES = join(RAW, 'files'), index = JSON.parse(readFileSync(join(RAW, 'candidates.json'), 'utf8')), out = {};
  for (const id of Object.keys(index)) { const f = join(FILES, `${id}.mp3`); if (!existsSync(f)) continue; try { out[id] = { ...index[id], ...screenOne(f) }; } catch (e) { console.error(`${id}: ${e.message}`); } }
  writeJson(join(RAW, 'screen.json'), out);
  for (const q of (PASS === 1 ? QUERY_SET : QUERY_SET_2).map(s => s.q)) {
    console.log(`\n# ${q}`);
    for (const r of Object.values(out).filter(r => r.query === q).sort((a, b) => b.rangeDb - a.rangeDb)) console.log(`  ${r.id.slice(0, 8)} ${String(r.durationSec).padStart(5)}s range ${String(r.rangeDb).padStart(5)} floor ${String(r.floorDb).padStart(6)} hiss ${String(r.hissShare).padStart(4)} clip ${String(r.clipped).padStart(4)} pk@${r.firstPeakMs}ms  ${r.title.slice(0, 60)}`);
  }
};

// ---------------------------------------------------------------- dsp
const SR = 44100, TAU = 2 * Math.PI;
const NOTE = { D2: 73.42, A2: 110, D3: 146.83, 'F#3': 185, A3: 220, D4: 293.66, F4: 349.23, 'F#4': 369.99, A4: 440, D5: 587.33, F5: 698.46, 'F#5': 739.99, A5: 880, D6: 1174.66, F6: 1396.91, A6: 1760 };
const zeros = sec => new Float64Array(Math.round(sec * SR));
/** Seeded noise, so a re-run makes the same bytes. */
const rng = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
/** RBJ biquad in place: type lp | hp | bp, centre or corner `f`, quality `q`. */
const biquad = (x, type, f, q = 0.707) => {
  const w = (TAU * f) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y; }
  return x;
};
/** Struck modes: each { f, a, tau, t0, att, beat } is a decaying sine; `beat` adds the slow beating of a real bell doublet. */
const modal = (len, modes) => {
  const o = zeros(len);
  for (const m of modes) {
    const i0 = Math.round((m.t0 ?? 0) * SR), att = m.att ?? 0.0008, end = Math.min(o.length, i0 + Math.ceil(m.tau * 9 * SR));
    for (let i = i0; i < end; i++) { const t = (i - i0) / SR; o[i] += m.a * Math.sin(TAU * m.f * t + (m.ph ?? 0)) * (1 - Math.exp(-t / att)) * Math.exp(-t / m.tau) * (m.beat ? 1 + 0.22 * Math.cos(TAU * m.beat * t) : 1); }
  }
  return o;
};
// partial tables [ratio, amplitude, decay seconds]: a cast bronze bell (minor or major tierce), a
// tuned wooden bar, a small glockenspiel bar
const BELL = third => [[0.5, 0.45, 2.2], [1, 0.7, 1.5], [third, 0.5, 1.1], [1.5, 0.28, 0.8], [2, 0.6, 0.75], [2.51, 0.22, 0.45], [2.66, 0.2, 0.4], [3.01, 0.16, 0.32], [4.07, 0.1, 0.22], [5.2, 0.06, 0.14]];
const WOOD = [[1, 1, 0.22], [3.93, 0.32, 0.06], [9.24, 0.1, 0.022]];
const GLOCK = [[1, 1, 0.9], [2.76, 0.32, 0.3], [5.4, 0.12, 0.12], [8.93, 0.05, 0.05]];
const struck = (f, table, { t0 = 0, a = 1, decay = 1, detune = 0.0009 } = {}) => table.flatMap(([r, am, tau], k) => [
  { f: f * r, a: a * am, tau: tau * decay, t0, ph: k * 1.3 },
  { f: f * r * (1 + detune), a: a * am * 0.45, tau: tau * decay * 0.8, t0, ph: k * 0.7, beat: 0.9 + k * 0.35 },
]);
/** A natural-horn voice: harmonics with a brightness that opens on the attack, a lip scoop, slow vibrato, a three-player ensemble and breath noise. */
const horn = (len, notes, { bright = 0.75, breath = 0.04, seed = 7 } = {}) => {
  const o = zeros(len), r = rng(seed);
  for (const n of notes) {
    const i0 = Math.round(n.t0 * SR), rel = n.rel ?? 0.12, end = Math.min(o.length, i0 + Math.round((n.dur + rel * 5) * SR));
    for (const cents of [-5, 0, 4.5]) {
      const det = 2 ** (cents / 1200), vibPh = r() * TAU, H = Math.min(40, Math.floor(9000 / n.f)); let ph = r() * TAU;
      for (let i = i0; i < end; i++) {
        const t = (i - i0) / SR, f = n.f * det * (1 - 0.025 * Math.exp(-t / 0.035)) * (1 + 0.0035 * Math.sin(TAU * 5.1 * t + vibPh) * Math.min(1, t / 0.25));
        ph += (TAU * f) / SR;
        const env = (1 - Math.exp(-t / (n.att ?? 0.014))) * (t > n.dur ? Math.exp(-(t - n.dur) / rel) : 1), b = bright * (0.5 + 0.5 * (1 - Math.exp(-t / 0.06))) * env;
        let s = 0; const tilt = 2.7 - 0.9 * b; // never flatter than 1/h^1.8: a real bell-front rolls off, a raw saw buzzes
        for (let h = 1; h <= H; h++) { const fh = f * h, form = 1 + 0.9 * Math.exp(-(((fh - 1150) / 650) ** 2)); s += (Math.sin(h * ph) * form) / h ** tilt; }
        o[i] += (n.a ?? 1) * env * s * 0.33;
      }
    }
    const nz = zeros(len); for (let i = i0; i < end; i++) { const t = (i - i0) / SR; nz[i] = (r() * 2 - 1) * (n.a ?? 1) * breath * Math.exp(-t / 0.09) * (t > n.dur ? Math.exp(-(t - n.dur) / 0.05) : 1); }
    biquad(nz, 'bp', 1800, 0.8); for (let i = 0; i < len * SR; i++) o[i] += nz[i] || 0;
  }
  return biquad(biquad(o, 'lp', 4800), 'lp', 6500);
};
/** A small hall: a feedback delay network of four lines with damping; `mix` is the wet level. */
const hall = (x, { rt60 = 1.2, mix = 0.18, damp = 5000, pre = 0.012 } = {}) => {
  const D = [1031, 1327, 1523, 1871].map(d => Math.round((d * SR) / 44100)), lines = D.map(d => new Float64Array(d)), pos = D.map(() => 0), lp = D.map(() => 0);
  const g = D.map(d => 10 ** ((-3 * d) / SR / rt60)), a = Math.exp((-TAU * damp) / SR), P = Math.round(pre * SR), out = Float64Array.from(x);
  for (let i = 0; i < x.length; i++) {
    const inp = i >= P ? x[i - P] : 0, y = lines.map((l, k) => l[pos[k]]);
    const h = [y[0] + y[1] + y[2] + y[3], y[0] - y[1] + y[2] - y[3], y[0] + y[1] - y[2] - y[3], y[0] - y[1] - y[2] + y[3]].map(v => v * 0.5);
    out[i] += mix * (y[0] + y[1] + y[2] + y[3]) * 0.5;
    for (let k = 0; k < 4; k++) { lp[k] = (1 - a) * (h[k] * g[k]) + a * lp[k]; lines[k][pos[k]] = inp * 0.35 + lp[k]; pos[k] = (pos[k] + 1) % D[k]; }
  }
  return out;
};
/** Tabletop early reflections: a few short, darker taps that put a dry close-mic take on a wooden table. */
const tabletop = (x, amt = 1) => {
  const taps = [[0.0068, 0.17], [0.0109, 0.12], [0.0163, 0.085], [0.0229, 0.055]], w = biquad(Float64Array.from(x), 'lp', 4500), out = Float64Array.from(x);
  for (const [d, gn] of taps) { const k = Math.round(d * SR); for (let i = k; i < x.length; i++) out[i] += amt * gn * w[i - k]; }
  return out;
};

// ---------------------------------------------------------------- sources
// Both passes: a recipe names a source by an id prefix, and the prefix must be unique over the two folders.
let SCREEN = null;
const src = prefix => {
  SCREEN ??= Object.assign({}, ...[RAW1, RAW2].filter(d => existsSync(join(d, 'screen.json'))).map(d => Object.fromEntries(Object.entries(JSON.parse(readFileSync(join(d, 'screen.json'), 'utf8'))).map(([k, v]) => [k, { ...v, dir: d }]))));
  const hits = Object.keys(SCREEN).filter(id => id.startsWith(prefix));
  if (hits.length !== 1) throw new Error(`source ${prefix}: ${hits.length} matches`);
  return SCREEN[hits[0]];
};
/** Samples of one recording through an ffmpeg filter chain, mono 44100 Hz. */
const ffPcm = (args, af) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', ...args, ...(af ? ['-af', af] : []), '-f', 'f32le', '-ac', '1', '-ar', String(SR), 'pipe:1'], { maxBuffer: 1 << 28 });
  return Float64Array.from(new Float32Array(b.buffer, b.byteOffset, b.length / 4));
};
/** Strongest partial (Hz) between 0.03 s and 0.6 s after the start. */
const dominantHz = x => {
  const N = 16384, a = Math.round(0.03 * SR), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N && a + i < x.length; i++) re[i] = x[a + i] * (0.5 - 0.5 * Math.cos((TAU * i) / N));
  fft(re, im); let best = 0, k0 = 0;
  for (let k = Math.round((150 * N) / SR); k < N / 2; k++) { const m = re[k] ** 2 + im[k] ** 2; if (m > best) { best = m; k0 = k; } }
  return (k0 * SR) / N;
};
const fft = (re, im) => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const w = -TAU / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(w * k), s = Math.sin(w * k), a = i + k, b = a + len / 2, tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
};
/** First 1 ms frame within `rel` dB of the loudest 1 ms frame, in samples. */
const onsetOf = (x, rel = 24) => {
  const ms = SR / 1000 | 0, fr = []; for (let i = 0; i + ms <= x.length; i += ms) { let e = 0; for (let j = i; j < i + ms; j++) e += x[j] * x[j]; fr.push(e); }
  const top = Math.max(...fr), k = fr.findIndex(e => e >= top * 10 ** (-rel / 10)); return Math.max(0, k) * ms;
};
const peakNorm = x => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); if (p > 0) for (let i = 0; i < x.length; i++) x[i] /= p; return x; };
const fadeEdges = (x, inMs = 0.7, outMs = 20) => {
  const a = Math.round((inMs / 1000) * SR), b = Math.min(x.length, Math.round((outMs / 1000) * SR));
  for (let i = 0; i < a && i < x.length; i++) x[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / b);
  return x;
};

/**
 * One recorded layer. `from`/`len` in seconds of the source; `snap` moves the start to the first
 * transient after `from`; `rev` plays it backwards; `pitchTo` moves the strongest partial to that
 * note (a speed change, as a bigger or smaller bell); `af` is an ffmpeg filter chain.
 */
const rec = (id, from, len, o = {}) => ({ kind: 'rec', id, from, len, ...o });
const syn = (fn, o = {}) => ({ kind: 'syn', fn, ...o });
const renderLayer = (L, cueLen) => {
  if (L.kind === 'syn') return { x: L.fn(cueLen), note: L.note ?? 'modal synthesis' };
  const s = src(L.id), file = join(s.dir, 'files', `${s.id}.mp3`), pad = L.snap ? 0.25 : 0;
  let x = ffPcm(['-ss', String(L.from), '-t', String(L.len + pad + 0.05), '-i', file], 'highpass=f=30');
  let start = 0;
  if (L.snap) { const w = x.subarray(0, Math.round((L.len * 0.6 + pad) * SR)); start = Math.max(0, onsetOf(w, L.snapDb ?? 24) - Math.round(0.001 * SR)); }
  x = x.slice(start, start + Math.round(L.len * SR));
  if (L.rev) x.reverse();
  let rate = L.rate ?? 1;
  // `hz` is the fundamental measured by a pitch track of the source (YIN): no octave fold, so the shift is exact and small.
  // Without `hz`, the strongest partial above 150 Hz is folded into 0.75..1.5 (pass 1; a guess for a low or a bell source).
  if (L.pitchTo && L.hz) rate = NOTE[L.pitchTo] / L.hz;
  else if (L.pitchTo) { const hz = dominantHz(x); let r = NOTE[L.pitchTo] / hz; while (r > 1.5) r /= 2; while (r < 0.75) r *= 2; rate = r; }
  const filters = [rate !== 1 ? `asetrate=${Math.round(SR * rate)},aresample=${SR}` : '', L.af ?? ''].filter(Boolean).join(',');
  if (filters) x = viaFf(x, filters);
  fadeEdges(x, L.fadeIn ?? 0.7, L.fadeOut ?? 15);
  return { x, src: s, start: +(L.from + start / SR).toFixed(3), rate: +rate.toFixed(4) };
};
const viaFf = (x, af) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-af', af, '-f', 'f32le', '-ar', String(SR), '-ac', '1', 'pipe:1'], { input: Buffer.from(Float32Array.from(x).buffer), maxBuffer: 1 << 28 });
  return Float64Array.from(new Float32Array(b.buffer, b.byteOffset, b.length / 4));
};

// ---------------------------------------------------------------- recipes
// Each cue: `len` seconds; `layers` with `at` (start in the cue, s) and `db` (level against the
// loudest layer, each layer peak-normalised first); `room` 'table' adds tabletop reflections,
// 'hall' a short bright hall for the tuned cues; `eq` an ffmpeg chain on the mix; `tail` fade ms.
const WARM = 'equalizer=f=180:t=q:w=1.1:g=1.5,equalizer=f=3200:t=q:w=1.5:g=0.8';
const horns = (notes, o) => len => horn(len, notes, o);
const bells = (list, o = {}) => len => modal(len, list.flatMap(([n, table, t0, a, decay]) => struck(NOTE[n] ?? n, table, { t0, a, decay, ...o })));
export const RECIPES = {
  'move-card-a': { len: 0.3, room: 'table', layers: [rec('cdd4f1cb', 0, 0.27, { snap: true, af: 'highpass=f=220,lowpass=f=11000' }), rec('39a52f6d', 0, 0.16, { at: 0.13, db: -7, snap: true, af: 'lowpass=f=4500' })] },
  'move-card-b': { len: 0.29, room: 'table', layers: [rec('0f21d150', 0.02, 0.2, { snap: true, snapDb: 18, af: 'highpass=f=260,lowpass=f=10000' }), rec('a05c0c67', 0, 0.11, { at: 0.15, db: 0, snap: true, af: 'lowpass=f=6000' })] },
  'capture-heavy-a': { len: 0.5, room: 'table', layers: [rec('948dce3e', 0, 0.5, { snap: true }), rec('9459828c', 0, 0.4, { db: -3, snap: true, af: 'lowpass=f=3200' }), rec('c69ed1b0', 0.12, 0.3, { at: 0.02, db: -9, snap: true, af: 'highpass=f=900' })] },
  'capture-heavy-b': { len: 0.48, room: 'table', layers: [rec('67cf97e9', 0, 0.48, { snap: true }), rec('44a8722f', 0, 0.4, { db: -4, snap: true, af: 'lowpass=f=2800' }), rec('2dd56a22', 1.3, 0.3, { at: 0.035, db: -9, snap: true, af: 'highpass=f=700' })] },
  'shove-stone': { len: 0.6, room: 'table', layers: [rec('6f269c4d', 0.06, 0.56, { snap: true, snapDb: 20 }), rec('99d31884', 0, 0.2, { db: -2, snap: true, af: 'lowpass=f=1400' }), rec('6c1b1b5d', 0.4, 0.45, { db: -5, snap: true, af: 'lowpass=f=320' })] },
  'swap-whoosh': { len: 0.38, room: 'table', layers: [rec('b8d4ab14', 0, 0.17, { snap: true, snapDb: 18 }), rec('3bb56c6d', 0, 0.18, { at: 0.13, db: -1, snap: true, snapDb: 18 }), rec('e93fcd48', 0.12, 0.3, { at: 0.01, db: -11, af: 'highpass=f=1500' })] },
  'chain-slash': { len: 0.32, soft: 6, layers: [rec('0c9eb0e7', 0.12, 0.3, { snap: true, snapDb: 18 }), rec('24f70cc9', 0.3, 0.22, { at: 0.03, db: -6, snap: true, af: 'highpass=f=1200' }), rec('82951e30', 0.12, 0.26, { db: -2, snap: true, snapDb: 18, af: 'lowpass=f=6000' }), rec('99b29c22', 0, 0.3, { at: 0.01, db: -8, snap: true, af: 'highpass=f=1500' })] },
  'land-thump': { len: 0.28, room: 'table', layers: [rec('99d31884', 0, 0.2, { snap: true, af: 'lowpass=f=5000' }), rec('39a52f6d', 0, 0.25, { db: -6, snap: true }), rec('93c9be82', 0.1, 0.1, { db: -14, snap: true, af: 'highpass=f=1500' })] },

  'archer-draw': { len: 0.48, soft: 6, layers: [rec('913fb36f', 0, 0.48, { snap: true, snapDb: 20, af: 'highpass=f=200' }), rec('8b49e778', 0.9, 0.48, { db: -6, snap: true, snapDb: 16, af: 'highpass=f=280' })] },
  'archer-release': { len: 0.4, layers: [rec('32ae95c0', 0.03, 0.4, { snap: true }), rec('8b49e778', 1.44, 0.34, { db: -4, snap: true, af: 'highpass=f=200' })] },
  'archer-hit': { len: 0.4, room: 'table', soft: 6, layers: [rec('769893dc', 0.4, 0.4, { snap: true }), rec('976585e9', 0.2, 0.4, { db: -5, snap: true }), rec('9459828c', 0, 0.4, { db: -4, snap: true, af: 'lowpass=f=2400' }), rec('99d31884', 0, 0.2, { db: -5, snap: true, af: 'lowpass=f=900' })] },
  'paladin-sacrifice': { len: 1.05, room: 'hall', hall: { rt60: 1.4, mix: 0.2 }, tail: 40, layers: [rec('f441a397', 0, 0.9, { snap: true }), rec('0870529f', 0, 0.5, { db: -8, snap: true }), rec('1c821d32', 0.5, 1.0, { at: 0.03, db: -5, snap: true, pitchTo: 'D5', hz: 525.0 }), rec('bce991c6', 5.6, 0.95, { at: 0.06, db: -9, pitchTo: 'D4', hz: 290.0, fadeIn: 80, af: 'adeclip,lowpass=f=3000' }), rec('9379575e', 2.0, 0.9, { at: 0.08, db: -13, pitchTo: 'A4', hz: 391.9, fadeIn: 90, af: 'lowpass=f=3000' }), rec('5e388107', 4.4, 0.9, { at: 0.1, db: -13, pitchTo: 'F#4', hz: 351.1, fadeIn: 90, af: 'lowpass=f=3000' })] },
  'ogre-slam': { len: 0.7, room: 'table', layers: [rec('89fad77e', 0.08, 0.45, { snap: true }), rec('99d31884', 0, 0.2, { db: -2, snap: true, af: 'lowpass=f=2200' }), rec('9459828c', 0, 0.45, { db: -4, snap: true, af: 'lowpass=f=1800' }), rec('6c1b1b5d', 0.38, 0.5, { db: -1, snap: true, af: 'lowpass=f=300' }), rec('371af256', 0, 0.6, { at: 0.03, db: -13, snap: true, af: 'highpass=f=600' })] },
  'beast-snarl': { len: 0.6, layers: [rec('5668e10b', 0, 0.6, { snap: true, snapDb: 18 }), rec('24f70cc9', 0.32, 0.3, { at: 0.17, db: -7, snap: true, af: 'highpass=f=1000' })] },
  'check-horn': { len: 0.9, room: 'hall', hall: { rt60: 1.1, mix: 0.16 }, tail: 40, layers: [rec('bce991c6', 0.4, 0.85, { snap: true, pitchTo: 'D4', hz: 286.8, af: 'adeclip' }), rec('720c5c01', 0.05, 0.8, { db: -7, snap: true, pitchTo: 'D2', hz: 87.4, af: 'lowpass=f=1200' })] },
  'king-topple': { len: 0.9, room: 'table', soft: 6, layers: [rec('2d850cd9', 0.12, 0.85, { snap: true }), rec('28ea714c', 0.1, 0.6, { at: 0.16, db: -7, snap: true }), rec('9459828c', 0, 0.4, { db: -2, snap: true, af: 'lowpass=f=1800' }), rec('99d31884', 0, 0.2, { db: -3, snap: true, af: 'lowpass=f=700' })] },

  'victory-fanfare': { len: 1.75, room: 'hall', hall: { rt60: 1.6, mix: 0.2 }, tail: 60, layers: [rec('1d0ed906', 0, 0.22, { snap: true, pitchTo: 'D4', hz: 331.0, fadeOut: 60 }), rec('9379575e', 0, 0.22, { at: 0.19, snap: true, pitchTo: 'F#4', hz: 391.9, fadeOut: 60 }), rec('5e388107', 0, 0.22, { at: 0.38, snap: true, pitchTo: 'A4', hz: 393.0, fadeOut: 60 }), rec('bce991c6', 0.4, 1.15, { at: 0.57, snap: true, pitchTo: 'D4', hz: 288.0, af: 'adeclip' }), rec('9379575e', 0, 1.0, { at: 0.57, db: -2, snap: true, pitchTo: 'A4', hz: 391.9 }), rec('5e388107', 3.9, 1.0, { at: 0.57, db: -3, snap: true, pitchTo: 'F#4', hz: 348.3 }), rec('1c821d32', 0.5, 1.15, { at: 0.57, db: -6, snap: true, pitchTo: 'D5', hz: 525.0 }), rec('948dce3e', 0, 0.3, { db: -15, snap: true, af: 'highpass=f=2500' })] },
  'defeat-toll': { len: 1.8, room: 'hall', hall: { rt60: 1.8, mix: 0.18, damp: 3500 }, tail: 120, layers: [rec('4104b5ac', 0, 1.8, { snap: true, pitchTo: 'D3', hz: 140.4, af: 'lowpass=f=6000' }), rec('720c5c01', 0.05, 1.5, { at: 0.02, db: -14, snap: true, pitchTo: 'D2', hz: 87.4, fadeIn: 120, af: 'lowpass=f=600' }), rec('9837be9e', 0.5, 0.35, { at: 0.3, db: -13, snap: true, af: 'lowpass=f=3200' })] },

  'sword-draw': { len: 0.6, layers: [rec('7c17208f', 0.06, 0.6, { snap: true, snapDb: 20 })] },
  'sword-whoosh': { len: 0.38, layers: [rec('82951e30', 0.0, 0.38, { snap: true, snapDb: 30 }), rec('2242127b', 0, 0.36, { at: 0.08, db: -4, snap: true, snapDb: 20 })] },
  'sword-cleave': { len: 0.98, room: 'hall', hall: { rt60: 1.0, mix: 0.12 }, tail: 80, layers: [rec('7bc16a78', 0, 0.98, { snap: true }), rec('c053e353', 0, 0.54, { db: -4, snap: true }), rec('d152bbd6', 0, 0.42, { db: -7, snap: true }), rec('9459828c', 0, 0.4, { db: -6, snap: true, af: 'lowpass=f=2500' })] },

  'elem-flame': { len: 0.8, layers: [rec('dc1a076b', 0, 0.8, { snap: true, snapDb: 18, af: 'lowpass=f=9000' }), rec('be065cf7', 8.2, 0.8, { db: -3, af: 'highpass=f=400' }), rec('cf1fa384', 0, 0.8, { db: -8, snap: true })] },
  'elem-frost': { len: 0.8, layers: [rec('ea33aaae', 0.08, 0.8, { snap: true }), rec('300f7714', 0, 0.8, { at: 0.03, db: -9, snap: true, af: 'highpass=f=1800' })] },
  'elem-mud': { len: 0.6, room: 'table', layers: [rec('e8cd1b63', 0, 0.5, { snap: true }), rec('50276e97', 0.15, 0.5, { db: -3, snap: true, af: 'lowpass=f=2500' }), rec('6c1b1b5d', 0.38, 0.45, { db: -6, snap: true, af: 'lowpass=f=260' })] },
  'elem-stratus': { len: 0.8, tail: 60, layers: [rec('0346629e', 1.3, 0.8, { fadeIn: 4 }), rec('1f4c7d24', 1.5, 0.7, { db: -6, snap: true, snapDb: 18, af: 'highpass=f=800' })] },
  'elem-spirit': { len: 0.85, room: 'hall', hall: { rt60: 1.6, mix: 0.25 }, tail: 60, layers: [syn(bells([['D6', GLOCK, 0, 0.8, 0.8], ['F6', GLOCK, 0.06, 0.6, 0.7], ['A6', GLOCK, 0.12, 0.5, 0.6], ['D5', BELL(1.19), 0, 0.5, 0.5]]), { note: 'D-minor shimmer D6 F6 A6 over a D5 minor-tierce bell' }), rec('300f7714', 0, 0.85, { db: -6, snap: true, pitchTo: 'A5' }), rec('ae81dc37', 0.75, 0.6, { at: 0.04, db: -14, snap: true, af: 'lowpass=f=4000' })] },
  'elem-shadow': { len: 0.8, tail: 40, layers: [rec('82951e30', 0.1, 0.62, { rev: true, af: 'lowpass=f=5000' }), rec('5668e10b', 0.2, 0.7, { db: -12, af: 'lowpass=f=320' }), rec('a05c0c67', 0, 0.11, { db: -8, snap: true, af: 'lowpass=f=2500' }), rec('99d31884', 0, 0.2, { at: 0.6, db: -5, snap: true, af: 'lowpass=f=700' })] },

  'ui-tick': { len: 0.07, tail: 15, layers: [rec('44a8722f', 0, 0.07, { snap: true, af: 'highpass=f=900,lowpass=f=9000' }), rec('cdd4f1cb', 0, 0.05, { db: -10, snap: true, af: 'highpass=f=2000' })] },
  'ui-press': { len: 0.12, tail: 20, room: 'table', layers: [rec('39a52f6d', 0, 0.12, { snap: true, af: 'highpass=f=220,lowpass=f=5000' }), rec('cdd4f1cb', 0, 0.08, { db: -7, snap: true, af: 'highpass=f=600' })] },
  'ui-ting': { len: 0.5, room: 'hall', hall: { rt60: 1.0, mix: 0.18 }, tail: 50, layers: [syn(bells([['D5', GLOCK, 0, 0.9, 0.6], ['A5', GLOCK, 0.004, 0.6, 0.5]]), { note: 'D5 + A5 bell dyad, glockenspiel bar partials' }), rec('d152bbd6', 0, 0.02, { db: -10, snap: true, af: 'highpass=f=3000', fadeOut: 8 })] },
  'ui-clink': { len: 0.32, layers: [rec('696948fa', 0, 0.32, { snap: true })] },
  'ui-pass': { len: 0.28, tail: 40, layers: [rec('ae81dc37', 0.75, 0.28, { snap: true, snapDb: 30, af: 'highpass=f=300' })] },
  'ui-arrive': { len: 0.6, room: 'hall', hall: { rt60: 0.9, mix: 0.16 }, tail: 50, layers: [syn(bells([['A4', WOOD, 0, 1, 1.4], ['D5', WOOD, 0.13, 1, 1.6]]), { note: 'two-note wooden bell A4 then D5' }), rec('44a8722f', 0, 0.03, { db: -6, snap: true, af: 'highpass=f=700', fadeOut: 10 }), rec('44a8722f', 0, 0.03, { at: 0.13, db: -8, snap: true, af: 'highpass=f=700', fadeOut: 10 })] },
  'ui-rewind': { len: 0.3, tail: 30, layers: [rec('e93fcd48', 0.2, 0.3, { rev: true, af: 'highpass=f=600' }), rec('960333f8', 0.6, 0.3, { db: -6, rev: true, af: 'highpass=f=500' })] },
};

// ---------------------------------------------------------------- master
/** Look-ahead peak limiter on 4x-interpolated (cubic) peaks: no overshoot past `ceilDb`; a short release only shaves the first spike of a hit. */
const limit = (x, ceilDb, releaseSec = 0.025) => {
  const ceil = 10 ** (ceilDb / 20), n = x.length, r = new Float64Array(n), L = Math.round(0.0025 * SR);
  for (let i = 0; i < n; i++) { let p = Math.abs(x[i]); const a = x[i], b = x[i + 1] ?? 0, c0 = x[i - 1] ?? 0, d = x[i + 2] ?? 0; for (const t of [0.25, 0.5, 0.75]) { const cub = a + 0.5 * t * (b - c0 + t * (2 * c0 - 5 * a + 4 * b - d + t * (3 * (a - b) + d - c0))); p = Math.max(p, Math.abs(cub)); } r[i] = Math.min(1, ceil / Math.max(p, 1e-9)); }
  const g1 = new Float64Array(n); for (let i = 0; i < n; i++) { let m = 1; for (let j = i; j <= i + L && j < n; j++) m = Math.min(m, r[j]); g1[i] = m; }
  const rel = 1 - Math.exp(-1 / (releaseSec * SR)), g2 = new Float64Array(n); let g = 1; for (let i = 0; i < n; i++) { g = Math.min(g1[i], g + (1 - g) * rel); g2[i] = g; }
  const out = new Float64Array(n); let acc = 0, minGain = 1;
  for (let i = 0; i < n; i++) { acc += g2[i] - (i >= L ? g2[i - L] : 0); const gs = Math.min(acc / Math.min(i + 1, L), g2[i]); out[i] = x[i] * gs; minGain = Math.min(minGain, gs); }
  return { y: out, grDb: -20 * Math.log10(minGain) };
};
/**
 * Soft clip before the limiter: linear under a knee `kneeDb` below the ceiling, a tanh curve above
 * it, so a 1..3 ms spike rounds off with no gain ride (a limiter release ducks the body after the
 * spike). Returns the peak reduction in dB, which the report gives next to the limiter number.
 */
const softClip = (x, ceilDb, kneeDb) => {
  const s = 10 ** (ceilDb / 20), k = s * 10 ** (-kneeDb / 20), y = new Float64Array(x.length); let pin = 0, pout = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]), b = a <= k ? a : k + (s - k) * Math.tanh((a - k) / (s - k)); y[i] = Math.sign(x[i]) * b; pin = Math.max(pin, a); pout = Math.max(pout, b); }
  return { y, db: pout > 0 ? 20 * Math.log10(pin / pout) : 0 };
};
const encode = (x, file) => {
  mkdirSync(dirname(file), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '112k', '-ar', String(SR), '-ac', '1', '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', '-fflags', '+bitexact', '-flags:a', '+bitexact', file], { input: Buffer.from(Float32Array.from(x).buffer) });
};
const writeWav = (x, file) => {
  const pcm = Buffer.alloc(x.length * 4); for (let i = 0; i < x.length; i++) pcm.writeFloatLE(x[i], i * 4);
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, Buffer.concat([h, pcm]));
};
const masterCue = (cue, offset) => {
  if (REMIXED.has(cue.id)) throw new Error(`${cue.id} was remixed by hand: this recipe would overwrite it`);
  const R = RECIPES[cue.id]; if (!R) throw new Error(`no recipe for ${cue.id}`);
  const mix = zeros(R.len), used = [];
  for (const L of R.layers) {
    const r = renderLayer(L, R.len); peakNorm(r.x);
    const at = Math.round((L.at ?? 0) * SR), g = 10 ** ((L.db ?? 0) / 20);
    for (let i = 0; i < r.x.length && at + i < mix.length; i++) mix[at + i] += g * r.x[i];
    used.push(L.kind === 'syn' ? { layer: 'synthesis', recipe: L.note, at: L.at ?? 0, db: L.db ?? 0 } : { layer: 'recording', id: r.src.id, title: r.src.title, creator: r.src.creator, license: `CC0 ${r.src.license_version}`, landing: r.src.foreign_landing_url, file: r.src.url, attribution: r.src.attribution, fromSec: r.start, lenSec: L.len, rate: r.rate, reversed: !!L.rev, filters: L.af ?? '', at: L.at ?? 0, db: L.db ?? 0 });
  }
  let x = mix;
  if (R.room === 'table') x = tabletop(x);
  if (R.room === 'hall') x = hall(x, R.hall);
  x = viaFf(x, ['highpass=f=30', WARM, R.eq].filter(Boolean).join(','));
  // the tail fade is at least a fifth of the cue, so a sustained layer never stops at full level
  x = x.slice(0, Math.round(R.len * SR)); fadeEdges(x, 0.5, Math.max(R.tail ?? 25, Math.min(300, R.len * 220))); peakNorm(x);
  const target = cue.targetLufs + offset, file = join(ROOT, readManifest().publicDir, cue.file), wav = join(STAGE, cue.id + '.wav');
  let gainDb = target - measure({ x: Float32Array.from(x), sr: SR }).activeLufs, ceil = -2.2, m, gr = 0, sc = 0;
  for (let pass = 0; pass < 6; pass++) {
    // `soft` (knee dB) puts the soft clip inside the loop, so it follows the gain of each pass
    const g = 10 ** (gainDb / 20), pre = x.map(v => v * g), sat = R.soft ? softClip(pre, ceil, R.soft) : { y: pre, db: 0 }, lim = limit(sat.y, ceil); gr = lim.grDb; sc = sat.db;
    writeWav(lim.y, wav); encode(lim.y, file);
    m = measure(decode(file));
    const lufsErr = target - m.activeLufs, tpOver = m.truePeakDbtp - (-1.6);
    if (tpOver > 0) ceil -= tpOver + 0.1;
    if (Math.abs(lufsErr) < 0.3 && tpOver <= 0) break;
    gainDb += lufsErr;
  }
  return { id: cue.id, file: cue.file, targetLufs: target, activeLufs: +m.activeLufs.toFixed(2), truePeakDbtp: +m.truePeakDbtp.toFixed(2), onsetMs: m.onsetMs, durationSec: +m.durationSec.toFixed(3), limiterGrDb: +gr.toFixed(1), softClipDb: +sc.toFixed(1), bytes: statSync(file).size, layers: used };
};
const master = () => {
  const man = readManifest(), only = argOf('--only')?.split(','), rows = [];
  const cues = man.cues.filter(c => !only || only.includes(c.id));
  for (const cue of cues) { const r = masterCue(cue, offsetLu()); rows.push(r); console.log(`${cue.id.padEnd(18)} ${String(r.activeLufs).padStart(6)} LUFS (want ${r.targetLufs})  tp ${String(r.truePeakDbtp).padStart(6)}  onset ${r.onsetMs} ms  ${r.durationSec} s  GR ${r.limiterGrDb} dB${r.softClipDb ? ` (soft clip ${r.softClipDb} dB)` : ''}  ${r.bytes} B`); }
  const prev = existsSync(join(OUT, 'master.json')) ? JSON.parse(readFileSync(join(OUT, 'master.json'), 'utf8')) : {};
  for (const r of rows) prev[r.id] = r; writeJson(join(OUT, 'master.json'), prev);
};

// ---------------------------------------------------------------- reel + provenance
// The Home entrance: draw at 0 s, whoosh at 0.5 s, cleave at 0.92 s.
export const HERO_COMBO = [['sword-draw', 0], ['sword-whoosh', 0.5], ['sword-cleave', 0.92]];
const reel = async () => {
  const man = readManifest(), dir = join(ROOT, man.publicDir), parts = [], index = [];
  const pcm = f => Float64Array.from(decode(join(dir, f), SR).x);
  let t = 0, group = null;
  const push = (x, label) => { index.push({ at: +t.toFixed(2), cue: label }); parts.push([Math.round(t * SR), x]); t += x.length / SR; };
  for (const c of man.cues) { if (group !== null) t += c.group === group ? 0.35 : 0.8; group = c.group; push(pcm(c.file), c.id); }
  t += 0.8; const c0 = t;
  for (const [id, at] of HERO_COMBO) { t = c0 + at; push(pcm(man.cues.find(c => c.id === id).file), `combo ${id} @ ${at} s`); }
  const end = Math.max(...parts.map(([a, x]) => a + x.length)) + Math.round(0.4 * SR), y = new Float64Array(end);
  for (const [a, x] of parts) for (let i = 0; i < x.length; i++) y[a + i] += x[i];
  const lim = limit(y, -1.8), file = join(OUT, REEL_NAME);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '128k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', file], { input: Buffer.from(Float32Array.from(lim.y).buffer) });
  // provenance: every cue's sources (or synthesis recipe) with the gate's numbers for the shipped file
  const audit = spawnSync('node', [join(ROOT, 'tools/audio/audit-foley.mjs'), '--json', join(OUT, 'audit.json'), '--reel', file, '--offset-lu', String(offsetLu()), ...(argOf('--manifest') ? ['--manifest', resolve(argOf('--manifest'))] : [])], { encoding: 'utf8' });
  const a = JSON.parse(readFileSync(join(OUT, 'audit.json'), 'utf8')), mastered = JSON.parse(readFileSync(join(OUT, 'master.json'), 'utf8'));
  const cues = man.cues.map(c => { const row = a.rows.find(r => r.file === c.file), m = mastered[c.id]; return { id: c.id, file: `${man.publicDir}/${c.file}`, group: c.group, sourceMode: c.sourceMode, desc: c.desc, durationSec: row.durationSec, activeLufs: row.activeLufs, targetLufs: row.targetLufs, truePeakDbtp: row.truePeakDbtp, onsetMs: row.onsetMs, bytes: row.bytes, limiterGrDb: m.limiterGrDb, softClipDb: m.softClipDb ?? 0, layers: m.layers }; });
  writeJson(join(OUT, '_audio-provenance.json'), { generated: new Date().toISOString().slice(0, 10), tool: 'tools/audio/curate-foley.mjs', license: 'Every recording is CC0 1.0 (public domain dedication) from Openverse; synthesis layers are original work of this pipeline.', format: man.format, offsetLu: offsetLu(), totalBytes: a.totalBytes, abPairs: a.pairs, reel: { file: REEL_NAME, durationSec: +(end / SR).toFixed(2), index, soundcheck: a.reel }, gate: a.faults.length ? 'FAIL' : 'PASS', faults: a.faults, cues });
  console.log(`reel ${file} (${(end / SR).toFixed(1)} s, ${index.length} parts); gate ${a.faults.length ? 'FAIL' : 'PASS'}\n${audit.stdout.split('\n').slice(-3).join('\n')}${audit.stderr}`);
};

// ---------------------------------------------------------------- compare
// Pass 1 then pass 2 of each cue that pass 2 changed, then the Home combo of each pass. Pass 1 files: --pass1 <dir>.
const UPGRADED = ['check-horn', 'victory-fanfare', 'defeat-toll', 'paladin-sacrifice', 'archer-hit', 'chain-slash', 'archer-draw', 'king-topple', 'sword-whoosh'];
const compare = () => {
  const man = readManifest(), dir2 = join(ROOT, man.publicDir), dir1 = resolve(argOf('--pass1') ?? join(OUT, 'pass1')), parts = [], index = [];
  const pcm = f => Float64Array.from(decode(f, SR).x);
  let t = 0;
  const push = (x, label) => { index.push({ at: +t.toFixed(2), cue: label }); parts.push([Math.round(t * SR), x]); t += x.length / SR; };
  for (const id of UPGRADED) { const f = man.cues.find(c => c.id === id).file; push(pcm(join(dir1, f)), `${id} pass 1`); t += 0.45; push(pcm(join(dir2, f)), `${id} pass 2`); t += 1.0; }
  for (const [label, d] of [['pass 1', dir1], ['pass 2', dir2]]) { const c0 = t; for (const [id, at] of HERO_COMBO) { t = c0 + at; push(pcm(join(d, man.cues.find(c => c.id === id).file)), `combo ${label} ${id} @ ${at} s`); } t += 1.0; }
  const end = Math.max(...parts.map(([a, x]) => a + x.length)) + Math.round(0.4 * SR), y = new Float64Array(end);
  for (const [a, x] of parts) for (let i = 0; i < x.length; i++) y[a + i] += x[i];
  const lim = limit(y, -1.8), file = join(OUT, 'pass1-vs-pass2-comparison.mp3');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '128k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', file], { input: Buffer.from(Float32Array.from(lim.y).buffer) });
  writeJson(join(OUT, 'pass1-vs-pass2-comparison.json'), { file: 'pass1-vs-pass2-comparison.mp3', durationSec: +(end / SR).toFixed(2), reelLimiterGrDb: +lim.grDb.toFixed(1), index });
  console.log(`compare ${file} (${(end / SR).toFixed(1)} s, ${index.length} parts, reel limiter ${lim.grDb.toFixed(1)} dB)`);
};

const phases = { baseline, fetch: fetchAll, screen, master, reel, compare };
const phase = process.argv[2];
if (!phases[phase]) { console.error(`usage: node tools/audio/curate-foley.mjs ${Object.keys(phases).join('|')} [--out dir] [--manifest file] [--offset-lu n] [--pass 1|2] [--reel-name f] [--pass1 dir]`); process.exit(2); }
await phases[phase]();
