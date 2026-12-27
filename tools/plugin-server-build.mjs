/** Produce a dependency/source-free Node server or unlinked Vercel Build Output API tree. With `site` (the
 *  built website), the tree is the whole of kingdown.dev: the static site plus the one function. */
import { build } from 'vite';
import { builtinModules } from 'node:module';
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { cp, mkdir, rm, rmdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRuntime } from './plugin-runtime-build.mjs';
import { sourceErrorForms } from './lib/error-forms.mjs';
import { ART_HEADERS, ART_TYPES } from './plugin-art-headers.mjs';
import { PRODUCTION_SUPABASE_URL, STAGING_ORIGIN, STAGING_PROJECT_ID, STAGING_SUPABASE_URL } from './staging-config.mjs';
import { CHATGPT_PLUGIN } from './chatgpt-plugin.mjs';
import { MUSE_CONNECTOR, MUSE_PATHS } from './muse-connector.mjs';

/** The share and search tags of the invite page (hand-over D1). The still comes first for clients that cannot play the fall.
 *  No tag holds a name, a game id or the invite fragment. */
const INVITE_TITLE = 'You are invited to a game of King Down';
const SHARE_TAGS = '<meta name="description" content="Chess with new pieces, king powers and cards. Play on this device, or play a person online.">'
  + '<meta property="og:title" content="' + INVITE_TITLE + '"><meta property="og:site_name" content="King Down">'
  + '<meta property="og:description" content="Chess with new pieces, king powers and cards."><meta property="og:type" content="website">'
  + '<meta property="og:url" content="https://kingdown.dev/"><meta property="og:image" content="https://kingdown.dev/ui/friends/link-wide.png">'
  + '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
  + '<meta property="og:image:alt" content="A King falls beside a Pawn.">'
  + '<meta property="og:image" content="https://kingdown.dev/ui/friends/link-film.gif"><meta property="og:image:type" content="image/gif">'
  + '<meta property="og:image:width" content="1080"><meta property="og:image:height" content="1080">'
  + '<meta property="og:image:alt" content="A King falls beside a Pawn.">'
  + '<meta property="og:video" content="https://kingdown.dev/ui/friends/link-wide.mp4"><meta property="og:video:type" content="video/mp4">'
  + '<meta property="og:video:width" content="1200"><meta property="og:video:height" content="630">'
  + '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + INVITE_TITLE + '">'
  + '<meta name="twitter:description" content="Chess with new pieces, king powers and cards.">'
  + '<meta name="twitter:image" content="https://kingdown.dev/ui/friends/link-wide.png"><link rel="canonical" href="https://kingdown.dev/">';

/** The public pages that also answer without ".html". Each name is a .html file of the built site. */
export const CLEAN_PAGES = ['privacy', 'terms', 'support', 'delete-data', 'credits', 'archer', 'beast', 'knight', 'ogre', 'paladin', 'guard', 'maester'];

/** The page for `/j` on a launch tree: the invite token stays in the fragment. The Vite preview serves it too. */
export const JOIN_PAGE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>' + INVITE_TITLE + '</title>' + SHARE_TAGS + '<script>location.replace("/next.html#join=" + location.hash.slice(1));</script></html>';

const SITE_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

function pageHeaders(site, staging, connectOrigins = []) {
  const pages = existsSync(site) ? readdirSync(site, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith('.html')) : [];
  const scripts = [JOIN_PAGE, ...pages.map(entry => readFileSync(resolve(site, entry.name), 'utf8'))]
    .flatMap(html => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)])
    .filter(([, attrs, body]) => body.trim() && !/\bsrc\s*=/i.test(attrs));
  const hashes = new Set(scripts.map(([, , body]) => `'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64')}'`));
  const connect = [...new Set([staging ? STAGING_SUPABASE_URL : PRODUCTION_SUPABASE_URL, ...connectOrigins].filter(Boolean))];
  return {
    ...SITE_HEADERS,
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': [
      "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
      ["script-src 'self'", ...hashes].join(' '), "style-src 'self' 'unsafe-inline'",
      // Sign-in providers supply the HTTPS profile pictures. Canvas and audio can use local data and blob URLs.
      "img-src 'self' https: data: blob:", "media-src 'self' data: blob:", "worker-src 'self' blob:",
      `connect-src 'self' ${connect.join(' ')}`, "form-action 'self'",
    ].join('; '),
  };
}

/** Site routes keep the domain challenge separate from the plugin function. While the ChatGPT plugin is parked
 *  (tools/chatgpt-plugin.mjs), the tree has no board art and no domain challenge, so it has no route for them. The Muse
 *  connector (tools/muse-connector.mjs) routes its paths, and the consent page when the plugin does not serve it, to the
 *  function; Vercel keeps the request path. */
export function vercelRoutes(site, { chatgpt = CHATGPT_PLUGIN, muse = MUSE_CONNECTOR, staging = false, connectOrigins = [] } = {}) {
  const routes = [];
  const headers = site ? pageHeaders(site, staging, connectOrigins) : undefined;
  const clean = site ? CLEAN_PAGES.filter(page => existsSync(resolve(site, `${page}.html`))) : [];
  // Search engines (hand-over D10). Production: www.kingdown.dev sends its pages to kingdown.dev.
  // The list holds pages and search files only, so the API, the functions, OAuth, .well-known and sw.js stay on the host.
  // A staging build has no such route and no noindex header: with that header on each answer, the host put its
  // feedback script into next.html, and the alias check of tools/release/staging.py failed. Staging closes robots.txt (searchFiles).
  if (site && !staging) routes.push({ src: `^/((?:|next\\.html|index\\.html|early(?:\\.html)?|play(?:/.*)?|g/[^/]+/?|j/?|(?:${CLEAN_PAGES.join('|')})(?:\\.html)?|robots\\.txt|sitemap\\.xml))$`,
    has: [{ type: 'host', value: 'www.kingdown.dev' }], methods: ['GET', 'HEAD'], status: 308, headers: { Location: 'https://kingdown.dev/$1' } });
  if (site) {
    // Put the page rule before page rewrites. Connector documents come from functions.
    routes.push({ src: `^/(?:|early|play(?:/.*)?|g/[^/]+/?|j/?|[^/]+\\.html${clean.map(page => `|${page}`).join('')})$`, headers, continue: true });
    routes.push({ src: '^/(?:assets|audio|character-runtime|fonts|icons|interface|ui)/|^/[^/]+\\.(?:js|css|webmanifest|txt|xml|jpg|png|svg|ico)$',
      headers: SITE_HEADERS, continue: true });
  }
  if (chatgpt) routes.push(...Object.entries(ART_TYPES).map(([type, contentType]) => ({ src: `^/plugin-art/[\\w-]+\\.${type}$`, headers: { ...ART_HEADERS, 'Content-Type': contentType }, continue: true })));
  if (muse) for (const path of [...MUSE_PATHS, ...chatgpt ? [] : ['/authorize', '/consent.mjs']]) routes.push({ src: `^${path.replace(/[.]/g, '\\.')}$`, dest: '/mcp' });
  if (site) {
    if (existsSync(resolve(site, '.well-known/apple-app-site-association'))) routes.push({ src: '^/\\.well-known/apple-app-site-association$', headers: { 'Content-Type': 'application/json' }, continue: true });
    routes.push({ src: '^/assets/.+$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true });
    routes.push({ src: '^/character-runtime/assets/[a-f0-9]{64}\\.webp$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true });
    routes.push({ src: '^/character-runtime/(?:index\\.json|parts/[^/]+\\.json)$', headers: { 'Cache-Control': 'no-cache' }, continue: true });
    // Character and board effects use WAV. The foley uses MP3, as tools/deploy-live-check.mjs expects. The plugin
    // widget does not inline the foley files; it plays the synth sounds.
    routes.push({ src: '^/audio/(?:armour|board)/[\\w-]+\\.wav$', headers: { 'Content-Type': 'audio/wav' }, continue: true });
    routes.push({ src: '^/audio/(?:foley|crowd|cast|music)/[\\w-]+\\.mp3$', headers: { 'Content-Type': 'audio/mpeg' }, continue: true });
    const challenge = resolve(site, '.well-known/openai-apps-challenge');
    if (chatgpt && existsSync(challenge)) {
      const token = readFileSync(challenge, 'utf8');
      if (!token || /\s/.test(token)) throw new Error('openai-apps-challenge must contain only the token, with no white space or final newline');
      routes.push({ src: '^/\\.well-known/openai-apps-challenge$', headers: { 'Content-Type': 'text/plain' }, continue: true });
    }
    // The Muse portal checks a file that it names under .well-known/muse-challenge/; Vercel gives it no type of its own.
    if (muse && existsSync(resolve(site, '.well-known/muse-challenge'))) routes.push({ src: '^/\\.well-known/muse-challenge/[a-f0-9]{64}$', headers: { 'Content-Type': 'text/plain' }, continue: true });
    routes.push({ src: '^/internal/.+$', dest: '/internal' });
    routes.push({ src: '^/api(?:/.*)?$', dest: '/mcp' });
    if (existsSync(resolve(site, 'solo-launch.json'))) routes.push({ src: '^/j/?$', dest: '/join.html' });
    for (const page of clean) routes.push({ src: `^/${page}$`, dest: `/${page}.html` });
    routes.push({ src: '^/(?:play(?:/.*)?|g/[^/]+/?|j/?)$', dest: '/index.html' });
  }
  if (site && existsSync(resolve(site, 'solo-launch.json'))) {
    if (existsSync(resolve(site, 'early.html'))) routes.push({ src: '^/early$', dest: '/early.html' });
    routes.push({ src: '^/$', dest: '/next.html' });
    routes.push({ handle: 'filesystem' });
    // A lost /assets/ file must not keep the one-year rule above: the browser would remember the 404.
    routes.push({ src: '^/.*$', dest: '/next.html', status: 404, headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
  return routes;
}

/** The search files of a site tree. Production keeps public/robots.txt and public/sitemap.xml. Staging and the preview
 *  remove the production sitemap and give a robots.txt that closes the site to crawlers. */
export async function searchFiles(staticDir, { staging }) {
  if (!staging) return;
  await rm(resolve(staticDir, 'sitemap.xml'), { force: true });
  await writeFile(resolve(staticDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
}

/** The consent page of a Muse build: the Muse tools (src/muse/tools.ts) in place of the ChatGPT list in consent.html.
 *  It names no data limit: the token gives the client the email address and the provider metadata. With `chatgpt`
 *  too, the page keeps both texts in [data-connector] parts, and src/plugin/consent.ts shows the one of the client. */
export function museConsent(html, { chatgpt = false } = {}) {
  const page = /(<h2>Let ChatGPT use your King Down account\?<\/h2>)(<dl>[\s\S]*?<\/dl>)(<p>ChatGPT can:<\/p><ul>[\s\S]*?<\/ul>)/;
  if (!page.test(html)) throw new Error('consent.html has no ChatGPT access list to replace');
  const heading = '<h2>Let Muse use your King Down account?</h2>', list = `<p>Muse can:</p><ul>
<li>start, play and end games against the Bot</li>
<li>list your unfinished games and show whose turn it is</li>
<li>show a game and explain its pieces, king powers and cards</li>
</ul><p>Muse cannot play games against a person.</p>`;
  return html.replace(page, (_, chatgptHeading, details, chatgptList) => chatgpt
    ? `<div data-connector="chatgpt">${chatgptHeading}</div><div data-connector="muse" hidden>${heading}</div>${details}<div data-connector="chatgpt">${chatgptList}</div><div data-connector="muse" hidden>${list}</div>`
    : `${heading}${details}${list}`);
}

/** `chatgpt` (default: the switch in tools/chatgpt-plugin.mjs) adds the plugin surface: the board widget and its art,
 *  the consent page and the OAuth function paths. The checks of the parked plugin source pass `chatgpt: true`.
 *  `muse` (default: tools/muse-connector.mjs) adds the Muse handler, the consent page and the Muse routes. */
export async function buildPluginServer(outDir = resolve('plugin-server-dist'), { vercel = false, site, chatgpt = CHATGPT_PLUGIN, muse = MUSE_CONNECTOR, connectOrigins = [] } = {}) {
  vercel ||= Boolean(site);
  const staging = process.env.KINGDOWN_STAGE === 'staging';
  const routes = vercel ? vercelRoutes(site, { chatgpt, muse, staging, connectOrigins }) : [];
  if (staging && (!site || process.env.VITE_KINGDOWN_STAGE !== 'staging' || process.env.VITE_SUPABASE_URL !== STAGING_SUPABASE_URL || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''))) throw new Error('Staging build requires explicit isolated browser settings and the combined site');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const output = vercel ? resolve(outDir, '.vercel/output') : outDir;
  const functionDir = vercel ? resolve(output, 'functions/mcp.func') : output;
  await rm(output, { recursive: true, force: true });
  await mkdir(functionDir, { recursive: true });
  if (chatgpt) {
    const boardDir = resolve(output, '.board-build');
    try {
      await promisify(execFile)(process.execPath, [resolve(root, 'tools/plugin-ui-build.mjs'), boardDir], { cwd: root, timeout: 60000, maxBuffer: 1_000_000 });
      await cp(resolve(boardDir, 'board.html'), resolve(functionDir, 'board.html'));
      // The board art: a static file on Vercel, beside server.mjs for the standalone server (tools/plugin-server.mjs serves it).
      await cp(resolve(boardDir, 'plugin-art'), resolve(vercel ? resolve(output, 'static') : functionDir, 'plugin-art'), { recursive: true });
    } finally { await rm(boardDir, { recursive: true, force: true }); }
  }
  if (chatgpt || muse) {
    const consentHtml = readFileSync(resolve(root, 'src/plugin/consent.html'), 'utf8');
    await writeFile(resolve(functionDir, 'consent.html'), muse ? museConsent(consentHtml, { chatgpt }) : consentHtml);
    // KINGDOWN_CHATGPT and KINGDOWN_MUSE show the review password form (src/plugin/consent.ts).
    await build({ configFile: false, root, publicDir: false, logLevel: 'warn', define: { 'import.meta.env.KINGDOWN_CHATGPT': JSON.stringify(chatgpt), 'import.meta.env.KINGDOWN_MUSE': JSON.stringify(muse) }, build: { target: 'es2022', outDir: functionDir, emptyOutDir: false, minify: true, lib: { entry: resolve(root, 'src/plugin/consent.ts'), formats: ['es'], fileName: () => 'consent.mjs' }, rollupOptions: { output: { entryFileNames: 'consent.mjs', codeSplitting: false } } } });
  }
  await cp(resolve(root, 'tools/supabase-ca.crt'), resolve(functionDir, 'supabase-ca.crt'));
  await buildRuntime(resolve(functionDir, 'runtime'));
  await build({
    configFile: false, root, publicDir: false, logLevel: 'warn', ssr: { noExternal: true },
    define: { __KINGDOWN_SOLO_LAUNCH__: JSON.stringify(Boolean(site && existsSync(resolve(site, 'solo-launch.json')))), 'import.meta.env.KINGDOWN_ERROR_RECORDER': JSON.stringify(Boolean(site)), 'import.meta.env.KINGDOWN_CHATGPT': JSON.stringify(chatgpt), 'import.meta.env.KINGDOWN_MUSE': JSON.stringify(muse), __KINGDOWN_BUILD__: JSON.stringify(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()), ...(site && { __KINGDOWN_ERROR_FORMS__: JSON.stringify(sourceErrorForms(resolve(root, 'src'))), __KINGDOWN_BUILD__: JSON.stringify(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()) }) },
    plugins: [{ name: 'isolated-match-runtime', enforce: 'pre', resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return;
      const path = resolve(dirname(importer), source);
      if ([resolve(root, 'src/match/index'), resolve(root, 'src/match/index.ts'), resolve(root, 'src/match')].includes(path)) return { id: './runtime/index.mjs', external: true };
    } }],
    build: {
      ssr: resolve(root, 'tools/plugin-server.mjs'), target: 'node20', outDir: functionDir, emptyOutDir: false, minify: true,
      // Recorder modules have no setup effects. Remove their unused schemas and message tables too.
      rollupOptions: { treeshake: { moduleSideEffects: id => !id.startsWith(resolve(root, 'src/diagnostics') + '/') }, external: [...builtinModules, ...builtinModules.map(name => `node:${name}`), 'pg-native'], output: { entryFileNames: 'server.mjs', codeSplitting: false } },
    },
  });
  await writeFile(resolve(functionDir, 'package.json'), JSON.stringify({ private: true, type: 'module', engines: { node: '>=20' } }) + '\n');
  if (vercel) {
    await writeFile(resolve(functionDir, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs24.x', handler: 'server.mjs', launcherType: 'Nodejs', maxDuration: 30, shouldAddHelpers: false }) + '\n');
    if (chatgpt) {
      // Native function paths preserve metadata request targets without a catch-all rewrite.
      const discovery = resolve(output, 'functions/.well-known');
      await mkdir(resolve(discovery, 'oauth-protected-resource'), { recursive: true });
      await symlink('mcp.func', resolve(output, 'functions/authorize.func'));
      await symlink('mcp.func', resolve(output, 'functions/consent.mjs.func'));
      await symlink('../mcp.func', resolve(discovery, 'oauth-protected-resource.func'));
      await symlink('../../mcp.func', resolve(discovery, 'oauth-protected-resource/mcp.func'));
    }
    if (site) {
      await cp(site, resolve(output, 'static'), { recursive: true });
      await searchFiles(resolve(output, 'static'), { staging });
      // A parked tree publishes no OpenAI domain challenge.
      if (!chatgpt) {
        const known = resolve(output, 'static/.well-known');
        await rm(resolve(known, 'openai-apps-challenge'), { force: true });
        try { await rmdir(known); }
        catch (error) { if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error; }
      }
      // The function entry (tools/plugin-server.mjs) dispatches these paths; Vercel keeps the request path.
      await symlink('mcp.func', resolve(output, 'functions/internal.func'));
    }
    if (site && existsSync(resolve(site, 'solo-launch.json'))) {
      await writeFile(resolve(output, 'static/join.html'), JOIN_PAGE);
    }
    await writeFile(resolve(output, 'config.json'), JSON.stringify({ version: 3, routes }) + '\n');
    if (staging) {
      await writeFile(resolve(output, 'staging.json'), JSON.stringify({ stage: 'staging', supabaseUrl: STAGING_SUPABASE_URL, publicOrigin: STAGING_ORIGIN, projectId: STAGING_PROJECT_ID }) + '\n');
    }
  }
  return output;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // --site takes the website from dist/ (npm run build:vercel builds it first). --chatgpt builds the parked plugin surface
  // for its checks (by hand: npm run plugin:build:chatgpt, then plugin:server:check on that tree); never deploy that tree.
  // --muse adds the Muse connector; with --chatgpt it builds the tree that serves both (check it with check:vercel -- <tree> --chatgpt --muse).
  const args = process.argv.slice(2), site = args.includes('--site') ? resolve('dist') : undefined, vercel = args.includes('--vercel');
  if (args.filter(arg => !arg.startsWith('--')).length > 1 || args.some(arg => arg.startsWith('--') && !['--vercel', '--site', '--chatgpt', '--muse'].includes(arg))) throw new Error('Usage: node tools/plugin-server-build.mjs [output] [--vercel | --site] [--chatgpt] [--muse]');
  const path = args.find(arg => !arg.startsWith('--'));
  console.log(await buildPluginServer(path ? resolve(path) : resolve(site ? 'kingdown-deploy' : vercel ? 'plugin-deploy' : 'plugin-server-dist'), { vercel, site, ...(args.includes('--chatgpt') && { chatgpt: true }), ...(args.includes('--muse') && { muse: true }) }));
}
