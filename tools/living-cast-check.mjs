// living-cast-check.mjs   A short written match on the real page, with the living figures (?living=1) and without them.
//   --url http://127.0.0.1:5614/   --view phone|desk|both   --engine chromium|webkit   --out <folder>
//   --film 1,5   also strips of neighbouring pictures of these turns (counted from 1), 33 ms apart
//   --fail lost|late   the sheets never come, or come 5 s late: the match must go on with the still figures
// It counts page errors and requests, compares the length of every turn and where every figure stands after it.
// The clock of the page is the script's own, so the times are the game's and not this machine's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
const FRESH = process.env.FRESH ?? '/Users/za/Documents/king down (fresh)', TREE = new URL('..', import.meta.url).pathname.split('/').map(decodeURIComponent).join('/').replace(/\/$/, '');
process.env.KD_METAL ??= '1';
const T = await import(`${FRESH}/runs/thousand/kit/staging.mjs`), { P } = T;
const { values: a } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5614/' }, view: { type: 'string', default: 'both' }, engine: { type: 'string', default: 'chromium' }, out: { type: 'string', default: '/tmp/living-cast' }, film: { type: 'string', default: '' }, fail: { type: 'string', default: '' }, only: { type: 'string', default: '' } } });
export const FEN = 'l3k1q1/6p1/1r3p2/s3p3/3S4/N7/PP1L2OP/R3K2R w KQ - 0 9';
export const LINE = ['Sd4xe5xf6', 'g7xf6', 'Ld2-d5', 'Sa5-b4', 'Ld5xg8', 'Sb4xa3xa2xa1', 'Ke1-e2', 'La8xg2', 'Rh1-f1', 'Rb6xb2'];
const VIEWS = { phone: { width: 390, height: 844, dpr: 2, touch: true }, desk: { width: 1280, height: 800, dpr: 1 } };
const SHEET = /\/(?:cast\/sheets\/|cast\/(?:clips|load)|PixelCast)|\/assets\/(?:PixelCast|pawn|knight|bishop|rook|queen|guard|archer|maester|ogre|beast|paladin|king-\w+)-[\w-]+\.(?:png|js)/;
mkdirSync(a.out, { recursive: true });

const { save, moves } = await T.build(TREE, { fen: FEN, line: LINE }), E = await T.loadEngine(TREE);
const game = new E.Game(undefined, save.rules); game.load(game.context.fromFen(FEN));
const plies = moves.map(m => { const before = structuredClone(game.pos); game.play(m.move); return { lan: m.lan, move: m.move, before, after: structuredClone(game.pos) }; });

async function match(browser, view, on) {
  const { context, page, tele } = await P.openPage(browser, { ...VIEWS[view], save, storage: { 'kingdown.board-style': 'pixel' } }), asked = [];
  page.on('request', r => { if (SHEET.test(r.url())) asked.push(r.url()); });
  if (a.fail) await page.route(/cast\/sheets\/[\w-]+\.png(?!\?)|\/assets\/(?:pawn|queen|beast|paladin|archer|king-\w+)-[\w-]+\.png/, async route => { if (a.fail === 'lost') return route.abort(); await new Promise(r => setTimeout(r, 5000)); return route.continue().catch(() => {}); });
  await page.goto(`${a.url}next.html${on ? '?living=1' : ''}`);
  await T.loadUntil(page, () => !!document.querySelector('.home-resume')); await P.pressSelector(page, '.home-resume', { touch: !!VIEWS[view].touch });
  await T.loadUntil(page, () => !!globalThis.__kdPaperBoard?.scene.pixels, null, { maxMs: 60000 });
  await P.advance(page, 2500); await page.waitForTimeout(600); await P.advance(page, 1500);
  const lives = () => page.evaluate(() => { const f = [...globalThis.__kdPaperBoard.scene.pixels.figures]; return { all: f.length, living: f.filter(x => x.player).length, who: [...new Set(f.filter(x => x.player).map(x => x.castName))] }; });
  if (on && !a.fail) for (let i = 0, last = -1; i < 60; i++) { const n = (await lives()).living; if (n && n === last && i > 6) break; last = n; await page.waitForTimeout(120); await P.advance(page, 300); }
  const living = await lives(), turns = [], films = a.film.split(',').filter(Boolean).map(Number);
  await page.screenshot({ path: `${a.out}/${view}-${on ? 'on' : 'off'}-rest.png` });
  for (const [i, ply] of plies.entries()) {
    await page.evaluate(({ before }) => { const { board } = globalThis.__kdPaperBoard; board.skip(); board.setPosition(before); }, ply);
    await P.advance(page, 60);
    await page.evaluate(({ move, after }) => { globalThis.__turn = undefined; const t = performance.now(); void globalThis.__kdPaperBoard.board.play(move, after).then(r => { globalThis.__turn = { ms: Math.round(performance.now() - t), skipped: r.skipped }; }, e => { globalThis.__turn = { fault: e.message }; }); }, ply);
    const pictures = [], box = films.includes(i + 1) && on ? await page.evaluate(({ from, captures, to }) => { const p = [from, to, ...captures].map(s => globalThis.__kdPaperBoard.screenOf(s, 0)), q = globalThis.__kdPaperBoard.screenOf(0), n = globalThis.__kdPaperBoard.screenOf(1), w = Math.abs(n.x - q.x); return { x: Math.min(...p.map(v => v.x)) - w * .9, y: Math.min(...p.map(v => v.y)) - w * 1.3, r: Math.max(...p.map(v => v.x)) + w * .9, b: Math.max(...p.map(v => v.y)) + w * .5 }; }, ply.move) : undefined;
    const clip = box && { x: Math.max(0, Math.floor(box.x)), y: Math.max(0, Math.floor(box.y)), width: Math.ceil(box.r - box.x), height: Math.ceil(box.b - box.y) };
    let after = 0;
    for (let t = 0; t < 8000 && after < (clip ? 900 : 34); t += clip ? 34 : 17) {
      if (clip) pictures.push(await page.screenshot({ clip, type: 'png' }));
      await P.advance(page, clip ? 34 : 17);
      if (await page.evaluate(() => !!globalThis.__turn)) after += clip ? 34 : 17;
    }
    if (clip) await strip(pictures, `${a.out}/${view}-turn${i + 1}`);
    turns.push({ lan: ply.lan, ...await page.evaluate(() => globalThis.__turn ?? { fault: 'no end' }) });
    // Every figure of the position, once, in its army, on its square.
    turns.at(-1).stands = await page.evaluate(() => { const b = globalThis.__kdPaperBoard, S = b.scene.pixels; return [...S.figures].filter(f => f.square >= 0).map(f => `${f.square}:${f.pieceCode}:${f.root.position.x.toFixed(2)},${f.root.position.z.toFixed(2)}`).sort().join(' '); });
    turns.at(-1).count = await page.evaluate(() => [...globalThis.__kdPaperBoard.scene.pixels.figures].filter(f => f.square >= 0).length) - ply.after.board.filter(Boolean).length;
    if (!clip) await P.advance(page, 200);
  }
  await P.advance(page, 1500); await page.screenshot({ path: `${a.out}/${view}-${on ? 'on' : 'off'}-end.png` });
  const rest = await page.evaluate(() => [...globalThis.__kdPaperBoard.scene.pixels.figures].filter(f => f.square < 0).length);
  await context.close();
  return { living, turns, asked: [...new Set(asked)].length, left: rest, errors: [...tele.pageErrors, ...tele.consoleErrors.filter(e => !/favicon|WebSocket|ERR_FAILED/.test(e))] };
}
async function strip(list, file) {
  const meta = await sharp(list[0]).metadata(), zoom = Math.max(1, Math.round(300 / meta.width)), w = meta.width * zoom, h = meta.height * zoom, across = Math.max(1, Math.floor(1800 / (w + 4))), page = across * Math.max(1, Math.floor(1700 / (h + 4)));
  for (let n = 0; n * page < list.length; n++) {
    const part = list.slice(n * page, (n + 1) * page), tiles = await Promise.all(part.map(async (b, i) => ({ input: await sharp(b).resize(w, h, { kernel: 'nearest' }).png().toBuffer(), left: (i % across) * (w + 4), top: Math.floor(i / across) * (h + 4) })));
    await sharp({ create: { width: across * (w + 4), height: Math.ceil(part.length / across) * (h + 4), channels: 3, background: '#000' } }).composite(tiles).png().toFile(`${file}-${n + 1}.png`);
  }
}

const browser = await P.launch(a.engine), report = {}; let faults = 0;
const say = (ok, text) => { if (!ok) faults++; console.log(ok ? 'ok   ' : 'FAULT', text); };
try {
  for (const view of a.view === 'both' ? ['phone', 'desk'] : [a.view]) {
    const off = a.only === 'on' ? undefined : await match(browser, view, false), on = await match(browser, view, true);
    report[view] = { off, on };
    if (off) { say(!off.errors.length, `${view} off: errors ${off.errors.length} ${off.errors.slice(0, 2).join(' | ')}`); say(!off.asked && !off.living.living, `${view} off: requests for sheets ${off.asked}, living figures ${off.living.living}`); }
    say(!on.errors.length, `${view} on: errors ${on.errors.length} ${on.errors.slice(0, 3).join(' | ')}`);
    say(a.fail ? true : on.living.living > 0, `${view} on: ${on.living.living} of ${on.living.all} figures live (${on.living.who.join(', ')}), requests ${on.asked}`);
    say(!on.left, `${view} on: ${on.left} taken figures left`);
    for (const [i, turn] of on.turns.entries()) { const was = off?.turns[i]; say(!turn.fault && !turn.skipped && !turn.count && (!was || turn.ms <= was.ms + 17 && turn.stands === was.stands), `${view} ${i + 1} ${turn.lan}: ${turn.ms} ms${was ? `, today ${was.ms} ms${turn.stands === was.stands ? '' : ', ANOTHER PLACE'}` : ''}${turn.count ? `, ${turn.count} figures too many` : ''}${turn.fault ? ' ' + turn.fault : ''}`); }
  }
} finally { writeFileSync(`${a.out}/report.json`, JSON.stringify(report, null, 1)); await browser.close(); }
console.log(faults ? `${faults} FAULTS` : 'no faults'); process.exit(faults ? 1 : 0);
