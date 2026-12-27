// Compare the published site with the tested build. tools/deploy.sh runs this after publish.
// Send no cookie. Keep the bounded propagation check for a new deployment.
// DEPLOY_LIVE_URL defaults to https://kingdown.dev; DEPLOY_LIVE_TIMEOUT_MS defaults to 180000.
// DEPLOY_REQUEST_TIMEOUT_MS is the limit for one request, with a 60000 ms default.
// Exit: 0 pass, 1 live difference, 2 invalid build or arguments.
import { createHash } from 'node:crypto';
import { realpathSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Google needs this public file to verify site ownership for Google sign-in.
const googleVerification = 'googlea1baf648ae09b150.html';
const requiredPages = ['privacy.html', 'terms.html', 'delete-data.html', 'support.html', googleVerification];
const challenge = '.well-known/openai-apps-challenge';
// The site routes these to the app shell (tools/plugin-server-build.mjs vercelRoutes); other paths stay 404.
const appPages = ['/play', '/play/', '/play/profile', '/play/settings', '/g/00000000-0000-4000-8000-000000000000', '/j', '/j/'];
const closedPages = ['/play.html', '/j/deploy-check-inert-token', '/deploy-check-unknown'];
// The website account API: /api/status reports the 0016 switch; an unsigned account call refuses in both states.
const apiProbes = [
  { method: 'GET', path: '/api', status: () => 404, code: () => 'NOT_FOUND' },
  { method: 'POST', path: '/api', status: () => 404, code: () => 'NOT_FOUND' },
  { method: 'POST', path: '/api/status', status: () => 405, code: () => 'NOT_ALLOWED' },
  ...['GET /api/me/games', 'POST /api/games'].map(key => ({ method: key.split(' ')[0], path: key.split(' ')[1], status: open => (open ? 401 : 503), code: open => (open ? 'UNAUTHENTICATED' : 'UNAVAILABLE') })),
];
class BuildFault extends Error {}
const fault = message => { throw new BuildFault(message); };

/** The src of the first module script, or null. */
function bundleOf(html) {
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = /\btype=["']?module\b/i.test(tag) && /\bsrc=["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (src) return src;
  }
  return null;
}

/** Read the policy ID from the built worker. Byte equality also checks its live value. */
function policyOf(worker) {
  return /\bconst POLICY = ['"]([^'"]+)['"];/.exec(worker)?.[1];
}

function publicPath(name) {
  const url = new URL(name, 'https://build.invalid/');
  if (url.origin !== 'https://build.invalid' || url.search || url.hash) fault(`invalid public build path ${name}`);
  return url.pathname;
}

function workerFiles(worker, name) {
  try {
    const files = JSON.parse(new RegExp(`\\bconst ${name} = (\\[[^;]*\\]);`).exec(worker)?.[1] ?? 'null');
    if (!Array.isArray(files) || !files.length || files.some(file => typeof file !== 'string')) throw new Error();
    return files.map(publicPath);
  } catch { fault(`the build's sw.js has no valid ${name}`); }
}

const types = {
  '.js': ['text/javascript', 'application/javascript'], '.mjs': ['text/javascript', 'application/javascript'],
  '.css': ['text/css'], '.html': ['text/html'], '.json': ['application/json'], '.txt': ['text/plain'], '.xml': ['application/xml'],
  '.webmanifest': ['application/manifest+json', 'application/json'], '.woff2': ['font/woff2'], '.wasm': ['application/wasm'],
  '.svg': ['image/svg+xml'], '.png': ['image/png'], '.webp': ['image/webp'], '.jpg': ['image/jpeg'], '.gif': ['image/gif'], '.ico': ['image/vnd.microsoft.icon'],
  '.wav': ['audio/wav'], '.mp3': ['audio/mpeg'], '.m4a': ['audio/mp4'], '.mp4': ['video/mp4'], '.webm': ['video/webm'],
  '.bin': ['application/octet-stream'], '.pack': ['application/octet-stream'],
};

function typesOf(path) {
  if (path === `/${challenge}` || /^\/\.well-known\/muse-challenge\/[a-f0-9]{64}$/.test(path)) return ['text/plain'];
  if (path === '/.well-known/apple-app-site-association') return ['application/json'];
  if (path === `/${googleVerification}`) return ['text/html', 'text/plain'];
  return path === '/' ? ['text/html'] : types[extname(path)];
}

// Run on the actual static tree before upload, including files outside the worker lists.
export function checkPublicTypes(folder) {
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/');
    if (!typesOf('/' + file)) fault(`no checked content type for ${file}`);
  }
}

export async function runLiveCheck(args, { env = process.env, output = console, retryDelay = 1000, pollDelay = 5000 } = {}) {
  try {
    const [folder, ...extra] = args;
    if (!folder || extra.length) fault('usage: node tools/deploy-live-check.mjs <build folder>');
    for (const name of ['index.html', 'sw.js', ...requiredPages]) if (!existsSync(join(folder, name))) fault(`the build has no ${name} in ${folder}`);
    const home = existsSync(join(folder, 'solo-launch.json')) ? 'next.html' : 'index.html';
    const legacy = { bytes: readFileSync(join(folder, 'index.html')), types: ['text/html'] };
    // The launch build answers /j with the page that hands the invite to the new page (tools/plugin-server-build.mjs).
    const invite = home === 'next.html' && existsSync(join(folder, 'join.html')) ? { bytes: readFileSync(join(folder, 'join.html')), types: ['text/html'] } : legacy;
    const bundle = bundleOf(readFileSync(join(folder, home), 'utf8'));
    if (!bundle) fault(`the build's index.html has no module script in ${folder}`);
    const worker = readFileSync(join(folder, 'sw.js'), 'utf8');
    const version = /\bconst VERSION = ['"]([^'"]+)['"];/.exec(worker)?.[1], policy = policyOf(worker);
    if (!version || !policy) fault('the build\'s sw.js has no version or policy ID');
    const checkedPages = [...requiredPages, ...(existsSync(join(folder, challenge)) ? [challenge] : [])];
    // Every file under assets/: the build's own files, also lazy chunks that no worker list names, and the
    // files of the previous build that tools/deploy-keep-assets.mjs keeps.
    const assetFiles = existsSync(join(folder, 'assets')) ? readdirSync(join(folder, 'assets'), { recursive: true }).filter(file => statSync(join(folder, 'assets', file)).isFile()).map(file => `/assets/${file}`) : [];
    const runtimeManifest = existsSync(join(folder, 'character-runtime/manifest.json')) ? '/character-runtime/manifest.json' : null;
    const runtimeAsset = runtimeManifest && readdirSync(join(folder, 'character-runtime/assets')).find(file => /^[a-f0-9]{64}\.webp$/.test(file));
    if (runtimeManifest && !runtimeAsset) fault('the runtime has no hashed WebP');
    const runtimePaths = runtimeManifest ? [runtimeManifest, `/character-runtime/assets/${runtimeAsset}`] : [];
    const paths = [...new Set(['/', '/sw.js', publicPath(bundle), ...runtimePaths, ...checkedPages.map(name => `/${name}`), ...workerFiles(worker, 'ALLOWLIST'), ...workerFiles(worker, 'PRECACHE'), ...assetFiles])];
    const built = new Map(paths.map(path => {
      const file = path === '/' ? home : path.slice(1);
      if (!existsSync(join(folder, file))) fault(`the build has no ${file} in ${folder}`);
      const types = typesOf(path);
      if (!types) fault(`the build has no checked content type for ${file}`);
      return [path, { bytes: readFileSync(join(folder, file)), types }];
    }));
    const base = (env.DEPLOY_LIVE_URL || 'https://kingdown.dev').replace(/\/+$/, '');
    const limit = Number(env.DEPLOY_LIVE_TIMEOUT_MS ?? 180_000);
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 2_147_483_647) fault('DEPLOY_LIVE_TIMEOUT_MS must be a number of milliseconds');
    const requestTimeout = Number(env.DEPLOY_REQUEST_TIMEOUT_MS ?? 60_000);
    if (!Number.isSafeInteger(requestTimeout) || requestTimeout < 1 || requestTimeout > 2_147_483_647) fault('DEPLOY_REQUEST_TIMEOUT_MS must be a whole number from 1 to 2147483647 milliseconds');

    /** Use manual redirects for every probe. Node fetch keeps no cookie jar. */
    async function get(path, method = 'GET') {
      for (let attempt = 1; ; attempt++) {
        try {
          const signal = AbortSignal.timeout(requestTimeout);
          const res = await fetch(base + path, { method, credentials: 'omit', redirect: 'manual', headers: { 'cache-control': 'no-cache' }, signal: checkSignal ? AbortSignal.any([signal, checkSignal]) : signal });
          return { status: res.status, location: res.headers.get('location'), type: (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase(), cache: res.headers.get('cache-control'), bytes: Buffer.from(await res.arrayBuffer()) };
        } catch (error) {
          if (attempt === 3 || checkSignal?.aborted) return { error: `${method} ${path}: fetch failed (${error.cause?.code ?? error.message})` };
          output.error(`live-check: repeat ${attempt}/2 ${method} ${path}: fetch failed (${error.cause?.code ?? error.message}); pause ${retryDelay * attempt / 1000} s`);
          await new Promise(done => setTimeout(done, Math.min(retryDelay * attempt, limit > 0 ? Math.max(0, deadline - Date.now()) : Infinity)));
        }
      }
    }

    const json = bytes => { try { return JSON.parse(bytes.toString('utf8')); } catch { return undefined; } };
    let access;

    /** One complete probe of public files, app routes, closed routes and the account API. */
    async function differences() {
      const probes = [...paths.map(path => ['GET', path]), ...appPages.map(path => ['GET', path]), ...closedPages.map(path => ['GET', path]), ['GET', '/api/status'], ...apiProbes.map(({ method, path }) => [method, path])];
      const results = new Array(probes.length);
      let pending = 0;
      await Promise.all(Array.from({ length: Math.min(8, probes.length) }, async () => {
        while (pending < probes.length) {
          const index = pending++, [method, path] = probes[index];
          results[index] = await get(path, method);
        }
      }));
      const found = [];
      const next = (() => { let i = 0; return () => results[i++]; })();
      const expectBytes = (path, expected) => {
        const { error, status, location, type, cache, bytes } = next();
        if (error) { found.push(error); return; }
        if (status !== 200 || location) { found.push(`${path}: HTTP ${status}${location ? ' with a redirect' : ''}`); return; }
        if (path === '/' && !appPages.includes(path)) {
          const live = bundleOf(bytes.toString('utf8'));
          if (live !== bundle) found.push(`bundle: the live site loads ${live ?? 'no module script'}, the build ${bundle}`);
        }
        if (runtimePaths.includes(path) && (path === runtimeManifest ? /\bimmutable\b/i.test(cache ?? '') : !/\bimmutable\b/i.test(cache ?? '') || !/(?:^|,)\s*max-age=31536000\s*(?:,|$)/i.test(cache ?? ''))) found.push(`${path}: wrong immutable cache policy`);
        if (!expected.types.includes(type)) found.push(`${path}: expected ${expected.types.join(' or ')}, got ${type || 'no content type'}`);
        if (!bytes.equals(expected.bytes)) found.push(`${path === '/' ? home : path.slice(1)}${appPages.includes(path) ? ' (app page)' : ''}: the live page differs from the build (live ${bytes.length} bytes, build ${expected.bytes.length} bytes)`);
      };
      for (const path of paths) expectBytes(path, built.get(path));
      for (const path of appPages) expectBytes(path, /^\/j\/?$/.test(path) ? invite : legacy);
      for (const path of closedPages) {
        const { error, status, location } = next();
        if (error) found.push(error);
        else if (status !== 404 || location) found.push(`GET ${path}: expected 404 without redirect, got HTTP ${status}${location ? ' with a redirect' : ''}`);
      }
      const apiReply = (method, path, status, code) => {
        const reply = next();
        if (reply.error) { found.push(reply.error); return; }
        const body = json(reply.bytes);
        if (reply.status !== status || reply.location || reply.type !== 'application/json' || reply.cache !== 'no-store' || (code && body?.code !== code)) {
          found.push(`${method} ${path}: expected JSON HTTP ${status}${code ? ` ${code}` : ''} with no-store and no redirect, got HTTP ${reply.status}${reply.location ? ' with a redirect' : ''}, ${reply.type || 'no content type'}, ${reply.cache || 'no cache policy'}, ${body?.code ?? 'no code'}`);
          return;
        }
        return body;
      };
      const status = apiReply('GET', '/api/status', 200);
      access = status?.account_access;
      if (status && !(access === 'closed' ? status.valid_for_ms === 0 : access === 'open' && Number.isInteger(status.valid_for_ms) && status.valid_for_ms > 0)) { found.push(`GET /api/status: expected account_access closed (valid_for_ms 0) or open (valid_for_ms > 0), got ${JSON.stringify(status)}`); access = undefined; }
      for (const probe of apiProbes) {
        if (access) apiReply(probe.method, probe.path, probe.status(access === 'open'), probe.code(access === 'open'));
        else next();
      }
      return found;
    }

    const start = Date.now();
    const deadline = start + limit;
    // Zero keeps the single-pass check. A positive limit also stops requests and their repeats.
    const checkSignal = limit > 0 ? AbortSignal.timeout(limit) : undefined;
    let found;
    output.log(`live-check: ${base} against ${folder} (bundle ${bundle}, time limit ${Math.round(limit / 1000)} s)`);
    output.log(`live-check: sw.js version ${version}, policy ${policy}, sha256 ${createHash('sha256').update(built.get('/sw.js').bytes).digest('hex')}`);
    for (;;) {
      if (!found || Date.now() < deadline) {
        const pass = await differences();
        // The limit can stop a pass in the middle. Then its timeout lines would hide the differences of the pass before.
        if (pass.length && checkSignal?.aborted && found?.length) found = [...found, 'the last pass stopped at the time limit; the lines above come from the pass before'];
        else found = pass;
      }
      if (!found.length) {
        output.log(`live-check: pass: ${base} loads ${bundle}; ${checkedPages.join(', ')} are identical to the build; ${paths.length} public files match bytes and types (${assetFiles.length} under /assets/); ${appPages.length} app pages serve the build's index.html; ${closedPages.length} closed paths answer 404; account_access ${access}; ${apiProbes.length} API probes pass`);
        return 0;
      }
      const left = deadline - Date.now();
      if (left <= 0) {
        output.error(`live-check: FAIL after ${Math.round((Date.now() - start) / 1000)} s: ${base} does not serve the build`);
        for (const line of found) output.error(`live-check:   ${line}`);
        return 1;
      }
      await new Promise(done => setTimeout(done, Math.min(pollDelay, left)));
    }
  } catch (error) {
    if (!(error instanceof BuildFault)) throw error;
    output.error(`live-check: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await runLiveCheck(process.argv.slice(2)));
}
