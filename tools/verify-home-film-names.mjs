// Home on a phone with a game in progress (next.html), with motion on. The intro film paints the name of each piece
// along the top edge of its square frame, and the top buttons lie over that edge. So the film sits smaller on the foot
// of the art box while it shows a name, and has the whole box again before it gives way to the still.
// At 320x568, 360x640 and 390x844, at each 0.5 s of the film time while a name shows (0.5 s to 20.9 s):
// 1. Box: no top button covers the band of the names. The band is lines 39 to 122 and columns 337 to 744 of the 1080
//    lines of the film; the check maps it through the box of the film on the screen.
// 2. Ink: with the top bar hidden, no dark pixel (the ink of a name) is in the box of a top button.
// 3. The Continue card stays whole on the screen.
// Then the film plays from 20.4 s to its end in real time:
// 4. From 21.5 s the film has the box of the art, so the still takes its place with no jump; the still and the logo
//    have the boxes that they have on a Home that shows no film.
// A tablet in portrait and a desktop window have no top button over a name: there the film keeps its whole box.
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';

const PHONES = [[320, 568], [360, 640], [390, 844]], OTHERS = [[820, 1180], [1440, 900]];
const NAME = { top: 39 / 1080, left: 337 / 1080, right: 744 / 1080 };
const NAMES_GONE = 21, FRAME_FULL = 21.5;
const times = [...Array.from({ length: 41 }, (_, i) => .5 + i * .5), 20.9];
const save = JSON.stringify({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', rules: { kings: [null, null], hands: [[], []] }, pace: 'normal' });
const faults = [], say = line => console.log(line);
const fault = line => { faults.push(line); say(`FAULT ${line}`); };
const near = (a, b, by = .75) => a.every((n, i) => Math.abs(n - b[i]) <= by);

const browser = await launch();
/** Home with a game in progress. `reducedMotion: 'reduce'` shows the still and no film. */
async function open([width, height], options = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', ...options });
  await context.addInitScript(save => { localStorage.setItem('kingdown.solo-launch-seen', '1'); if (!localStorage.getItem('kingdown.save')) localStorage.setItem('kingdown.save', save); }, save);
  const page = await context.newPage(); page.setDefaultTimeout(30000);
  const errors = trapErrors(page);
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.waitForSelector('.play-home[data-state="saved"] .home-art');
  return { context, page, errors };
}
const boxes = page => page.evaluate(() => {
  const box = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const art = document.querySelector('.home-art'), video = art.querySelector('video');
  return {
    frame: art.dataset.frame, settled: art.classList.contains('home-art-settled'), time: video.currentTime, scale: getComputedStyle(video).scale,
    art: box(art), video: box(video), still: box(art.querySelector('img')), logo: box(document.querySelector('.home-logo')), card: box(document.querySelector('.home-resume')),
    buttons: [...document.querySelectorAll('.home-top-btn')].filter(b => !b.hidden).map(b => ({ name: b.textContent.trim() || b.getAttribute('aria-label'), box: box(b) })),
  };
});
/** The film stands at `time` s, paused, and the page has drawn it. */
const setTime = (page, time) => page.evaluate(async time => {
  const video = document.querySelector('.home-art video');
  video.pause();
  const done = new Promise(ok => video.addEventListener('seeked', ok, { once: true }));
  video.currentTime = time; await done;
  await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
}, time);
/** The band of the names on the screen: the film covers its box from the top edge. */
function nameBand({ video: [left, top, right, bottom] }) {
  const side = Math.max(right - left, bottom - top), x = (left + right) / 2 - side / 2;
  return { top: top + NAME.top * side, left: x + NAME.left * side, right: x + NAME.right * side };
}
/** The dark pixels of the page in each box, with the top bar hidden: the ink of a name is near black, the paper is light. */
async function inkIn(page, list) {
  await page.evaluate(() => { document.querySelector('.home-topbar').style.visibility = 'hidden'; });
  const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  await page.evaluate(() => { document.querySelector('.home-topbar').style.visibility = ''; });
  return list.map(([left, top, right, bottom]) => {
    let ink = 0;
    for (let y = Math.round(top); y < Math.round(bottom); y++) for (let x = Math.round(left); x < Math.round(right); x++) {
      const i = (y * info.width + x) * info.channels;
      if (data[i] + data[i + 1] + data[i + 2] < 300) ink++;
    }
    return ink;
  });
}

async function phone(size) {
  const at = `${size[0]}x${size[1]}`;
  // The boxes of the still and the logo on a Home that shows no film.
  const quiet = await open(size, { reducedMotion: 'reduce' });
  await quiet.page.waitForSelector('.home-art.home-art-still');
  const plain = await boxes(quiet.page);
  await quiet.context.close();

  const { context, page, errors } = await open(size);
  await page.waitForSelector('.home-art video[data-ready]');
  const first = await boxes(page);
  assert.equal(first.frame, 'square', `${at}: Home with a game in progress shows the square film (another frame needs its own name band in this check)`);
  assert.ok(first.buttons.length >= 2, `${at}: the top buttons are on the page`);
  let covered = 0, inked = 0, least = Infinity;
  for (const time of times) {
    await setTime(page, time);
    const now = await boxes(page), band = nameBand(now);
    for (const button of now.buttons) {
      const [left, , right, bottom] = button.box;
      if (left < band.right && right > band.left) least = Math.min(least, band.top - bottom);
      if (left < band.right && right > band.left && bottom > band.top) { covered++; fault(`${at} at ${time} s: "${button.name}" (lower edge ${bottom.toFixed(1)}) covers the piece names (top ${band.top.toFixed(1)})`); }
    }
    if (time <= 20.6) (await inkIn(page, now.buttons.map(b => b.box))).forEach((ink, i) => { if (ink) { inked++; fault(`${at} at ${time} s: ${ink} dark pixels of the film are under "${now.buttons[i].name}"`); } });
    if (!(now.card[1] >= 0 && now.card[3] <= size[1] && now.card[0] >= 0 && now.card[2] <= size[0])) fault(`${at} at ${time} s: the Continue card is not whole on the screen (${now.card.map(n => n.toFixed(1))})`);
    if (time === 9.5) await shot(page, `names-${at}`);
  }
  say(`${at}: ${times.length} film times, ${covered} with a covered name, ${inked} with ink under a button; the names start ${least.toFixed(1)} px below the buttons at the least`);

  // Real time from 20.4 s: the film grows with the painting, and the still takes its place.
  await setTime(page, 20.4);
  const run = await page.evaluate(() => new Promise(done => {
    const art = document.querySelector('.home-art'), video = art.querySelector('video'), seen = [];
    const box = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
    const frame = () => {
      seen.push({ time: video.currentTime, video: box(video), art: box(art), settled: art.classList.contains('home-art-settled') });
      if (seen.at(-1).settled || seen.length > 600) done(seen); else requestAnimationFrame(frame);
    };
    void video.play(); frame();
  }));
  assert.ok(run.at(-1).settled, `${at}: the film ends and the still takes its place`);
  const late = run.filter(s => s.time >= FRAME_FULL);
  assert.ok(late.length > 10 && run.some(s => s.time > NAMES_GONE && s.time < FRAME_FULL), `${at}: the run has frames while the painting grows and after it (${run.length} frames, ${late.length} after ${FRAME_FULL} s)`);
  const off = late.find(s => !near(s.video, s.art));
  if (off) fault(`${at} at ${off.time.toFixed(2)} s: the film (${off.video.map(n => n.toFixed(1))}) has not the box of the art (${off.art.map(n => n.toFixed(1))}): the still would jump`);
  // No step back and no jump while it grows: the top edge of the film only rises, by less than a third of its way in one frame.
  const tops = run.map(s => s.video[1]), way = Math.max(...tops) - Math.min(...tops);
  tops.forEach((top, i) => { if (i && (top > tops[i - 1] + .01 || tops[i - 1] - top > Math.max(2, way / 3))) fault(`${at} at ${run[i].time.toFixed(2)} s: the top edge of the film moves from ${tops[i - 1].toFixed(1)} to ${top.toFixed(1)} in one frame`); });
  await page.waitForFunction(() => !document.querySelector('.home-art video').hasAttribute('src'));
  const end = await boxes(page);
  for (const part of ['art', 'still', 'logo', 'card']) if (!near(end[part], plain[part], .5)) fault(`${at}: after the film the ${part} is at ${end[part].map(n => n.toFixed(1))}; on a Home with no film it is at ${plain[part].map(n => n.toFixed(1))}`);
  if (end.scale !== 'none') fault(`${at}: after the film the film layer keeps the scale ${end.scale}`);
  await shot(page, `still-${at}`);
  assertNoErrors(errors);
  await context.close();
}

/** No top button is over a name: the film keeps its whole box. */
async function other(size) {
  const at = `${size[0]}x${size[1]}`, { context, page, errors } = await open(size);
  await page.waitForSelector('.home-art video[data-ready]');
  for (const time of [3.5, 9.5, 20.5]) {
    await setTime(page, time);
    const now = await boxes(page);
    if (now.scale !== 'none') fault(`${at} at ${time} s: the film is small (scale ${now.scale}) with no top button over a name`);
  }
  assertNoErrors(errors);
  await context.close();
}

try {
  for (const size of PHONES) await phone(size);
  for (const size of OTHERS) await other(size);
} finally { await browser.close(); }
assert.equal(faults.length, 0, `${faults.length} fault(s):\n  ${faults.join('\n  ')}`);
say('ok home-film-names: on a phone with a game in progress no top button covers a piece name of the Home film, and the film gives way to the still with no jump');
