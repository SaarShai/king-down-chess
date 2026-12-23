import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { keepLoaded, keepLoadedOnControl, loadedFiles } from './keep-loaded';

it('asks again only for same-origin files of the kept folders, once each and with no query', () => {
  const o = 'https://kingdown.dev';
  expect(loadedFiles([
    `${o}/assets/Landscape-CF7CtZUZ.js`, `${o}/assets/Landscape-CF7CtZUZ.js`, `${o}/ui/papercraft/crossing.webp`, `${o}/audio/cast/pawn-tap-1.mp3`,
    `${o}/moments/painted.json`, `${o}/character-runtime/parts/pawn.white.json`,
    `${o}/api/status`, `${o}/api/assets/x.js`, `${o}/assets/x-AAAA1111.js?v=2`, `${o}/next.html`, 'https://other.example/assets/x-AAAA1111.js', 'not a url',
  ], o)).toEqual([`${o}/assets/Landscape-CF7CtZUZ.js`, `${o}/ui/papercraft/crossing.webp`, `${o}/audio/cast/pawn-tap-1.mp3`, `${o}/moments/painted.json`, `${o}/character-runtime/parts/pawn.white.json`]);
});

it('asks three at a time, and a miss does not stop the others', async () => {
  let open = 0, most = 0;
  const asked: string[] = [];
  await keepLoaded(['a', 'b', 'c', 'd', 'e', 'f', 'g'], async url => {
    asked.push(url); most = Math.max(most, ++open);
    await new Promise(done => setTimeout(done, 5));
    open--;
    if (url === 'b') throw new TypeError('not in the browser cache');
  });
  expect(asked.sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  expect(most).toBe(3);
});

it('reads only the browser cache, so a miss never goes to the host', () => {
  expect(readFileSync('src/interface/keep-loaded.ts', 'utf8')).toContain("fetch(url, { cache: 'only-if-cached', mode: 'same-origin'");
});

it('warms up only a page that began with no worker, and only once', () => {
  const listen = vi.fn();
  keepLoadedOnControl({ controller: {} as ServiceWorker, addEventListener: listen });
  expect(listen).not.toHaveBeenCalled();
  keepLoadedOnControl({ controller: null, addEventListener: listen });
  expect(listen).toHaveBeenCalledExactlyOnceWith('controllerchange', expect.any(Function), { once: true });
});
