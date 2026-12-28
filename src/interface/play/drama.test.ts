import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { fixtureService } from '../../../tools/plugin-protocol-fixture';
import { Game } from '../../game';
import { createMatch, loadMatch, type MatchSetup } from '../../match';
import { onlineClient } from '../../online/client';
import { colorOf, findKing, parseSq, S, sqName, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { peopleController, type PeopleState } from '../people/controller';
import { fakeServer, memoryStorage } from '../people/fake-server';
import { lastTurnOf } from '../people/replica';
import { peopleServer } from '../people/server';
import { drama, onDrama, type DramaEvents, type DramaName } from './drama';
import { lastReplySteps, replayController, undoReplayState } from './replay';
import { enemyRule } from './rule-reasons';
import { DraftTurn, isDirect } from './turn';

// The play page's real functions run here with the real event bus, game and draft. A name that a test does not give is
// a soft stub: it takes any call and does nothing.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const names = ['answerHold', 'aimed', 'tap', 'bite', 'stage', 'afterStage', 'showSavedEdit', 'animate', 'skipBoard', 'rushBoard', 'undo', 'undoOrReplay', 'playReply', 'finish', 'reply', 'passTurn',
  'showResult', 'recordFinishedMatch', 'concede', 'puzzleWin', 'endEntry', 'receiveOnline', 'sendOnline', 'replayReply'];
const program = parseSync(file.pathname, source).program.body;
const functions = program.filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end));
const mounted = source.match(/^ +(drama\.start\(.+\);)$/gm)!, contact = source.match(/^ {6}onCaptureContact: (\([\s\S]+?^ {6}\}),$/m)![1];
const code = transformSync(file.pathname, `${functions.join('\n')}\nfunction mount() { ${mounted[0]} }\nconst onCaptureContact = ${contact};`).code;
const soft: any = new Proxy(function () {}, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : soft, set: () => true, apply: () => undefined });
type Page = Record<string, any> & { tap(square: number): void; undo(): void; finish(): Promise<void>; mount(): void };
function page(known: Record<string, unknown>): Page {
  const scope = new Proxy(known, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
  });
  Object.assign(known, new Function('page', `with (page) { ${code}; return { ${names.join(', ')}, mount, onCaptureContact }; }`)(scope));
  return known as Page;
}

const square = (name: string) => parseSq(name);
/** One line for each event: its name, then what it says. */
function words<K extends DramaName>(name: K, event: DramaEvents[K]): string {
  const e = event as any, out: string[] = [name];
  if (name === 'matchStart') out.push(e.mode, `you ${e.you}`, `turn ${e.turn}`, ...['resumed', 'over', 'arranging'].filter(key => e[key]), ...e.lost.flat().map((piece: string) => `lost ${piece}`));
  if (e.name) out.push(e.name, `on ${e.targets.map(sqName).join(' ')}`, ...e.staged ? ['staged'] : []);
  if ('piece' in e) out.push(e.piece, 'to' in e ? `${sqName(e.from)}-${sqName(e.to)}` : `from ${sqName(e.from)}`);
  for (const lost of [e.captured ?? []].flat()) out.push(`x ${lost.piece} ${sqName(lost.square)}`);
  if (e.cast) out.push(`with ${e.cast.name}`);
  if (name === 'handOver') out.push(`to ${e.to}`);
  if (name === 'check') out.push(`${e.side} ${sqName(e.square)} by ${e.from.map(sqName).join(' ')}`);
  else if (e.check != null) out.push(`check ${e.check}`);
  if (e.mate) out.push('mate');
  if (name === 'matchEnd') out.push(e.result, e.how);
  if ('yours' in e) out.push(e.yours ? 'yours' : 'theirs');
  return out.join(' ');
}
const ALL: DramaName[] = ['matchStart', 'handOver', 'moveStaged', 'moveCommitted', 'replyMove', 'cardPlayed', 'powerCast', 'undo', 'check', 'contact', 'botThinking', 'botAnswers', 'matchEnd', 'matchLeft'];
const stops: (() => void)[] = [], services: ReturnType<typeof fixtureService>[] = [];
afterEach(async () => { stops.splice(0).forEach(stop => stop()); drama.left(); await Promise.all(services.splice(0).map(service => service.close())); });
function hear() {
  const log: string[] = [], events: unknown[] = [];
  for (const name of ALL) stops.push(onDrama(name, event => { log.push(words(name, event)); events.push(event); }));
  return { events, take: () => log.splice(0) };
}

/** The Bot answers with the moves of `replies`, as `from-to`. Its search also knows things that no event may tell. */
function match(fen: string, { you = 0 as Color, rules = {} as Partial<Rules>, replies = [] as string[], play = [] as string[], known = {} } = {}) {
  const game = new Game(undefined, rules);
  game.load(game.context.fromFen(fen));
  const pick = (move: string) => { const [from, to] = move.split('-').map(square); return game.legal.find(m => m.from === from && m.to === to)!; };
  for (const move of play) game.play(pick(move));
  const heard = hear();
  const at: Page = page({
    drama, game, draft: new DraftTurn(game), DraftTurn, player: you, cpu: () => (you ^ 1) as Color, S, typeOf, colorOf, isDirect, findKing, lastReplySteps, undoReplayState,
    boardReplay: replayController(), replyMotion: () => true, cells: Array.from({ length: 64 }, () => soft), sealing: [], resources: [], choice: [], lastActions: [], replySteps: [], detail: { querySelectorAll: () => [], querySelector: () => null },
    selected: null, inspected: null, thinking: false, ended: false, liveGame: true, fault: null, arrangement: undefined, clock: null, coach: null, playingAction: null, rushing: undefined, lastPlay: undefined, scroll: undefined, endReply: null, endResult: undefined, checkShown: false, keyed: false,
    saveBlocked: () => false, onlineActive: false, gauntletActive: false, gauntletPrompt: null, gauntletRun: null, gauntletSkill: null, trySpotlight: null, generation: 1, gameLevel: 0, SKILLS: ['casual'],
    secondTry: () => false, enemyRule, learningEntry: () => ({ short: '' }), stepLines: () => [], effectEndLines: () => [], turnActions: () => [],
    engine: { cancel() {}, think: async () => ({ move: pick(replies.shift()!), score: 271828, depth: 9, pv: ['271828'] }) }, gameBotOptions: () => ({}), legalBotMove: (_: Game, move: Move) => move, document: { hidden: false },
    later: (_: number, run: () => void) => { run(); }, armResult: () => ({ stop() {}, late: false }), swapInRow: () => false, button: () => soft, reducedMotion: () => true, holdMate: () => soft,
    board: { setPosition() {}, skip() {}, play: async (move: Move & { kind?: string }, _after: Position, land?: () => void) => { if (!move.kind) move.captures.forEach(sq => at.onCaptureContact(sq, true)); land?.(); } },
    ...known,
  });
  const move = (...squares: string[]) => squares.forEach(name => at.tap(square(name)));
  const turn = async () => { await at.finish(); await vi.waitFor(() => expect(at.thinking).toBe(false)); };
  return { at, game, move, turn, ...heard };
}

it('keeps the chosen piece while a slow press rests on its target, and reads any other piece', () => {
  const { at, move } = match('4k3/3q3p/3p4/3A4/8/8/8/4K3 w - - 0 9', { known: { choice: [], saveBlocked: () => false, lockedLine: () => false } });
  move('d5');
  at.pressed = square('d7'); at.answerHold();
  expect([at.selected, at.aimed(square('d7')), at.aimed(square('h7'))]).toEqual([square('d5'), true, false]);
  move('d7');
  expect(at.draft.steps[0].move.captures).toEqual([square('d7')]);
  at.checkShown = true;
  at.undo();
  expect(at.checkShown, 'the check that you took back was not heard for the next one').toBe(false);
  at.selected = square('d5'); at.pressed = square('h7'); at.answerHold();
  expect([at.selected, at.inspected]).toEqual([null, square('h7')]);
});

it('selects the piece tapped while the Bot thinks, using only the new position', async () => {
  const { at, move, turn } = match('7k/8/8/8/6p1/8/P6P/K7 w - - 0 9', { replies: ['g4-g3'] });
  move('a2', 'a3');
  const reply = turn();
  move('h2');
  expect([at.thinking, at.inspected, at.selected]).toEqual([true, square('h2'), null]);
  await reply;
  expect(at.selected).toBe(square('h2'));
  expect(at.draft.targets(at.selected).sort()).toEqual(['g3', 'h3', 'h4'].map(square).sort());
  expect(at.draft.length).toBe(0);
  move('h4');
  expect(at.draft.canFinish).toBe(true);
});

it.each([[true, undefined], [false, 'true']])('shows the way of the reply with a still arrow only when nothing moves (motion %s)', async (moves, trace) => {
  const screen = { dataset: {} as Record<string, string>, querySelector: () => null }, drawMarks = vi.fn(() => screen.dataset.traceReply);
  const { move, turn } = match('7k/8/8/8/6p1/8/P6P/K7 w - - 0 9', { replies: ['g4-g3'], known: { screen, drawMarks, replyMotion: () => moves } });
  move('a2', 'a3');
  await turn();
  expect(screen.dataset.traceReply).toBe(trace);
  if (!moves) expect(drawMarks).toHaveLastReturnedWith('true');
});

it.each([
  ['a captured piece', 'h3-h2', ['h2'], null],
  ['an enemy', 'h3-h4', ['h8'], 'h8'],
  ['a cancelled choice', 'h3-h4', ['h2', 'h2'], null],
] as const)('does not select %s when the turn returns', async (_, action, taps, reading) => {
  const { at, move, turn } = match('7k/8/8/8/8/7r/P6P/K7 w - - 0 9', { replies: [action] });
  move('a2', 'a3');
  const reply = turn();
  move(...taps);
  await reply;
  expect([at.selected, at.inspected, at.draft.length]).toEqual([null, reading && square(reading), 0]);
});

it('reads an enemy beyond the selected piece’s reach and still stages legal captures', () => {
  const refuse = vi.fn(), announce = vi.fn();
  const { at, move } = match('4k3/6pp/8/3a4/3p4/1N6/4P2P/R3K3 w - - 0 9', {
    known: { refuse, announce, nameOf: () => 'Archer', sqName, learningEntry: () => ({ short: 'Shoot over pieces.' }) },
  });
  move('e2', 'd5');
  expect(refuse).not.toHaveBeenCalled();
  expect(announce).toHaveBeenLastCalledWith('Archer d5. Shoot over pieces.');
  expect([at.selected, at.inspected, at.draft.length]).toEqual([null, square('d5'), 0]);
  move('d5');
  expect(at.inspected).toBe(square('d5'));
  move('b3', 'd4');
  expect(at.draft.steps[0].move.captures).toEqual([square('d4')]);
  move('d5');
  expect([at.inspected, at.draft.canFinish]).toEqual([square('d5'), true]);
  expect(refuse).not.toHaveBeenCalled();
});

it.each(['symbols', 'figures'])('updates the turn panel after a capture on the Paper board with %s', async pieceView => {
  const frames: (() => void)[] = [];
  let panel = 0, land = () => {};
  const { at, move } = match('4k3/8/8/8/3p4/1N6/8/4K3 w - - 0 9', { known: {
    pieceView, boardHost: { dataset: { engine: 'papercraft' } }, boardStyle: 'paper', update: () => { panel = at.draft.length; },
    afterStrikeFrame: (_: unknown, paint: () => void) => { frames.push(paint); }, earlyPress: () => () => {}, hits: () => false,
    // Figures travel to the capture. Symbols have no travel, so their play ends at once.
    board: { setPosition() {}, skip() {}, mark() {}, play: () => pieceView === 'symbols' ? Promise.resolve() : new Promise<void>(done => { land = done; }) },
  } });
  move('b3', 'd4');
  expect(at.draft.length).toBe(1);
  await new Promise(done => setTimeout(done));
  // Only a strike that travels may hold the panel, and only until its first frame.
  expect(panel).toBe(pieceView === 'symbols' ? 1 : 0);
  frames.forEach(paint => paint());
  expect(panel).toBe(1);
  land();
});

it('still tells that blow in a friend\'s live turn, which ends as soon as the board is touched, but not in a Replay', () => {
  for (const [again, told] of [[false, 1], [true, 0]] as const) {
    const { at, take } = match('4k3/8/8/8/3p4/1N6/8/4K3 w - - 0 9'), before = at.game.pos;
    at.playingAction = { before, move: at.game.legal.find((m: Move) => m.captures.length), again };
    at.boardReplay = { cancel() { at.playingAction = null; } }; // the end of a playback forgets its action (playReply)
    take(); at.skipBoard();
    expect(take().filter(line => line.startsWith('contact'))).toHaveLength(told);
  }
});

it('speaks the checked King rule without ending the active Beast chain', () => {
  const announce = vi.fn();
  const { at, move } = match('2s5/KPk5/1N6/2N5/1P6/8/8/8 b - - 0 1', {
    you: 1, known: { announce, nameOf: () => 'King', sqName, learningEntry: () => ({ short: 'Move one safe square.' }) },
  });
  move('c8', 'b7', 'a7');
  expect(announce).toHaveBeenLastCalledWith('King a7. You never capture the King. Trap him.');
  move('b6');
  expect(at.draft.captures).toEqual([square('b7'), square('b6')]);
});

it('keeps the next Beast capture available after reading a different enemy', () => {
  const { at, move } = match('7k/6b1/5n2/4p3/3S4/8/8/B5K1 w - - 0 9');
  move('d4', 'e5', 'h8');
  expect(at.inspected).toBe(square('h8'));
  expect(at.draft.captures).toEqual([square('e5')]);
  move('f6', 'g7');
  expect(at.draft.captures).toEqual(['e5', 'f6', 'g7'].map(square));
  expect(at.draft.canFinish).toBe(true);
});

it('announces check and both choices without declaring a win before End turn', () => {
  const announce = vi.fn();
  const { move } = match('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 9', { known: { announce } });
  move('a1', 'a8');
  expect(announce).toHaveBeenLastCalledWith('Check. End turn, or undo.');
});

it('tells a real match against the Bot in order, from the start to checkmate', async () => {
  const { at, move, turn, take, events } = match('3r3k/p5pp/8/8/8/8/P4PPP/1R1Q2K1 w - - 0 20', { replies: ['d8-d1', 'a7-a6'] });
  at.mount();
  expect(take()).toEqual(['matchStart bot you 0 turn 0']);
  move('a2', 'a3'); at.undo(); move('a2', 'a4');
  expect(take()).toEqual(['moveStaged pawn a2-a3 yours', 'undo pawn a2-a3 yours', 'moveStaged pawn a2-a4 yours']);
  await turn();
  expect(take()).toEqual([
    'moveCommitted pawn a2-a4 yours', 'handOver to 1 theirs', 'botThinking theirs',
    'botAnswers theirs', 'replyMove rook d8-d1 x queen d1 check 0 theirs', 'check 0 g1 by d1 yours', 'contact rook from d8 x queen d1 theirs', 'handOver to 0 check 0 yours',
  ]);
  // Replay shows the same move again: nothing new happens in the match.
  at.undoOrReplay();
  await vi.waitFor(() => expect(at.boardReplay.running).toBe(false));
  expect(take()).toEqual([]);
  move('b1', 'd1');
  expect(take()).toEqual(['moveStaged rook b1-d1 x rook d1 yours', 'contact rook from b1 x rook d1 yours']);
  await turn();
  expect(take()).toEqual(['moveCommitted rook b1-d1 x rook d1 yours', 'handOver to 1 theirs', 'botThinking theirs', 'botAnswers theirs', 'replyMove pawn a7-a6 theirs', 'handOver to 0 yours']);
  move('d1', 'd8');
  await turn();
  expect(take()).toEqual(['moveStaged rook d1-d8 check 1 yours', 'check 1 h8 by d8 theirs', 'moveCommitted rook d1-d8 check 1 mate yours', 'matchEnd win checkmate']);
  at.endEntry(); at.endEntry();
  expect(take()).toEqual(['matchLeft']);
  // Plain copies only, and nothing of the search.
  expect(structuredClone(events)).toEqual(events);
  expect(JSON.stringify(events)).not.toContain('271828');
});

it('only committed moves and replies have a mate field, even when the draft already gives mate', async () => {
  const { at, move, turn, events } = match('7k/6pp/8/8/8/8/8/3R2K1 w - - 0 1');
  at.mount();
  move('d1', 'd8');
  expect(events[1]).toMatchObject({ check: 1 });
  expect(events[1]).not.toHaveProperty('mate');
  at.undo();
  expect(events.at(-1)).not.toHaveProperty('mate');
  move('d1', 'd8');
  await turn();
  expect(events.filter(e => e && typeof e === 'object' && 'mate' in e)).toEqual([expect.objectContaining({ mate: true, yours: true })]);
  stops.splice(0).forEach(stop => stop());
  const other = match('7k/6pp/8/8/8/8/8/3R2K1 w - - 0 1', { you: 1, replies: ['d1-d8'] });
  other.at.mount(); await other.at.reply();
  expect(other.events).toContainEqual(expect.objectContaining({ mate: true, yours: false }));
});

it('undo tells the last bite of a Beast, and a mark that moves no piece', async () => {
  const beast = match('7k/6b1/5n2/4p3/3S4/8/8/B5K1 w - - 0 1');
  beast.at.mount(); beast.take();
  beast.move('d4', 'e5', 'f6'); beast.at.undo();
  expect(beast.take()).toEqual(['moveStaged beast d4-e5 x pawn e5 yours', 'contact beast from d4 x pawn e5 yours',
    'moveStaged beast e5-f6 x knight f6 yours', 'contact beast from e5 x knight f6 yours', 'undo beast e5-f6 x knight f6 yours']);
  beast.move('f6', 'g7'); beast.take();
  await beast.turn();
  expect(beast.take()).toEqual([expect.stringMatching(/^moveCommitted beast d4-g7 x pawn e5 x knight f6 x bishop g7 check 1 mate yours$/), 'matchEnd win checkmate']);
  stops.splice(0).forEach(stop => stop());

  const frost = match('4k3/8/8/3n4/8/8/8/4K2R w - - 0 1', { rules: { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] } });
  frost.at.mount(); frost.take();
  frost.at.draft.arm('freeze'); frost.move('d5'); frost.at.undo();
  expect(frost.take()).toEqual(['powerCast Freeze on d5 staged yours', 'moveStaged knight d5-d5 with Freeze yours', 'undo knight d5-d5 with Freeze yours']);
});

it('a card names its player, also when it moves an enemy piece, and comes before the reply', async () => {
  const { at, move, turn, take, events } = match('4k3/7p/8/8/8/2N5/8/4K3 w - - 0 1', { replies: ['c3-c4'], rules: { ...POWERS_BALANCED, kings: [null, null], hands: [['Haste'], ['Curse']] } });
  at.mount(); take();
  at.draft.arm('haste'); move('e1', 'e2');
  expect(take()).toEqual(['cardPlayed Haste on e2 staged yours', 'moveStaged king e1-e2 with Haste yours']);
  at.undo(); move('e1', 'f1'); take(); events.length = 0;
  at.game.play = vi.fn(at.game.play.bind(at.game));
  await turn();
  const log = take(), card = log.findIndex(line => line.startsWith('cardPlayed'));
  expect(log.slice(card)).toEqual(['cardPlayed Curse on c4 theirs', 'replyMove knight c3-c4 with Curse theirs', 'handOver to 0 yours']);
  expect(events).toContainEqual(expect.objectContaining({ kind: 'card', name: 'Curse', via: null, by: 1 }));
});

it('a loaded game tells what stands on the board and none of its old moves; a finished one does not end again', async () => {
  const fen = '3r3k/p5pp/8/8/8/8/P4PPP/1R1Q2K1 w - - 0 20', loaded = match(fen, { play: ['a2-a4', 'd8-d1'] });
  loaded.at.mount();
  expect(loaded.take()).toEqual(['matchStart bot you 0 turn 0 resumed lost queen check 0']);
  loaded.move('b1', 'd1');
  expect(loaded.take()[0]).toBe('moveStaged rook b1-d1 x rook d1 yours');
  stops.splice(0).forEach(stop => stop());

  // Continue on the Bot's turn: it thinks at once, and no turn passes before its answer.
  const waiting = match(fen, { play: ['a2-a4'], replies: ['a7-a6'] });
  waiting.at.mount(); await waiting.at.reply();
  expect(waiting.take()).toEqual(['matchStart bot you 0 turn 1 resumed', 'botThinking theirs', 'botAnswers theirs', 'replyMove pawn a7-a6 theirs', 'handOver to 0 yours']);
  stops.splice(0).forEach(stop => stop());

  const over = match('7k/6pp/8/8/8/8/8/3R2K1 w - - 0 1', { play: ['d1-d8'], known: { ended: true } });
  over.at.mount(); over.at.showResult();
  expect(over.take()).toEqual(['matchStart bot you 0 turn 1 resumed over check 1']);
});

it('tells the other ends once: resignation, the clock, a solved puzzle and a draw', () => {
  const quiet = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1';
  const end = (act: (at: Page) => void, fen = quiet, known = {}) => {
    const { at, take } = match(fen, { known });
    at.mount(); take(); act(at); act(at); stops.splice(0).forEach(stop => stop());
    return take();
  };
  expect(end(at => at.concede(false))).toEqual(['matchEnd loss resignation']);
  expect(end(at => at.concede(true))).toEqual(['matchEnd loss timeout']);
  expect(end(at => at.puzzleWin(), quiet, { gauntletActive: true, gauntletPrompt: 'Win the Queen.' })).toEqual(['matchEnd win solved']);
  expect(end(at => at.showResult(), '7k/5Q2/8/8/8/8/8/K7 b - - 0 1')).toEqual(['matchEnd draw stalemate']);
});

it('starts a win with the result, not with the older reply of the Bot', () => {
  for (const [play, said] of [[['a1-a2'], 'You win.'], [['a1-a2', 'h8-h7'], 'OLD REPLY. You win.']] as const) {
    const announce = vi.fn(), { at } = match('7k/8/8/8/8/8/8/K7 w - - 0 1', { play: [...play], known: { announce, replyText: () => 'OLD REPLY.', spokenResult: () => 'You win.', fallen: () => false, resigned: null } });
    at.showResult();
    expect(announce).toHaveBeenLastCalledWith(said);
  }
});

it('says the count of the Beast exercise after each capture', () => {
  const announce = vi.fn(), { move } = match('7k/6b1/5n2/4p3/3S4/8/8/B5K1 w - - 0 1', { known: {
    announce, stepLines: () => ['Another capture is optional.'], controls: { state: { textContent: '' } }, gauntletRun: { sealLine: () => ['Beast captures. 1 of 3.', 'Capture again.'] } } });
  move('d4', 'e5');
  expect(announce.mock.lastCall![0]).toMatch(/^Beast captures\. 1 of 3\. Capture again\./);
});

it('counts each finished full match once, and never a short battle or one more try from a turn', () => {
  for (const [fen, act] of [
    ['4k3/8/8/8/8/8/8/R3K3 w - - 0 1', (at: Page) => at.concede(false)],
    ['7k/5Q2/8/8/8/8/8/K7 b - - 0 1', (at: Page) => at.showResult()],
  ] as const) for (const [battle, again, times] of [[undefined, false, 1], [{}, false, 0], [undefined, true, 0]] as const) {
    const countGame = vi.fn(), { at } = match(fen, { known: { countGame, battleAt: () => battle, secondTry: () => again } });
    act(at);
    expect(countGame).toHaveBeenCalledTimes(times);
  }
});

it('cannot resign a stalemate during the final move animation', () => {
  const countGame = vi.fn(), { at } = match('7k/5Q2/8/8/8/8/8/K7 b - - 0 1', { known: { countGame, battleAt: () => undefined } });
  expect(at.concede(false)).toBe(false);
  expect(countGame).not.toHaveBeenCalled();
  at.showResult();
  expect(countGame).toHaveBeenCalledOnce();
});

it('time that runs out under the open promotion sheet ends the match once', () => {
  const countGame = vi.fn(), cue = vi.fn(); let open = true;
  // To close the sheet draws the page, and that frame sees the end of the time too.
  const gameHelp = { close() { if (open) { open = false; at.concede(true); } } };
  const { at } = match('7k/P7/8/8/8/8/8/K7 w - - 0 1', { known: { countGame, cue, gameHelp, battleAt: () => undefined } });
  at.concede(true);
  expect(countGame).toHaveBeenCalledTimes(1); expect(cue.mock.calls).toEqual([['defeat']]);
});

async function online(setup: MatchSetup) {
  const games = fixtureService({ createMatch, loadMatch });
  services.push(games);
  const id = await games.seedPosition(setup, true), server = fakeServer(games), pageEngine = (await games.view('bob', id)).engine_fingerprint ?? undefined;
  const open = async (actor: string) => {
    const client = peopleController({ server: peopleServer(onlineClient({ token: async () => actor, fetch: server.fetch, wait: async () => {} })), userId: actor, storage: memoryStorage(), pageEngine });
    await client.open(id); return client;
  };
  return { light: await open('bob'), dark: await open('alice') };
}
/** The online page of one player. Its start() mounts the board and keeps the rest of the page out. */
function onlinePage(client: Awaited<ReturnType<typeof online>>['light']) {
  const heard = hear(), at: Page = page({
    drama, DraftTurn, S, typeOf, colorOf, isDirect, findKing, lastReplySteps, lastTurnOf, boardReplay: replayController(), replyMotion: () => true, board: undefined, screen: soft,
    cells: [], sealing: [], resources: [], choice: [], lastActions: [], replySteps: [], detail: { dataset: {}, querySelectorAll: () => [] }, document: { hidden: false, querySelector: () => null }, setTimeout: () => 0,
    selected: null, inspected: null, thinking: false, ended: false, arrangement: undefined, playingAction: null, rushing: undefined, lastPlay: undefined, scroll: undefined, endReply: null, endResult: undefined, checkShown: false, inApp: false,
    arrival: undefined, leaveArrival: () => {}, friendsOn: () => false,
    onlineActive: true, onlineState: undefined, onlineReconnecting: false, mountingOnline: false, shownRevision: -1, reading: 'normal', generation: 1, gauntletPrompt: null, gauntletActive: false, trySpotlight: null,
    flyFirst: (_: unknown, __: unknown, play: () => Promise<unknown>) => play(), people: { controller: client }, armResult: () => ({ stop() {}, go() {} }), holdMate: () => soft,
    start: async ({ game, draft, player }: { game: Game; draft: DraftTurn; player: Color }) => {
      Object.assign(at, { game, draft, player, cpu: () => player ^ 1, ended: at.onlineState.phase === 'over' });
      at.board = { setPosition() {}, skip() {}, play: async (move: Move, _after: Position, land?: () => void) => { move.captures.forEach(sq => at.onCaptureContact(sq, true)); land?.(); } };
      at.mount();
    },
  });
  client.subscribe((state: PeopleState) => at.receiveOnline(state));
  at.receiveOnline(client.state());
  return { at, ...heard };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const play = async (client: Awaited<ReturnType<typeof online>>['light'], from: string, to: string) => {
  client.stage(client.state().draft!.at(square(from), square(to))[0]);
  expect(await client.send()).toBe(true);
};
const ONLINE = { fen: '3r3k/p5pp/8/8/8/8/P4PPP/1R1Q2K1 w - - 0 20', kings: 'none,none' };

it('an online game tells each accepted turn once, and its end', async () => {
  const { light, dark } = await online(ONLINE), { at, take } = onlinePage(light);
  await settle();
  expect(take()).toEqual(['matchStart online you 0 turn 0']);
  light.stage(light.state().draft!.at(square('a2'), square('a4'))[0]);
  await at.sendOnline(false); await settle();
  expect(take()).toEqual(['moveCommitted pawn a2-a4 yours', 'handOver to 1 theirs']);
  // A poll with nothing new and a draw offer change no turn.
  await light.refresh(); await light.offerDraw(); await settle();
  expect(take()).toEqual([]);
  await dark.refresh(); await play(dark, 'd8', 'd1'); await light.refresh(); await settle();
  expect(take()).toEqual(['replyMove rook d8-d1 x queen d1 check 0 theirs', 'check 0 g1 by d1 yours', 'handOver to 0 check 0 yours', 'contact rook from d8 x queen d1 theirs']);
  await dark.resign(); await light.refresh(); await settle();
  expect(take()).toEqual(['matchEnd win resignation']);
}, 15_000);

it('an online turn and a quick reply that arrive in one update keep their order', async () => {
  const { light, dark } = await online(ONLINE), { at, take } = onlinePage(light);
  await settle(); take();
  const before = { ...light.state(), view: { ...light.state().view! } }, hear = at.receiveOnline;
  at.receiveOnline = () => {};
  await play(light, 'a2', 'a4'); await dark.refresh(); await play(dark, 'd8', 'd1'); await light.refresh();
  expect(light.state().view!.revision - before.view.revision).toBe(2);
  hear({ ...light.state() }); await settle();
  expect(take()).toEqual(['moveCommitted pawn a2-a4 yours', 'handOver to 1 theirs', 'replyMove rook d8-d1 x queen d1 check 0 theirs', 'check 0 g1 by d1 yours', 'handOver to 0 check 0 yours']);
}, 15_000);

it('an online game that loads, or comes back after a lost connection, does not tell the moves that it missed', async () => {
  const { light, dark } = await online(ONLINE);
  await play(light, 'a2', 'a4'); await dark.refresh();
  const { at, take } = onlinePage(dark);
  await settle();
  expect(take()).toEqual(['matchStart online you 1 turn 1 resumed']);
  await play(dark, 'd8', 'd1'); await settle(); take();
  await light.refresh(); await play(light, 'b1', 'd1');
  at.onlineReconnecting = true;
  await dark.refresh(); await settle();
  expect(take()).toEqual(['handOver to 1 yours']);
}, 15_000);

it('works nothing out with no listener, and an error in a listener stops nobody', async () => {
  const game = new Game(), move = game.legal.find(m => !m.captures.length)!;
  // With nobody listening the facts are not read at all: these rules would throw.
  const broken = { rules: { hands: [[], []] }, get inCheck(): never { throw new Error('The facts were read.'); } } as never;
  expect(() => drama.staged(broken, game.pos, move, game.pos)).not.toThrow();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {}), heard: string[] = [];
  const first = onDrama('moveStaged', () => { heard.push('first'); first(); });
  stops.push(first, onDrama('moveStaged', () => { throw new Error('A listener fails.'); }), onDrama('moveStaged', async () => { throw new Error('A listener fails later.'); }), onDrama('moveStaged', () => { heard.push('last'); }));
  drama.staged(game.context, game.pos, move, game.context.makeMove(game.pos, move));
  drama.staged(broken, game.pos, move, game.pos);
  drama.staged(game.context, game.pos, move, game.context.makeMove(game.pos, move));
  expect(heard).toEqual(['first', 'last', 'last']);
  // Two failures for each of the two events that were told, and one for the facts that could not be read. None leaves this file.
  await settle();
  expect(log).toHaveBeenCalledTimes(5);
  log.mockRestore();
});

it('main.ts tells matchStart when the new screen is in the page, before anything can act on it', () => {
  expect(mounted).toHaveLength(1);
  const start = source.slice(source.indexOf('async function start('), source.indexOf('function artFailed('));
  // The first call belongs to the next lesson on the same board: the screen is already in the page, and the call follows update().
  expect(start.split('\n').find(line => line.includes('drama.start('))).toContain("update(); drama.start(game, draft.position, player, 'puzzle', false, false);");
  const told = start.lastIndexOf('drama.start('), lines = start.split('\n');
  expect(start.indexOf('root.replaceChildren(screen)')).toBeLessThan(told);
  expect(lines[start.slice(0, told).split('\n').length - 2].trim()).toBe('layout(); update();');
  expect(start.slice(start.indexOf('board = view;'), told)).not.toContain('await ');
  expect(start.slice(told)).toContain('void reply()');
});

it('starts a reused practice board only after the new position and before the player can act', () => {
  const start = source.slice(source.indexOf('async function start('), source.indexOf('function artFailed('));
  const reuse = start.slice(start.indexOf('if (sameSeat && keep)'), start.indexOf("screen = el('section', 'play-game')"));
  expect(start.match(/drama\.start\(/g)).toHaveLength(2);
  expect(reuse).toMatch(/keep\.setPosition\(draft\.position, game\.context\);[\s\S]*update\(\);\s+drama\.start\(game, draft\.position, player, 'puzzle', false, false\);\s+moveCursor\(cursor\);/);
  expect(reuse).not.toContain('await ');
});

it('tells a push, a swap, castling, a promotion and a leap, and nothing about them on a plain move', () => {
  const { events } = hear(), facts = (fen: string, from: string, to: string, rules: Partial<Rules> = {}) => {
    const game = new Game(undefined, rules);
    game.load(game.context.fromFen(fen));
    const move = game.legal.find(m => m.from === square(from) && (m.shove?.from ?? m.to) === square(to) && (m.shove || !m.captures.length))!;
    drama.start(game, game.pos, 0, 'bot', false, false);
    events.length = 0;
    drama.staged(game.context, game.pos, move, game.pos);
    expect(structuredClone(events)).toEqual(events);
    const { pushed, swapped, promo, castled, leapt } = events[0] as DramaEvents['moveStaged'];
    return { pushed, swapped, promo, castled, leapt };
  };
  const none = { pushed: undefined, swapped: undefined, promo: undefined, castled: undefined, leapt: undefined };
  expect(facts('4k3/8/8/8/3P4/3O4/8/4K3 w - - 0 9', 'd3', 'd4')).toEqual({ ...none, pushed: { piece: 'pawn', side: 0, square: square('d4') } });
  expect(facts('4k3/8/8/8/3r4/3O4/8/4K3 w - - 0 9', 'd3', 'd4')).toEqual({ ...none, pushed: { piece: 'rook', side: 1, square: square('d4') } });
  expect(facts('4k3/8/8/8/8/8/8/M3K3 w - - 0 9', 'a1', 'e1')).toEqual({ ...none, swapped: { piece: 'king', side: 0, square: square('e1') } });
  expect(facts('4k3/P7/8/8/8/8/8/4K3 w - - 0 9', 'a7', 'a8').promo).toBeTruthy();
  expect(facts('4k3/8/8/8/8/8/8/4K2R w K - 0 9', 'e1', 'g1', { classicChess: true })).toEqual({ ...none, castled: true });
  expect(facts('4k3/8/8/8/8/P7/8/R3K3 w - - 0 9', 'a1', 'a2')).toEqual(none);
});

it('tells a crown that the Bot king gave up as the win of the player, with the crown as its cause', () => {
  const heard = hear();
  for (const you of [0, 1] as const) {
    const game = new Game();
    drama.start(game, game.pos, you, 'bot', false, false);
    drama.ended(game, 'crown');
  }
  expect(heard.take().filter(line => line.startsWith('matchEnd'))).toEqual(['matchEnd win crown', 'matchEnd win crown']);
});

it('tells when the medal may leave only when a drawn movement says it', async () => {
  for (const medal of [undefined, { wait: 640, x: -1 }]) {
    const { at, move, events } = match('3r3k/p5pp/8/8/8/8/P4PPP/1R1Q2K1 w - - 0 20');
    at.board = { setPosition() {}, skip() {}, play: async (move: Move, _after: Position, land?: () => void) => { move.captures.forEach(sq => at.onCaptureContact(sq, true, false, medal)); land?.(); } };
    at.mount(); move('d1', 'd8'); const contact = events.find(e => (e as { captured?: unknown[] }).captured && !Array.isArray((e as { captured?: unknown }).captured)) as { medal?: unknown };
    expect(contact).toBeDefined(); expect('medal' in contact).toBe(!!medal); expect(contact.medal).toEqual(medal && { ...medal, stand: [1, 6, 8, 13, 14, 15, 48, 54, 55, 63] }); // everybody but the winner (d1) and the captured one (d8)
  }
});
