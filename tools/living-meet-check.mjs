// living-meet-check.mjs   Checks of the meetings of two characters, on the real page and its board.
//   --lengths   about thirty moves with the meetings and with ?living=1&meet=0: no turn may be more than 250 ms longer, and
//               everybody must end on the same square. The pairs of the films come twice: first the story, then the rule.
//   --taps      one match with ten captures by real taps, played four times: each turn is broken off by a tap on an empty square,
//               150, 330, 600 and 1000 ms after the contact (--cuts 150,330)
//   --off --today <url>   with ?living=0: the same pictures as an older server of the game (the commit this branch joined,
//               not an older one), every frame of six moves, and no request for a sheet or for the meetings
//   --legal     ask only the rules whether every written move is possible, no browser
//   --url http://127.0.0.1:5646/   --view phone|desk   --engine chromium|webkit   --out <folder>
// The clock of the page is the script's own, so the times are the game's and not this machine's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { FILMS, lives, moment, openMatch, sync, T, TREE } from './living-meet-film.mjs';
const { P } = T, { values: a } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5646/' }, view: { type: 'string', default: 'desk' }, engine: { type: 'string', default: 'chromium' }, out: { type: 'string', default: '/tmp/living-meet' }, today: { type: 'string', default: '' }, cuts: { type: 'string', default: '150,330,600,1000' }, lengths: { type: 'boolean', default: false }, taps: { type: 'boolean', default: false }, off: { type: 'boolean', default: false }, legal: { type: 'boolean', default: false } } });
const VIEWS = { phone: { width: 390, height: 844, dpr: 2, touch: true }, desk: { width: 1280, height: 800, dpr: 1 } }, view = VIEWS[a.view], MOST = 250;
const bare = (row4, row5 = '8', side = 'w') => `4k3/8/8/${row5}/${row4}/8/8/4K3 ${side} - - 0 9`;
/** One move from a position of its own. */
const MOVES = [
  [bare('3Op3'), 'Od4xe4'], [bare('3O4', '3p4'), 'Od4xd5'], [bare('3Op3'), 'Od4>e4-f4'], [bare('3O4', '3p4'), 'Od4>d5-d6'], [bare('3O4', '4p3'), 'Od4>e5-f6'],
  [bare('3M4', '3p4'), 'Md4xd5'], ['4k3/8/4p3/8/3N4/8/8/4K3 w - - 0 9', 'Nd4xe6'], ['4k3/8/5p2/8/8/8/1B6/4K3 w - - 0 9', 'Bb2xf6'], [bare('R6p'), 'Ra4xh4'], [bare('Q5p1'), 'Qa4xg4'],
  [bare('3P4', '4n3'), 'd4xe5'], [bare('A1p5'), 'Aa4*c4'], ['4k3/8/3p4/8/3A4/8/8/4K3 w - - 0 9', 'Ad4*d6'], [bare('3Po3', '8', 'b'), 'Oe4xd4'], [bare('2Q2b2', '4N3', 'b'), 'Bf4xe5'],
  ['1r2k3/P5pp/8/8/3p4/2N5/PPP5/4K2R w - - 0 9', 'a7xb8=Q'], ['r3k3/p7/8/8/8/8/P7/R2nK3 w - - 0 9', 'Ke1xd1'],
  [bare('L4q2'), 'La4xf4'], [bare('3Lr3'), 'Ld4xe4'], [bare('3Lp3'), 'Ld4xe4'], ['4k3/6p1/5p2/4p3/3S4/8/8/4K3 w - - 0 9', 'Sd4xe5xf6xg7'], [bare('3S4', '4s3'), 'Sd4xe5'], [bare('A1s5'), 'Aa4*c4'], [bare('N7', '2m5'), 'Na4xc5'],
  // A Bishop shoots: the Control card lends him the action of the Archer beside him.
  ['4k3/8/8/8/3B1p2/2A5/8/4K3 w - - 0 9', 'CONTROL', [['Control', 'Burn', 'Quake', 'Rally'], ['Burn', 'Quake', 'Rally', 'Rescue']]],
  ...[1, 2].flatMap(() => Object.values(FILMS).filter(f => !f.mate).map(f => [f.fen, f.line[0]])),
];
/** Ten captures of one match. Black answers only with his king. */
const TEN = { fen: '6k1/1L2n3/1Q1q4/5bm1/4NSl1/Og1BqA1a/3p1P2/3KR1r1 w - - 0 9', line: 'Sf4xg4 Kg8-h8 Re1xg1 Kh8-g8 f2xe3 Kg8-g7 Qb6xd6 Kg7-h7 Oa3>b3-c3 Kh7-g8 Ne4xg5 Kg8-f8 Bd3xf5 Kf8-g7 Af3*h3 Kg7-g8 Lb7xe7 Kg8-g7 Kd1xd2'.split(' ') };
const SHEET = /\/cast\/(?:sheets\/|clips|load|flat|meet)|PixelCast|\/meetings\b|\/assets\/(?:PixelCast|meet\w*|pawn|knight|bishop|rook|queen|guard|archer|maester|ogre|beast|paladin|props|king-\w+)-[\w-]+\.(?:png|js|json)/;

let faults = 0; const report = {};
const say = (ok, text) => { if (!ok) faults++; console.log(ok ? 'ok   ' : 'FAULT', text); };
const E = await T.loadEngine(TREE);
async function plies(list) {
  const all = [];
  for (const [fen, lan, hands] of list) {
    const rules = hands && E.rulesOf('cards', [null, null], hands), game = new E.Game(undefined, rules ?? (await T.build(TREE, { fen })).save.rules); game.load(game.context.fromFen(fen));
    const moves = T.describeMoves(game), m = moves.find(m => lan === 'CONTROL' ? m.power === 'control' && m.captures.length : m.lan === lan);
    if (!m) { say(false, `${fen} ${lan} is not legal: ${moves.map(m => m.lan).join(' ').slice(0, 200)}`); continue; }
    const before = structuredClone(game.pos); game.play(m.move); all.push({ lan: m.lan, move: m.move, before, after: structuredClone(game.pos), rules });
  }
  return all;
}
const matchSave = async () => (await T.build(TREE, { fen: FILMS['rook-rook'].fen })).save;
/** What the board holds now: every figure with its square, who is not calm, and whether the ink of an effect still shows. */
const look = page => page.evaluate(() => {
  const { scene } = globalThis.__kdPaperBoard, { pixels } = scene, all = [...pixels.figures], on = all.filter(f => f.square >= 0), names = [];
  let ink = 0; scene.scene.traverseVisible(o => { if (o.name === 'kd-pixel-ink' && o.geometry.instanceCount > 0) ink++; });
  for (const f of on) if (f.swing || f.fall || f.act || f.player?.busy && f.player.move?.kind !== 'ready') names.push(`${f.castName} on ${f.square}: ${f.swing ? 'swing' : f.fall ? 'fall' : f.act ? 'act' : f.player.move.kind}`);
  const place = f => `${f.square}:${f.currentBank.army === 'white' ? 'White' : 'Black'} ${f.castName.replace(/-.*/, '')}`;
  return { who: on.map(place).sort().join(' '), at: on.map(f => `${f.square}:${f.pieceCode}:${f.root.position.x.toFixed(2)},${f.root.position.z.toFixed(2)}${f.root.visible ? '' : ' HIDDEN'}`).sort().join(' '),
    // A figure stands where its square is: the drawn foot as well as the body.
    off: on.filter(f => { const p = globalThis.__kdPaperBoard.screenOf(f.square), r = scene.canvas.getBoundingClientRect(), x = r.left + f.foot.x * r.width / scene.canvas.width; return Math.abs(p.x - x) > 6; }).map(place),
    busy: names, bodies: all.length - on.length, ink, meeting: !!pixels.meeting };
});
/** The position as the play screen says it. */
const told = page => page.evaluate(() => [...document.querySelectorAll('.play-square[data-square]')].map(c => [c.dataset.square, c.getAttribute('aria-label')]).filter(([, t]) => !/ empty$/.test(t)).map(([s, t]) => `${s}:${t.split(' ').slice(1, 3).join(' ').replace(/ (\w+)$/, (_, n) => ' ' + n.toLowerCase())}`).sort().join(' '));

// ---- lengths ----------------------------------------------------------------------------------------------------------
async function lengths(browser) {
  const list = await plies(MOVES), save = await matchSave(), runs = {};
  for (const query of ['living=1&meet=0', 'living=1']) {
    const { context, page, tele } = await openMatch(browser, { url: a.url, query, save, view }), turns = runs[query] = [];
    for (const ply of list) {
      await page.evaluate(async ({ before, rules }) => {
        const { board } = globalThis.__kdPaperBoard; board.skip();
        const context = rules && new (await import('/src/game-rules.ts')).GameRules(rules); context ? board.setPosition(before, context) : board.setPosition(before);
      }, ply);
      // A new position can bring a figure that was not in the match: his sheets come a moment later.
      for (let k = 0, still = 0; k < 60 && still < 4; k++) { const l = await lives(page); still = l.living === l.all ? still + 1 : 0; await page.waitForTimeout(60); await P.advance(page, 150); }
      await page.evaluate(({ move, after }) => { globalThis.__turn = undefined; const t = performance.now(); void globalThis.__kdPaperBoard.board.play(move, after).then(r => { globalThis.__turn = { ms: Math.round(performance.now() - t), skipped: r.skipped }; }, e => { globalThis.__turn = { fault: e.message }; }); }, ply);
      let turn, story, met = false;
      for (let t = 0; t < 8000 && !turn; t += 17) { await P.advance(page, 17); const m = await moment(page); met ||= m.t !== undefined; story ??= m.story; turn = await page.evaluate(() => globalThis.__turn); }
      const end = await look(page); await P.advance(page, 2600);
      turns.push({ lan: ply.lan, ms: 0, ...turn ?? { fault: 'no end' }, met, story, end, later: await look(page) });
      await page.evaluate(after => globalThis.__kdPaperBoard.board.setPosition(after), ply.after); await P.advance(page, 100);
    }
    say(!tele.pageErrors.length, `${query}: page errors ${tele.pageErrors.length} ${tele.pageErrors.slice(0, 2).join(' | ')}`);
    await context.close();
  }
  const [was, now] = [runs['living=1&meet=0'], runs['living=1']]; report.lengths = runs; let most = 0, met = 0;
  for (const [i, t] of now.entries()) {
    const w = was[i], longer = t.ms - w.ms, wrong = []; most = Math.max(most, longer); met += Number(t.met);
    if (t.fault || t.skipped) wrong.push(t.fault ?? 'skipped'); if (longer > MOST) wrong.push('TOO LONG');
    if (t.end.at !== w.end.at) wrong.push('ANOTHER PLACE at the end'); if (t.later.at !== w.later.at) wrong.push('ANOTHER PLACE later');
    if (t.later.bodies) wrong.push(`${t.later.bodies} bodies stay`); if (t.later.busy.length || t.later.meeting) wrong.push(`not calm after 2.6 s: ${t.later.busy.join(', ') || 'the meeting'}`); if (t.later.off.length) wrong.push(`beside the square: ${t.later.off.join(', ')}`);
    say(!wrong.length, `${i + 1} ${t.lan}: ${t.ms} ms, before ${w.ms} (${longer >= 0 ? '+' : ''}${longer})${t.met ? t.story ? `, story "${t.story}"` : ', the rule' : ', no meeting'} ${wrong.join('; ')}`);
  }
  console.log(`${now.length} moves, ${met} with a meeting, at most ${most} ms longer`);
}

// ---- taps -------------------------------------------------------------------------------------------------------------
async function taps(browser) {
  const { save, bot, moves } = await T.build(TREE, TEN), touch = !!view.touch; report.taps = [];
  for (const cut of a.cuts.split(',').map(Number)) {
    const { context, page, tele } = await openMatch(browser, { url: a.url, save, bot: structuredClone(bot), view });
    for (const [i, m] of moves.filter(m => m.mine).entries()) {
      const wrong = [], from = m.from, to = m.shove?.from ?? m.captures[0];
      await P.tapSquare(page, from, { touch }); await P.advance(page, 600);
      if (!await page.evaluate(sq => document.querySelector(`.play-square[data-square="${sq}"]`).getAttribute('aria-selected') === 'true' && [...globalThis.__kdPaperBoard.scene.pixels.figures].some(f => f.square === sq && f.U.uReady.value), from)) wrong.push('the tap did not select him');
      await P.tapSquare(page, to, { touch });
      let t0, story, now; for (let k = 0; k < 200 && t0 === undefined; k++) { await P.advance(page, 17); now = await moment(page); story ??= now.story; if (now.contact) t0 = now.now; }
      if (t0 === undefined) wrong.push('no contact');
      while (t0 !== undefined && (now = await moment(page)).now - t0 < cut - 8) await P.advance(page, Math.min(17, Math.max(1, cut - (now.now - t0))));
      // A real tap on an empty square, far from the two.
      const free = await page.evaluate(({ from, to }) => [...document.querySelectorAll('.play-square[data-square]')].filter(c => / empty$/.test(c.getAttribute('aria-label'))).map(c => Number(c.dataset.square)).filter(s => Math.max(Math.abs((s & 7) - (to & 7)), Math.abs((s >> 3) - (to >> 3))) > 2 && s !== from)[0], { from, to });
      const busy = await page.evaluate(() => globalThis.__kdPaperBoard.busy()); await P.tapSquare(page, free, { touch }); await P.advance(page, 200);
      const end = await look(page), says = await told(page); await page.screenshot({ path: `${a.out}/tap-${cut}-${i + 1}.png` });
      if (end.who !== says) wrong.push(`the board shows ${end.who.split(' ').length / 2} figures, not as the game says: ${end.who.split(/ (?=\d)/).filter(x => !says.split(/ (?=\d)/).includes(x)).join(', ')} / ${says.split(/ (?=\d)/).filter(x => !end.who.split(/ (?=\d)/).includes(x)).join(', ')}`);
      if (end.busy.length) wrong.push(`not at rest: ${end.busy.join(', ')}`); if (end.meeting) wrong.push('the meeting goes on'); if (end.ink) wrong.push('something is still drawn'); if (end.bodies) wrong.push(`${end.bodies} bodies`); if (end.off.length) wrong.push(`beside the square: ${end.off.join(', ')}`);
      await P.advance(page, 900); const later = await look(page); if (later.at !== end.at || later.bodies || later.ink) wrong.push('something moved after the tap');
      say(!wrong.length, `${cut} ms, turn ${i + 1} ${m.lan}${busy ? '' : ' (his turn was over)'}${story ? `, story "${story}"` : ''} ${wrong.join('; ')}`); report.taps.push({ cut, lan: m.lan, story, wrong });
      if (i === 9) break;
      await P.pressButton(page, /^End turn/i, { touch }); await P.advance(page, 250); await T.reply(page).catch(e => say(false, e.message)); await page.evaluate(() => { globalThis.__kdBot.hold = true; });
      await P.settle(page, { maxMs: 20000 }).catch(e => say(false, e.message.slice(0, 200)));
    }
    say(!tele.pageErrors.length, `${cut} ms: page errors ${tele.pageErrors.length} ${tele.pageErrors.slice(0, 2).join(' | ')}`); await context.close();
  }
}

// ---- off --------------------------------------------------------------------------------------------------------------
async function off(browser) {
  if (!a.today) throw new Error('--off needs --today <url> of the commit that this branch joined');
  const list = await plies([0, 2, 6, 8, 11, 18].map(i => MOVES[i])), save = await matchSave(), FRAMES = 112, sharp = (await import('sharp')).default;
  const run = async (url, name) => {
    const asked = [], { context, page, tele } = await openMatch(browser, { url, query: 'living=0', save, view, asked }), moves = [];
    for (const ply of list) {
      const clip = await page.evaluate(({ m }) => { const at = globalThis.__kdPaperBoard.screenOf, w = Math.abs(at(1).x - at(0).x), p = [m.from, m.to, ...m.captures, ...m.shove ? [m.shove.to] : []].map(s => at(s)), x = Math.min(...p.map(v => v.x)) - w, y = Math.min(...p.map(v => v.y)) - w * 1.6; return { x: Math.max(0, Math.floor(x)), y: Math.max(0, Math.floor(y)), width: Math.ceil(Math.max(...p.map(v => v.x)) + w - x), height: Math.ceil(Math.max(...p.map(v => v.y)) + w * .7 - y) }; }, { m: ply.move });
      await page.evaluate(({ before }) => { const { board } = globalThis.__kdPaperBoard; board.skip(); board.setPosition(before); }, ply); await P.advance(page, 400);
      await page.evaluate(({ move, after }) => { void globalThis.__kdPaperBoard.board.play(move, after); }, ply);
      const pictures = []; for (let i = 0; i < FRAMES; i++) { await P.advance(page, 16); pictures.push(await page.screenshot({ clip, animations: 'allow' })); }
      moves.push(pictures);
    }
    await context.close(); say(!tele.pageErrors.length, `${name}: page errors ${tele.pageErrors.length} ${tele.pageErrors[0] ?? ''}`);
    return { moves, sheets: asked.filter(u => SHEET.test(u)) };
  };
  const first = await run(a.today, 'the older one'), now = await run(a.url, 'this one'), again = await run(a.today, 'the older one again');
  say(!now.sheets.length, `requests for sheets or meetings without the switch: ${now.sheets.length} ${now.sheets.slice(0, 3).join(' ')}`);
  // Two runs of the same code can begin a few frames apart, so each pair of runs is laid on each other where it fits best.
  const raw = list => Promise.all(list.map(p => sharp(p).removeAlpha().raw().toBuffer()));
  const other = (p, q) => { let n = 0; for (let i = 0; i < p.length; i++) if (Math.abs(p[i] - q[i]) > 8 && ++n > 6) return true; return false; };
  const lay = (x, y) => { let best; for (let s = -6; s <= 6; s++) { const odd = []; for (let i = 0; i < x.length; i++) if (y[i + s] && other(x[i], y[i + s])) odd.push(i); if (!best || odd.length < best.odd.length) best = { s, odd }; } return best; };
  report.off = [];
  for (const [i, ply] of list.entries()) {
    const [o, n, g] = await Promise.all([first, now, again].map(r => raw(r.moves[i]))), noise = lay(g, o), mine = [lay(n, o), lay(n, g)].sort((p, q) => p.odd.length - q.odd.length)[0]; report.off.push({ lan: ply.lan, noise, mine });
    say(mine.odd.length <= noise.odd.length, `${ply.lan}: ${mine.odd.length} of ${FRAMES} frames are different from the older one${mine.odd.length ? ` (${mine.odd.slice(0, 10).join(' ')})` : ''}, begun ${mine.s} frames apart; the older one twice: ${noise.odd.length}, ${noise.s} apart`);
    for (const k of mine.odd.slice(0, 2)) { writeFileSync(`${a.out}/off-${i}-${k}-before.png`, first.moves[i][k + mine.s]); writeFileSync(`${a.out}/off-${i}-${k}-now.png`, now.moves[i][k]); }
  }
}

if (a.legal) { const all = await plies(MOVES), ten = await T.build(TREE, TEN); say(all.length === MOVES.length, `${all.length} of ${MOVES.length} moves are legal: ${all.map(p => p.lan).join(' ')}`); say(ten.moves.filter(m => m.mine && (m.captures.length || m.shove)).length === 10, `the match with ten captures: ${ten.moves.map(m => m.lan).join(' ')}`); process.exit(faults ? 1 : 0); }
mkdirSync(a.out, { recursive: true });
if (!a.lengths && !a.taps && !a.off) { console.log('say --lengths, --taps or --off'); process.exit(2); }
const browser = await P.launch(a.engine);
try { if (a.lengths) await lengths(browser); if (a.taps) await taps(browser); if (a.off) await off(browser); }
finally { writeFileSync(`${a.out}/report.json`, JSON.stringify(report, null, 1)); await browser.close(); }
console.log(faults ? `${faults} FAULTS` : 'no faults'); process.exit(faults ? 1 : 0);
