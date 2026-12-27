import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import viteConfig from '../vite.config';
import { siteRoute } from './lib/site-route.mjs';
import { buildPluginServer, JOIN_PAGE, vercelRoutes } from './plugin-server-build.mjs';
import { CHATGPT_PLUGIN } from './chatgpt-plugin.mjs';
import { MUSE_CONNECTOR } from './muse-connector.mjs';
import { PRODUCTION_SUPABASE_URL, STAGING_SUPABASE_URL } from './staging-config.mjs';

it.each([false, true])('adds security headers to site responses and preserves function routes (staging=%s)', staging => {
  const site = mkdtempSync(join(tmpdir(), 'kingdown-page-headers-'));
  try {
    const script = 'document.body.dataset.ready = "true";';
    writeFileSync(join(site, 'next.html'), `<script>${script}</script>`);
    writeFileSync(join(site, 'solo-launch.json'), '{}');
    const config = { routes: vercelRoutes(site, { chatgpt: true, muse: true, staging }) };
    const pages = ['/', '/next.html', '/index.html', '/play/account', '/g/game', '/j', '/join.html',
      '/privacy.html', '/terms.html', '/support.html', '/delete-data.html', '/missing'];
    for (const page of pages) {
      const { headers } = siteRoute(config, page, page.endsWith('.html'));
      expect(headers, page).toMatchObject({
        'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
        'X-Frame-Options': 'DENY',
      });
      const policy = headers['Content-Security-Policy'];
      expect(policy).toContain(`connect-src 'self' ${staging ? STAGING_SUPABASE_URL : PRODUCTION_SUPABASE_URL}`);
      expect(policy).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`);
      const joinScript = /<script>(.*?)<\/script>/.exec(JOIN_PAGE)![1];
      expect(policy).toContain(`'sha256-${createHash('sha256').update(joinScript).digest('base64')}'`);
      expect(headers).not.toHaveProperty('Content-Security-Policy-Report-Only');
    }
    expect(siteRoute(config, '/sw.js', true).headers['X-Content-Type-Options']).toBe('nosniff');
    for (const path of ['/api/status', '/mcp', '/muse/mcp', '/authorize', '/consent.mjs', '/oauth/token', '/plugin-art/board.webp']) {
      const { headers } = siteRoute(config, path, true);
      expect(headers, path).not.toHaveProperty('X-Frame-Options');
      expect(headers, path).not.toHaveProperty('Content-Security-Policy');
    }
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('routes only the site API boundary to the one MCP function for every method', () => {
  const site = mkdtempSync(join(tmpdir(), 'kingdown-api-routes-'));
  try {
    const routes = vercelRoutes(site), rule = { src: '^/api(?:/.*)?$', dest: '/mcp' };
    expect(routes.filter(route => new RegExp(route.src).test('/api'))).toEqual([rule]);
    for (const path of ['/api', '/api/', '/api/games/a', '/api/games/a/commands', '/api/unknown/deep']) {
      expect(routes.filter(route => new RegExp(route.src).test(path)), path).toEqual([rule]);
    }
    for (const path of ['/apix', '/apiary', '/API', '/', '/play/', '/g/a', '/j', '/mcp', '/authorize', '/plugin-art/a.webp', '/internal/tick', '/.well-known/oauth-protected-resource']) {
      expect(new RegExp(rule.src).test(path), path).toBe(false);
    }
    expect(routes).toContainEqual({ src: '^/internal/.+$', dest: '/internal' });
    // Character and board WAV files keep their content type on the public site.
    const sound = routes.filter(route => route.headers?.['Content-Type'] === 'audio/wav');
    expect(sound).toEqual([{ src: '^/audio/(?:armour|board)/[\\w-]+\\.wav$', headers: { 'Content-Type': 'audio/wav' }, continue: true }]);
    for (const folder of ['armour', 'board']) {
      for (const file of readdirSync(`public/audio/${folder}`)) expect(new RegExp(sound[0].src).test(`/audio/${folder}/${file}`), file).toBe(true);
    }
    for (const path of ['/audio/board/a.mp3', '/audio/board/nested/a.wav']) expect(new RegExp(sound[0].src).test(path)).toBe(false);
    expect(new RegExp(sound[0].src).test('/audio/other/a.wav')).toBe(false);
    // Every effect, crowd, voice and music file, and only those, serves as audio/mpeg.
    const foley = routes.filter(route => route.headers?.['Content-Type'] === 'audio/mpeg');
    expect(foley).toEqual([{ src: '^/audio/(?:foley|crowd|cast|music)/[\\w-]+\\.mp3$', headers: { 'Content-Type': 'audio/mpeg' }, continue: true }]);
    for (const file of ['card-slide.mp3', 'capture-heavy-b.mp3', 'ui-rewind.mp3']) expect(new RegExp(foley[0].src).test(`/audio/foley/${file}`), file).toBe(true);
    for (const path of ['/audio/foley/a.wav', '/audio/other/a.mp3', '/audio/foley/nested/a.mp3']) expect(new RegExp(foley[0].src).test(path), path).toBe(false);
    const art = routes.find(route => route.headers?.['Cache-Control'] === 'public, max-age=31536000, immutable' && route.src.includes('character-runtime'))!;
    expect(new RegExp(art.src).test(`/character-runtime/assets/${'a'.repeat(64)}.webp`)).toBe(true);
    for (const path of ['/character-runtime/manifest.json', '/character-runtime/assets/other.webp', `/character-runtime/assets/${'a'.repeat(64)}.png`]) expect(new RegExp(art.src).test(path)).toBe(false);
    expect(routes.filter(route => route.src.startsWith('^/plugin-art/'))).toEqual(vercelRoutes(undefined, { muse: false }));
    expect(vercelRoutes().some(route => new RegExp(route.src).test('/api'))).toBe(false);
    // Without the ChatGPT plugin (tools/chatgpt-plugin.mjs) there are no art routes; with the plugin in, one per art format.
    expect(vercelRoutes(undefined, { chatgpt: false, muse: false })).toEqual([]);
    expect(vercelRoutes(undefined, { chatgpt: true, muse: false }).map(route => route.src)).toEqual(['webp', 'png', 'svg', 'woff2', 'mjs'].map(type => `^/plugin-art/[\\w-]+\\.${type}$`));
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('serves account routes from the shared browser entry', () => {
  const routes = vercelRoutes('/missing/site'), rule = routes.find(route => route.dest === '/index.html')!;
  for (const path of ['/play', '/play/', '/play/settings', '/play/profile', '/g/uuid', '/j', '/j/']) expect(new RegExp(rule.src).test(path), path).toBe(true);
  for (const path of ['/', '/api/status', '/mcp', '/j/token', '/player', '/game/uuid', '/g/a/b']) expect(new RegExp(rule.src).test(path), path).toBe(false);
  expect(vercelRoutes().some(route => route.dest === '/index.html')).toBe(false);
});

it('keeps every isolated operation set equal to the handler route keys', () => {
  const http = readFileSync(new URL('../src/api/http.ts', import.meta.url), 'utf8');
  const keys = [...http.matchAll(/^  '([A-Z]+ \/api[^']*)':/gm)].map(match => match[1]).sort();
  expect(keys.length).toBeGreaterThan(0);
  for (const file of ['./plugin-server.mjs', '../src/api/http.test.ts', '../src/api/http.db.test.ts']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const set = /const (?:ENABLED_WEB_OPERATIONS|operations) = new Set\(\[([\s\S]*?)\]\);/.exec(source)![1];
    expect([...set.matchAll(/'([^']+)'/g)].map(match => match[1]).sort(), file).toEqual(keys);
  }
});

it('omits the website recorder and the parked ChatGPT plugin surface from the emitted server', async () => {
 const out = mkdtempSync(join(tmpdir(), 'plugin-without-recorder-'));
 try {
  const output = await buildPluginServer(out, { vercel: true, chatgpt: false, muse: false });
  const server = readFileSync(join(output, 'functions/mcp.func/server.mjs'), 'utf8');
  for (const text of ['/api/client-errors', 'client_errors', 'Unlisted message', 'Error message exceeds limit', 'Cannot read properties of [value]', '500ms']) expect(server.includes(text), text).toBe(false);
  expect(server).toContain('King Down API failed');
  // The parked build drops the MCP handler code, not only its routes. (PluginService stays: the website API shares its
  // rate limits, so its tool keys such as kingdown_open stay too.)
  for (const text of ['registerResource', 'oauth-protected-resource', 'chatgpt.com']) expect(server.includes(text), text).toBe(false);
  // Parked: no widget, art, consent page or OAuth function path; only the one function and its internal link.
  for (const path of ['functions/mcp.func/board.html', 'functions/mcp.func/consent.html', 'functions/mcp.func/consent.mjs', 'static/plugin-art', 'functions/authorize.func', 'functions/consent.mjs.func', 'functions/.well-known']) expect(existsSync(join(output, path)), path).toBe(false);
  expect(readdirSync(join(output, 'functions')).sort()).toEqual(['mcp.func']);
  expect(JSON.parse(readFileSync(join(output, 'config.json'), 'utf8')).routes).toEqual([]);
 } finally { rmSync(out, { recursive: true, force: true }); }
}, 60_000);

it('gives a Muse build the Muse consent words and both connector builds the review password form', async () => {
  const out = mkdtempSync(join(tmpdir(), 'consent-password-'));
  try {
    for (const [name, options, muse] of [['muse', { chatgpt: false, muse: true }, true], ['chatgpt', { chatgpt: true, muse: false }, false]] as const) {
      const output = await buildPluginServer(join(out, name), options);
      // Text of the password path only (src/plugin/consent.ts). Each build that serves a connector keeps that path.
      const script = readFileSync(join(output, 'consent.mjs'), 'utf8');
      for (const text of ['Signing in…', ' or use email']) expect(script.includes(text), `${name}: ${text}`).toBe(true);
      const page = readFileSync(join(output, 'consent.html'), 'utf8');
      if (!muse) { expect(page).toBe(readFileSync('src/plugin/consent.html', 'utf8')); continue; }
      expect(page).not.toContain('ChatGPT');
      expect(page).toContain('<h2>Let Muse use your King Down account?</h2>');
      expect([...page.matchAll(/<li>([^<]+)<\/li>/g)].map(match => match[1])).toEqual(['start, play and end games against the Bot', 'list your unfinished games and show whose turn it is', 'show a game and explain its pieces, king powers and cards']);
      // The token gives the client the email address and the provider metadata (checklist row 44).
      expect(page).not.toMatch(/cannot read the chat|see your email address|picture/);
      for (const id of ['client-name', 'account', 'redirect', 'approve', 'deny', 'password-form']) expect(page).toContain(`id="${id}"`);
    }
    // One build serves both connectors: both texts, each in its [data-connector] part; the ChatGPT part shows first.
    const both = await buildPluginServer(join(out, 'both'), { chatgpt: true, muse: true, vercel: true });
    const fn = join(both, 'functions/mcp.func'), page = readFileSync(join(fn, 'consent.html'), 'utf8');
    expect(page).toContain('<div data-connector="chatgpt"><h2>Let ChatGPT use your King Down account?</h2></div><div data-connector="muse" hidden><h2>Let Muse use your King Down account?</h2></div><dl>');
    expect(page).toContain('<div data-connector="chatgpt"><p>ChatGPT can:</p><ul>');
    expect(page).toContain('<div data-connector="muse" hidden><p>Muse can:</p><ul>');
    expect([...page.matchAll(/<li>([^<]+)<\/li>/g)]).toHaveLength(9);
    for (const id of ['client-name', 'account', 'redirect', 'approve', 'deny', 'password-form']) expect(page.split(`id="${id}"`)).toHaveLength(2);
    // The script picks the part from the client of the authorization, and keeps the review password path.
    const script = readFileSync(join(fn, 'consent.mjs'), 'utf8');
    for (const text of ['Signing in…', ' or use email', 'museClientIds', '[data-connector]']) expect(script.includes(text), `both: ${text}`).toBe(true);
    // Both function trees: the ChatGPT board and OAuth paths, and the Muse routes to the one function.
    for (const path of ['functions/mcp.func/board.html', 'functions/authorize.func', 'functions/consent.mjs.func', 'functions/.well-known/oauth-protected-resource/mcp.func']) expect(existsSync(join(both, path)), path).toBe(true);
    const routes = JSON.parse(readFileSync(join(both, 'config.json'), 'utf8')).routes;
    expect(routes.filter((route: { dest?: string }) => route.dest === '/mcp').map((route: { src: string }) => route.src)).toEqual(['^/muse/mcp$', '^/\\.well-known/oauth-protected-resource/muse/mcp$']);
    const server = readFileSync(join(fn, 'server.mjs'), 'utf8');
    for (const text of ['/muse/mcp', 'oauth-protected-resource', 'kingdown_new_game', 'kingdown_open']) expect(server.includes(text), text).toBe(true);
  } finally { rmSync(out, { recursive: true, force: true }); }
}, 120_000);

/** The production redirect of www.kingdown.dev (hand-over D10): page and search file paths only. */
const www = {
  src: '^/((?:|next\\.html|index\\.html|early(?:\\.html)?|play(?:/.*)?|g/[^/]+/?|j/?|(?:privacy|terms|support|delete-data|credits|archer|beast|knight|ogre|paladin|guard|maester)(?:\\.html)?|robots\\.txt|sitemap\\.xml))$',
  has: [{ type: 'host', value: 'www.kingdown.dev' }], methods: ['GET', 'HEAD'], status: 308, headers: { Location: 'https://kingdown.dev/$1' },
};
it('gives the host routes of the time before the page route table, with and without the launch marker', () => {
  const art = Object.entries({ webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', mjs: 'text/javascript' }).map(([type, contentType]) => ({
    src: `^/plugin-art/[\\w-]+\\.${type}$`, headers: { 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': contentType }, continue: true,
  }));
  const plain = [www, ...art,
    { src: '^/muse/mcp$', dest: '/mcp' }, { src: '^/\\.well-known/oauth-protected-resource/muse/mcp$', dest: '/mcp' },
    { src: '^/assets/.+$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '^/character-runtime/assets/[a-f0-9]{64}\\.webp$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '^/character-runtime/(?:index\\.json|parts/[^/]+\\.json)$', headers: { 'Cache-Control': 'no-cache' }, continue: true },
    { src: '^/audio/(?:armour|board)/[\\w-]+\\.wav$', headers: { 'Content-Type': 'audio/wav' }, continue: true },
    { src: '^/audio/(?:foley|crowd|cast|music)/[\\w-]+\\.mp3$', headers: { 'Content-Type': 'audio/mpeg' }, continue: true },
    { src: '^/internal/.+$', dest: '/internal' }, { src: '^/api(?:/.*)?$', dest: '/mcp' },
  ];
  const online = { src: '^/(?:play(?:/.*)?|g/[^/]+/?|j/?)$', dest: '/index.html' };
  const site = mkdtempSync(join(tmpdir(), 'route-table-'));
  try {
    const routing = () => vercelRoutes(site, { chatgpt: true, muse: true })
      .filter(route => !route.headers?.['Strict-Transport-Security'] || route.dest)
      .map(route => route.status === 404 ? { src: route.src, dest: route.dest, status: route.status } : route);
    expect(routing()).toEqual([...plain, online]);
    writeFileSync(join(site, 'solo-launch.json'), '{}');
    expect(routing()).toEqual([...plain, { src: '^/j/?$', dest: '/join.html' }, online,
      { src: '^/$', dest: '/next.html' }, { handle: 'filesystem' }, { src: '^/.*$', dest: '/next.html', status: 404 }]);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('answers a public page without ".html" with the file and the page headers', () => {
  const site = mkdtempSync(join(tmpdir(), 'clean-pages-'));
  try {
    for (const file of ['solo-launch.json', 'next.html', 'privacy.html', 'archer.html']) writeFileSync(join(site, file), file);
    const host = { routes: vercelRoutes(site) };
    for (const path of ['/privacy', '/archer']) {
      const { dest, headers, status } = siteRoute(host, path);
      expect({ dest, status }, path).toEqual({ dest: `${path}.html`, status: undefined });
      expect(headers, path).toHaveProperty('Content-Security-Policy');
    }
    // A page that the build does not have, and a path with a slash, stay the 404 page: the pages use relative links.
    for (const path of ['/terms', '/archer/', '/archers']) expect(siteRoute(host, path).status, path).toBe(404);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('sends the www pages to kingdown.dev in production and keeps the server, OAuth and worker paths', () => {
  const site = mkdtempSync(join(tmpdir(), 'www-routes-'));
  try {
    writeFileSync(join(site, 'solo-launch.json'), '{}');
    const routes = vercelRoutes(site, { chatgpt: true, muse: true });
    expect(routes[0]).toEqual(www);
    expect(routes.filter((route: { has?: unknown }) => route.has)).toEqual([www]);
    // vercel-check.mjs refuses a well-known route on a parked tree.
    expect(www.src).not.toContain('well-known');
    const pattern = new RegExp(www.src);
    for (const path of ['/', '/next.html', '/index.html', '/early', '/early.html', '/play', '/play/', '/play/settings', '/g/game', '/g/game/', '/j', '/j/', '/terms.html', '/privacy.html', '/support.html', '/delete-data.html', '/credits.html', '/privacy', '/credits', '/archer', '/archer.html', '/maester', '/maester.html', '/robots.txt', '/sitemap.xml']) expect(pattern.test(path), path).toBe(true);
    expect('/archer.html'.replace(pattern, www.headers.Location)).toBe('https://kingdown.dev/archer.html');
    expect('/play/settings'.replace(pattern, www.headers.Location)).toBe('https://kingdown.dev/play/settings');
    expect('/'.replace(pattern, www.headers.Location)).toBe('https://kingdown.dev/');
    // Each path that the build sends to a function, and each file that is not a page, stays on the host.
    const kept = ['/api', '/api/status', '/api/me/games', '/mcp', '/internal/tick', '/authorize', '/consent', '/consent.mjs', '/token', '/register',
      '/muse/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource/muse/mcp',
      '/.well-known/oauth-authorization-server', '/.well-known/apple-app-site-association', '/.well-known/openai-apps-challenge',
      '/plugin-art/pawn.webp', '/sw.js', '/manifest.webmanifest', '/muse-connector.html', '/assets/main.js', '/share-1200x630.jpg', '/g/a/b', '/j/token', '/playground'];
    for (const path of kept) expect(pattern.test(path), path).toBe(false);
    for (const route of routes.filter((route: { dest?: string }) => route.dest === '/mcp' || route.dest === '/internal')) for (const path of kept) if (new RegExp(route.src).test(path)) expect(pattern.test(path), path).toBe(false);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('gives a staging build no www redirect and no noindex header route', () => {
  const site = mkdtempSync(join(tmpdir(), 'staging-routes-'));
  try {
    writeFileSync(join(site, 'solo-launch.json'), '{}');
    const routes = vercelRoutes(site, { chatgpt: false, muse: true, staging: true });
    expect(routes.some((route: { has?: unknown }) => route.has)).toBe(false);
    expect(routes.filter((route: { headers?: object }) => route.headers && 'X-Robots-Tag' in route.headers)).toHaveLength(0);
    // vercel-check.mjs: the only route that sends /api/games somewhere is the API rule.
    expect(routes.slice(0, routes.findIndex((route: { handle?: string }) => route.handle === 'filesystem')).filter((route: { src?: string; dest?: string }) => route.dest && new RegExp(route.src!).test('/api/games'))).toEqual([{ src: '^/api(?:/.*)?$', dest: '/mcp' }]);
    // No site (the plugin target): neither route.
    expect(vercelRoutes(undefined, { staging: true }).concat(vercelRoutes(undefined)).some((route: { headers?: object; has?: unknown }) => route.has || (route.headers && 'X-Robots-Tag' in route.headers))).toBe(false);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('gives the local host no redirect: it does not know the request host', () => {
  expect(siteRoute({ routes: [www, { src: '^/play$', dest: '/index.html' }] }, '/play')).toEqual({ dest: '/index.html', headers: {} });
});

it('writes the search files of each stage', async () => {
  const { searchFiles } = await import('./plugin-server-build.mjs');
  const site = mkdtempSync(join(tmpdir(), 'search-files-'));
  try {
    copyFileSync('public/robots.txt', join(site, 'robots.txt')); copyFileSync('public/sitemap.xml', join(site, 'sitemap.xml'));
    await searchFiles(site, { staging: false });
    expect(readFileSync(join(site, 'robots.txt'), 'utf8')).toBe('User-agent: *\nAllow: /\nSitemap: https://kingdown.dev/sitemap.xml\n');
    const sitemap = readFileSync(join(site, 'sitemap.xml'), 'utf8');
    expect(Array.from(sitemap.matchAll(/<loc>([^<]*)<\/loc>/g), match => match[1])).toEqual(['https://kingdown.dev/', 'https://kingdown.dev/privacy.html', 'https://kingdown.dev/terms.html', 'https://kingdown.dev/support.html', 'https://kingdown.dev/delete-data.html', 'https://kingdown.dev/credits.html']);
    expect(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
    // Staging and the preview: robots.txt closes the site, and there is no production sitemap.
    await searchFiles(site, { staging: true });
    expect(readFileSync(join(site, 'robots.txt'), 'utf8')).toBe('User-agent: *\nDisallow: /\n');
    expect(existsSync(join(site, 'sitemap.xml'))).toBe(false);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

type PreviewPlugin = { configurePreviewServer(server: unknown): void };
describe('Vite preview', () => {
  let plugin: PreviewPlugin;
  // Constructing the config scans the source tree. Give startup its own budget, keeping the route test at 5 s.
  beforeAll(() => {
    const config = viteConfig({ command: 'serve', mode: 'development' });
    plugin = config.plugins!.find(entry => entry && 'name' in entry && entry.name === 'solo-launch-preview') as PreviewPlugin;
  }, 30_000);

  it('routes each path in the Vite preview of a launch tree as the host does', () => checkPreviewRoutes(plugin));
});

function checkPreviewRoutes(plugin: PreviewPlugin) {
  const site = mkdtempSync(join(tmpdir(), 'preview-routes-'));
  try {
    for (const file of ['solo-launch.json', 'index.html', 'next.html', 'privacy.html', 'archer.html', 'early.html']) writeFileSync(join(site, file), file);
    mkdirSync(join(site, 'assets')); writeFileSync(join(site, 'assets/main.js'), '');
    let middleware: any;
    plugin.configurePreviewServer({ config: { root: site, build: { outDir: '.' } }, middlewares: { use: (handler: any) => { middleware = handler; } } });
    /** The answer of the preview in the form of a host route: a page that it serves, or the 404 page. */
    const preview = (path: string) => {
      const request = { url: path }, response: any = { statusCode: 200, setHeader() {} };
      let answer: { dest: string; status?: number } | undefined;
      response.end = (body: unknown) => {
        if (response.statusCode === 404) { expect(String(body)).toBe('next.html'); answer = { dest: '/next.html', status: 404 }; return; }
        let destination = '';
        runInNewContext(/<script>(.*?)<\/script>/.exec(String(body))![1], { location: { hash: '#token', replace: (value: string) => { destination = value; } } });
        expect(destination).toBe('/next.html#join=token'); answer = { dest: '/join.html' };
      };
      middleware(request, response, () => { answer = { dest: request.url }; });
      return answer;
    };
    // The host serves the files of the tree and the join page that its build writes.
    const host = { routes: vercelRoutes(site) }, files = new Set(['/index.html', '/next.html', '/privacy.html', '/archer.html', '/early.html', '/assets/main.js', '/join.html']);
    const early = siteRoute(host, '/early');
    expect(early.dest).toBe('/early.html');
    expect(early.headers).toHaveProperty('Content-Security-Policy');
    for (const path of ['/', '/early', '/early.html', '/play', '/play/', '/play/settings', '/playground', '/g/game', '/g/game/', '/g/a/b', '/j', '/j/', '/j/token', '/missing', '/next.html', '/index.html', '/join.html', '/privacy.html', '/privacy', '/archer', '/archer/', '/assets/main.js', '/api/status', '/internal/tick', '/muse/mcp']) {
      const { dest, status } = siteRoute(host, path, files.has(path));
      // The preview has no server: an /api, /internal or connector path answers as a missing file does.
      const page = dest === path || files.has(dest);
      expect(preview(path), path).toEqual(page ? { dest, ...(status && { status }) } : { dest: '/next.html', status: 404 });
    }
  } finally { rmSync(site, { recursive: true, force: true }); }
}

// The host side of universal links (docs/IOS.md): a website change that breaks it breaks invite links for the installed app.
it('keeps the association file in a parked site build and serves JSON before the fallback', async () => {
  const site = mkdtempSync(join(tmpdir(), 'aasa-site-')), out = mkdtempSync(join(tmpdir(), 'aasa-server-'));
  try {
    mkdirSync(join(site, '.well-known'));
    copyFileSync('public/.well-known/apple-app-site-association', join(site, '.well-known/apple-app-site-association'));
    writeFileSync(join(site, '.well-known/openai-apps-challenge'), 'test-domain-challenge');
    writeFileSync(join(site, 'solo-launch.json'), '{}');
    const output = await buildPluginServer(out, { site, chatgpt: false, muse: false });
    const association = readFileSync(join(output, 'static/.well-known/apple-app-site-association'), 'utf8');
    expect(association).toBe(readFileSync('public/.well-known/apple-app-site-association', 'utf8'));
    expect(JSON.parse(association).applinks.details[0].appIDs).toEqual(['6M9C2YSWT4.dev.kingdown.app']);
    const joinPage = readFileSync(join(output, 'static/join.html'), 'utf8');
    // The join page of the host before the page route table (docs/specs/platform-seam/issues/02-route-table.md).
    // The share tags (tools/platform.test.ts) come between the title and the one script.
    expect(joinPage).toBe(JOIN_PAGE);
    expect(joinPage).toMatch(/^<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>You are invited to a game of King Down<\/title>(?:<(?:meta|link) [^<>]*>)+<script>location\.replace\("\/next\.html#join=" \+ location\.hash\.slice\(1\)\);<\/script><\/html>$/);
    expect(joinPage.split('<script>')).toHaveLength(2);
    let destination = '';
    runInNewContext(/<script>(.*?)<\/script>/.exec(joinPage)![1], { location: { hash: '#fixture-token', replace: (value: string) => { destination = value; } } });
    expect(destination).toBe('/next.html#join=fixture-token');
    const routes = vercelRoutes(site, { chatgpt: false, muse: false });
    const at = routes.findIndex((row: any) => row.src === '^/\\.well-known/apple-app-site-association$');
    expect(routes[at]).toMatchObject({ headers: { 'Content-Type': 'application/json' }, continue: true });
    expect(at).toBeLessThan(routes.findIndex((row: any) => row.handle === 'filesystem'));
    expect(existsSync(join(output, 'static/.well-known/openai-apps-challenge'))).toBe(false);
  } finally { rmSync(site, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true }); }
}, 120_000);

it('refuses a recovery rehearsal on a parked build instead of reporting a pass', () => {
  const release = mkdtempSync(join(tmpdir(), 'parked-release-')), recovery = mkdtempSync(join(tmpdir(), 'parked-recovery-'));
  try {
    const run = spawnSync(process.execPath, ['tools/plugin-server-check.mjs', release, recovery], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('The parked build (CHATGPT_PLUGIN=false) has no recovery continuation check');
  } finally { rmSync(release, { recursive: true, force: true }); rmSync(recovery, { recursive: true, force: true }); }
});
it('checks the ChatGPT plugin over compiled HTTP and PostgreSQL in CI: the default build serves it', () => {
  expect(CHATGPT_PLUGIN).toBe(true);
  expect(MUSE_CONNECTOR).toBe(true);
  expect(readFileSync('.github/workflows/plugin-checks.yml', 'utf8')).toContain('          npm run plugin:build\n          npm run plugin:server:check\n');
  expect(JSON.parse(readFileSync('package.json', 'utf8')).scripts['plugin:build:chatgpt']).toBe('node tools/plugin-server-build.mjs plugin-server-chatgpt --chatgpt');
});
it('builds the legacy plugin target with the plugin surface that its release gates test', () => {
  // tools/deploy.sh --target plugin publishes this tree to kingdown-plugin after the plugin protocol and browser gates,
  // which test a `chatgpt: true` tree. A parked tree here would retire the old plugin behind gates that never saw it.
  const out = mkdtempSync(join(tmpdir(), 'legacy-plugin-target-'));
  try {
    const [command, ...args] = JSON.parse(readFileSync('package.json', 'utf8')).scripts['plugin:build:vercel'].split(' ');
    expect(command).toBe('node');
    const run = spawnSync(process.execPath, [...args, out], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    expect(run.status, run.stderr).toBe(0);
    for (const path of ['functions/mcp.func/consent.mjs', 'functions/mcp.func/board.html', 'functions/authorize.func', 'functions/.well-known']) expect(existsSync(join(out, '.vercel/output', path)), path).toBe(true);
  } finally { rmSync(out, { recursive: true, force: true }); }
}, 120_000);
