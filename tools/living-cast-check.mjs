// living-cast-check.mjs   A short written match on the real page, with the living figures (?living=1) and without them.
//   --url http://127.0.0.1:5614/   --view phone|desk|both   --engine chromium|webkit   --out <folder>
//   --film 1,5   also strips of neighbouring pictures of these turns (counted from 1), 33 ms apart
//   --set moves|kings   in place of the match: one position for each kind of move of every figure (each in its own film)
//   --kings Frost:Freeze,Mud:March   with these kings and powers
//   --flat   on the flat board of a device without WebGL 2
//   --signs  in place of the match: films of a chosen figure, a check, a mate and the board at rest 
//   --still   in place of the match: how often the board is drawn when nobody plays, in 20 s and after 90 s
//   --cut   every turn is broken off after 150, 450, 800 and 1300 ms, by skip() and by a new position in turn
//   --turned   seen from Black's side     --pace fast|slow   at another speed
//   --today <url>   the run without them comes from this server: an older version of the game
//   --fail lost|late   the sheets never come, or come 5 s late: the match must go on with the still figures
// It counts page errors and requests, compares the length of every turn and where every figure stands after it.
// The clock of the page is the script's own, so the times are the game's and not this machine's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
const FRESH = process.env.FRESH ?? decodeURIComponent(new URL('../../..', import.meta.url).pathname).replace(/\/$/, ''), TREE = new URL('..', import.meta.url).pathname.split('/').map(decodeURIComponent).join('/').replace(/\/$/, '');
process.env.KD_METAL ??= '1';
const T = await import(`${FRESH}/runs/thousand/kit/staging.mjs`), { P } = T;
const { values: a } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5614/' }, view: { type: 'string', default: 'both' }, engine: { type: 'string', default: 'chromium' }, out: { type: 'string', default: '/tmp/living-cast' }, film: { type: 'string', default: '' }, fail: { type: 'string', default: '' }, only: { type: 'string', default: '' }, kings: { type: 'string', default: '' }, flat: { type: 'boolean', default: false }, signs: { type: 'boolean', default: false }, still: { type: 'boolean', default: false }, cut: { type: 'boolean', default: false }, turned: { type: 'boolean', default: false }, pace: { type: 'string', default: '' }, today: { type: 'string', default: '' }, set: { type: 'string', default: '' }, step: { type: 'string', default: '34' } } });
export const FEN = 'l3k1q1/6p1/1r3p2/s3p3/3S4/N7/PP1L2OP/R3K2R w KQ - 0 9';
export const LINE = ['Sd4xe5xf6', 'g7xf6', 'Ld2-d5', 'Sa5-b4', 'Ld5xg8', 'Sb4xa3xa2xa1', 'Ke1-e2', 'La8xg2', 'Rh1-f1', 'Rb6xb2'];
const bare = (row4, row5 = '8', side = 'w') => `4k3/8/8/${row5}/${row4}/8/8/4K3 ${side} - - 0 9`;
const SETS = {
  moves: [
    [bare('3Op3'), 'Od4xe4'], [bare('3O4', '3p4'), 'Od4xd5'], [bare('3Op3'), 'Od4>e4-f4'], [bare('3O4', '3p4'), 'Od4>d5-d6'], [bare('3O4', '4p3'), 'Od4>e5-f6'],
    [bare('3M4', '3p4'), 'Md4xd5'], [bare('3MP3'), 'Md4<>e4'], [bare('3N4'), 'Nd4-e6'], [`4k3/8/4p3/8/3N4/8/8/4K3 w - - 0 9`, 'Nd4xe6'],
    [`4k3/8/5p2/8/8/8/1B6/4K3 w - - 0 9`, 'Bb2xf6'], [bare('R6p'), 'Ra4xh4'], [bare('Q5p1'), 'Qa4xg4'], [bare('Q7'), 'Qa4-d4'], [`4k3/8/8/8/3P4/8/8/4K3 w - - 0 9`, 'd4-d5'], [bare('3P4', '4n3'), 'd4xe5'],
    [bare('A1p5'), 'Aa4*c4'], [`4k3/8/3p4/8/3A4/8/8/4K3 w - - 0 9`, 'Ad4*d6'], [bare('3A4'), 'Ad4-d5'], [bare('3G4'), 'Gd4-d5'], [bare('3S4'), 'Sd4-e5'], [bare('3L4'), 'Ld4-g7'],
    [bare('3Po3', '8', 'b'), 'Oe4xd4'], [bare('2Q2b2', '4N3', 'b'), 'Bf4xe5'],
    // A pawn becomes another piece in the capture itself: the figure changes, his movement must not go on with it.
    ['1r2k3/P5pp/8/8/3p4/2N5/PPP5/4K2R w - - 0 9', 'a7xb8=Q'], ['1r2k3/P5pp/8/8/3p4/2N5/PPP5/4K2R w - - 0 9', 'a7xb8=N'],
  ].map(([fen, lan]) => ({ fen, lan })),
  kings: [['r3k3/p7/8/8/8/8/P7/R2nK3 w - - 0 9', 'Ke1xd1'], ['r3kN2/p7/8/8/8/8/P7/R3K3 b - - 0 9', 'Ke8xf8'], ['r3k3/p7/8/8/8/8/P7/R3K3 w - - 0 9', 'Ke1-e2'], ['r3k3/p7/8/8/8/8/P7/R3K3 b - - 0 9', 'Ke8-d8']].map(([fen, lan]) => ({ fen, lan })),
};
const VIEWS = { phone: { width: 390, height: 844, dpr: 2, touch: true }, desk: { width: 1280, height: 800, dpr: 1 } };
const STEP = Number(a.step);
const SHEET = /\/(?:cast\/sheets\/|cast\/(?:clips|load)|PixelCast)|\/assets\/(?:PixelCast|pawn|knight|bishop|rook|queen|guard|archer|maester|ogre|beast|paladin|king-\w+)-[\w-]+\.(?:png|js)/;
mkdirSync(a.out, { recursive: true });

const E = await T.loadEngine(TREE);
const POWERS = { Frost: ['Freeze', 'IceWall'], Flame: ['Strike', 'Haste'], Stratus: ['Flight', 'Sacrifice'], Mud: ['March', 'Leap'], Spirit: ['HolyLight', 'Mercy'], Shadow: ['DeathTouch', 'Darkness'] };
const kings = a.kings ? a.kings.split(',').map(k => { const [king, power] = k.split(':'); if (!POWERS[king]?.includes(power)) throw new Error(`${k}: no such king and power`); return { king, power }; }) : null;
/** A line of one match, or single moves from positions of their own. */
async function script(fen, line, kings = null) {
  const { save, moves } = await T.build(TREE, { fen, kings, line }), game = new E.Game(undefined, save.rules); game.load(game.context.fromFen(fen));
  return { save, plies: moves.map(m => { const before = structuredClone(game.pos); game.play(m.move); return { lan: m.lan, move: m.move, before, after: structuredClone(game.pos) }; }) };
}
const { save, plies } = a.set ? await (async () => { const all = []; for (const { fen, lan } of SETS[a.set]) all.push(await script(fen, [lan], kings).catch(() => script(fen, [lan.replace('x', '*')], kings))); // a king with Death Touch strikes from his square
  return { save: all[0].save, plies: all.flatMap(s => s.plies) }; })() : await script(FEN, LINE, kings);

async function match(browser, view, on) {
  const site = on ? a.url : a.today || a.url;
  const { context, page, tele } = await P.openPage(browser, { ...VIEWS[view], save, storage: { 'kingdown.board-style': 'pixel' } }), asked = [];
  page.on('request', r => { if (SHEET.test(r.url())) asked.push(r.url()); });
  if (a.fail) await page.route(/cast\/sheets\/[\w-]+\.png(?!\?)|\/assets\/(?:pawn|queen|beast|paladin|archer|king-\w+)-[\w-]+\.png/, async route => { if (a.fail === 'lost') return route.abort(); await new Promise(r => setTimeout(r, 5000)); return route.continue().catch(() => {}); });
  if (a.flat) await flatPage(page, view, on);
  // The page of a dev server can load itself a second time after a change of the code.
  else for (let go = 1; ; go++) try {
    await page.goto(`${site}next.html${on ? '?living=1' : '?living=0'}`);
    await T.loadUntil(page, () => !!document.querySelector('.home-resume')); await P.pressSelector(page, '.home-resume', { touch: !!VIEWS[view].touch });
    await T.loadUntil(page, () => !!globalThis.__kdPaperBoard?.scene.pixels, null, { maxMs: 60000 });
    break;
  } catch (error) { if (go > 2 || !/navigation|destroyed/.test(error.message)) throw error; await page.waitForTimeout(1500); asked.length = 0; }
  await P.advance(page, 2500); await page.waitForTimeout(600); await P.advance(page, 1500);
  const lives = () => a.flat ? { all: 0, living: new Set(asked).size, who: [] } : page.evaluate(() => { const f = [...globalThis.__kdPaperBoard.scene.pixels.figures]; return { all: f.length, living: f.filter(x => x.player).length, who: [...new Set(f.filter(x => x.player).map(x => x.castName))] }; });
  if (on && !a.fail) for (let i = 0, last = -1; i < 60; i++) { const n = (await lives()).living; if (n && n === last && i > 6) break; last = n; await page.waitForTimeout(120); await P.advance(page, 300); }
  const living = await lives(), turns = [], films = a.film === 'all' ? plies.map((_, i) => i + 1) : a.film.split(',').filter(Boolean).map(Number);
  if (a.turned) { await page.evaluate(() => globalThis.__kdPaperBoard.board.flip(true)); await P.advance(page, 1500); }
  if (a.pace) await page.evaluate(pace => globalThis.__kdPaperBoard.board.setMotion(pace), a.pace);
  await page.screenshot({ path: `${a.out}/${view}-${on ? 'on' : 'off'}-rest.png` });
  // Every figure of the position, once, in its army, on its square.
  const stands = async ply => {
    if (!a.flat) return page.evaluate(wanted => { const on = [...globalThis.__kdPaperBoard.scene.pixels.figures].filter(f => f.square >= 0); return { count: on.length - wanted, stands: on.map(f => `${f.square}:${f.pieceCode}:${f.root.position.x.toFixed(2)},${f.root.position.z.toFixed(2)}${f.root.visible ? '' : ' HIDDEN'}`).sort().join(' ') }; }, ply.after.board.filter(Boolean).length);
    // On the flat board: the picture at rest, without the breath, must be the one of today.
    await P.advance(page, 1200); await page.evaluate(() => globalThis.__kdPaperBoard.board.setMotion('normal', true)); await P.advance(page, 60);
    const picture = await page.evaluate(async () => { const data = new TextEncoder().encode(document.querySelector('canvas').toDataURL()); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(v => v.toString(16).padStart(2, '0')).join(''); });
    await page.evaluate(() => globalThis.__kdPaperBoard.board.setMotion('normal', false)); return { count: 0, stands: picture };
  };
  if (a.cut) {
    for (const [i, ply] of plies.entries()) for (const [n, ms] of [150, 450, 800, 1300].entries()) {
      const way = (i + n) % 2 ? 'skip' : 'set';
      await page.evaluate(({ before, after, move }) => { const { board } = globalThis.__kdPaperBoard; board.skip(); board.setPosition(before); globalThis.__turn = undefined; void board.play(move, after).then(r => { globalThis.__turn = { skipped: r.skipped }; }, e => { globalThis.__turn = { fault: e.message }; }); }, ply);
      for (let t = 0; t < ms; t += 50) await P.advance(page, 50);
      await page.evaluate(({ way, after }) => { const { board } = globalThis.__kdPaperBoard; if (way === 'skip') board.skip(); else board.setPosition(after); }, { way, after: ply.after });
      await P.advance(page, 34);
      const end = await page.evaluate(() => globalThis.__turn ?? { fault: 'the play did not end' }), now = await stands(ply);
      turns.push({ lan: `${ply.lan} cut by ${way} at ${ms}`, ms: 0, ...(end.fault ? { fault: end.fault } : {}), ...now });
      if (!a.flat && i % 3 === 2) { // no body stays when nothing else is played
        await P.advance(page, 1600); const left = await page.evaluate(() => [...globalThis.__kdPaperBoard.scene.pixels.figures].filter(f => f.square < 0).length), later = await stands(ply);
        if (left || later.stands !== now.stands) turns.at(-1).fault = `${left} bodies stay, or a figure moved after the cut`;
      }
    }
  } else if (a.still) {
    const drawn = () => page.evaluate(() => globalThis.__kdPaperBoard.scene.renderer.info.render.frame), wait = async s => { const from = await drawn(); for (let i = 0; i < s * 5; i++) await P.advance(page, 200); return await drawn() - from; };
    const first = await wait(20); await wait(70); const away = await wait(20);
    turns.push({ lan: `drawings at rest in 20 s: ${first}, after 90 s alone: ${away}`, ms: 0, stands: '' });
  } else if (a.signs) {
    const film = async (name, squares, ms, act) => {
      const box = await page.evaluate(squares => { const H = globalThis.__kdPaperBoard, p = squares.map(s => H.screenOf(s, 0)), w = Math.abs(H.screenOf(1).x - H.screenOf(0).x); return { x: Math.min(...p.map(v => v.x)) - w * .8, y: Math.min(...p.map(v => v.y)) - w * 1.3, r: Math.max(...p.map(v => v.x)) + w * .8, b: Math.max(...p.map(v => v.y)) + w * .5 }; }, squares);
      const clip = { x: Math.max(0, Math.floor(box.x)), y: Math.max(0, Math.floor(box.y)), width: Math.ceil(box.r - box.x), height: Math.ceil(box.b - box.y) }, pictures = [];
      await act(); for (let t = 0; t < ms; t += STEP) { pictures.push(await page.screenshot({ clip, type: 'png' })); await P.advance(page, STEP); }
      await strip(pictures, `${a.out}/${view}-${name}`);
    }, board = code => page.evaluate(code => { const b = globalThis.__kdPaperBoard.board; new Function('b', code)(b); }, code);
    const light = 4, dark = 60, { before } = plies[0]; await page.evaluate(p => globalThis.__kdPaperBoard.board.setPosition(p), before); await P.advance(page, 400);
    for (const sq of [14, 7, 16]) { await film(`chosen-${sq}`, [sq], 1400, () => board(`b.select(${sq}, [${sq + 8}], [])`)); await film(`put-down-${sq}`, [sq], 500, () => board('b.select(null, [], [])')); }
    const timed = action => board(`const t = performance.now(); globalThis.__turn = undefined; void b.play(${JSON.stringify(action)}).then(() => { globalThis.__turn = { ms: Math.round(performance.now() - t) }; })`);
    const took = async lan => turns.push({ lan, stands: '', ...await page.evaluate(() => globalThis.__turn ?? { fault: 'no end' }) });
    await film('check', [light], 1600, () => timed({ kind: 'check', square: light })); await took('check'); await board('b.highlight(null)');
    await film('mate', [light, dark], 4200, () => timed({ kind: 'fall', square: dark })); await took('mate');
  } else for (const [i, ply] of plies.entries()) {
    await page.evaluate(({ before }) => { const { board } = globalThis.__kdPaperBoard; board.skip(); board.setPosition(before); }, ply);
    await P.advance(page, 60);
    // A new position can bring a figure that was not in the match: his sheet comes a moment later.
    if (a.set && on && !a.fail) for (let k = 0; k < 40; k++) { const l = await lives(); if (!a.flat && l.living === l.all || a.flat && k > 5) break; await page.waitForTimeout(80); await P.advance(page, 200); }
    await page.evaluate(({ move, after }) => { globalThis.__turn = undefined; const t = performance.now(); void globalThis.__kdPaperBoard.board.play(move, after).then(r => { globalThis.__turn = { ms: Math.round(performance.now() - t), skipped: r.skipped }; }, e => { globalThis.__turn = { fault: e.message }; }); }, ply);
    const pictures = [], box = films.includes(i + 1) && on ? await page.evaluate(({ from, captures, to }) => { const p = [from, to, ...captures].map(s => globalThis.__kdPaperBoard.screenOf(s, 0)), q = globalThis.__kdPaperBoard.screenOf(0), n = globalThis.__kdPaperBoard.screenOf(1), w = Math.abs(n.x - q.x); return { x: Math.min(...p.map(v => v.x)) - w * .9, y: Math.min(...p.map(v => v.y)) - w * 1.3, r: Math.max(...p.map(v => v.x)) + w * .9, b: Math.max(...p.map(v => v.y)) + w * .5 }; }, ply.move) : undefined;
    const clip = box && { x: Math.max(0, Math.floor(box.x)), y: Math.max(0, Math.floor(box.y)), width: Math.ceil(box.r - box.x), height: Math.ceil(box.b - box.y) };
    let after = 0;
    for (let t = 0; t < 8000 && after < (clip ? 900 : 34); t += clip ? STEP : 17) {
      if (clip) pictures.push(await page.screenshot({ clip, type: 'png' }));
      await P.advance(page, clip ? STEP : 17);
      if (await page.evaluate(() => !!globalThis.__turn)) after += clip ? STEP : 17;
    }
    if (clip) await strip(pictures, `${a.out}/${view}-turn${i + 1}`);
    turns.push({ lan: ply.lan, ...await page.evaluate(() => globalThis.__turn ?? { fault: 'no end' }) });
    // After a blow he plays the end of his own attack. Only one who struck from his own square ends with a step.
    if (on && !a.flat && !clip && /^[A-Z]?[a-h][1-8]x[a-h][1-8]$/.test(ply.lan)) {
      const wrong = await page.evaluate(to => { const f = [...globalThis.__kdPaperBoard.scene.pixels.figures].find(f => f.square === to), move = f?.player?.move, { sheet } = f?.player ?? {}; return !!move && move.kind === 'tail' && f.player.blows.get('attack')?.[0].still === false && move.reel.clip === sheet.clips.step ? f.castName : ''; }, ply.move.to);
      if (wrong) turns.at(-1).fault ??= `the ${wrong} ends his blow with a step`;
    }
    Object.assign(turns.at(-1), await stands(ply));
    if (a.flat) continue;
    if (!clip) await P.advance(page, 200);
  }
  await P.advance(page, 1500); await page.screenshot({ path: `${a.out}/${view}-${on ? 'on' : 'off'}-end.png` });
  const rest = a.flat ? 0 : await page.evaluate(() => [...globalThis.__kdPaperBoard.scene.pixels.figures].filter(f => f.square < 0).length);
  await context.close();
  return { living, turns, asked: [...new Set(asked)].length, left: rest, errors: [...tele.pageErrors, ...tele.consoleErrors.filter(e => !/favicon|WebSocket|ERR_FAILED|to Vite server/.test(e))] };
}
/** The flat board alone on a page, behind the same handle as the stone board. */
async function flatPage(page, view, on) {
  const site = on ? a.url : a.today || a.url;
  const { width, height } = VIEWS[view], W = Math.floor(Math.min(width, height * 960 / 1024)), H = Math.floor(W * 1024 / 960);
  await page.route('**/flat-board.html*', route => route.fulfill({ contentType: 'text/html', body: `<meta name="viewport" content="width=device-width"><body style="margin:0;background:#222"><div id="b" style="position:relative;width:${W}px;height:${H}px"></div>` }));
  await page.goto(`${site}flat-board.html${on ? '?living=1' : '?living=0'}`);
  await page.evaluate(async W => {
    const { mountPixelBoard } = await import('/src/render/pixel/PixelBoard.ts'), board = mountPixelBoard(document.querySelector('#b'), () => {}, {});
    void board.ready().then(() => { globalThis.__flat = true; });
    globalThis.__kdPaperBoard = { board, screenOf: sq => ({ x: W * (32 + 112 * ((sq & 7) + .5)) / 960, y: W * (96 + 112 * (7 - (sq >> 3) + .9)) / 960 }) };
  }, W);
  await T.loadUntil(page, () => !!globalThis.__flat);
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
    for (const [i, turn] of on.turns.entries()) { const was = off?.turns[i]; say((!turn.fault || turn.fault === was?.fault) && !turn.skipped && !turn.count && (!was || turn.ms <= was.ms + 17 && turn.stands === was.stands), `${view} ${i + 1} ${turn.lan}: ${turn.ms} ms${was ? `, today ${was.ms} ms${turn.stands === was.stands ? '' : ', ANOTHER PLACE'}` : ''}${turn.count ? `, ${turn.count} figures too many` : ''}${turn.fault ? ' ' + turn.fault : ''}`); }
  }
} finally { writeFileSync(`${a.out}/report.json`, JSON.stringify(report, null, 1)); await browser.close(); }
console.log(faults ? `${faults} FAULTS` : 'no faults'); process.exit(faults ? 1 : 0);
