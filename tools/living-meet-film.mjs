// living-meet-film.mjs   Silent films of two characters who meet, in real play: the real page, real taps, a Bot that plays written moves.
//   --url http://127.0.0.1:5646/   --out <folder>   --only beast-paladin,rook-rook,pawn-queen,ogre-guard,queen-queen,mate
//   --stills 0,150,420,700,1100   also whole pictures at true size, so many ms after the contact (below 0: cut out like the film, `-before-`)
//   --query living=1&meet=0   the same films without the meetings   --legal   ask only the rules about every position, no browser
// The page is 1280x800: there one drawn pixel is one pixel of the board. The film is a square round the two, 60 pictures a second,
// each drawn pixel 3x3 (the mate 2x2). The clock of the page is the script's own: the same film each time.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const FRESH = process.env.FRESH ?? decodeURIComponent(new URL('../../..', import.meta.url).pathname).replace(/\/$/, '');
export const TREE = resolve(fileURLToPath(new URL('..', import.meta.url)));
process.env.KD_METAL ??= '1';
export const T = await import(`${FRESH}/runs/thousand/kit/staging.mjs`), { P } = T;
const FPS = 60;

/** White is the player. `line`: the written match. `run`: a number is a wait in ms, 'd4' a tap, 'end' the End turn button, 'bot' the written answer. */
export const FILMS = {
  'beast-paladin': { fen: '2r3k1/1b3pbp/p4np1/1p6/3Sl3/2N2A2/PP3PPP/R2Q2K1 w - - 0 14', line: ['Sd4xe4', 'Rc8-e8'], run: [800, 'd4', 800, 'e4', 3000, 'end', 250, 'bot', 1500] },
  'rook-rook': { fen: '3r2k1/pp3pbp/2n2np1/2R1r3/8/2N2A2/PP3PPP/4QRK1 w - - 0 18', line: ['Rc5xe5', 'Rd8-d7'], run: [800, 'c5', 800, 'e5', 3000, 'end', 250, 'bot', 1500] },
  'pawn-queen': { fen: 'r4rk1/pp3ppp/2n2n2/4q3/3P4/2N2A2/PP3PPP/R2Q1RK1 w - - 0 12', line: ['d4xe5', 'Rf8-e8'], run: [800, 'd4', 800, 'e5', 3000, 'end', 250, 'bot', 1500] },
  'ogre-guard': { fen: 'r2q1rk1/p4pbp/1p3np1/8/3Og3/2N5/PPA2PPP/R2Q1RK1 w - - 0 15', line: ['Od4>e4-f4', 'Rf8-e8'], run: [800, 'd4', 800, 'e4', 3000, 'end', 250, 'bot', 1500] },
  'queen-queen': { fen: 'r4rk1/p4pbp/1pn2np1/1Q2q3/8/2N2A2/PP3PPP/R4RK1 w - - 0 16', line: ['Qb5xe5', 'Ra8-e8'], run: [800, 'b5', 800, 'e5', 3000, 'end', 250, 'bot', 1500] },
  // The Rook gives mate from three squares away. No pawn stands before the king, so his fall is seen whole.
  mate: { fen: '6k1/pb3p1p/1p4pP/q3n3/2r5/2N2A2/PP3PP1/3R1RK1 w - - 0 24', line: ['Rd1-d8'], run: [800, 'd1', 800, 'd8', 1600, 'end', 6000], mate: true },
};

/** Ask the rules: every move is legal and is what the film says it is. */
export async function legal() {
  let bad = 0;
  for (const [name, { fen, line, mate }] of Object.entries(FILMS)) {
    const faults = []; let say = '';
    try {
      const b = await T.build(TREE, { fen, line }), rules = b.game.context, [first] = b.moves, code = b.game.pos.board[first.captures[0] ?? first.shove?.from ?? first.to];
      const pieces = b.game.pos.board.filter(Boolean).length; say = `${pieces} figures, ${line.join(' ')}`;
      if (rules.inCheck(b.game.pos)) faults.push('check before the move');
      if (pieces < 14 || pieces > 24) faults.push('too few or too many figures');
      if (!mate && !(name === 'ogre-guard' ? first.shove && !first.captures.length : first.captures.length === 1)) faults.push('no such blow');
      if (!mate && !code) faults.push('nobody is hit');
      if (!mate && ((first.captures[0] ?? first.shove.to) & 7) <= (first.from & 7)) faults.push('it does not go to the right');
      if (mate && !(rules.inCheck(b.end.pos) && !T.describeMoves(b.end).length)) faults.push('no mate');
      if (mate) { const king = b.end.pos.board.indexOf(b.game.pos.board[T.SQ('g8')]); if (Math.max(Math.abs((king & 7) - (first.to & 7)), Math.abs((king >> 3) - (first.to >> 3))) < 2) faults.push('the winner stands beside the king'); }
    } catch (error) { faults.push(error.message.slice(0, 300)); }
    bad += faults.length; console.log(faults.length ? 'BAD ' : 'ok  ', name, say, faults.join('; '));
  }
  return bad;
}

// A dev page has animations of the browser too. They follow the same clock.
export const sync = page => page.evaluate(() => {
  const now = performance.now(), map = globalThis.__kdAnimSync ??= new WeakMap();
  for (const one of document.getAnimations()) {
    let s = map.get(one);
    if (!s) { if (one.playState !== 'running') continue; map.set(one, s = now - (Number(one.currentTime) || 0) / (one.playbackRate || 1)); one.pause(); }
    if (one.playState === 'finished') continue;
    const t = (now - s) * (one.playbackRate || 1), end = one.effect?.getComputedTiming?.().endTime;
    if (Number.isFinite(end) && t >= end) { try { one.finish(); } catch { /* an endless one */ } } else one.currentTime = t;
  }
});
/** The moment of the board: `contact` once a blow has landed (or a mated king falls), and the meeting that plays. */
export const moment = page => page.evaluate(() => {
  const { pixels } = globalThis.__kdPaperBoard?.scene ?? {}, figures = [...pixels?.figures ?? []], m = pixels?.meeting;
  return { now: performance.now(), t: m?.t, story: m?.story, contact: m?.t >= 0 || figures.some(f => f.swing?.landed) || figures.some(f => f.act?.kind === 'fall') };
});

/** Open a match from Home and wait until its figures live. Every action that the board plays is timed in game ms (`__turns`). */
export async function openMatch(browser, { url, query = 'living=1', save, bot = [], view = { width: 1280, height: 800, dpr: 1 }, asked }) {
  const { context, page, tele } = await P.openPage(browser, { ...view, save, storage: { 'kingdown.board-style': 'pixel' } }), open = new Set();
  page.on('request', r => { asked?.push(r.url()); open.add(r); });
  for (const type of ['requestfinished', 'requestfailed']) page.on(type, r => open.delete(r));
  await T.scriptBot(context, bot);
  // The page of a dev server can load itself a second time after a change of the code.
  for (let go = 1; ; go++) try {
    await page.goto(`${url}next.html${query ? `?${query}` : ''}`);
    await T.loadUntil(page, () => !!document.querySelector('.home-resume'), null, { maxMs: 60000 }); await P.pressSelector(page, '.home-resume', { touch: !!view.touch });
    await T.loadUntil(page, () => !!globalThis.__kdPaperBoard?.scene.pixels, null, { maxMs: 60000 });
    break;
  } catch (error) { if (go > 2 || !/navigation|destroyed/.test(error.message)) throw error; await page.waitForTimeout(1500); if (asked) asked.length = 0; }
  await page.evaluate(() => {
    const { board } = globalThis.__kdPaperBoard, play = board.play; globalThis.__turns = [];
    board.play = function (action, ...rest) { const start = performance.now(), done = play.call(this, action, ...rest); done.then(r => globalThis.__turns.push({ what: action.kind ?? `${action.from}-${action.to}`, ms: Math.round(performance.now() - start), skipped: r.skipped }), () => {}); return done; };
  });
  const living = !/living=0/.test(query), read = () => lives(page);
  for (let i = 0, still = 0; i < 160; i++) {
    await P.advance(page, 100); await page.waitForTimeout(60);
    const r = await read(); still = open.size || living && r.living < r.all ? 0 : still + 1;
    if (i > 25 && still > 6) break;
  }
  return { context, page, tele };
}
export const lives = page => page.evaluate(() => { const { pixels } = globalThis.__kdPaperBoard.scene, all = [...pixels.figures]; return { all: all.length, living: all.filter(f => f.player).length, zoom: pixels.zoom }; });

async function film(browser, name, a) {
  const { fen, line, run, mate } = FILMS[name], { save, bot, moves: [first] } = await T.build(TREE, { fen, line }), scale = mate ? 2 : 3, side = 1080 / scale;
  const { context, page, tele } = await openMatch(browser, { url: a.url, query: a.query, save, bot }), at = await lives(page);
  if (at.zoom % 1) throw new Error(`a drawn pixel is ${at.zoom} pixels here: this film would not be sharp`);
  // The square round the two: both in it, and room on the right for what flies.
  const [from, to] = mate ? [first.to, T.SQ('g8')] : [first.from, first.shove?.to ?? first.captures[0]];
  const [p, q, n] = await page.evaluate(list => list.map(s => globalThis.__kdPaperBoard.screenOf(s, 0)), [from, to, to ^ 1]), square = Math.abs(n.x - q.x);
  const x = Math.max((p.x + q.x) / 2, q.x + 1.35 * square - side / 2), y = (p.y + q.y) / 2 - .35 * square;
  const clip = { x: Math.round(Math.min(1280 - side, Math.max(0, x - side / 2))), y: Math.round(Math.min(800 - side, Math.max(0, y - side / 2))), width: side, height: side };
  const dir = `${a.out}/.${name}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
  const picture = i => `${dir}/${String(i).padStart(4, '0')}.png`, stills = (a.stills ? a.stills.split(',').map(Number) : []).sort((m, k) => m - k);
  let shots = 0, armed = false, contact, story; const later = stills.filter(ms => ms >= 0);
  const record = async ms => {
    for (let t = 0; t < ms - 1; t += 1000 / FPS) {
      await T.botReady(page); await page.clock.runFor(Math.round((shots + 1) * 1000 / FPS) - Math.round(shots * 1000 / FPS)); await sync(page);
      await page.screenshot({ path: picture(shots++), clip, animations: 'allow' });
      if (!armed) continue;
      const m = await moment(page); story ??= m.story;
      if (contact === undefined && m.contact) contact = { now: m.now, shot: shots - 1 };
      while (contact && later.length && m.now - contact.now >= later[0] - 1) await page.screenshot({ path: `${a.out}/${name}-still-${later.shift()}.png`, animations: 'allow' });
    }
  };
  for (const [i, step] of run.entries()) {
    if (typeof step === 'number') await record(step);
    else if (step === 'end') await P.pressButton(page, /^End turn/i);
    else if (step === 'bot') { armed = false; await T.reply(page); }
    else { await P.tapSquare(page, T.SQ(step)); armed = typeof run[i - 2] === 'string'; }
  }
  if (contact) for (const ms of stills.filter(ms => ms < 0)) { const shot = Math.max(0, contact.shot + Math.round(ms * FPS / 1000)); copyFileSync(picture(shot), `${a.out}/${name}-before-${-ms}.png`); }
  const file = `${a.out}/${name}.mp4`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${dir}/%04d.png`, '-vf', `scale=iw*${scale}:ih*${scale}:flags=neighbor`, '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
  const turns = await page.evaluate(() => globalThis.__turns), played = await T.botPlayed(page), errors = [...tele.pageErrors];
  console.log(`${file}: ${(shots / FPS).toFixed(1)} s, ${at.living} of ${at.all} living, turn ${turns.map(t => `${t.what} ${t.ms} ms`).join(', ') || 'not timed'}, story ${story ?? '-'}, contact at ${contact ? (contact.shot / FPS).toFixed(2) + ' s' : 'NOT SEEN'}, the Bot played ${played.join(' ') || 'nothing'}, errors ${errors.length} ${errors[0] ?? ''}`);
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
  await context.close();
  return errors.length + Number(!contact);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values: a } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5646/' }, out: { type: 'string' }, only: { type: 'string', default: Object.keys(FILMS).join(',') }, stills: { type: 'string', default: '' }, query: { type: 'string', default: 'living=1' }, legal: { type: 'boolean', default: false } } });
  if (a.legal) process.exit(await legal() ? 1 : 0);
  if (!a.out) throw new Error('--out <folder>');
  mkdirSync(a.out, { recursive: true });
  const browser = await P.launch(); let bad = 0;
  try { for (const name of a.only.split(',')) bad += await film(browser, name, a); } finally { await browser.close(); }
  process.exit(bad ? 1 : 0);
}
