import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { phoneHome, PHONE_LINEUP, PLACES, TALL } from './homes.ts';

const css = readFileSync(new URL('./hall.css', import.meta.url), 'utf8');
const button = (key, [x, y, w, h], word = '') =>
  `<button data-stone="${key}" style="--x:${x}px;--y:${y}px;--w:${w}px;--h:${h}px">${word}</button>`;

test('phone Home leaves 44 CSS pixels for each stone, keeps its words in place and separates the targets', async () => {
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    for (const { stones } of [phoneHome('a'), PHONE_LINEUP]) {
      const keys = Object.entries(stones).map(([key, { at, word }]) => button(key, at, word ? '<span class="hall-word"></span>' : '')).join('');
      await page.setContent(`<main class="play-home" data-hall="phone-a" data-phone>${keys}</main>`);
      await page.addStyleTag({ content: css });
      for (const [width, height] of [[360, 640], [375, 667], [390, 664], [375, 812]]) {
        const k = height / (height === 812 ? 1266 : 1174), top = height === 812 ? 0 : -56;
        await page.setViewportSize({ width, height });
        await page.evaluate(({ k, top }) => {
          document.documentElement.dataset.hallFit = '';
          document.documentElement.style.cssText = `--hall-k:${k};--hall-x:0px;--hall-y:${top}px`;
        }, { k, top });
        for (const [key, { at, word }] of Object.entries(stones)) {
          const stone = page.locator('[data-stone=' + key + ']'), box = await stone.boundingBox();
          assert.ok(Math.min(box.width, box.height) >= 44, key + ' at ' + height);
          if (word) assert.ok(Math.abs((await stone.locator('.hall-word').boundingBox()).y - (top + at[1]) * k) < .1);
          assert.ok(await stone.evaluate(node => {
            const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
            const hit = (x, y) => node.contains(document.elementFromPoint(x, y));
            return [top + .6, bottom - .6].every(y => hit(left + width / 2, y))
              && [left + .6, right - .6].every(x => hit(x, top + height / 2));
          }), key + ' loses an edge at ' + height);
        }
      }
    }
  } finally { await browser.close(); }
});

test('Continue covers Play at fractional zoom from the first paint through a press and loading', async () => {
  const { default: sharp } = await import('sharp');
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const k = 900 / TALL;
    for (const [name, light] of [['a', 0xd0], ['f', 0x8d]]) {
      const { folder, sheet, stones, low } = PLACES[name], [x, top] = stones.play.at;
      const paint = file => 'url(data:image/webp;base64,' + readFileSync('public' + folder + file + '.webp').toString('base64') + ')';
      const word = `<span class="hall-word" data-down style="--at:-${x}px -${top}px;--down:-${x}px -${TALL + top - low}px"></span>`;
      await page.setContent(`<html data-look="pixel" data-home-place="${name}" data-first="saved" data-hall-first data-hall-soft data-hall-fit
        style="--hall-k:${k};--hall-x:0px;--hall-y:0px;--place:${paint('hall')};--place-words:${paint('words')};--place-low:${paint('down')};--sheet:${sheet}px">
        <body><div id="app"></div><div id="browser-support" hidden></div></body></html>`);
      for (const path of ['../title/opening.css', '../../pixel/opening.css']) {
        await page.addStyleTag({ content: readFileSync(new URL(path, import.meta.url), 'utf8') });
      }
      // The tail of the old y is darker than either floor here (#d0b799 on Eclipse, #8d95ba on Sky).
      const floor = async () => {
        const shot = await page.screenshot({ clip: { x: Math.round(385 * k), y: Math.round(731 * k), width: 42, height: 11 } });
        const red = await sharp(shot).extractChannel('red').raw().toBuffer();
        assert.ok(red.every(value => value >= light), name + ' shows the tail of Play');
      };
      await floor();
      await page.addStyleTag({ content: css });
      await page.locator('#app').evaluate((node, markup) => {
        node.innerHTML = markup;
        document.documentElement.removeAttribute('data-hall-first');
      }, `<main class="play-home" data-hall="${name}">${button('play', stones.play.at, word)}</main>`);
      await floor();
      await page.locator('button').hover(); await page.mouse.down(); await floor(); await page.mouse.up();
      await page.locator('button').evaluate(node => node.setAttribute('aria-busy', 'true')); await floor();
    }
  } finally { await browser.close(); }
});

test('Continue covers the tail and shadow of Play beyond the stone, without enlarging the button', async () => {
  const { default: sharp } = await import('sharp');
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ viewport: { width: 718, height: 937 } });
    const paint = name => 'url(data:image/webp;base64,' + readFileSync(new URL('../../../../public/ui/lands/home/b/' + name + '.webp', import.meta.url)).toString('base64') + ')';
    await page.setContent(`<body style="margin:0"><main class="play-home" data-hall="b" style="--place:${paint('hall')};--place-words:${paint('words')};--sheet:1081px">
      <button data-stone="play" style="--x:180px;--y:668px;--w:358px;--h:90px"><span class="hall-word" style="--at:-180px -668px"></span></button></main>`);
    await page.addStyleTag({ content: css });
    assert.equal((await page.locator('button').boundingBox()).height, 90);
    const water = await sharp(await page.screenshot()).extract({ left: 405, top: 758, width: 1, height: 6 }).removeAlpha().raw().toBuffer();
    for (let i = 0; i < water.length; i += 3) {
      assert.ok(water[i] < water[i + 2] && water[i + 2] > 75, 'expected blue water at row ' + (758 + i / 3));
    }
  } finally { await browser.close(); }
});

test('each wide Home paints the approved sides around its live centre and leaves them off phones', async () => {
  const { default: sharp } = await import('sharp');
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const requests = [];
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname;
      requests.push(file);
      return route.fulfill({ path: 'public' + file });
    });
    await page.setContent(`<base href="http://localhost/"><main class="play-home" data-hall="phone-a" data-phone data-soft style="--place:none;--around:none"><i class="hall-around"></i></main>`);
    await page.evaluate(() => {
      document.documentElement.dataset.hallFit = '';
      document.documentElement.style.cssText = '--hall-k:1;--hall-x:601px;--hall-y:72px;--hall-w:1920px;--hall-h:1080px';
    });
    await page.addStyleTag({ content: css });
    const sides = () => page.locator('i').evaluate(el => getComputedStyle(el).backgroundImage);
    assert.equal((await sides()).includes('monitor.webp'), false);
    assert.deepEqual(requests, []);
    for (const name of 'abcdef') {
      const file = '/ui/lands/home/' + name + '/monitor.webp';
      await page.locator('main').evaluate((el, name) => { el.removeAttribute('data-phone'); el.dataset.hall = name; }, name);
      assert.ok((await sides()).includes(file), name);
      const wide = sharp('public' + file);
      for (const x of [0, 717]) {
        const edge = (picture, left, top) => picture.extract({ left, top, width: 1, height: 937 }).removeAlpha().raw().toBuffer();
        assert.deepEqual(await edge(wide.clone(), 601 + x, 72), await edge(sharp('public/ui/lands/home/' + name + '/hall.webp'), x, 0));
      }
    }
  } finally { await browser.close(); }
});

test('Continue covers the tail and shadow of Play beyond the stone, without enlarging the button', async () => {
  const { default: sharp } = await import('sharp');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 718, height: 937 } });
    const paint = name => 'url(data:image/webp;base64,' + readFileSync(new URL('../../../../public/ui/lands/home/b/' + name + '.webp', import.meta.url)).toString('base64') + ')';
    await page.setContent(`<body style="margin:0"><main class="play-home" data-hall="b" style="--place:${paint('hall')};--place-words:${paint('words')};--sheet:1081px">
      <button data-stone="play" style="--x:180px;--y:668px;--w:358px;--h:90px"><span class="hall-word" style="--at:-180px -668px"></span></button></main>`);
    await page.addStyleTag({ content: readFileSync(new URL('./hall.css', import.meta.url), 'utf8') });
    assert.equal((await page.locator('button').boundingBox()).height, 90);
    const water = await sharp(await page.screenshot()).extract({ left: 405, top: 758, width: 1, height: 6 }).removeAlpha().raw().toBuffer();
    for (let i = 0; i < water.length; i += 3) {
      assert.ok(water[i] < water[i + 2] && water[i + 2] > 75, 'expected blue water at row ' + (758 + i / 3));
    }
  } finally { await browser.close(); }
});
