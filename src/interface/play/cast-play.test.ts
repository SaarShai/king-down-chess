import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { GameRules } from '../../game-rules';
import { parseSq, type Move, type Position } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { castOf, decreeOf } from './cast';

const noop = () => {};

const filename = new URL('./main.ts', import.meta.url);
const source = readFileSync(filename, 'utf8');
const declarations = parseSync(filename.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['animate', 'castBeat', 'castHidden', 'skipBoard', 'closeStaleDialogs', 'showSavedEdit', 'undo', 'rewindStep', 'reply', 'turnWords'].includes(node.id?.name ?? ''));
// Run the play screen's real move playback, board skip, game end and Undo with a recording effect layer.
const page = transformSync(filename.pathname, declarations.map(node => source.slice(node.start, node.end)).join('\n')).code;

const rules = new GameRules({ ...POWERS_BALANCED, kings: [null, null], hands: [['SkyLift', 'Haste'], []] });
const before = rules.fromFen('4k3/8/8/8/8/8/8/R1B1K3 w - - 0 1');
const lift = rules.legalMoves(before).find(m => m.power === 'skylift')!;
const haste = rules.legalMoves(before).find(m => m.power === 'haste' && m.from === parseSq('a1'))!;

function screen({ hidden = false } = {}) {
  const cancel = vi.fn(), cells = Array.from({ length: 64 }, (_, i) => ({ square: i }));
  const castIn = vi.fn(() => ({ cancel, finish: noop }));
  const draft = { length: 1, steps: [{ before, move: lift }], previewMove: undefined, chain: false, open: false, now: before, position: before, undo: noop };
  const scope: Record<string, unknown> = {
    boardStyle: 'classic', boardHost: {dataset: {}}, pieceView: 'figures', decreeOf, swordAsked: () => false,
    document: { hidden }, castIn, castOf, cells, detail: { querySelector: () => null, querySelectorAll: () => [] }, nodes: { title: {} }, casting: undefined,
    board: { setPosition: noop, skip: noop, play: (_m: Move, _a: Position, land?: () => void) => { land?.(); return new Promise<void>(() => {}); } },
    game: { context: { inCheck: () => false } }, newCheck: () => false, nextMarksAt: 0, dropped: new WeakSet(), pixel: () => false, off: () => false, checkShown: false, cancelCheckPulse: noop, playingAction: null, scroll: undefined,
    endSeal: noop, beat: undefined, rewind: undefined, boardReplay: { cancel: noop }, endCardFlight: noop, endReply: null, drawMarks: noop, refuse: noop,
    gameDialog: undefined, resignDialog: undefined, decision: undefined, draft, thinking: false, ended: false, onlineActive: false, writer: { blocked: false }, saveBlocked: () => false, gauntletActive: false, gauntletRun: null, gauntletSkill: null, gauntletBoss: null, gameHelp: undefined,
    drama: { undone: noop, thinking: noop, replied: noop }, rivalName: () => 'Spirit King', crown: undefined, normalBotMatch: () => false,
    arena: { skipped: noop }, clearChoice: noop, hits: noop, shown: null, resources: [], selected: null, inspected: null, notice: '', lastActions: [], save: noop, update: noop, announce: noop,
    text: {}, cue: noop, pulse: noop, edgeLight: noop, holdCoach: noop, coach: null, controls: { undo: { querySelector: () => null } }, tween: noop, ease: {}, reducedMotion: () => true, colorOf: () => 0,
  };
  runInNewContext(page, scope, { filename: filename.pathname });
  const animate = (m: Move, from = before) => { void (scope.animate as (b: Position, m: Move, a: Position) => Promise<unknown>)(from, m, rules.makeMove(from, m)); };
  return { scope, castIn, cancel, animate };
}

it('leaves the first marks to a synchronous update but still paints the landing and a standalone reply', () => {
  const { scope } = screen();
  const draw = vi.fn();
  let land = noop;
  scope.drawMarks = draw;
  scope.board = { setPosition: noop, play: (_m: Move, _a: Position, onLand: () => void) => {
    land = onLand;
    return new Promise<void>(() => {});
  } };
  const play = scope.animate as (before: Position, move: Move, after: Position, marksInUpdate?: boolean) => void;
  play(before,lift,rules.makeMove(before,lift),true);
  expect(draw).not.toHaveBeenCalled();
  land();
  expect(draw).toHaveBeenCalledOnce();
  play(before,lift,rules.makeMove(before,lift));
  expect(draw).toHaveBeenCalledTimes(2);
});

it('the caster sees the beat of the card family at the landing, at the squares the card changes', () => {
  const { castIn, animate } = screen();
  animate(lift);
  expect(castIn).toHaveBeenCalledOnce();
  expect(castIn).toHaveBeenCalledWith('trade', [{ square: lift.from }, { square: lift.to }], expect.any(Function));
  animate(rules.legalMoves(before).find(m => !m.power)!);
  expect(castIn).toHaveBeenCalledOnce();
});

it('a board tap, a reply and the game end clear the beat at once', () => {
  for (const end of ['tap', 'reply', 'game end'] as const) {
    const { scope, cancel, animate } = screen();
    animate(lift);
    if (end === 'tap') (scope.skipBoard as () => void)();
    else if (end === 'reply') animate(rules.legalMoves(before).find(m => !m.power)!);
    else (scope.closeStaleDialogs as () => void)();
    expect(cancel, end).toHaveBeenCalled();
  }
});

it('Undo of a card clears its beat and plays none', () => {
  const { scope, castIn, cancel, animate } = screen();
  animate(lift);
  (scope.undo as () => void)();
  expect(cancel).toHaveBeenCalledOnce();
  expect(castIn).toHaveBeenCalledOnce();
});

it('uses the stone board cast for either army and keeps the landing on both flat boards and Symbols', () => {
  for (const [boardStyle,engine,pieceView] of [['classic','','figures'],['pixel','pixel','figures'],['paper','papercraft','symbols'],
    ['paper','papercraft','figures'],['pixel','papercraft','figures'],['pixel','papercraft','symbols']]) {
    const { scope, animate, castIn } = screen();
    Object.assign(scope,{ boardStyle, pieceView, boardHost: { dataset: { engine } } });
    animate(haste);
    expect(castIn).toHaveBeenCalledTimes(engine === 'papercraft' && pieceView === 'figures' ? 0 : 1);
  }
});

it('a hidden page plays no beat', () => {
  const { castIn, animate } = screen({ hidden: true });
  animate(lift);
  expect(castIn).not.toHaveBeenCalled();
});

it('Haste: the card beat plays at the first move only; the second move clears it', () => {
  const { castIn, cancel, animate } = screen();
  animate(haste);
  expect(castIn).toHaveBeenCalledWith('shift', [{ square: haste.from }, { square: haste.to }], expect.any(Function));
  const hasted = rules.makeMove(before, haste), second = rules.legalMoves(hasted).find(m => !m.pass)!;
  expect(second.power).toBeUndefined();
  animate(second, hasted);
  expect(castIn).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalled();
});

it('no new beat after the game has ended (the checkmate hold has that moment)', () => {
  const { scope, castIn, animate } = screen();
  scope.ended = true;
  animate(lift);
  expect(castIn).not.toHaveBeenCalled();
});

it('a page that becomes hidden clears the beat, so a quick tab switch does not resume it part drawn', () => {
  const { scope, cancel, animate } = screen();
  animate(lift);
  (scope.document as { hidden: boolean }).hidden = true;
  (scope.castHidden as () => void)();
  expect(cancel).toHaveBeenCalledOnce();
});

it('a bot Haste followed by a pass clears the Haste beat at the pass', async () => {
  const { scope, castIn, cancel } = screen();
  const plan = [haste, { from: 0, to: 0, captures: [], pass: true }] as Move[];
  const game = {
    pos: before, status: 'playing', history: [] as unknown[], legal: [], context: { inCheck: () => false, positionKey: () => '' },
    play(m: Move) { game.history.push({ pos: game.pos, move: m }); game.pos = m.pass ? { ...game.pos, turn: 1 } : rules.makeMove(game.pos, m); },
  };
  Object.assign(scope, {
    game, cpu: () => 0, generation: 1, engine: { think: async () => ({ move: plan.shift() }) }, gameBotOptions: () => ({}), pacedReplies: () => false, performance: { now: () => 0 }, gauntletPolicy: undefined, legalBotMove: (_game: unknown, move: unknown) => move, SKILLS: [{}], gameLevel: 0,
    calm: () => true, turnText: () => '', turnActions: () => [], effectEndLines: () => [], sentence: () => '', cards: () => [], player: 1,
    DraftTurn: class {}, lastReplySteps: () => [], passTurn: noop, replyText: () => '', openingWords: () => '', acting: '', fault: null,
    board: { ...(scope.board as object), play: (_m: Move, _a: Position, land?: () => void) => { land?.(); return Promise.resolve(); } },
  });
  await (scope.reply as () => Promise<void>)();
  expect(scope.fault).toBeNull();
  expect(castIn).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalled();
});

it('drops a reply for a held action when a different game takes the page', async () => {
  const { scope } = screen();
  let answer!: (r: { move: Move }) => void, searches = 0;
  const original = {
    pos: before, status: 'playing', history: [] as unknown[],
    play(m: Move) { this.history.push({ pos: this.pos, move: m }); this.pos = rules.makeMove(this.pos, m); },
  };
  const next = { ...original, history: [] };
  Object.assign(scope, {
    game: original, cpu: () => 0, generation: 1, SKILLS: [{}], gameLevel: 0, gauntletPolicy: undefined,
    gameBotOptions: () => ({}), pacedReplies: () => false, performance: { now: () => 0 }, legalBotMove: (_game: unknown, move: Move) => move,
    engine: { think: () => ++searches === 1 ? Promise.resolve({ move: haste }) : new Promise(resolve => { answer = resolve; }) },
    calm: () => true, turnText: () => '', turnActions: () => [], effectEndLines: () => [], sentence: () => '', cards: () => [], player: 1,
  });
  const reply = (scope.reply as () => Promise<void>)();
  await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
  expect(original.history).toHaveLength(1);
  scope.generation = 2; scope.game = next;
  answer({ move: { from: 0, to: 0, captures: [], pass: true } });
  await reply;
  expect(original.history).toHaveLength(1);
  expect(next.history).toHaveLength(0);
});
