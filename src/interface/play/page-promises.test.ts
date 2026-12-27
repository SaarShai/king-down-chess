import { SoloClock, newClock } from './solo-clock';
import { mulberry32 } from '../../lib/math';
import { wonAtOnce } from '../../match/first-turn';
import { Arrangement } from './arrange';
import { rulesOn, type GameOptions, createDraft, DEFAULT_OPTIONS, readPanel, restorePanel, startOf } from './new-game';
import { nextStep } from './rival/draft';

import { gameType } from './saved';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { gameConfig } from '../../rules/game-config';
import { toFen } from '../../rules/setup';

// What docs/RULES.md promises about a match with the Bot, read from the page's own code in main.ts.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const js = (text: string) => transformSync(file.pathname, text).code;
const part = (from: string, to: string) => {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`main.ts no longer has: ${from}`);
  return source.slice(start, end + to.length);
};

it('starts the clock of Solo Speed Play only after both opening turns', () => {
  const clockFrame = parseSync(file.pathname, source).program.body.find(node => node.type === 'FunctionDeclaration' && node.id?.name === 'clockFrame')!;
  const code = js(`${part('const bothPlayed = ', ';\n')}\n${source.slice(clockFrame.start, clockFrame.end)}`);
  const started = (turns: readonly number[], turn: number) => {
    const start = vi.fn(), noop = () => {};
    runInNewContext(`${code}\nclockFrame();`, {
      game: { pos: { turn }, history: turns.map(side => ({ pos: { turn: side } })) }, player: 0, performance, clockRuns: () => false, paintClock: noop, wasLow: false, tockAt: -1, ended: false, liveGame: true, cue: noop, clockNode: null,
      clock: { started: false, start, setRunning: noop, tick: () => ({ low: false, crossed: [], leftMs: 1000, expired: false }) },
    });
    return start.mock.calls.length === 1;
  };
  expect(started([], 0)).toBe(false);
  expect(started([0], 1)).toBe(false);
  expect(started([0, 1], 0)).toBe(true);
  // The Bot opened: the player's own first turn is still free.
  expect(started([1], 0)).toBe(false);
  expect(started([1, 0], 1)).toBe(false);
  expect(started([1, 0, 1], 0)).toBe(true);
});

it('keeps the army of the match before in a rematch with the Bot, and gives the player the other colour', () => {
  const rules = gameConfig('play').rules('pieces', [null, null], [[], []]), previous = new Game('QRNAKBBS', rules);
  previous.play(previous.legal[0]);
  const scope: Record<string, any> = { game: previous, player: 0, cpu: () => 1, Game, toFen, DraftTurn: class { constructor(readonly game: Game) {} }, gameType: () => 'basic', rulesOn: () => rules, playedOptions: {}, draft: null };
  runInNewContext(js(part('const previous = game;', 'draft = new DraftTurn(game);')), scope);
  expect(scope.game).not.toBe(previous);
  expect(scope.game.backRank).toBe('QRNAKBBS');
  expect(scope.game.history).toHaveLength(0);
  expect(scope.player).toBe(1);
});

function botRematch(game: Game, player: number, options: GameOptions, random = Math.random) {
  const scope = { game, player: player ^ 1, cpu: () => player, Game, toFen, DraftTurn: class {}, gameType, rulesOn, playedOptions: options, Math: { random }, draft: null };
  runInNewContext(js(part('const previous = game;', 'draft = new DraftTurn(game);')), scope);
  return scope.game;
}
function manualStart(game: Game, player: number, moves?: string[]) {
  const scope = { game, player, resumed: false, playedOptions: manual, Arrangement, toFen,
    freshDraft: moves ? { moves } : {}, arrangement: undefined as Arrangement | undefined };
  runInNewContext(js(part('arrangement = resumed ?', ';')), scope);
  return scope.arrangement;
}
const manual = { ...DEFAULT_OPTIONS, arrangement: 'manual' as const };
const choices = { setup: 'cards', sideChoice: 'light', level: 'casual', options: manual } as const;

it('keeps a safe sign-in preview without a Queen but discards a first-turn win before Bot play', () => {
  const hand = ['Firewall', 'Freeze', 'Control', 'Strike'];
  function restore(back: string, pool = manual.pool) {
    const deal = { back, player: 0, rules: { kings: [null, null], hands: [hand, hand] } };
    const memory = readPanel({ ...choices, options: { ...manual, pool }, deal, section: 'cards', opponent: 'person' })!;
    if (back === 'LNANQKGB' || back === 'AGKBBNNL') expect(memory.deal).toBeUndefined();
    return restorePanel(memory);
  }
  for (const back of ['AGKBBNNL', 'LNANQKGB', 'ANBRKBNS']) {
    const draft = restore(back);
    expect(draft.options.arrangement).toBe('manual');
    if (back === 'ANBRKBNS') expect(draft.back).toBe(back);
    expect(wonAtOnce(draft.back, draft.rules)).toBe(false);
  }
  expect(restore('QRNAKBBS')).toMatchObject({ back: 'QRNAKBBS', rules: { hands: [hand, hand] } });
  expect(restore('ARNAKBBS', manual.pool.filter(c => c !== 'Q')).back).toBe('ARNAKBBS');
});

it('checks fresh cards against both actual starting rows after a manual Ready', () => {
  const last = new Game('AGKBBNNL', createDraft(choices).rules);
  last.load(last.pos);
  const again = botRematch(last, 1, manual, mulberry32(2));
  expect(toFen(again.pos)).toBe(toFen(last.pos));
  expect(wonAtOnce('AGKBBNNL', again.rules)).toBe(false);
  // Neither mirrored lineup gives mate. Together the two orders let Control win on a7.
  const fen = 'agkbbnln/pppppppp/8/8/8/8/PPPPPPPP/BBNAKGNL w - - 0 1';
  last.load(last.context.fromFen(fen));
  for (const seat of [0, 1]) {
    const next = botRematch(last, seat, manual, mulberry32(2));
    expect(toFen(next.pos)).toBe(fen);
    expect(next.rules.promotionSet).toBe('lineup:BBNAKGNL:AGKBBNLN');
    expect(wonAtOnce(next.pos, next.rules)).toBe(false);
  }
});

it('a rematch swaps the two kings who played, even with an unavailable preference', () => {
  const options = { ...manual, king: { king: 'Frost', power: 'Freeze' } } as const;
  const game = startOf(createDraft({ ...choices, setup: 'both', options: { ...options,
    king: { king: 'Shadow', power: 'Darkness' }, opponentKing: { king: 'Spirit', power: 'Mercy' } } }));
  const next = botRematch(game, 1, options);
  expect(next.rules.kings).toEqual([...game.rules.kings].reverse());
  expect(botRematch(next, 0, options).rules.kings).toEqual(game.rules.kings);
  expect(options.king.power).toBe('Freeze');
});

it('Try cards gives the Bot the first eligible crown and keeps the manual start and New Game preference', () => {
  const opponentKing = { king: 'Frost', power: 'Freeze' } as const;
  const draft = createDraft({ ...choices, setup: 'powers', options: { ...manual, opponentKing } }, mulberry32(3), 'KNMBSOLQ');
  const game = new Game('QRNAKBBS', draft.rules);
  game.load(game.pos);
  game.playLan(['a2-a3']);
  const offer = nextStep('both', draft, game);
  expect(offer.back).toBe('QRNAKBBS');
  expect(offer.game.rules.promotionSet).toBe('lineup:QRNAKBBS:QRNAKBBS');
  expect(startOf(offer).rules.kings[1]).toEqual({ king: 'Mud', power: 'March' });
  expect(offer.options.opponentKing).toEqual(opponentKing);
  expect(draft.options.opponentKing).toEqual(opponentKing);
  game.load(game.context.fromFen(toFen(game.positionAfter(0)).replace('qrnakbbs', 'rqnakbbs')));
  expect(nextStep('both', draft, game, 1).back).toBe('RQNAKBBS');
});

it('manual Retry keeps the history and the empty square without another Ready, even at move one', () => {
  const game = new Game('ANBQKBNS');
  expect(manualStart(game, 0, undefined)?.order).toBe('ANBQKBNS');
  expect(manualStart(game, 0, [])).toBeUndefined();
  const moves = ['Nb1-c3', 'e7-e5', 'f2-f3', 'a7-a6'];
  game.playLan(moves);
  expect(manualStart(game, 0, moves)).toBeUndefined();
  expect(game.history).toHaveLength(4);
  expect(game.pos.board[1]).toBe(0);
});

it('restores the played time control for Rematch and Retry while Home keeps the next choice', () => {
  for (const [played, speed] of [['off', 'turn15'], ['turn15', 'off'], ['fast', 'turn30']] as const) {
    const original = newClock(played);
    const settings = { speed };
    const scope = { SoloClock, newClock, hallAsked: () => false, solo: true, resumed: undefined, playedOptions: settings, freshDraft: undefined as unknown,
      clock: original ? new SoloClock({ ...original, started: true, leftMs: 0 }) : null };
    for (const freshDraft of [undefined, { options: settings, moves: [] }, { options: settings, moves: ['a2-a3'] }, { options: settings }]) {
      scope.freshDraft = freshDraft;
      runInNewContext('{' + js(part('const picked: Pick', 'clock = state ? new SoloClock(state) : null;')) + '}', scope);
      expect(scope.clock?.state(0) ?? null).toEqual(freshDraft && !freshDraft.moves ? newClock(speed) : original);
      expect(settings.speed).toBe(speed);
    }
  }
});

it('clears an earlier Retry mark when a kept game replaces the save', () => {
  const noteSecondTry = vi.fn(), answerOffer = vi.fn();
  const snapshot = vi.fn(), clock = newClock('turn15');
  const context = { writer: { game: () => true }, snapshot, savedPlayTime: () => 1050, draft: {}, player: 1, now: { raw: 'older', resume: { clock } },
    prefs: () => ({}), answerOffer, noteSecondTry };
  const handoff = part('if (writer.game(snapshot(draft, null, player, savedPlayTime(now.save), now.resume.arrangement', 'liveGame = false;');
  runInNewContext(js(handoff), { ...context, liveGame: true });
  expect(snapshot).toHaveBeenCalledWith(context.draft, null, 1, 1050, undefined, clock, undefined);
  expect(answerOffer).toHaveBeenCalledWith('older');
  expect(noteSecondTry).toHaveBeenCalledWith(undefined);
});
