import { browserTests } from './tools/lib/test-tiers.mjs';
import { sourceErrorForms } from './tools/lib/error-forms.mjs';
import { FILMS } from './src/render/lands/giant-films.ts';
import { shaderPack } from './tools/lib/shader-pack.ts';
import { netPack } from './tools/lib/net-pack.ts';
import { pixelSheet } from './tools/lib/pixel-sheet.ts';
import { isCharacterRuntimePublic, isCharacterRuntimeStartup } from './tools/lib/character-runtime-public.mjs';
import { privateRuntimeData, validateManifest, validateRuntimeImage } from './tools/lib/character-runtime-guard.mjs';
import { splitManifest, writeRuntimeParts } from './tools/lib/character-runtime-split.mjs';
import { pluginSymbols } from './tools/lib/plugin-symbols.mjs';
import { siteRoute } from './tools/lib/site-route.mjs';
import { JOIN_PAGE, vercelRoutes } from './tools/plugin-server-build.mjs';
import { buildWorker } from './tools/plugin-runtime-build.mjs';
import { configDefaults, defineConfig, type Plugin } from 'vitest/config';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OutputBundle } from 'rolldown';

// Vite 8's default target, pinned: the iOS app floor (IPHONEOS_DEPLOYMENT_TARGET 16.4) depends on it. Raise both together.
export const buildTarget = ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'];

const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});

// Account and clip code is outside the local game. Other secondary features can cache on first use.
const onDemand = /\/src\/(?:account\/client|online\/entry|interface\/play\/portrait-idle)\.ts$/;
// The old title keeps its still kings when their motion is not cached (src/ui/title.ts).
// The films of the Guide come with the Guide: a long press on a piece opens the words without them (play/clip-window.ts).
// The small figures are for a Paper board only (render/papercraft/StandIn.ts); offline its letters stand in.
// The account parts of the first update (finished matches, progress, ideas) need the server, and progress brings every Daily puzzle: nobody downloads them before their first use.
const firstUse = /\/src\/(?:(?:account\/(?:progress|recording)|interface\/play\/ideas\/(?:place|plain|scroll)|interface\/painted-board|interface\/crown\/(?:fall|preview|quiet|court|replay)|interface\/finish\/run|interface\/clips\/lesson|interface\/(?:gauntlet|daily-puzzles)\/controller|interface\/play\/(?:first\/(?:finale|hop)|turning-point\/index|field-guide\/page|rival\/(?:seat|deal|opening)|title\/(?:sky|wind))|interface\/people\/screens\/landing|ai\/what-if-coach|render\/(?:crowd|voices|music|lands\/(?:early|Land)|pixel\/cast\/flat)|render\/papercraft\/(?:Footprints|Landscape|PixelCast|ReadyPose|small-figures|decree\/Stage))\.ts|render\/papercraft\/lib\/paper-post\.js|render\/painted\/title-kings\.mjs)$/;
const launchArt = /^interface\/(?:stone-refined-light|king-down-logo|computer-king-[123]-96|reveal\/hero-(?:portrait|square|wide))\.webp$/;
// /index.html uses these textures. Painted on the current page uses stone-refined-light.
// Match sources because the small board and the old full board share a filename.
const legacyStone = (file: OutputBundle[string]) => file.type === 'asset' && file.originalFileNames?.some(path =>
  path === 'docs/2d-first-pieces/board-art/stone-board.webp' || path === 'src/plugin/assets/stone-control.webp');
// Only the current bank and enabled films can enter the runtime cache. Neither installs at launch.
const matchMediaFiles = new Set(['audio/pixel-v1.bin', ...FILMS.filter(([, , on]) => on)
  .map(([king, , , file]) => `ui/lands/kings/${file ? 'waiting/' + file : king + '/loom'}.pack`)]);
const publicArt = /^(?:audio\/(?:(?:armour|board)\/[\w-]+\.wav|(?:foley|crowd|cast|music)\/[\w-]+\.mp3)|ui\/[\w/-]+\.(?:webp|png|svg)|fonts\/[\w-]+\.woff2|icons\/[\w-]+\.png|manifest\.webmanifest)$/;
// The hand crops (ui/hand) come at the first card game. Offline before that, the small faces stand in (play/main.ts).
// Pixel is the first look (owner, 24 December): its stills and pictures install. The painted stills of Paper (ui/pieces)
// enter the cache when a player chooses Paper (public/sw.js, STYLE_FILES).
// The previous Home backgrounds and trial card faces cache the first time those screens request them.
const optionalPixelArt = /^ui\/pixel-art\/(?:home-(?:wide|tall)|card-(?:giftring|crashlanding)(?:-small)?)\.webp$/;
// The plain lineup uses the scroll even when the sword scenery has not loaded.
const launchPublic = /^(?:ui\/(?:lands\/sword\/scroll\.webp|(?:pixel|pixel-art|marks)\/[\w-]+\.webp|icons\/[\w-]+\.svg|stone-board\.webp)|fonts\/[\w-]+\.woff2|icons\/crown-192\.png|manifest\.webmanifest|character-runtime\/index\.json)$/;
// The art that only Paper and Painted show on this page: the painted card faces and the Painted board skin. A page that
// shows one of them asks the worker for it (public/sw.js, STYLE_FILES); Pixel, the first look, never shows it.
const paintedOwn = /^(?:ui\/card-faces\/[\w-]+\.webp|ui\/stone-board\.webp|interface\/(?:stone-refined-light|dusk|dusk-phone|pass-small)\.webp)$/;
// The oak and iron of the painted interface: the Pixel look has its own drawn parts (interface/pixel/parts).
const oakArt = (file: OutputBundle[string] | undefined) => file?.type === 'asset' && !!file.originalFileNames?.some(path => path.includes('src/interface/play/oak/'));
// The painted pages of the hall and of the match with the sword (a trial: src/interface/play/hall/asked.ts), and their letters. Each comes when it is first asked for.
const paintedPage = /\/src\/interface\/(?:learn\/hall-book|daily-puzzles\/hall-box|people\/screens\/hall-door|play\/(?:after\/index|before\/(?:before|picture)|field-guide\/hall-guide|hall\/(?:hall|lineup|friend-(?:choice|games|terrace)|(?:player|settings|text)-page)|page\/(?:dots|frame|letters)|shelf\/[\w-]+))\.ts$/;
// Old custom-piece saves still load their figures from ui/workshop. They use the runtime cache.
const excludedPublic = /^(?:review\/king-down-demo\.mp4|interface\/(?:home-hero-[\w-]+|computer-king-[123]-(?:192|384))\.webp)$/;

/** Keep the local game playable from a fresh install. Cache secondary art and feature code on first use. The old page (index.html)
 *  is not a part of the install: offline, its address opens the game (public/sw.js), and `old` is its code, which the worker keeps
 *  after a visit. `painted` is the code of the Painted look,
 *  which the worker keeps when a page shows that look. */
export function offlineCacheFiles(bundle: OutputBundle, root: string, files: string[]) {
  const game = ['next.html', 'src/interface/entry.ts', 'src/ai/worker.ts'], oldPage = ['src/main.ts', 'src/entry.ts', 'index.html'];
  const emitted = new Set(files);
  const graph = (install: boolean, roots: string[]) => {
    const selected = new Set<string>(), local = new Set(roots.map(file => resolve(root, file).replaceAll('\\', '/')));
    const visit = (name: string, dynamic = false) => {
      if (selected.has(name) || name.endsWith('.map') || /^assets\/(?:tap|slam)-[\w-]+\.webp$/.test(name)) return;
      const file = bundle[name];
      if (!file) throw new Error(`Missing offline graph file: ${name}`);
      const facade = file.type === 'chunk' ? file.facadeModuleId?.replaceAll('\\', '/') ?? '' : '';
      if (onDemand.test(facade) || (install && dynamic && (firstUse.test(facade) || paintedPage.test(facade)))) return;
      if (install && file.type === 'asset' && (legacyStone(file) || file.originalFileNames?.some(path => path.includes('docs/2d-first-pieces/')
        || path.includes('src/render/effects/') || path.includes('src/render/painted/')))) return;
      if (!emitted.has(name) || !/^assets\/(?:[\w-]+\/)*[\w-]+\.(?:js|css|wasm|webp|png|svg|woff2)$/.test(name)) throw new Error(`Invalid offline graph file: ${name}`);
      selected.add(name);
      if (file.type === 'chunk') {
        for (const next of file.imports) visit(next);
        for (const next of file.dynamicImports) visit(next, true);
      }
      for (const next of file.viteMetadata?.importedCss ?? []) visit(next);
      for (const next of file.viteMetadata?.importedAssets ?? []) visit(next);
    };
    for (const file of Object.values(bundle)) {
      if (file.type === 'chunk' && local.has(file.facadeModuleId?.replaceAll('\\', '/') ?? '')) visit(file.fileName);
    }
    return selected;
  };
  const runtime = graph(false, [...game, ...oldPage]), install = graph(true, game), painted = graph(true, ['src/interface/painted-board.ts']), old = graph(true, oldPage);
  const shell = ['./', 'index.html', 'next.html'];
  const home = (file: string) => file === 'browser-support.js' || file === 'interface/dusk.webp' || file === 'interface/dusk-phone.webp' || file === 'interface/title.svg' || file === 'interface/pass-small.webp' || launchArt.test(file);
  return {
    allowlist: [...shell, ...files.filter(file => !excludedPublic.test(file)
      && (file === 'interface/pass.webp' || runtime.has(file) || home(file) || matchMediaFiles.has(file) || publicArt.test(file) || isCharacterRuntimeStartup(file))).sort()],
    // './' is next.html: one copy answers both addresses.
    precache: ['./', ...files.filter(file => !optionalPixelArt.test(file) && !paintedOwn.test(file) && !oakArt(bundle[file]) && (install.has(file) || (home(file) && !file.startsWith('interface/reveal/') && file !== 'interface/king-down-logo.webp') || launchPublic.test(file))).sort()],
    painted: [...painted].filter(file => !install.has(file)).sort(),
    old: [...old].filter(file => !install.has(file)).sort(),
  };
}

/** The game pages without their source notes: HTML comments, and script lines that hold only a comment. */
export const pageWithoutNotes = (html: string) => html.replace(/^[ \t]*<!--[\s\S]*?-->[ \t]*\n|<!--[\s\S]*?-->/gm, '').replace(/^[ \t]*\/\/.*\n/gm, '');

/** Copy public files and set the exact offline lists and content version. */
function offlineBuild(): Plugin {
  let publicDir = '', outDir = '', root = '';
  return {
    name: 'king-down-offline',
    apply: 'build',
    configResolved(config) { publicDir = config.publicDir; root = config.root; outDir = resolve(root, config.build.outDir); },
    transformIndexHtml: { order: 'post', handler(_html, context) {
      if (context.path === '/early.html' && context.bundle) {
        // The page loads signup after the poster, independently of the trailer.
        const entry = Object.values(context.bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/early/account.ts'));
        if (!entry) throw new Error('Missing early signup entry');
        return _html.replace('/src/early/account.ts', '/' + entry.fileName);
      }
      if (context.path === '/next.html') return [{ tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' }, injectTo: 'head' }]; 
      // On a first visit to the old page, both images can finish before the
      // new worker takes control. Let that worker keep them for offline reloads.
      const stone = Object.values(context.bundle ?? {}).filter(legacyStone).map(file => file.fileName);
      // Start the offline cache after the board is ready.
      return [{ tag: 'script', injectTo: 'head', children: `if (['/', '/index.html'].includes(location.pathname) && 'serviceWorker' in navigator) addEventListener('load', async () => {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    for (const file of ${JSON.stringify(stone)}) fetch('/' + file).catch(() => {});
  });
  for (let t = 0; !window.view && t < 300; t++) await new Promise(r => setTimeout(r, 200));
  await Promise.race([window.view?.ready(), new Promise(r => setTimeout(r, 60000))]);
  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
});` }];
    } },
    writeBundle(_options, bundle) {
      cpSync(publicDir, outDir, { recursive: true, filter: path => {
        const file = relative(publicDir, path).split(sep).join('/');
        if (excludedPublic.test(file)) return false;
        if (file.startsWith('character-runtime/effects/') && /(?:^|\/)provenance(?:\/|$)/.test(file)) return false;
        return !file.startsWith('character-runtime/') || statSync(path).isDirectory() || isCharacterRuntimePublic(file);
      } });
      // These two pages ship from tools/solo-launch/: public/privacy.html has Muse text that never shipped, and
      // public/support.html gives the head of public/muse-connector.html. The owner decides their text (ticket 07).
      for (const file of ['privacy.html', 'support.html']) cpSync(fileURLToPath(new URL(`./tools/solo-launch/${file}`, import.meta.url)), join(outDir, file));
      // The source notes of the piece icons stay in the repository; the offline install carries the drawing only.
      const icons = join(outDir, 'ui/icons');
      if (existsSync(icons)) for (const path of walk(icons).filter(path => path.endsWith('.svg'))) writeFileSync(path, readFileSync(path, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim());
      // The same for the two pages of the offline install; next.html counts two times, as its own name and as './'.
      for (const page of ['index.html', 'next.html'].map(file => join(outDir, file)).filter(existsSync)) writeFileSync(page, pageWithoutNotes(readFileSync(page, 'utf8')));
      // The beam is the only effect that reads metadata at runtime.
      const effects = join(outDir, 'character-runtime/effects');
      if (existsSync(effects)) for (const path of walk(effects).filter(path => path.endsWith('/effect.json'))) {
        const meta = JSON.parse(readFileSync(path, 'utf8'));
        if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error(`Unknown character effect metadata: ${path}`);
        if (meta.id === 'maester-beam' && typeof meta.sprite === 'string' && Array.isArray(meta.shaftSourceRect) && meta.shaftSourceRect.length === 4 && meta.shaftSourceRect.every(Number.isFinite) && typeof meta.flare?.sprite === 'string' && Array.isArray(meta.flare.anchor) && meta.flare.anchor.length === 2 && meta.flare.anchor.every(Number.isFinite)) writeFileSync(path, JSON.stringify({ sprite: meta.sprite, shaftSourceRect: meta.shaftSourceRect, flare: { sprite: meta.flare.sprite, anchor: meta.flare.anchor } }) + '\n');
        else if (Object.keys(meta).length === 0 || ['archer-golden-arrow-flight-v1', 'queen-thorns-directional-v1'].includes(meta.id)) writeFileSync(path, '{}\n');
        else throw new Error(`Unknown character effect metadata: ${path}`);
      }
      // The game loads the index and the parts of its figures, not the whole manifest (tools/lib/character-runtime-split.mjs).
      const manifest = join(outDir, 'character-runtime/manifest.json');
      if (existsSync(manifest)) writeRuntimeParts(join(outDir, 'character-runtime'), validateManifest(JSON.parse(readFileSync(manifest, 'utf8'))));
      // The app router of the installed iOS build, the host routes and the checks read this marker.
      writeFileSync(join(outDir, 'solo-launch.json'), JSON.stringify({ soloLaunch: true }) + '\n');
      const webManifest = JSON.parse(readFileSync(join(outDir, 'manifest.webmanifest'), 'utf8'));
      Object.assign(webManifest, { name: 'King Down', description: 'Chess with new pieces, king powers and cards. Play on this device, or play a person online.', background_color: '#071c22', theme_color: '#071c22' });
      // Use the same crown as the page and the iOS icon. Keep the old manifest intact.
      webManifest.icons = [192, 512].map(size => ({
        src: `icons/crown-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any',
      }));
      writeFileSync(join(outDir, 'manifest.webmanifest'), JSON.stringify(webManifest, null, 2) + '\n');
      const files = walk(outDir).map(path => relative(outDir, path).split(sep).join('/')).filter(f => f !== 'sw.js' && !f.startsWith('.well-known/')).sort();
      for (const file of files.filter(file => file.startsWith('character-runtime/'))) {
        const contents = readFileSync(join(outDir, file));
        if (privateRuntimeData(contents, file.endsWith('.json'))) throw new Error(`Private character runtime data: ${file}`);
        if (file === 'character-runtime/manifest.json') writeFileSync(join(outDir, file), JSON.stringify(validateManifest(JSON.parse(contents.toString('utf8')))) + '\n');
        validateRuntimeImage(contents, file);
      }
      const template = readFileSync(join(publicDir, 'sw.js'), 'utf8');
      const hash = createHash('sha256').update(template); // a change to the worker itself is a new version too
      for (const f of files.filter(file => !file.startsWith('character-runtime/') || isCharacterRuntimeStartup(file) || file === 'character-runtime/manifest.json')) hash.update(f).update(readFileSync(join(outDir, f)));
      const { allowlist, precache, painted, old } = offlineCacheFiles(bundle, root, files);
      if (![...precache, ...painted, ...old].every(file => allowlist.includes(file))) throw new Error('Offline file is not public');
      const installBytes = precache.reduce((bytes, file) => bytes + statSync(join(outDir, file === './' ? 'next.html' : file)).size, 0);
      if (installBytes >= 5_000_000) throw new Error(`Offline install is ${installBytes} bytes (limit: 5 MB)`);
      let sw = template;
      for (const [marker, value] of [["const VERSION = 'dev';", `const VERSION = '${hash.digest('hex').slice(0, 12)}';`], ['const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify(allowlist)};`], ['const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(precache)};`], ['const PAINTED_CODE = [];', `const PAINTED_CODE = ${JSON.stringify(painted)};`], ['const OLD_PAGE = [];', `const OLD_PAGE = ${JSON.stringify(old)};`]]) {
        if (sw.split(marker).length !== 2) throw new Error(`sw.js template marker missing or repeated: ${marker}`);
        sw = sw.replace(marker, value);
        if (value !== marker && sw.includes(marker)) throw new Error(`sw.js template marker remains: ${marker}`);
      }
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

/** The dev server answers the runtime's index and parts from public/character-runtime/manifest.json, as the build writes them. */
function characterRuntimeParts(): Plugin {
  let cached: { mtime: number, index: string, files: Record<string, string> } | null = null;
  return {
    name: 'character-runtime-parts',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = /^\/character-runtime\/(index\.json|parts\/[^/?]+\.json)(?:\?|$)/.exec(req.url ?? '')?.[1];
        const source = join(server.config.publicDir, 'character-runtime/manifest.json');
        if (!path || !existsSync(source)) return next();
        const mtime = statSync(source).mtimeMs;
        if (cached?.mtime !== mtime) cached = { mtime, ...splitManifest(validateManifest(JSON.parse(readFileSync(source, 'utf8')))) };
        const { index, files } = cached!, body = path === 'index.json' ? index : files[path];
        if (body === undefined) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(body);
      });
    },
  };
}

/** Give the module worker its own entry in the page build. A separate worker
 * build would bundle another copy of the search, rules and both sets of weights.
 * Each worker still runs its own modules. Only the downloaded files are shared. */
function sharedWorkerFiles(): Plugin {
  let worker: string | undefined;
  return {
    name: 'shared-worker-files', apply: 'build', enforce: 'pre',
    transform(code, id) {
      if (!id.replaceAll('\\', '/').endsWith('/src/game.ts')) return;
      const url = "new URL('./ai/worker.ts', import.meta.url)";
      if (!code.includes(url)) return;
      worker = this.emitFile({ type: 'chunk', name: 'worker', id: resolve(id, '../ai/worker.ts') });
      return code.replace(url, `import.meta.ROLLUP_FILE_URL_${worker}`);
    },
    // Resolve this entry relative to the importing module. Vite's asset
    // handler otherwise records the unfinished chunk hash as an image URL.
    resolveFileUrl({ referenceId, relativePath }) {
      if (referenceId === worker) return `new URL(${JSON.stringify(relativePath)}, import.meta.url)`;
    },
  };
}

/** Imported table rules must reach both the playing board and the setup board. */
export function sharedSeatSelectors() {
  return { postcssPlugin: 'shared-seat-selectors', Rule(rule: { selector: string }) {
    rule.selector = rule.selector.replace(/#(game-table|strip-me|strip-them|context-line|context-text|moves-line|last-move|table-bar)\b(?!,\[data-seat-id=)/g, ':is(#$1,[data-seat-id="$1"])');
  } };
}

/** Keep the existing board and skin intact. Put their defaults in one CSS layer so a
 * later, lazy-loaded style cannot override the interface by loading last. */
function interfaceLayers(): Plugin {
  const base = new Set([
    'platform', 'ui/tokens', 'ui/components', 'play/play', 'play/shell', 'play/menus', 'play/sides',
    'play/reading-b', 'play/help/help', 'people/screens/people', 'gauntlet/gauntlet', 'learn/learn',
    'daily-puzzles/daily-puzzles',
  ]);
  return {
    name: 'interface-layers', enforce: 'pre',
    transform(source, id) {
      const name = /\/src\/interface\/([\w/-]+)\.css(?:\?|$)/.exec(id.replaceAll('\\', '/'))?.[1];
      if (name === 'play/paper-skin') return source.replace(/(@import '[^']+');/g, '$1 layer(board);');
      if (name && base.has(name)) return `@layer board {\n${source}\n}\n`;
    },
  };
}

export default defineConfig(({ command }) => {
  if (command === 'build' && process.env.KINGDOWN_LOCAL_ONLINE === '1') throw new Error('Local online stack refuses builds');
  const localOnline = command === 'serve' && process.env.KINGDOWN_LOCAL_ONLINE === '1';
  if (localOnline) {
    if (process.env.NODE_ENV === 'production' || process.env.KINGDOWN_STAGE || process.env.VITE_KINGDOWN_STAGE) throw new Error('Local online stack refuses production or staging mode');
    const urls = [new URL(process.env.VITE_SUPABASE_URL ?? ''), new URL(process.env.KINGDOWN_LOCAL_API_ORIGIN ?? '')];
    if (urls.some(url => url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash)) {
      throw new Error('Local online stack requires bare loopback HTTP origins for VITE_SUPABASE_URL and KINGDOWN_LOCAL_API_ORIGIN');
    }
  }
  const selected = process.env.KINGDOWN_TEST_FILE;
  const all = process.env.KINGDOWN_TEST_ALL === '1';
  const browser = process.env.KINGDOWN_TEST_BROWSER === '1';
  const unit = !selected && !browser && !all;
  // Only a consumer of the build definitions needs to parse the source tree. Keep one result per config.
  let errorForms: string | undefined;
  return {
  // Account routes share the site root; their assets must not resolve below /play/ or /g/.
  base: '/',
  define: {
    __KINGDOWN_CHARACTER_RUNTIME__: JSON.stringify(existsSync(new URL('./public/character-runtime/manifest.json', import.meta.url))),
    get __KINGDOWN_ERROR_FORMS__() { return errorForms ??= JSON.stringify(sourceErrorForms()); },
    __KINGDOWN_BUILD__: JSON.stringify(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()),
    __KINGDOWN_LOCAL_ONLINE__: JSON.stringify(localOnline),
    // The QA hooks of the test pages (the Gauntlet's ?gauntletTest=1): in the dev server and a KINGDOWN_TEST_PAGES=1 build only.
    __KINGDOWN_TEST_HOOKS__: JSON.stringify(command === 'serve' || process.env.KINGDOWN_TEST_PAGES === '1') },
  // Both servers listen on 127.0.0.1, the address that the checks call; a `--host` flag overrides it.
  server: { host: '127.0.0.1', port: +(process.env.PORT || 5173), strictPort: true, ...(localOnline && { proxy: { '/api': { target: process.env.KINGDOWN_LOCAL_API_ORIGIN!, changeOrigin: false } } }) },
  preview: { host: '127.0.0.1', ...(localOnline && { proxy: { '/api': { target: process.env.KINGDOWN_LOCAL_API_ORIGIN!, changeOrigin: false } } }) },
  // A source such as name.worker.ts needs a single extension in the offline file list.
  worker: { format: 'es', rolldownOptions: { output: { entryFileNames: chunk => 'assets/' + chunk.name.replaceAll('.', '-') + '-[hash].js' } } },
  // The old screens and the new interface. The fixture page and the painted moments demo are test pages.
  // The letters and the large kings of the pixel interface stay files: a page then loads only those that it shows.
  build: { copyPublicDir: false, target: buildTarget, assetsInlineLimit: file => /\/interface\/pixel\/(?:fonts\/|art\/(?:hero|versus)-)|\/render\/onepixel\/fonts\//.test(file) ? false : undefined,
    rollupOptions: { output: { manualChunks(id) {
      // Keep a single extension on the shared Three.js chunk when the preview lens splits out.
      if (id.endsWith('/three/build/three.core.js')) return 'three-core';
      if (/\/src\/render\/(?:tap\.ts|painted\/(?:character-runtime|piece-stills|fx-fallen|fx-melee)\.mjs)$/.test(id)) return 'render-shared';
      // These shared state helpers load together on home. Keep the board and search as lazy imports.
      if (/\/src\/(?:turn|screen\/save|account\/(?:local|sync)|ai\/skill)\.ts$/.test(id)) return 'local-state';
    } }, input: { signup: fileURLToPath(new URL('./src/early/account.ts', import.meta.url)), early: fileURLToPath(new URL('./early.html', import.meta.url)), index: fileURLToPath(new URL('./index.html', import.meta.url)), next: fileURLToPath(new URL('./next.html', import.meta.url)), ...(process.env.KINGDOWN_TEST_PAGES === '1' ? { people: fileURLToPath(new URL('./people.html', import.meta.url)), moments: fileURLToPath(new URL('./moments.html', import.meta.url)), 'play-scenes': fileURLToPath(new URL('./play-scenes.html', import.meta.url)) } : {}) } } },
  css: { postcss: { plugins: [sharedSeatSelectors()] } },
  plugins: [interfaceLayers(), sharedWorkerFiles(), pixelSheet(), netPack(), shaderPack(), { name: 'field-guide',
    resolveId(id) { if (id === 'virtual:field-guide') return '\0field-guide'; },
    async load(id) {
      if (id !== '\0field-guide') return;
      const { tsImport } = await import('tsx/esm/api');
      const { compileBook } = await tsImport('./tools/field-guide/compile.ts', import.meta.url);
      return 'export default ' + JSON.stringify(compileBook());
    },
  }, { name: 'interface-home-preload', apply: 'build', transformIndexHtml: { order: 'post', handler(_html, context) {
    if (context.path !== '/next.html' || !context.bundle) return;
    const main = Object.values(context.bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/interface/play/main.ts'));
    if (!main) throw new Error('The interface home chunk is missing');
    const existing = new Set([..._html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["']/gi)].map(match => match[1]));
    const files = new Set<string>();
    const visit = (name: string) => {
      if (files.has(name)) return;
      files.add(name); const file = context.bundle![name];
      if (file?.type === 'chunk') for (const next of [...file.imports, ...(file.viteMetadata?.importedCss ?? [])]) visit(next);
    };
    visit(main.fileName);
    const platform = Object.values(context.bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/interface/platform.ts'));
    if (platform) visit(platform.fileName);
    // The paper skin (the default board style) loads with home: next.html marks it before the first paint, and this
    // preloads its code and styles only then, so the hidden parchment shows home sooner. Classic does not fetch them.
    const skin = Object.values(context.bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/interface/play/paper-skin.ts'));
    const skinFiles = new Set<string>();
    if (skin?.type === 'chunk') for (const name of [skin.fileName, ...skin.imports, ...(skin.viteMetadata?.importedCss ?? [])]) if (!files.has(name) && !existing.has('/' + name)) skinFiles.add('/' + name);
    // A piece link needs its board at once: ask for that code with the rest, not one step after another.
    const board = new Set<string>();
    const need = (name: string) => {
      if (files.has(name) || skinFiles.has('/' + name) || existing.has('/' + name) || board.has(name)) return;
      board.add(name); const file = context.bundle![name];
      if (file?.type === 'chunk') for (const next of [...file.imports, ...(file.viteMetadata?.importedCss ?? [])]) need(next);
    };
    for (const source of ['/finish/run.ts', '/interface/board-api.ts', '/render/sfx.ts', '/papercraft/PapercraftView.ts']) {
      const chunk = Object.values(context.bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith(source));
      if (chunk) need(chunk.fileName);
    }
    // The pixel figures of a link in the Pixel style (the first look): they load after the papercraft board, one step after
    // another, without this. Their picture sheet stays out: beside the code it made the scene 0.7 s later on slow 4G.
    const pixelFiles = new Set<string>();
    const pixelNeed = (name: string) => {
      if (files.has(name) || skinFiles.has('/' + name) || existing.has('/' + name) || board.has(name) || pixelFiles.has(name)) return;
      pixelFiles.add(name); const file = context.bundle![name];
      if (file?.type === 'chunk') for (const next of [...file.imports, ...(file.viteMetadata?.importedCss ?? []), ...(file.viteMetadata?.importedAssets ?? [])]) pixelNeed(next);
    };
    const figures = Object.values(context.bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith('/papercraft/PixelFigures.ts'));
    if (figures) pixelNeed(figures.fileName); // a test build has none
    const pixel = [...pixelFiles].filter(name => /\.(?:js|css)$/.test(name)).map(name => '/' + name);
    // A script adds these links after the painting (window.kdArt, next.html): as tags in the head, some eighty files
    // shared the line with it.
    const home = [...files].filter(name => !existing.has('/' + name)).map(name => '/' + name);
    // The script stands right after its wait in next.html, and so before the built stylesheet: a script after it
    // would wait for the styles too.
    const add = `<script>(function (files, paper, link, pixel) {
  function add(href) { var link = document.createElement('link'); if (/\\.css$/.test(href)) { link.rel = 'preload'; link.as = 'style'; } else link.rel = 'modulepreload'; link.crossOrigin = ''; link.href = href; document.head.appendChild(link); }
  Promise.resolve(window.kdArt).then(function () { var root = document.documentElement; files.forEach(add); if (root.getAttribute('data-skin') === 'paper') paper.forEach(add); if (window.kdPiece) { link.forEach(add); if (root.getAttribute('data-board-style') === 'pixel') pixel.forEach(add); } });
})(${JSON.stringify(home)}, ${JSON.stringify([...skinFiles])}, ${JSON.stringify([...board].map(name => '/' + name))}, ${JSON.stringify(pixel)});</script>`;
    const after = /<script id="art-first">[\s\S]*?<\/script>/;
    // A page with no wait (a test build) takes the list at the end of its head.
    return after.test(_html) ? _html.replace(after, wait => wait + add) : _html.replace('</head>', () => add + '</head>');
  } } }, { name: 'solo-launch-preview', configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url !== '/j' && req.url !== '/j/') return next();
      res.setHeader('Content-Type', 'text/html'); res.end(JOIN_PAGE);
    });
  }, configurePreviewServer(server) {
    const site = resolve(server.config.root, server.config.build.outDir);
    if (!existsSync(resolve(site, 'solo-launch.json'))) return;
    // The page routes of the host. The preview has no server, so a path of /api, /internal or a connector answers as a missing file.
    const host = { routes: vercelRoutes(site, { chatgpt: false, muse: false }) };
    server.middlewares.use((req, res, next) => {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      // The host build writes join.html into its own output, not into the built tree.
      const { dest, status } = siteRoute(host, path, path === '/join.html' || existsSync(resolve(site, '.' + path)));
      if (dest === '/join.html') { res.setHeader('Content-Type', 'text/html'); res.end(JOIN_PAGE); return; }
      if (!status && dest === path) return next();
      if (!status && (['/index.html', '/next.html', '/early.html'].includes(dest) || existsSync(resolve(site, '.' + dest)))) { req.url = dest; return next(); }
      res.statusCode = 404; res.setHeader('Content-Type', 'text/html');
      res.end(readFileSync(resolve(site, 'next.html')));
    });
  } }, pluginSymbols(), offlineBuild(), characterRuntimeParts(), { name: 'account-engine-identity', ...(localOnline ? {} : { apply: 'build' as const }), async config() {
    return { define: { __KINGDOWN_PAGE_ENGINE__: JSON.stringify((await buildWorker()).engine) } };
  } }],
  // Vitest collects the source, tools and Claude hook tests. Painted .mjs tests use node:test (npm test).
  // Chromium needs headroom beside its test workers. Unit workers leave headroom for child processes (esbuild/git/perl).
  test: { maxWorkers: unit ? Math.min(8, Math.max(4, availableParallelism() - 2)) : 4, environment: 'node', fsModuleCache: true,
    globalSetup: ['tools/test-lock-guard.ts', 'tools/test-board-setup.ts'],
    // Collect the shard in the runner. Do not pass its file filter to test workers or their children.
    env: { KINGDOWN_TEST_FILE: '', KINGDOWN_TEST_ALL: '', KINGDOWN_TEST_BROWSER: '', KINGDOWN_INTERNAL_SECRET: 'kingdown-test-internal-secret-not-for-live-use' },
    // `npm run test:docs` (KINGDOWN_TEST_DOCS) runs the doc lints only, so the mark cannot open the other tests.
    include: process.env.KINGDOWN_TEST_DOCS ? ['src', 'tools', '.claude/hooks'].map(dir => `${dir}/**/*.docs.test.ts`)
      : selected ? [selected] : browser && !all ? browserTests : ['src/**/*.test.ts', 'tools/**/*.test.ts', '.claude/hooks/**/*.test.ts'],
    exclude: [...configDefaults.exclude, '**/*.test.mjs', ...(unit ? browserTests : []), ...(process.env.KINGDOWN_TEST_SKIP ? [process.env.KINGDOWN_TEST_SKIP] : [])], ...(process.env.KINGDOWN_TEST_NAME && { testNamePattern: new RegExp(process.env.KINGDOWN_TEST_NAME) }) },
  };
});
