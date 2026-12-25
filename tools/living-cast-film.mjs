// living-cast-film.mjs   Silent films of real play with the living figures: the real page, real taps, and a Bot that plays written moves.
//   --url http://127.0.0.1:5614/   --out <folder>   --only beast,paladin,quiet   --today   the same films without them, for a comparison
// The page is 1280x800. There one drawn pixel is one pixel of the board, and the picture is made twice as large without smoothing.
// So a pixel of a figure is 2x2 pixels of the film. The clock of the page is the script's own: the same film each time.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
const FRESH = process.env.FRESH ?? decodeURIComponent(new URL('../../..', import.meta.url).pathname).replace(/\/$/, ''), TREE = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/\/$/, '');
process.env.KD_METAL ??= '1';
const T = await import(`${FRESH}/runs/thousand/kit/staging.mjs`), { P } = T;
const { values: a } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5614/' }, out: { type: 'string' }, only: { type: 'string', default: 'beast,paladin,quiet' }, today: { type: 'boolean', default: false } } });
if (!a.out) throw new Error('--out <folder>');
const FPS = 30, SIDE = 720, king = (king, power) => ({ king, power });
/** Each number is a wait in ms, 'd4' a tap on a square, 'end' the End turn button, 'bot' the written answer. */
const FILMS = {
  // Three captures in one turn, the King answers, and a Bishop gives check.
  beast: { fen: 'r2q1rk1/1b3pbp/p2p1n2/1p2p3/3S4/1P3A2/P1PQ1PPP/R1B1K2R w - - 0 14', line: ['Sd4xe5xf6xg7', 'Kg8xg7', 'Bc1-b2'],
    run: [900, 'd4', 700, 'e5', 1500, 'f6', 1500, 'g7', 1900, 'end', 250, 'bot', 2300, 'c1', 600, 'b2', 2100] },
  // He takes the Queen with him. The Bot's Bishop answers, and a Pawn has the last word.
  paladin: { fen: 'r4rk1/1b1n1pbp/p2p1np1/1p2p3/L4q2/2N1PA2/PP1Q1PPP/R3K2R w - - 0 15', line: ['La4xf4', 'Bb7xf3', 'g2xf3'],
    run: [900, 'a4', 800, 'f4', 3900, 'end', 250, 'bot', 2700, 'g2', 600, 'f3', 2300] },
  // Nobody plays.
  quiet: { fen: 'qkarbgso/pppppppp/8/8/8/8/PPPPPPPP/QKARBGSO w - - 0 5', kings: [king('Flame', 'Haste'), king('Frost', 'IceWall')], line: [], run: [15000] },
};
// A dev page has animations of the browser too. They follow the same clock.
const sync = page => page.evaluate(() => {
  const now = performance.now(), map = globalThis.__kdAnimSync ??= new WeakMap();
  for (const one of document.getAnimations()) {
    let s = map.get(one);
    if (!s) { if (one.playState !== 'running') continue; map.set(one, s = now - (Number(one.currentTime) || 0) / (one.playbackRate || 1)); one.pause(); }
    if (one.playState === 'finished') continue;
    const t = (now - s) * (one.playbackRate || 1), end = one.effect?.getComputedTiming?.().endTime;
    if (Number.isFinite(end) && t >= end) { try { one.finish(); } catch { /* an endless one */ } } else one.currentTime = t;
  }
});

mkdirSync(a.out, { recursive: true });
const browser = await P.launch(); let bad = 0;
try {
  for (const name of a.only.split(',')) {
    const { fen, kings = null, line, run } = FILMS[name], { save, bot } = await T.build(TREE, { fen, kings, line });
    const { context, page, tele } = await P.openPage(browser, { width: 1280, height: 800, dpr: 1, save, storage: { 'kingdown.board-style': 'pixel' } });
    await T.scriptBot(context, bot);
    // The page of a dev server can load itself a second time after a change of the code.
    for (let go = 1; ; go++) try {
      await page.goto(`${a.url}next.html${a.today ? '?living=0' : '?living=1'}`);
      await T.loadUntil(page, () => !!document.querySelector('.home-resume')); await P.pressSelector(page, '.home-resume');
      await T.loadUntil(page, () => !!globalThis.__kdPaperBoard?.scene.pixels, null, { maxMs: 60000 });
      break;
    } catch (error) { if (go > 2 || !/navigation|destroyed/.test(error.message)) throw error; await page.waitForTimeout(1500); }
    const read = () => page.evaluate(() => { const { pixels } = globalThis.__kdPaperBoard.scene, all = [...pixels.figures], { x, y, width, height } = document.querySelector('.play-board-host canvas').getBoundingClientRect(); return { all: all.length, living: all.filter(f => f.player).length, zoom: pixels.zoom, x, y, width, height }; });
    for (let i = 0; i < 80; i++) { await P.advance(page, 100); await page.waitForTimeout(80); const r = await read(); if (i > 25 && (a.today || r.living === r.all)) break; }
    const at = await read(), clip = { x: Math.max(0, Math.round(at.x + at.width / 2 - SIDE / 2)), y: Math.max(0, Math.min(800 - SIDE, Math.round(at.y + at.height / 2 - SIDE / 2))), width: SIDE, height: SIDE };
    if (at.zoom % 1) throw new Error(`a drawn pixel is ${at.zoom} pixels here: this film would not be sharp`);
    const dir = `${a.out}/.${name}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
    let shots = 0;
    const record = async ms => { for (let t = 0; t < ms - 1; t += 1000 / FPS) { await T.botReady(page); await page.clock.runFor(Math.round((shots + 1) * 1000 / FPS) - Math.round(shots * 1000 / FPS)); await sync(page); await page.screenshot({ path: `${dir}/${String(shots++).padStart(4, '0')}.png`, clip, animations: 'allow' }); } };
    for (const step of run) {
      if (typeof step === 'number') await record(step);
      else if (step === 'end') await P.pressButton(page, /^End turn/i);
      else if (step === 'bot') await T.reply(page);
      else await P.tapSquare(page, T.SQ(step));
    }
    const played = await T.botPlayed(page), wrong = line.length ? await page.evaluate(() => JSON.stringify(__kdPaperBoard.scene.pixels && [...__kdPaperBoard.scene.pixels.figures].filter(f => f.square >= 0).length)) : '';
    const file = `${a.out}/game-${name}${a.today ? '-today' : ''}.mp4`;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${dir}/%04d.png`, '-vf', 'scale=iw*2:ih*2:flags=neighbor', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
    const errors = [...tele.pageErrors]; bad += errors.length;
    console.log(`${file}: ${(shots / FPS).toFixed(1)} s, ${at.living} of ${at.all} living, zoom ${at.zoom}, the Bot played ${played.join(' ') || 'nothing'}, ${wrong} figures at the end, errors ${errors.length} ${errors[0] ?? ''}`);
    if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
    await context.close();
  }
} finally { await browser.close(); }
process.exit(bad ? 1 : 0);
