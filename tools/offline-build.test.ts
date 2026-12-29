import { vercelRoutes } from './plugin-server-build.mjs';
import { spawnSync } from 'node:child_process';
import { symlinkSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { join, resolve } from 'node:path';
import type { OutputAsset, OutputBundle, OutputChunk } from 'rolldown';
import { build, loadConfigFromFile, mergeConfig } from 'vite';
import { expect, it } from 'vitest';
import { offlineCacheFiles } from '../vite.config';
import { isCharacterRuntimePublic } from './lib/character-runtime-public.mjs';
import { privateRuntimeData, validateManifest, validateRuntimeImage } from './lib/character-runtime-guard.mjs';

const root = resolve('/local-site');
const chunk = (name: string, facade: string | null, imports: string[] = [], dynamicImports: string[] = [], css: string[] = [], assets: string[] = []) => ({
  type: 'chunk', fileName: name, facadeModuleId: facade, imports, dynamicImports,
  viteMetadata: { importedCss: new Set(css), importedAssets: new Set(assets) },
}) as OutputChunk;
const asset = (name: string, assets: string[] = []) => ({
  type: 'asset', fileName: name, source: '', viteMetadata: { importedCss: new Set(), importedAssets: new Set(assets) },
}) as OutputAsset;

function fixture() {
  const output = [
    chunk('assets/next.js', join(root, 'next.html'), [], ['assets/main.js', 'assets/web-entry.js']),
    chunk('assets/root.js', join(root, 'index.html'), [], ['assets/old.js', 'assets/web-entry.js']),
    chunk('assets/old.js', join(root, 'src/main.ts'), ['assets/shared.js']),
    chunk('assets/main.js', join(root, 'src/interface/play/main.ts'), ['assets/shared.js'], ['assets/workshop.js', 'assets/client.js'], ['assets/main.css'], ['assets/worker.js']),
    chunk('assets/shared.js', null, ['assets/main.js'], ['assets/portrait-idle.js']),
    chunk('assets/portrait-idle.js', join(root, 'src/interface/play/portrait-idle.ts'), ['assets/clip-data.js']), chunk('assets/clip-data.js', null),
    chunk('assets/workshop.js', join(root, 'src/workshop/ground.ts'), [], ['assets/lesson.js']),
    chunk('assets/lesson.js', join(root, 'src/screen/lesson.ts')),
    chunk('assets/play.js', join(root, 'play.html'), ['assets/shared.js'], ['assets/account.js']),
    chunk('assets/account.js', join(root, 'src/online/account.ts'), [], [], ['assets/account.css'], ['assets/account.webp']),
    chunk('assets/client.js', join(root, 'src/account/client.ts'), ['assets/vendor.js']),
    chunk('assets/vendor.js', null),
    chunk('assets/web-entry.js', join(root, 'src/online/entry.ts'), ['assets/private-runtime.js']),
    chunk('assets/private-runtime.js', join(root, 'src/account-game/runtime.ts')),
    asset('assets/worker.js'), asset('assets/main.css', ['assets/font.woff2', 'assets/local.webp']),
    asset('assets/font.woff2'), asset('assets/local.webp'), asset('assets/main.js.map'),
    asset('assets/account.css'), asset('assets/account.webp'), asset('play.html'), asset('.vite/manifest.json'),
  ];
  const bundle = Object.fromEntries(output.map(file => [file.fileName, file])) as OutputBundle;
  const files = [...Object.keys(bundle), 'index.html', 'sw.js', 'manifest.webmanifest',
    'ui/pieces/pawn-w.webp', 'ui/emblems/frost.webp', 'ui/powers/ice-wall.webp', 'ui/icons/pawn.svg', 'fonts/cinzel.woff2', 'icons/crown-192.png',
    'privacy.html', 'terms.html', 'support.html', 'delete-data.html',
    'ui/consent.mjs', 'ui/private.html', 'fonts/license.txt', 'icons/account.json',
    '.well-known/openai-apps-challenge', '.well-known/oauth-protected-resource', 'consent.mjs', 'auth/callback.html'];
  return { bundle, files };
}

it('selects the local loader, static and dynamic graph, AI worker, CSS and assets', () => {
  const { bundle, files } = fixture();
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  expect(precache).toEqual(['./', ...[
    'assets/next.js', 'assets/main.js', 'assets/shared.js', 'assets/workshop.js', 'assets/lesson.js',
    'assets/worker.js', 'assets/main.css', 'assets/font.woff2', 'assets/local.webp',
    'ui/icons/pawn.svg', 'fonts/cinzel.woff2', 'icons/crown-192.png', 'manifest.webmanifest',
  ].sort()]);
  // The painted stills of Paper enter the cache on its choice (public/sw.js): Pixel is the first look.
  expect(allowlist.filter(file => !precache.includes(file))).toEqual(['index.html', 'next.html', 'assets/old.js', 'assets/root.js', 'ui/emblems/frost.webp', 'ui/pieces/pawn-w.webp', 'ui/powers/ice-wall.webp']);
  expect(precache.every(file => allowlist.includes(file))).toBe(true);
});

it('leaves the old page out of the install, and the code of the Painted board for the choice of that look', () => {
  const { bundle, files } = fixture();
  const painted = 'assets/painted-board.js', view = 'assets/PaintedView.js', style = 'assets/PaintedView.css', stone = 'assets/stone.webp';
  bundle[painted] = chunk(painted, join(root, 'src/interface/painted-board.ts'), [view, 'assets/shared.js']);
  bundle[view] = chunk(view, join(root, 'src/render/PaintedView.ts'), [], [], [style], [stone]);
  bundle[style] = asset(style); bundle[stone] = { ...asset(stone), originalFileNames: ['src/render/painted/stone.webp'] };
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(painted);
  const selected = offlineCacheFiles(bundle, root, [...files, painted, view, style, stone]);
  expect(selected.painted).toEqual([style, view, painted]); // no file that the install has, and its large art comes on first use
  for (const file of [painted, view, style, stone, 'assets/old.js', 'index.html']) { expect(selected.allowlist).toContain(file); expect(selected.precache).not.toContain(file); }
  expect(selected.precache).toContain('assets/shared.js');
});

it('installs the Pixel cards and leaves the painted card faces, the hand pictures and full detail for first use or a Paper choice', () => {
  const { bundle, files } = fixture();
  const thumb = 'ui/card-faces/freeze.webp', face = 'ui/cards/freeze.webp', hand = 'ui/hand/freeze.webp', pixel = 'ui/pixel-art/card-freeze.webp';
  const painted = ['interface/stone-refined-light.webp'];
  const selected = offlineCacheFiles(bundle, root, [...files, thumb, face, hand, pixel, ...painted, 'icons/crown-512.png']);
  expect(selected.precache).toContain(pixel);
  for (const file of [thumb, ...painted, face, hand, 'icons/crown-512.png']) {
    expect(selected.allowlist).toContain(file);
    expect(selected.precache).not.toContain(file);
  }
});

it('installs the first exercises and their map, so that Play and Learn open offline', () => {
  const { bundle, files } = fixture();
  const parts = ['practice', 'book', 'finale'].map(name => `assets/${name}.js`);
  for (const name of ['practice', 'book', 'finale']) bundle[`assets/${name}.js`] = chunk(`assets/${name}.js`, join(root, `src/interface/play/first/${name}.ts`));
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(...parts);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...parts]);
  expect(parts.map(file => precache.includes(file))).toEqual([true, true, false]);
  expect(parts.every(file => allowlist.includes(file))).toBe(true);
});

it('loads the March drum and the full card paintings on demand', () => {
  const { bundle, files } = fixture();
  const art = ['ui/decree/drum.webp', 'ui/decree/embers.webp', 'ui/cards/march.webp', 'ui/cards/firestarter.webp', 'ui/cards/mirrorb.webp'];
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...art]);
  for (const file of art) {
    expect(allowlist).toContain(file);
    expect(precache).not.toContain(file);
  }
});

it('leaves the Guide clip code and what only it needs out of the install', () => {
  const { bundle, files } = fixture();
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  for (const file of ['assets/portrait-idle.js', 'assets/clip-data.js']) { expect(precache).not.toContain(file); expect(allowlist).not.toContain(file); }
  // Code that the board needs too stays in the install.
  (bundle['assets/shared.js'] as OutputChunk).imports.push('assets/clip-data.js');
  expect(offlineCacheFiles(bundle, root, files).precache).toContain('assets/clip-data.js');
});

it('keeps the first lesson available when the player goes offline before opening Learn', () => {
  const { bundle, files } = fixture();
  const page = chunk('assets/learn.js', join(root, 'src/interface/learn/controller.ts'), [], [], ['assets/learn.css']);
  bundle[page.fileName] = page;
  bundle['assets/learn.css'] = asset('assets/learn.css');
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(page.fileName);
  const selected = offlineCacheFiles(bundle, root, [...files, page.fileName, 'assets/learn.css']);
  for (const file of [page.fileName, 'assets/learn.css']) expect(selected.precache).toContain(file);
});

it('keeps the Daily progress reader in the install even if Home loads it separately', () => {
  const { bundle, files } = fixture();
  const reader = chunk('assets/daily-save.js', join(root, 'src/puzzles/daily-save.ts'));
  bundle[reader.fileName] = reader;
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(reader.fileName);
  const { precache } = offlineCacheFiles(bundle, root, [...files, reader.fileName]);
  expect(precache).toContain(reader.fileName);
});

it.each(['interface/play/turning-point/index.ts', 'interface/crown/replay.ts', 'interface/play/field-guide/page.ts', 'interface/clips/lesson.ts', 'render/papercraft/small-figures.ts', 'interface/people/screens/landing.ts', 'interface/daily-puzzles/controller.ts', 'interface/play/title/sky.ts', 'interface/play/title/wind.ts', 'render/painted/title-kings.mjs'])('caches %s on first use and keeps it out of the Home install', path => {
  const { bundle, files } = fixture();
  const page = chunk('assets/page.js', join(root, `src/${path}`), [], [], ['assets/page.css']);
  bundle[page.fileName] = page;
  bundle['assets/page.css'] = asset('assets/page.css');
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(page.fileName);
  const selected = offlineCacheFiles(bundle, root, [...files, page.fileName, 'assets/page.css']);
  for (const file of [page.fileName, 'assets/page.css']) {
    expect(selected.allowlist).toContain(file);
    expect(selected.precache).not.toContain(file);
  }
});

it('excludes other entries, account-only output, maps, metadata, auth and legal files', () => {
  const { bundle, files } = fixture();
  const { allowlist } = offlineCacheFiles(bundle, root, files);
  const excluded = files.filter(file => !allowlist.includes(file));
  expect(excluded).toEqual(expect.arrayContaining([
    'assets/web-entry.js', 'assets/private-runtime.js', 'assets/play.js', 'assets/account.js', 'assets/account.css', 'assets/account.webp', 'assets/client.js', 'assets/vendor.js',
    'assets/main.js.map', 'play.html', 'sw.js', '.vite/manifest.json', 'consent.mjs', 'auth/callback.html',
    'privacy.html', 'terms.html', 'support.html', 'delete-data.html', 'ui/consent.mjs', 'ui/private.html', 'fonts/license.txt', 'icons/account.json',
    '.well-known/openai-apps-challenge', '.well-known/oauth-protected-resource',
  ]));
});

it('F7: the offline install does not fetch optional clip sheets', () => {
  const { bundle, files } = fixture();
  const clips = ['assets/tap-Abcd1234.webp', 'assets/slam-Efgh5678.webp'];
  for (const name of [...clips, 'assets/knight-Abcd1234.webp']) {
    bundle[name] = asset(name); files.push(name);
    (bundle['assets/main.js'] as OutputChunk).viteMetadata!.importedAssets.add(name);
  }
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  for (const file of clips) {
    expect(precache).not.toContain(file);
    expect(allowlist).not.toContain(file);
  }
  expect(precache).toContain('assets/knight-Abcd1234.webp');
});

it('installs the Pixel style, the first look, and leaves the painted stills of Paper for its choice', () => {
  const { bundle, files } = fixture();
  const own = ['assets/PixelBoard.js', 'assets/PixelFigures.js', 'assets/atlas.wasm'], still = 'ui/pixel/knight-w.webp', card = 'ui/pixel-art/card-burn.webp';
  bundle['assets/PixelBoard.js'] = chunk('assets/PixelBoard.js', join(root, 'src/render/pixel/PixelBoard.ts'), [], [], [], ['assets/atlas.wasm']);
  bundle['assets/PixelFigures.js'] = chunk('assets/PixelFigures.js', join(root, 'src/render/papercraft/PixelFigures.ts'), ['assets/PixelBoard.js']);
  bundle['assets/atlas.wasm'] = asset('assets/atlas.wasm'); files.push(...own, still, card);
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push('assets/PixelBoard.js', 'assets/PixelFigures.js');
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  for (const file of [...own, still, card]) { expect(allowlist).toContain(file); expect(precache).toContain(file); }
  expect(allowlist).toContain('ui/pieces/pawn-w.webp'); expect(precache).not.toContain('ui/pieces/pawn-w.webp');
});

it('installs the board and caches the optional lens and landscape on first use', () => {
  const { bundle, files } = fixture();
  const board = 'assets/board.js', lens = 'assets/paper-post.js', feet = 'assets/Footprints.js';
  const art = ['landing', 'valley', 'standard', 'river', 'crossing'].map(name => `ui/papercraft/${name}.webp`);
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(board);
  bundle[board] = chunk(board, join(root, 'src/render/papercraft/PapercraftView.ts'), [], [lens, feet]);
  bundle[feet] = chunk(feet, join(root, 'src/render/papercraft/Footprints.ts'));
  bundle[lens] = chunk(lens, join(root, 'src/render/papercraft/lib/paper-post.js'));
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, board, lens, feet, ...art]);
  expect(precache).toContain(board);
  for (const file of [lens, feet, ...art]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('keeps the table preloader and painted match out of the first offline download', () => {
  const { bundle, files } = fixture();
  const early = 'assets/early.js', land = 'assets/Land.js', sword = 'assets/sword.js';
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(early);
  bundle[early] = chunk(early, join(root, 'src/render/lands/early.ts'), [sword], [land]);
  bundle[land] = chunk(land, join(root, 'src/render/lands/Land.ts'), [sword]);
  bundle[sword] = chunk(sword, join(root, 'src/render/lands/sword.ts'));
  const scroll = 'ui/lands/sword/scroll.webp';
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, early, land, sword, scroll]);
  expect(precache).toContain(scroll); // The plain board uses it to choose a lineup, too.
  for (const file of [early, land, sword]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('loads the court scenery and its styles with the first match', () => {
  const { bundle, files } = fixture();
  const code = 'assets/Landscape.js', style = 'assets/Landscape.css';
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(code);
  bundle[code] = chunk(code, join(root, 'src/render/papercraft/Landscape.ts'), [], [], [style]);
  bundle[style] = asset(style);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, code, style]);
  for (const file of [code, style]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('keeps the living figures out of the install, and caches the ones that a match asked for', () => {
  const { bundle, files } = fixture();
  const board = 'assets/PixelFigures-Abcd1234.js', cast = 'assets/PixelCast-Abcd1234.js', flat = 'assets/flat-Abcd1234.js', load = 'assets/load-Abcd1234.js', sheets = ['beast', 'king-shadow'].map(name => `assets/${name}-Abcd1234.png`);
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(board);
  bundle[board] = chunk(board, join(root, 'src/render/papercraft/PixelFigures.ts'), [], [cast, flat]);
  bundle[cast] = chunk(cast, join(root, 'src/render/papercraft/PixelCast.ts'), [load]);
  bundle[flat] = chunk(flat, join(root, 'src/render/pixel/cast/flat.ts'), [load]);
  bundle[load] = chunk(load, join(root, 'src/render/pixel/cast/load.ts'), [], [], [], sheets);
  for (const file of sheets) bundle[file] = asset(file);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, board, cast, flat, load, ...sheets]);
  expect(precache).toContain(board);
  for (const file of [cast, flat, load, ...sheets]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('loads the selection gestures with the match and each bow drawing on demand', () => {
  const { bundle, files } = fixture();
  const code = 'assets/ReadyPose.js';
  const frames = ['nock', 'taut', 'crest'].flatMap(name => ['w', 'b'].map(
    team => `ui/papercraft/${name}-${team}.webp`));
  (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(code);
  bundle[code] = chunk(code, join(root, 'src/render/papercraft/ReadyPose.ts'));
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, code, ...frames]);
  for (const file of [code, ...frames]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('keeps the painted pages of the hall and of the sword out of the install, with the plain Guide behind them', () => {
  const { bundle, files } = fixture(), main = bundle['assets/main.js'] as OutputChunk, guide = 'assets/page-Abcd1234.js';
  bundle[guide] = chunk(guide, join(root, 'src/interface/play/field-guide/page.ts')); main.dynamicImports.push(guide);
  const pages = ['learn/hall-book', 'daily-puzzles/hall-box', 'people/screens/hall-door', 'play/field-guide/hall-guide', 'play/hall/hall', 'play/hall/lineup', 'play/hall/player-page', 'play/hall/settings-page', 'play/after/index', 'play/before/before', 'play/before/picture', 'play/page/dots', 'play/page/frame', 'play/page/letters'].map(name => {
    const file = `assets/${name.split('/').at(-1)}-Abcd1234.js`; bundle[file] = chunk(file, join(root, `src/interface/${name}.ts`), name.endsWith('hall-guide') ? [guide] : []); main.dynamicImports.push(file); return file;
  });
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, guide, ...pages]);
  for (const file of [guide, ...pages]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('keeps the account parts, and the Daily puzzles that only they bring, out of the install', () => {
  const { bundle, files } = fixture(), main = bundle['assets/main.js'] as OutputChunk, puzzles = 'assets/daily-Abcd1234.js';
  bundle[puzzles] = chunk(puzzles, null);
  const parts = ['account/progress', 'account/recording', 'interface/play/ideas/place', 'interface/play/ideas/plain', 'interface/play/ideas/scroll'].map(name => {
    const file = `assets/${name.split('/').at(-1)}-Abcd1234.js`; bundle[file] = chunk(file, join(root, `src/${name}.ts`), name === 'account/progress' ? [puzzles] : []); main.dynamicImports.push(file); return file;
  });
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, puzzles, ...parts]);
  for (const file of [puzzles, ...parts]) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
});

it('defers the score, voices and spectators until their first use', () => {
  const { bundle, files } = fixture();
  const audio: string[] = [];
  for (const [name, folder, sample] of [['music', 'music', 'tune-tense'], ['voices', 'cast', 'ogre-tap-1'], ['crowd', 'crowd', 'murmur-b']]) {
    const code = 'assets/' + name + '.js';
    (bundle['assets/main.js'] as OutputChunk).dynamicImports.push(code);
    bundle[code] = chunk(code, join(root, 'src/render/' + name + '.ts'));
    audio.push(code, 'audio/' + folder + '/' + sample + '.mp3');
  }
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...audio, 'audio/music/notes.json']);
  for (const file of audio) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
  expect(allowlist).not.toContain('audio/music/notes.json');
});

it('caches released character sounds and foley only on first use', () => {
  const { bundle, files } = fixture();
  const sounds = ['audio/armour/select-flame-r10-A.wav', 'audio/armour/select-guard-r10-C.wav', 'audio/foley/card-slide.mp3', 'audio/foley/elem-shadow.mp3'];
  const excluded = ['audio/armour/private.json', 'audio/other.wav', 'audio/armour/nested/file.wav', 'audio/other.mp3', 'audio/foley/nested/x.mp3', 'audio/foley/card-slide.wav', 'audio/armour/select.mp3'];
  files.push(...sounds, ...excluded);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  for (const sound of sounds) { expect(allowlist).toContain(sound); expect(precache).not.toContain(sound); }
  for (const file of excluded) { expect(allowlist).not.toContain(file); expect(precache).not.toContain(file); }
});

it('installs the runtime index and caches parts, footprints and modules on first use', () => {
  const { bundle, files } = fixture();
  const effect = `character-runtime/effects/${'b'.repeat(64)}`;
  const startup = ['character-runtime/index.json', 'character-runtime/parts/king-frost.white.json', 'character-runtime/footprints.json', `${effect}/effect.js`, `${effect}/smoke.js`];
  const onDemand = ['character-runtime/manifest.json', `character-runtime/assets/${'a'.repeat(64)}.webp`, `${effect}/effect.json`, `${effect}/assets/image.png`];
  const excluded = ['character-runtime/assets.json', 'character-runtime/assets/private.json', `${effect}/provenance/source.json`, `${effect}/provenance/source.js`, `${effect}/sources.json`];
  files.push(...startup, ...onDemand, ...excluded);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  for (const file of startup) { expect(isCharacterRuntimePublic(file)).toBe(true); expect(allowlist).toContain(file); }
  expect(precache).toContain(startup[0]);
  for (const file of startup.slice(1)) expect(precache).not.toContain(file);
  for (const file of onDemand) { expect(isCharacterRuntimePublic(file)).toBe(true); expect(allowlist).not.toContain(file); expect(precache).not.toContain(file); }
  for (const file of excluded) { expect(isCharacterRuntimePublic(file)).toBe(false); expect(allowlist).not.toContain(file); expect(precache).not.toContain(file); }
});

it('leaves the painted sheets, index and demo outside the install graph', () => {
  const { bundle, files } = fixture();
  const moments = chunk('assets/moments.js', join(root, 'moments.html'));
  bundle[moments.fileName] = moments;
  const optional = ['moments/painted.json', 'moments/painted/collapse-pawn-white.webp', 'moments/painted/bow-frost-black.webp', 'moments.html', moments.fileName];
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...optional]);
  for (const file of optional) {
    expect(allowlist).not.toContain(file);
    expect(precache).not.toContain(file);
  }
});

it('does not select an account entry just because it has the same chunk name', () => {
  const { bundle, files } = fixture();
  (bundle['assets/main.js'] as OutputChunk).facadeModuleId = '/other/src/interface/play/main.ts';
  (bundle['assets/next.js'] as OutputChunk).facadeModuleId = join(root, 'account/next.html');
  expect(offlineCacheFiles(bundle, root, files).precache.filter(file => file.startsWith('assets/'))).toEqual([]);
});

it('fails when a required graph file is absent from the bundle or written tree', () => {
  const { bundle, files } = fixture();
  expect(() => offlineCacheFiles(bundle, root, files.filter(file => file !== 'assets/worker.js'))).toThrow('Invalid offline graph file: assets/worker.js');
  delete bundle['assets/worker.js'];
  expect(() => offlineCacheFiles(bundle, root, files)).toThrow('Missing offline graph file: assets/worker.js');
});

it('rejects a non-public graph file rather than adding private HTML to the list', () => {
  const { bundle, files } = fixture();
  (bundle['assets/main.js'] as OutputChunk).viteMetadata!.importedAssets.add('play.html');
  expect(() => offlineCacheFiles(bundle, root, files)).toThrow('Invalid offline graph file: play.html');
});

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'kingdown-offline-build-'));
  const write = (file: string, value: string | Buffer) => {
    mkdirSync(resolve(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), value);
  };
  mkdirSync(join(dir, 'public'));
  cpSync(resolve('public/sw.js'), join(dir, 'public/sw.js'), { recursive: true });
  // The build writes the King Down name into the web manifest.
  write('public/manifest.webmanifest', '{}');
  write('public/ui/pawn.webp', 'public art');
  write('public/ui/workshop/rook-w.webp', 'figure for an old custom-piece save');
  write('public/review/king-down-demo.mp4', 'old demo');
  write('public/interface/home-hero-wide-640.webp', 'old Home still');
  write('index.html', '<!doctype html><html><head><script type="module" src="/src/entry.ts"></script></head><body><svg><symbol id="piece"><path d="M0 0h1v1z"/></symbol><use href="#piece"/></svg><img src="/ui/pawn.webp"/><a href="/privacy.html">Privacy</a></body></html>');
  write('play.html', '<script type="module" src="/src/private.ts"></script>');
  // The worker installs the new page too; the build needs its home chunk (vite.config.ts).
  write('next.html', '<!doctype html><html><head><script type="module" src="/src/interface/entry.ts"></script></head><body></body></html>');
  write('src/interface/entry.ts', "import './platform'; await import('./play/main');");
  write('src/interface/platform.ts', 'console.log("shared platform");');
  write('src/interface/play/main.ts', 'import "../platform"; void import("../../main"); console.log("new page");');
  write('src/entry.ts', "import './interface/platform'; await import('./main');");
  write('src/main.ts', "import './local.css'; import './shared'; new Worker(new URL('./ai/worker.ts', import.meta.url), { type: 'module' }); window.publicArt = import.meta.env.BASE_URL + 'ui/pawn.webp'; window.openWorkshop = () => import('./workshop'); window.signIn = () => import('./account/client');");
  write('src/local.css', '@font-face { font-family: Local; src: url(./font.woff2); } body { background-image: url(./art.svg); }');
  write('src/font.woff2', 'font bytes'); write('src/art.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  write('src/knight/tap.webp', 'optional knight clip'); write('src/rook/slam.webp', 'optional rook clip');
  write('src/shared.ts', 'console.log(new URL("./knight/tap.webp", import.meta.url), new URL("./rook/slam.webp", import.meta.url));');
  write('src/ai/worker.ts', 'self.onmessage = () => self.postMessage("AI ready");');
  write('src/workshop.ts', 'export const design = "local design";');
  write('src/account/client.ts', 'export const token = "account only";');
  write('src/private.ts', 'import "./shared"; console.log("private page");');
  return { dir, write };
}

// A configFile build bundles and runs vite.config.ts again: it parses each file in src for the error forms, runs git
// and builds the engine worker, about 0.3 s that is the same for each fixture. Under CI load one such build passed the
// 5 s test limit (run 42361145582). Load the config once, at import, so a build does only the fixture (about 40 ms).
const userConfig = (await loadConfigFromFile({ command: 'build', mode: 'production' }, resolve('vite.config.ts')))!.config;
// The fixture names its own pages: the config's page inputs (index.html, next.html) point into the repository.
const compile = (root: string) => build(mergeConfig({ ...userConfig, build: { ...userConfig.build, rollupOptions: {} } }, {
  configFile: false, root, envFile: false, logLevel: 'silent',
  build: { assetsInlineLimit: 0, rollupOptions: { input: { index: join(root, 'index.html'), next: join(root, 'next.html'), play: join(root, 'play.html') } } },
}));
const lists = (worker: string) => ({
  allowlist: JSON.parse(/const ALLOWLIST = (\[.*\]);/.exec(worker)![1]) as string[],
  precache: JSON.parse(/const PRECACHE = (\[.*\]);/.exec(worker)![1]) as string[],
});

it('installs one copy of the modules shared by the game worker and its inline fallback', async () => {
  const { dir, write } = site();
  try {
    write('src/main.ts', "import './game';");
    write('src/game.ts', `window.start = () => new Worker(new URL('./ai/worker.ts', import.meta.url), { type: 'module' });
      window.fallback = () => import('./ai/shared');`);
    write('src/ai/worker.ts', "import { answer } from './shared'; self.onmessage = () => self.postMessage(answer());");
    write('src/ai/shared.ts', "export const answer = () => 'shared-search-fixture';");
    await compile(dir);
    const read = (path: string) => readFileSync(join(dir, 'dist', path), 'utf8');
    const { precache } = lists(read('sw.js'));
    const modules = precache.filter(file => file.endsWith('.js'));
    const entries = modules.filter(file => file.startsWith('assets/worker-'));
    const shared = modules.filter(file => read(file).includes('shared-search-fixture'));
    expect(entries).toHaveLength(1);
    expect(shared).toHaveLength(1);
    expect(read(entries[0])).toContain(shared[0].slice('assets/'.length));
    const game = read(modules.find(file => read(file).includes('window.fallback'))!);
    expect(game).toContain(entries[0].slice('assets/'.length));
    expect(game).toContain(shared[0].slice('assets/'.length));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('keeps the current stones offline and warms both old textures only from the old page', async () => {
  const { dir, write } = site();
  try {
    const images = ['docs/2d-first-pieces/board-art/stone-board.webp', 'src/plugin/assets/stone-control.webp', 'public/ui/stone-board.webp'];
    for (const file of images) write(file, file);
    write('src/local.css', images.map((file, i) => `.tile${i} { background: url('../${file}'); }`).join('\n'));
    write('public/interface/stone-refined-light.webp', 'Painted');
    write('public/interface/computer-king-1-96.webp', 'portrait');
    write('public/interface/computer-king-1-384.webp', 'unused portrait');
    await compile(dir);
    const read = (path: string) => readFileSync(join(dir, 'dist', path), 'utf8');
    const { allowlist, precache } = lists(read('sw.js'));
    expect(precache).toContain('interface/computer-king-1-96.webp');
    // Only Paper and Painted show these: a page in one of these looks asks the worker for them (STYLE_FILES).
    for (const file of ['ui/stone-board.webp', 'interface/stone-refined-light.webp']) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
    expect(existsSync(join(dir, 'dist/interface/computer-king-1-384.webp'))).toBe(false);
    const stones = allowlist.filter(file => file.startsWith('assets/stone-'));
    expect(stones).toHaveLength(3);
    for (const file of stones) {
      const old = read(file) !== 'public/ui/stone-board.webp';
      expect(precache.includes(file)).toBe(!old);
      expect(read('index.html').includes(file)).toBe(old);
      expect(read('next.html')).not.toContain(file);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('publishes only runtime effect metadata and omits provenance', async () => {
  const { dir, write } = site();
  const effect = `character-runtime/effects/${'b'.repeat(64)}`;
  write(`public/${effect}/effect.json`, JSON.stringify({id:'maester-beam',sprite:'assets/beam.png', shaftSourceRect:[1,2,3,4], sourcePath:'/Users/private', flare:{sprite:'assets/flare.png', anchor:[2,3], prompt:'private', provider:'private'}}));
  write(`public/${effect}/provenance/source.json`, '{"prompt":"private"}');
  write(`public/${effect}/provenance/source.js`, 'private');
  write(`public/${effect}/sources.json`, 'private');
  write('public/character-runtime/assets.json', 'private');
  write('public/character-runtime/assets/private.json', 'private');
  try {
    await compile(dir);
    const output = join(dir, 'dist', effect);
    expect(JSON.parse(readFileSync(join(output, 'effect.json'), 'utf8'))).toEqual({sprite:'assets/beam.png', shaftSourceRect:[1,2,3,4], flare:{sprite:'assets/flare.png', anchor:[2,3]}});
    expect(readdirSync(output)).toEqual(['effect.json']);
    const runtime = join(dir, 'dist/character-runtime');
    for (const file of readdirSync(runtime, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())) {
      const path = join(file.parentPath, file.name).slice(join(dir, 'dist').length + 1).replaceAll('\\', '/');
      expect(isCharacterRuntimePublic(path), path).toBe(true);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each(['/home/private', '/private/tmp/a', '/var/folders/a', 'file:///tmp/a', '{"localPath":"x"}', '{"sourceImagePath":"x"}', '{"sourceFramePath":"x"}', '{"reviewNotes":"x"}', '{"reviewer":"x"}', '/Users/private', '{"prompt":"private"}', '{"provider":"private"}', '.codex', 'generated_images', '{"sourcePath":"private"}', '{"originalPath":"private"}'])('fails a build if published runtime data contains %s', async privateData => {
  const { dir, write } = site();
  write(`public/character-runtime/effects/${'b'.repeat(64)}/effect.js`, privateData);
  try { await expect(compile(dir)).rejects.toThrow('Private character runtime data'); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});

it('checks binary data exactly as decoded text, including Unicode spaces after a private field', () => {
  const bytes = (s: string) => Buffer.concat([Buffer.from([0xff]), Buffer.from(s), Buffer.from([0x80])]);
  for (const marker of ['/Users/', '/home/', '/private/', '/var/folders/', 'file://', '.codex', 'generated_images']) {
    expect(privateRuntimeData(bytes(marker))).toBe(true);
  }
  for (const key of ['prompt', 'provider', 'sourcePath', 'originalPath', 'localPath', 'sourceImagePath', 'sourceFramePath', 'reviewNotes', 'reviewer']) {
    for (const space of ['', ' ', '\n', '\u2009', '\u00a0', '\ufeff']) {
      expect(privateRuntimeData(bytes(`"${key}"${space}:`))).toBe(true);
    }
  }
  // All single bytes must agree with UTF-8 decoding, including a lone invalid 0xa0.
  for (let b = 0; b < 256; b++) {
    const data = Buffer.from(`"prompt"${String.fromCharCode(b)}:`, 'latin1');
    expect(privateRuntimeData(data), String(b)).toBe(privateRuntimeData(data.toString('utf8')));
  }
  expect(privateRuntimeData(bytes('/homebrew/ "prompt" missing colon'))).toBe(false);
  expect(privateRuntimeData(Buffer.from('{"path":"\\u002fhome\\u002ftest"}'), true)).toBe(true);
});

it('rejects unknown manifest fields, metadata chunks and invalid beam field types', async () => {
  const manifest = JSON.parse(readFileSync(resolve('public/character-runtime/manifest.json'), 'utf8'));
  validateManifest(manifest);
  manifest.banks[0].frames[0].generator = { model: 'private' };
  expect(() => validateManifest(manifest)).toThrow('Unknown character manifest metadata');
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'), Buffer.from('000000006361425800000000','hex')]);
  expect(() => validateRuntimeImage(png, 'bad.png')).toThrow('PNG chunk');
  const webp = Buffer.concat([Buffer.from('524946460c00000057454250','hex'), Buffer.from('4558494600000000','hex')]);
  expect(() => validateRuntimeImage(webp, 'bad.webp')).toThrow('WebP chunk');
  expect(privateRuntimeData(Buffer.from('/home/private'))).toBe(true);
  expect(privateRuntimeData(Buffer.from('{\"path\":\"C:\\\\private\\\\file\"}'), true)).toBe(true);
  expect(privateRuntimeData(Buffer.from('export const f=(x,a)=>x?a:/re/.test(x);'))).toBe(false);
  const iccp = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'), Buffer.from('0000000969434350','hex'), Buffer.from('/Users/za'), Buffer.alloc(4)]);
  expect(privateRuntimeData(iccp)).toBe(true);
  expect(() => validateRuntimeImage(iccp, 'bad.png')).toThrow('PNG chunk');
  const { dir, write } = site();
  write(`public/character-runtime/effects/${'b'.repeat(64)}/effect.json`, JSON.stringify({id:'maester-beam', sprite:'a', shaftSourceRect:'x', flare:{sprite:'b',anchor:[1,2]}}));
  try { await expect(compile(dir)).rejects.toThrow('Unknown character effect metadata'); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});

it('rejects a binary path in an iCCP chunk and accepts a JavaScript regex', async () => {
 const {dir,write}=site(), effect=`public/character-runtime/effects/${'b'.repeat(64)}`;
 try {
  write(`${effect}/effect.js`, 'export const f=(x,a)=>x?a:/re/.test(x);');
  await expect(compile(dir)).resolves.toBeDefined();
  const iccp=Buffer.concat([Buffer.from('89504e470d0a1a0a0000000969434350','hex'),Buffer.from('/Users/za'),Buffer.alloc(4)]);
  write(`${effect}/assets/a.png`, '');writeFileSync(join(dir,`${effect}/assets/a.png`),iccp);
  await expect(compile(dir)).rejects.toThrow('Private character runtime data');
 } finally {rmSync(dir,{recursive:true,force:true});}
});

it('rejects unknown nested manifest fields in a build', async () => {
  const { dir, write } = site();
  write('public/character-runtime/manifest.json', JSON.stringify({schemaVersion:1,effects:{},banks:[{beatTimes:{},effectAnchors:[],frames:[{url:'x',generator:{model:'private'}}]}]}));
  try { await expect(compile(dir)).rejects.toThrow('Unknown character manifest metadata'); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each([
  {id:'maester-beam',sprite:7,shaftSourceRect:[1,2,3,4],flare:{sprite:'b',anchor:[1,2]}},
  {id:'maester-beam',sprite:'a',shaftSourceRect:[1,2,3,'4'],flare:{sprite:'b',anchor:[1,2]}},
  {id:'maester-beam',sprite:'a',shaftSourceRect:[1,2,3,4],flare:{sprite:9,anchor:[1,2]}},
  {id:'maester-beam',sprite:'a',shaftSourceRect:[1,2,3,4],flare:{sprite:'b',anchor:[1,'2']}},
  [],
])('rejects an invalid beam field in a build', async meta => {
  const { dir, write } = site();
  write(`public/character-runtime/effects/${'b'.repeat(64)}/effect.json`, JSON.stringify(meta));
  try { await expect(compile(dir)).rejects.toThrow('Unknown character effect metadata'); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each([
  ['bad.png', '89504e470d0a1a0a000000006361425800000000'],
  ...['PLTE','tRNS','gAMA','sRGB'].map(name => [`bad-${name}.png`, `89504e470d0a1a0a00000000${Buffer.from(name).toString('hex')}00000000`]),
  ['bad.webp', '524946460c000000574542504558494600000000'],
])('rejects metadata in a published %s', async (file, hex) => {
  const { dir, write } = site(); const path=`public/character-runtime/effects/${'b'.repeat(64)}/assets/${file}`;
  write(path, ''); writeFileSync(join(dir,path), Buffer.from(hex,'hex'));
  try { await expect(compile(dir)).rejects.toThrow(/Invalid runtime .* chunk/); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});

it('rejects unknown non-empty effect metadata', async () => {
  const { dir, write } = site();
  write(`public/character-runtime/effects/${'b'.repeat(64)}/effect.json`, JSON.stringify({ id: 'new-effect', sprite: 'image.png' }));
  try { await expect(compile(dir)).rejects.toThrow('Unknown character effect metadata'); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});

it('uses real build metadata for the worker, loader, lazy code, CSS and emitted assets', async () => {
  const { dir } = site();
  try {
    const verification = 'googlea1baf648ae09b150.html';
    cpSync(resolve('public', verification), join(dir, 'public', verification));
    await compile(dir);
    const output = join(dir, 'dist'), worker = readFileSync(join(output, 'sw.js'), 'utf8');
    const { allowlist, precache } = lists(worker);
    const customFigure = 'ui/workshop/rook-w.webp';
    expect(existsSync(join(output, customFigure))).toBe(true);
    expect(allowlist).toContain(customFigure);
    expect(precache).not.toContain(customFigure);
    for (const file of ['review/king-down-demo.mp4', 'interface/home-hero-wide-640.webp']) {
      expect(existsSync(join(output, file)), file).toBe(false);
      expect(allowlist).not.toContain(file);
      expect(precache).not.toContain(file);
    }
    expect(readFileSync(join(output, verification), 'utf8').replace(/\r?\n$/, '')).toBe(`google-site-verification: ${verification}`);
    expect(allowlist).not.toContain(verification);
    expect(precache).not.toContain(verification);
    const assets = readdirSync(join(output, 'assets'));
    // The home chunk of the new page is a main-* file too.
    const named = (prefix: string, extension = 'js') => `assets/${assets.find(file => file.startsWith(prefix + '-') && file.endsWith('.' + extension) && !readFileSync(join(output, 'assets', file), 'utf8').includes('new page'))!}`;
    for (const file of [named('next'), named('main'), named('worker'), named('workshop'), named('main', 'css'), named('font', 'woff2'), named('art', 'svg')]) {
      expect(file).not.toContain('undefined'); expect(precache).toContain(file);
      expect(readFileSync(join(output, file)).length).toBeGreaterThan(0);
    }
    expect(allowlist).not.toContain('play.html');
    expect(allowlist).not.toContain(named('play'));
    expect(allowlist).not.toContain(named('client'));
    for (const file of [named('tap', 'webp'), named('slam', 'webp')]) {
      expect(file).not.toContain('undefined'); expect(allowlist).not.toContain(file); expect(precache).not.toContain(file);
    }
    expect(worker).toMatch(/const VERSION = '[a-f0-9]{12}';/);
    expect(worker).toContain("const POLICY = 'public-build-v1';");
    expect(worker).not.toContain("const VERSION = 'dev';");
    expect(worker).not.toContain('const ALLOWLIST = [];'); expect(worker).not.toContain('const PRECACHE = [];');
    const html = readFileSync(join(output, 'index.html'), 'utf8');
    expect(html).not.toContain('kingdown-error-assets');
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]).filter(url => !url.startsWith('#'));
    expect(urls.some(url => url.startsWith('/assets/'))).toBe(true);
    expect(urls).toContain('/ui/pawn.webp');
    for (const path of ['/play/', '/g/game-id']) {
      for (const url of urls) expect(new URL(url, `https://kingdown.test${path}`).pathname, url).toBe(url);
    }
    // The old page has its own entry, which the install leaves out.
    for (const list of [allowlist, precache]) expect(list.includes('index.html')).toBe(list === allowlist);
    const next = readFileSync(join(output, 'next.html'), 'utf8');
    const preloads = [...next.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)].map(match => match[1]);
    expect(preloads).toEqual([...new Set(preloads)]);
    expect(preloads.length).toBeGreaterThan(1);
    expect(html).toContain('href="#piece"');
    expect(html).not.toContain('<base');
    expect(html).toContain("register('/sw.js', { scope: '/', updateViaCache: 'none' })");
    const startup = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(source => source.includes('serviceWorker'))!;
    for (const pathname of ['/', '/play/', '/g/game-id', '/j']) {
      const events: string[] = [];
      runInNewContext(startup, { window: {}, location: { pathname }, navigator: { serviceWorker: {} }, addEventListener: (name: string) => events.push(name) });
      expect(events).toEqual(pathname === '/' ? ['load'] : []);
    }
    expect(readFileSync(join(output, named('main')), 'utf8')).toContain('/ui/pawn.webp');
    expect(readFileSync(join(output, named('main', 'css')), 'utf8')).toMatch(/url\(["']?\/assets\//);

  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** Run one built worker against the built tree. The worker keeps its own cache and its own network switch. */
function worker(dir: string, source: string) {
  const entries = new Map<string, Response>();
  const listeners = new Map<string, (event: any) => void>();
  const origin = 'https://kingdown.test/';
  const cache = {
    put: async (key: string, value: Response) => { entries.set(key, value); },
    match: async (request: Request) => entries.get(request.url)?.clone(),
    keys: async () => [...entries.keys()].map(key => new Request(key)),
  };
  const requests: string[] = [], notFound: string[] = [];
  let online = true;
  const fetch = async (request: Request) => {
    requests.push(request.url);
    if (!online) throw new Error('Offline request refused');
    const path = new URL(request.url).pathname;
    const file = join(dir, 'dist', path === '/' ? 'index.html' : path);
    const found = existsSync(file);
    if (!found) notFound.push(path);
    const response = new Response(found ? readFileSync(file) : 'Not found', { status: found ? 200 : 404 });
    Object.defineProperties(response, { url: { value: request.url }, type: { value: 'basic' } });
    return response;
  };
  runInNewContext(source, {
    Request, URL, fetch, caches: { open: async () => cache },
    self: { registration: { scope: origin }, location: new URL('sw.js', origin), skipWaiting: async () => {},
      addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener) },
  });
  const request = async (file: string) => {
    const event = new Request(new URL(file, origin));
    let reply: Promise<Response> | undefined;
    listeners.get('fetch')!({ request: event, waitUntil: () => {},
      respondWith: (promise: Promise<Response>) => { reply = promise; } });
    // A public frame is not in the worker lists; the browser asks the network directly.
    return reply ?? fetch(event);
  };
  return {
    origin, entries, requests, notFound, request,
    manifest: new URL('character-runtime/index.json', origin).href,
    install: async () => {
      const waits: Promise<unknown>[] = [];
      listeners.get('install')!({ waitUntil: (promise: Promise<unknown>) => waits.push(promise) });
      await Promise.all(waits);
      // Record the page traffic only: the install downloads do not count.
      requests.length = 0;
    },
    goOffline: () => { online = false; },
  };
}

it('gives the first online reload after a package deploy the new manifest and 0 art 404s', async () => {
  const { dir, write } = site();
  const oldFrame = `character-runtime/assets/${'a'.repeat(64)}.webp`, newFrame = `character-runtime/assets/${'c'.repeat(64)}.webp`;
  // A minimal valid WebP; the byte in its one VP8L chunk tells the two package versions apart.
  const art = (mark: number) => Buffer.from([...Buffer.from('RIFF'), 14, 0, 0, 0, ...Buffer.from('WEBP'), ...Buffer.from('VP8L'), 1, 0, 0, 0, mark, 0]);
  const manifest = (frame: string) => JSON.stringify({ schemaVersion: 1, effects: {},
    banks: [{ character: 'knight', army: 'white', id: 'knight-w', kind: 'idle', frames: [{ url: frame }], beatTimes: {}, effectAnchors: [] }] });
  write(`public/${oldFrame}`, art(1));
  write('public/character-runtime/manifest.json', manifest(oldFrame));
  try {
    await compile(dir);
    const installed = worker(dir, readFileSync(join(dir, 'dist/sw.js'), 'utf8'));
    await installed.install();
    // The next deploy renames the frame and drops the old file while the installed worker still controls the page.
    write(`public/${newFrame}`, art(2));
    rmSync(join(dir, `public/${oldFrame}`));
    write('public/character-runtime/manifest.json', manifest(newFrame));
    await compile(dir);
    expect(existsSync(join(dir, 'dist', oldFrame))).toBe(false);
    // The page asks for the index, then for the knight's part, then for the frame that the part names.
    const page = await (await installed.request('character-runtime/index.json')).json();
    expect(page.parts).toEqual({ 'knight:white': 'parts/knight.white.json' });
    const part = await (await installed.request(`character-runtime/${page.parts['knight:white']}`)).json();
    const frame = await installed.request(part.banks[0].frames[0].url);
    expect(frame.status).toBe(200);
    expect(Buffer.from(await frame.arrayBuffer())).toEqual(art(2));
    expect(installed.notFound).toEqual([]);
    expect(await installed.entries.get(installed.manifest)!.json()).toEqual(page);
    expect(await installed.entries.get(new URL('character-runtime/parts/knight.white.json', installed.origin).href)!.json()).toEqual(part);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('builds the index and one part for each character and army; the whole manifest stays public but not offline', async () => {
  const { dir, write } = site();
  const bank = (character: string, army: string, id: string) => ({ character, army, id, kind: 'idle', frames: [{ url: `assets/${'a'.repeat(64)}.webp` }], beatTimes: {}, effectAnchors: [] });
  const manifest = { schemaVersion: 1, sourceToRuntimeScale: 0.5, effects: {}, banks: [bank('knight', 'white', 'a'), bank('king-frost', 'black', 'b'), bank('knight', 'white', 'c')] };
  write('public/character-runtime/manifest.json', JSON.stringify(manifest));
  try {
    await compile(dir);
    const runtime = join(dir, 'dist/character-runtime');
    expect(JSON.parse(readFileSync(join(runtime, 'index.json'), 'utf8'))).toEqual({ schemaVersion: 2, sourceToRuntimeScale: 0.5, effects: {}, parts: { 'knight:white': 'parts/knight.white.json', 'king-frost:black': 'parts/king-frost.black.json' } });
    expect(JSON.parse(readFileSync(join(runtime, 'parts/knight.white.json'), 'utf8')).banks.map((b: { id: string }) => b.id)).toEqual(['a', 'c']);
    expect(readdirSync(join(runtime, 'parts')).sort()).toEqual(['king-frost.black.json', 'knight.white.json']);
    const { allowlist, precache } = lists(readFileSync(join(dir, 'dist/sw.js'), 'utf8'));
    expect(precache).toContain('character-runtime/index.json');
    for (const file of ['character-runtime/parts/knight.white.json', 'character-runtime/parts/king-frost.black.json']) {
      expect(allowlist).toContain(file);
      expect(precache).not.toContain(file);
    }
    expect(allowlist).not.toContain('character-runtime/manifest.json');
    expect(JSON.parse(readFileSync(join(runtime, 'manifest.json'), 'utf8')).banks).toHaveLength(3);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('serves the installed index and a previously used effect module offline', async () => {
  const { dir, write } = site();
  const installedCopy = '{"schemaVersion":1,"effects":{},"banks":[]}', nextDeploy = '{"schemaVersion":3,"effects":{},"parts":{}}';
  const effect = `character-runtime/effects/${'b'.repeat(64)}/smoke.js`, module = 'export class ArrowSmoke {}';
  write('public/character-runtime/manifest.json', installedCopy);
  write(`public/${effect}`, module);
  try {
    await compile(dir);
    const page = worker(dir, readFileSync(join(dir, 'dist/sw.js'), 'utf8'));
    await page.install();
    expect(page.entries.has(new URL(effect, page.origin).href)).toBe(false);
    expect(await (await page.request(effect)).text()).toBe(module);
    page.requests.length = 0;
    // A later deploy must not reach the page while it is offline.
    writeFileSync(join(dir, 'dist/character-runtime/index.json'), nextDeploy);
    page.goOffline();
    expect(await (await page.request('character-runtime/index.json')).json()).toEqual({ schemaVersion: 2, effects: {}, parts: {} });
    expect(await (await page.request(effect)).text()).toBe(module);
    // Only the worker's own revalidation fails, once for each file; the page gets the install copies.
    expect(page.requests).toEqual([page.manifest, new URL(effect, page.origin).href]);
    expect([...page.entries.keys()].filter(key => key.includes('/character-runtime/')).sort()).toEqual([page.manifest, new URL(effect, page.origin).href].sort());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('does not change the offline cache version when only a frame or effect art file changes', async () => {
  const { dir, write } = site();
  const effect = `public/character-runtime/effects/${'b'.repeat(64)}`;
  const art = Buffer.from([...Buffer.from('RIFF'), 14, 0, 0, 0, ...Buffer.from('WEBP'), ...Buffer.from('VP8L'), 1, 0, 0, 0, 1, 0]);
  try {
    await compile(dir);
    const worker = join(dir, 'dist/sw.js'), before = readFileSync(worker, 'utf8');
    // The manifest does not change; neither file is precached, so the cache version must stay the same.
    write(`public/character-runtime/assets/${'a'.repeat(64)}.webp`, art);
    write(`${effect}/effect.json`, '{}');
    await compile(dir);
    expect(readFileSync(worker, 'utf8')).toBe(before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('changes the offline cache version when the runtime manifest changes', async () => {
  const { dir, write } = site();
  try {
    write('public/character-runtime/manifest.json', '{"schemaVersion":1,"effects":{},"banks":[]}');
    await compile(dir);
    const worker = join(dir, 'dist/sw.js'), before = readFileSync(worker, 'utf8');
    write('public/character-runtime/manifest.json', '{"schemaVersion":2,"effects":{},"banks":[]}');
    await compile(dir);
    expect(/const VERSION = '([^']+)'/.exec(readFileSync(worker, 'utf8'))![1]).not.toBe(/const VERSION = '([^']+)'/.exec(before)![1]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('changes the cache version when only the worker implementation changes', async () => {
  const { dir, write } = site();
  try {
    await compile(dir);
    const output = join(dir, 'dist/sw.js'), before = readFileSync(output, 'utf8');
    write('public/sw.js', readFileSync(join(dir, 'public/sw.js'), 'utf8') + '\n/* Worker-only update. */\n');
    await compile(dir);
    const after = readFileSync(output, 'utf8');
    expect(/const VERSION = '([^']+)'/.exec(after)![1]).not.toBe(/const VERSION = '([^']+)'/.exec(before)![1]);
    expect(lists(after)).toEqual(lists(before));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each(["const VERSION = 'dev';", 'const ALLOWLIST = [];', 'const PRECACHE = [];', 'const PAINTED_CODE = [];', 'const OLD_PAGE = [];'])('fails a build if the worker marker is absent or repeated: %s', async marker => {
  const { dir, write } = site();
  const original = readFileSync(resolve('public/sw.js'), 'utf8');
  try {
    for (const source of [original.replace(marker, ''), original + '\n' + marker]) {
      write('public/sw.js', source);
      await expect(compile(dir)).rejects.toThrow('sw.js template marker missing or repeated');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** The ChatGPT plugin function links of a production tree (tools/vercel-check.mjs). */
function pluginLinks(dir: string) {
  mkdirSync(join(dir, 'functions/.well-known/oauth-protected-resource'), { recursive: true });
  for (const [path, target] of [['authorize', 'mcp.func'], ['consent.mjs', 'mcp.func'], ['.well-known/oauth-protected-resource', '../mcp.func'], ['.well-known/oauth-protected-resource/mcp', '../../mcp.func']]) symlinkSync(target, join(dir, `functions/${path}.func`));
}

it('vercel check rejects an unknown runtime manifest key', () => {
 const dir=mkdtempSync(join(tmpdir(),'kingdown-vercel-manifest-'));
 try {
  mkdirSync(join(dir,'functions/mcp.func'),{recursive:true});mkdirSync(join(dir,'static/character-runtime'),{recursive:true});
  symlinkSync('mcp.func',join(dir,'functions/internal.func'));pluginLinks(dir);
  writeFileSync(join(dir,'functions/mcp.func/.vc-config.json'),JSON.stringify({handler:'server.mjs'}));
  writeFileSync(join(dir,'config.json'),JSON.stringify({version:3,routes:[...vercelRoutes(),{src:'^/api(?:/.*)?$',dest:'/mcp'}]}));
  writeFileSync(join(dir,'static/character-runtime/manifest.json'),JSON.stringify({schemaVersion:1,effects:{},banks:[],unexpected:'x'}));
  const result=spawnSync(process.execPath,[resolve('tools/vercel-check.mjs'),dir],{encoding:'utf8',env:{...process.env,PLUGIN_TEST_DATABASE_URL:'postgresql://127.0.0.1:55432/fixture_test'}});
  expect(result.status).toBe(1);expect(result.stderr).toContain('Unknown character manifest metadata');
 } finally {rmSync(dir,{recursive:true,force:true});}
});

it('vercel check scans runtime image bytes for metadata', () => {
 const dir=mkdtempSync(join(tmpdir(),'kingdown-vercel-image-'));
 try {
  mkdirSync(join(dir,'functions/mcp.func'),{recursive:true});const assets=join(dir,'static/character-runtime/effects', 'b'.repeat(64),'assets');mkdirSync(assets,{recursive:true});
  symlinkSync('mcp.func',join(dir,'functions/internal.func'));pluginLinks(dir);
  writeFileSync(join(dir,'functions/mcp.func/.vc-config.json'),JSON.stringify({handler:'server.mjs'}));
  writeFileSync(join(dir,'config.json'),JSON.stringify({version:3,routes:[...vercelRoutes(),{src:'^/api(?:/.*)?$',dest:'/mcp'}]}));
  writeFileSync(join(assets,'image.png'),Buffer.from('89504e470d0a1a0a000000006361425800000000','hex'));
  const result=spawnSync(process.execPath,[resolve('tools/vercel-check.mjs'),dir],{encoding:'utf8',env:{...process.env,PLUGIN_TEST_DATABASE_URL:'postgresql://127.0.0.1:55432/fixture_test'}});
  expect(result.status).toBe(1);expect(result.stderr).toContain('Invalid runtime PNG chunk');
 } finally {rmSync(dir,{recursive:true,force:true});}
});

it('vercel check accepts only the Home stills and the computer portraits in the solo launch worker', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kingdown-vercel-home-'));
  const web = join(dir, 'static');
  const stills = [...['portrait', 'square', 'wide'].map(variant => `interface/reveal/hero-${variant}.webp`), ...[1, 2, 3].map(n => `interface/computer-king-${n}-96.webp`)];
  const film = 'interface/reveal/portrait.mp4';
  try {
    mkdirSync(join(dir, 'functions/mcp.func'), { recursive: true });
    symlinkSync('mcp.func', join(dir, 'functions/internal.func'));
    pluginLinks(dir);
    writeFileSync(join(dir, 'functions/mcp.func/.vc-config.json'), JSON.stringify({ handler: 'server.mjs' }));
    mkdirSync(join(web, 'interface/reveal'), { recursive: true });
    for (const file of ['index.html', 'next.html', 'solo-launch.json', ...stills, film]) writeFileSync(join(web, file), '');
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 3, routes: vercelRoutes(web) }));

    const check = (files: string[], firstUse: string[] = []) => {
      const all = ['./', 'index.html', 'next.html', ...files];
      const [list, install] = [all, all.filter(file => !firstUse.includes(file))].map(value => JSON.stringify(value));
      writeFileSync(join(web, 'sw.js'), `const VERSION = '0123456789ab';\nconst POLICY = 'public-build-v1';\nconst ALLOWLIST = ${list};\nconst PRECACHE = ${install};\n`);
      return spawnSync(process.execPath, [resolve('tools/vercel-check.mjs'), dir], {
        encoding: 'utf8', env: { ...process.env, PLUGIN_TEST_DATABASE_URL: 'postgresql://127.0.0.1:55432/fixture_test' },
      });
    };
    // The empty index fails the next check after all worker files pass.
    expect(check(stills).stderr).toContain('The local page has a build entry');
    expect(check([...stills, film]).stderr).toContain(`Public build file: ${film}`);
    const book = 'assets/page-Bk1.js', sound = 'audio/foley/card-slide.mp3';
    mkdirSync(join(web, 'assets'));
    mkdirSync(join(web, 'audio/foley'), { recursive: true });
    writeFileSync(join(web, book), '/* field-guide */');
    writeFileSync(join(web, sound), '');
    expect(check([...stills, book, sound], [book, sound]).stderr).toContain('The local page has a build entry');
    expect(check(stills, ['./']).stderr).toContain('The launch shell is offline');
    expect(check(stills, ['index.html', 'next.html']).stderr).toContain('The local page has a build entry'); // './' is next.html
    const legacyArt = 'ui/workshop/old.webp';
    mkdirSync(join(web, 'ui/workshop'), { recursive: true });
    writeFileSync(join(web, legacyArt), '');
    expect(check([...stills, legacyArt], [legacyArt]).stderr).toContain('The local page has a build entry');
    expect(check([...stills, legacyArt]).stderr).toContain('Custom-piece art loads on first use');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 60_000);

it('keeps old stills available on first use and leaves the optional films on the network', () => {
  const { bundle, files } = fixture();
  const variants = ['portrait', 'square', 'wide'];
  const stills = variants.map(variant => `interface/reveal/hero-${variant}.webp`);
  const films = variants.map(variant => `interface/reveal/${variant}.mp4`);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...stills, ...films, 'interface/reveal/wide.webm']);
  expect(precache.filter(file => file.startsWith('interface/reveal/'))).toEqual([]);
  expect(allowlist.filter(file => file.startsWith('interface/reveal/'))).toEqual(stills);
});

it('installs the Home title and caches the painted backdrops, the oak, the map and the old logo on first use', () => {
  const { bundle, files } = fixture();
  bundle['assets/wood-12345678.webp'] = { ...asset('assets/wood-12345678.webp'), originalFileNames: ['src/interface/play/oak/wood.webp'] } as OutputAsset;
  (bundle['assets/main.js'] as OutputChunk).viteMetadata!.importedAssets.add('assets/wood-12345678.webp');
  const core = ['interface/title.svg'];
  const later = ['interface/dusk.webp', 'interface/dusk-phone.webp', 'interface/pass-small.webp', 'interface/pass.webp', 'interface/king-down-logo.webp', 'assets/wood-12345678.webp'];
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...core, ...later]);
  for (const item of core) {
    expect(allowlist).toContain(item);
    expect(precache).toContain(item);
  }
  for (const item of later) {
    expect(allowlist).toContain(item);
    expect(precache).not.toContain(item);
  }
});

it('precaches the computer portraits that a saved game draws, and no larger size', () => {
  const { bundle, files } = fixture();
  const faces = [1, 2, 3].map(n => `interface/computer-king-${n}-96.webp`);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...faces, 'interface/computer-king-1-192.webp', 'interface/computer-king-1-384.webp']);
  for (const list of [allowlist, precache]) expect(list.filter(file => file.includes('computer-king'))).toEqual(faces);
});

it('adds the game page once, and the interface graph', () => {
  const { bundle, files } = fixture();
  const next = chunk('assets/next-page.js', join(root, 'src/interface/entry.ts'), [], ['assets/new-main.js']);
  const fonts = ['cinzel', 'alegreya-sans-regular', 'alegreya-sans-italic', 'alegreya-sans-bold'].map(name => `fonts/${name}-latin.woff2`);
  bundle[next.fileName] = next;
  bundle['assets/new-main.js'] = chunk('assets/new-main.js', join(root, 'src/interface/play/main.ts'), [], [], ['assets/new-main.css']);
  bundle['assets/new-main.css'] = asset('assets/new-main.css');
  files.push('next.html', next.fileName, 'assets/new-main.js', 'assets/new-main.css', 'browser-support.js', ...fonts);
  const { allowlist, precache } = offlineCacheFiles(bundle, root, files);
  for (const file of ['index.html', 'next.html']) { expect(allowlist).toContain(file); expect(precache).not.toContain(file); }
  for (const file of ['./', next.fileName, 'assets/new-main.js', 'assets/new-main.css', 'browser-support.js', ...fonts]) {
    expect(allowlist, file).toContain(file); expect(precache, file).toContain(file);
  }
  for (const file of ['assets/account.js', 'assets/private-runtime.js', 'auth/callback.html']) expect(allowlist).not.toContain(file);
});

it('keeps previous Home backgrounds, trial faces and king films out of the first offline download', () => {
  const { bundle, files } = fixture();
  const optional = ['giftring', 'crashlanding'].flatMap(name => ['', '-small'].map(size => `ui/pixel-art/card-${name}${size}.webp`));
  optional.push('ui/pixel-art/home-wide.webp', 'ui/pixel-art/home-tall.webp');
  const film = 'ui/lands/kings/waiting/earth-win-4.pack';
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...optional, film]);
  for (const asset of optional) expect(allowlist).toContain(asset);
  for (const asset of [...optional, film]) expect(precache).not.toContain(asset);
});

it('caches only the movement bank and selected king packs after use', () => {
  const { bundle, files } = fixture();
  const used = ['audio/board/button-c.wav', 'audio/pixel-v1.bin', 'ui/lands/kings/shadow/loom.pack', 'ui/lands/kings/waiting/shadow-lose-b.pack'];
  const other = ['audio/board/nested/a.wav', 'audio/board/a.mp3', 'audio/private.bin', 'ui/lands/kings/shadow/other.pack', 'ui/lands/kings/waiting/missing.pack'];
  const { allowlist, precache } = offlineCacheFiles(bundle, root, [...files, ...used, ...other]);
  for (const name of used) expect(allowlist).toContain(name);
  for (const name of other) expect(allowlist).not.toContain(name);
  for (const name of [...used, ...other]) expect(precache).not.toContain(name);
});
