import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { afterEach, expect, it } from 'vitest';
import { buildPluginServer, vercelRoutes } from './plugin-server-build.mjs';
import { CHATGPT_PLUGIN } from './chatgpt-plugin.mjs';

it('the site build keeps the domain challenge dot folder and exact bytes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kingdown-challenge-'));
  const challenge = '.well-known/openai-apps-challenge';
  const token = Buffer.from(randomUUID());
  try {
    mkdirSync(join(root, 'public/.well-known'), { recursive: true });
    writeFileSync(join(root, 'public', challenge), token);
    cpSync(resolve('public/sw.js'), join(root, 'public/sw.js'));
    // The build writes the King Down name into the web manifest.
    writeFileSync(join(root, 'public/manifest.webmanifest'), '{}');
    writeFileSync(join(root, 'index.html'), '<!doctype html><title>Build check</title>');
    writeFileSync(join(root, 'next.html'), '<!doctype html><head><script type="module" src="/src/interface/entry.ts"></script></head>');
    mkdirSync(join(root, 'src/interface/play'), { recursive: true });
    writeFileSync(join(root, 'src/interface/entry.ts'), "void import('./play/main');");
    writeFileSync(join(root, 'src/interface/play/main.ts'), 'console.log("Home");');
    mkdirSync(join(root, 'src/early'));
    writeFileSync(join(root, 'src/early/account.ts'), 'console.log("Sign up");');
    writeFileSync(join(root, 'early.html'), '<!doctype html><div data-entry="/src/early/account.ts"></div>');
    // The fixture pages replace the config's inputs, which point into the repository.
    const input = { index: join(root, 'index.html'), next: join(root, 'next.html'), early: join(root, 'early.html'), signup: join(root, 'src/early/account.ts') };
    await build({ configFile: resolve('vite.config.ts'), root, logLevel: 'silent', envFile: false, build: { rollupOptions: { input } } });
    expect(readFileSync(join(root, 'dist', challenge))).toEqual(token);
    const worker = readFileSync(join(root, 'dist/sw.js'), 'utf8');
    const precache = JSON.parse(/const PRECACHE = (\[.*\]);/.exec(worker)![1]);
    expect(precache.filter((file: string) => !file.startsWith('assets/'))).toEqual(['./', 'index.html', 'next.html', 'manifest.webmanifest']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

const sites: string[] = [];
afterEach(() => {
  for (const site of sites.splice(0)) rmSync(site, { recursive: true, force: true });
});

function site(token?: string) {
  const root = mkdtempSync(join(tmpdir(), 'kingdown-challenge-routes-'));
  sites.push(root);
  if (token !== undefined) {
    mkdirSync(join(root, '.well-known'));
    writeFileSync(join(root, '.well-known/openai-apps-challenge'), token);
  }
  return root;
}

it('serves the domain challenge as plain text with no rewrite or redirect when the ChatGPT plugin is in', () => {
  const routes = vercelRoutes(site(randomUUID()), { chatgpt: true });
  const matching = routes.filter(route => new RegExp(route.src).test('/.well-known/openai-apps-challenge'));
  expect(matching).toEqual([{ src: '^/\\.well-known/openai-apps-challenge$', headers: { 'Content-Type': 'text/plain' }, continue: true }]);
  for (const path of ['/xwell-known/openai-apps-challenge', '/.well-known/openai-apps-challenge/extra', '/.well-known/oauth-protected-resource/mcp']) {
    expect(new RegExp(matching[0].src).test(path), path).toBe(false);
  }
});

it('keeps the domain challenge in a build that serves the Muse connector too', () => {
  const routes = vercelRoutes(site(randomUUID()), { chatgpt: true, muse: true });
  expect(routes.filter(route => new RegExp(route.src).test('/.well-known/openai-apps-challenge'))).toEqual([{ src: '^/\\.well-known/openai-apps-challenge$', headers: { 'Content-Type': 'text/plain' }, continue: true }]);
});

it('adds no challenge route when the site or the token file is absent', () => {
  for (const root of [undefined, site()]) {
    expect(vercelRoutes(root, { chatgpt: true }).some(route => new RegExp(route.src).test('/.well-known/openai-apps-challenge'))).toBe(false);
  }
});

it('adds no challenge route without the ChatGPT plugin, also with a token file', () => {
  expect(CHATGPT_PLUGIN).toBe(true);
  for (const routes of [vercelRoutes(site(randomUUID()), { chatgpt: false, muse: false }), vercelRoutes(site('token\n'), { chatgpt: false, muse: false })]) {
    expect(routes.some(route => /well-known|plugin-art/.test(route.src))).toBe(false);
  }
});

it('leaves the domain challenge out of a parked site tree', async () => {
  const root = site(randomUUID());
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>Parked</title>');
  const out = mkdtempSync(join(tmpdir(), 'kingdown-parked-tree-'));
  sites.push(out);
  const output = await buildPluginServer(out, { site: root, chatgpt: false });
  expect(existsSync(join(output, 'static/index.html'))).toBe(true);
  expect(existsSync(join(output, 'static/.well-known'))).toBe(false);
  expect(existsSync(join(output, 'static/plugin-art'))).toBe(false);
}, 120_000);

it.each(['', ' ', '\n', 'token\n', 'token\r\n', ' token', 'token ', 'two tokens', 'token\tvalue'])('refuses an empty token or white space: %j', async token => {
  const root = site(token);
  await expect(buildPluginServer(join(root, 'build'), { site: root, chatgpt: true })).rejects.toThrow('must contain only the token');
});

it('serves the Muse server challenge as plain text only when the Muse connector is in', () => {
  const root = site();
  const name = 'a'.repeat(64);
  mkdirSync(join(root, '.well-known/muse-challenge'), { recursive: true });
  writeFileSync(join(root, '.well-known/muse-challenge', name), `muse-challenge=${name}`);
  const matching = vercelRoutes(root, { chatgpt: true, muse: true }).filter(route => new RegExp(route.src).test(`/.well-known/muse-challenge/${name}`));
  expect(matching).toEqual([{ src: '^/\\.well-known/muse-challenge/[a-f0-9]{64}$', headers: { 'Content-Type': 'text/plain' }, continue: true }]);
  for (const path of [`/.well-known/muse-challenge/${name}/x`, '/.well-known/muse-challenge/abc', `/xwell-known/muse-challenge/${name}`]) {
    expect(new RegExp(matching[0].src).test(path), path).toBe(false);
  }
  expect(vercelRoutes(root, { chatgpt: true, muse: false }).some(route => route.src.includes('muse-challenge'))).toBe(false);
});

it('publishes the Muse server challenge of the portal', () => {
  const dir = resolve('public/.well-known/muse-challenge');
  for (const name of readdirSync(dir)) {
    expect(name).toMatch(/^[a-f0-9]{64}$/);
    expect(readFileSync(join(dir, name), 'utf8')).toBe(`muse-challenge=${name}`);
  }
});
