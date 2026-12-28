import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { gameJSON } from '../../screen/save';
import { SAVE_KEY } from '../../screen/save';
import { DraftTurn } from './turn';
import { readStored, snapshot } from './saved';
import { crownWaits } from './crowns/result';
import { battleGame } from './first/battle';

// The page's real reply(), resignation and result words, with the search held by the test.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const names = ['reply', 'takeCrown', 'concede', 'fallen', 'resultLine'];
const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code;
const noop = () => {};

function page({ open = false, offer = true, powers = false } = {}) {
  const saves: unknown[] = [], think = vi.fn(async () => ({ move: 'reply' }));
  const game = { pos: { turn: 1, board: [] }, status: 'playing', history: [{ pos: { turn: 0 } }] as { pos: object }[], legal: [], context: {}, inCheck: false,
    play() { game.history.push({ pos: game.pos }); game.pos = { ...game.pos, turn: 0 }; } };
  const scope: any = {
    game, cpu: () => 1, player: 0, generation: 1, thinking: false, ended: false, acting: '', fault: null, crown: open ? { at: 14, open: true } : undefined, resigned: null, liveGame: true,
    engine: { think }, legalBotMove: (_: unknown, move: unknown) => move, gameBotOptions: () => ({}), SKILLS: {}, gameLevel: 'casual', gauntletSkill: null, gauntletPolicy: undefined, later: noop,
    normalBotMatch: () => true, battleAt: () => undefined, crownTurn: (_: unknown, turn: number | null) => turn, crownOffer: (_: unknown, ask: { askedAt?: number }) => offer && ask.askedAt === undefined ? 14 : null,
    save: () => { saves.push(JSON.parse(JSON.stringify([scope.crown ?? null, scope.resigned]))); }, showResult: vi.fn(), pacedReplies: () => false, performance, calm: () => true, pieceView: 'figures', boardStyle: 'pixel', boardHost: {},
    screen: {}, clothFits: () => false, findKing: () => 60, rivalName: () => 'Shadow King', arena: {}, sound: true, motion: 'normal', board: undefined, stopGameTime: noop, holdCoach: noop, update: noop, announce: noop, passTurn: noop, lastReplySteps: () => [], replyText: () => '', openingWords: () => '',
    drama: { thinking: noop, replied: noop }, coach: null, turnText: () => '', turnActions: () => [], animate: async () => {}, cards: () => false, effectEndLines: () => [], sentence: () => '', inspected: null, DraftTurn: class {}, endReply: null, colorOf: () => 0,
    gameHelp: undefined, closeStaleDialogs: vi.fn(), afterPages: undefined, recordFinishedMatch: vi.fn(), crownWaits: () => true, PLAIN_KINGS: ['Spirit', 'Shadow'], forcedColours: () => false, hallLayers: {}, document: { hidden: false },
    sideText: {}, text: { resigned: 'You resigned.', win: 'You win' }, focusFault: noop, crownLine: (rival: string) => `The ${rival} gave up.`, mercyMate: () => '', timedOutGame: false,
  };
  game.context = {}; (game as any).rules = { kings: [null, null] };
  scope.game.pos.board = Array(64).fill(0);
  if (powers) Object.assign(game, { backRank: 'QRNAKBBS', rules: { kings: [null, { king: 'Mud', power: 'March' }] } });
  runInNewContext(code, scope);
  return { scope, saves, think, done: scope.reply() as Promise<void> };
}

it('ends the match on the player’s move and records the Bot resignation once', async () => {
  const p = page();
  await p.done;
  expect(p.scope.resigned).toBe(1);
  expect(p.scope.liveGame).toBe(false);
  expect(p.saves).toEqual([[{ at: 14 }, 1]]);
  expect(p.scope.showResult).toHaveBeenCalledOnce();
  expect(p.scope.game.history).toHaveLength(1);
  expect(p.scope.resultLine()).toBe('The Shadow King gave up.');
});

it('counts the win before the King holds out his crown, and shows the result once after it', async () => {
  let leave = () => {};
  const p = page(), crownGiven = vi.fn(() => new Promise<void>(done => { leave = done; }));
  p.scope.afterPages = { crownGiven };
  await p.done;
  expect(p.saves).toEqual([[{ at: 14 }, 1]]);
  expect(p.scope.recordFinishedMatch).toHaveBeenCalledOnce();
  expect(crownGiven).toHaveBeenCalledWith(expect.objectContaining({ king: 'Shadow', name: 'Shadow King', winsCrown: true }));
  expect(p.scope.showResult).not.toHaveBeenCalled();
  leave(); await new Promise(done => setTimeout(done));
  expect(p.scope.showResult).toHaveBeenCalledExactlyOnceWith(undefined, true);
});

it('rejects a late Resign or clock expiry while the crown picture loads', async () => {
  const p = page();
  let finish = () => {};
  let current = () => false;
  p.scope.afterPages = { crownGiven: (args: { current(): boolean }) => {
    current = args.current;
    return new Promise<void>(done => { finish = done; });
  } };
  await p.done;
  expect(p.scope.closeStaleDialogs).toHaveBeenCalledOnce();
  expect(current()).toBe(true);
  expect(p.scope.concede(false)).toBe(false);
  expect(p.scope.concede(true)).toBe(false);
  expect(p.scope.resigned).toBe(1);
  expect(p.saves).toEqual([[{ at: 14 }, 1]]);
  expect(p.scope.recordFinishedMatch).toHaveBeenCalledOnce();
  p.scope.generation++;
  expect(current()).toBe(false);
  finish(); await new Promise(done => setTimeout(done));
  expect(p.scope.showResult).not.toHaveBeenCalled();
});

it('leaves the next match alone when the player goes on while the crown is shown', async () => {
  let leave = () => {};
  const p = page();
  p.scope.afterPages = { crownGiven: () => new Promise<void>(done => { leave = done; }) };
  await p.done;
  p.scope.generation = 2;
  leave(); await new Promise(done => setTimeout(done));
  expect(p.scope.showResult).not.toHaveBeenCalled();
});

it('plays the Bot move when the position does not warrant resignation', async () => {
  const p = page({ offer: false });
  await p.done;
  expect(p.think).toHaveBeenCalledOnce();
  expect(p.scope.game.history).toHaveLength(2);
  expect(p.scope.resigned).toBeNull();
  expect(p.scope.showResult).not.toHaveBeenCalled();
});

it('settles a pending resignation from an older save before searching', async () => {
  const p = page({ open: true });
  await p.done;
  expect(p.think).not.toHaveBeenCalled();
  expect(p.scope.game.history).toHaveLength(1);
  expect(p.scope.resigned).toBe(1);
  expect(p.scope.showResult).toHaveBeenCalledOnce();
});

it('changes nothing after the player has left the match', async () => {
  const left = page();
  left.scope.generation = 2;
  await left.done;
  expect(left.scope.resigned).toBeNull();
  expect(left.scope.showResult).not.toHaveBeenCalled();
});

it('keeps the offer out of the identity of the game and gives it back with the saved match', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
  const game: Game = battleGame(); game.play(game.legal[0]);
  const plain = snapshot(new DraftTurn(game)), held = snapshot(new DraftTurn(game), null, 0, undefined, undefined, null, { at: 14, open: true });
  expect(gameJSON(held)).toBe(gameJSON(plain));
  data.set(SAVE_KEY, JSON.stringify(held));
  expect(readStored().resume?.crown).toEqual({ at: 14, open: true });
  data.set(SAVE_KEY, JSON.stringify({ ...plain, crown: { at: 'soon' } }));
  expect(readStored().resume?.crown).toBeUndefined();
  vi.unstubAllGlobals();
});

it('gives one large next step on each result: the whole army after a won battle, the same battle after a lost one', () => {
  const from = source.indexOf('    const again = () => startBattle('), to = source.indexOf('    actions.append(...gauntletActive', from);
  const buttons = (fight: object | undefined, won: boolean, prize?: { ghost: boolean }) => {
    const calls: unknown[] = [], node = () => ({ append: noop, setAttribute: noop, querySelector: node, id: '', classList: { add: noop } }) as any;
    const scope: any = { prize, next: {}, player: 0, game: {}, gameLevel: 'casual', normalBotMatch: () => false,
      nextMatch: () => ({ label: 'Play the Sky King', draft: { rival: 'Sky' } }), fight, won, lost: !won, startOver: (_: unknown, run: () => void) => run(), lit: (run: () => void) => run(), boardDrawn: true, sheet: { next: 'Play Black' }, text: { rematch: 'Play again' }, el: node, start: (_: unknown, __: unknown, next?: { rival: string }) => calls.push(next?.rival ?? 'full'), wholeArmy: () => calls.push('army'),
      startBattle: (_: unknown, battle: object, { arrival }: { arrival?: string }) => calls.push([battle === fight, arrival]), resultOffers: () => [], swordAsked: () => false, hallFits: () => false,
      button: (label: string, { kind, onPress }: any) => ({ ...node(), label, main: kind === 'main', onPress }) };
    const all = runInNewContext(transformSync('main.ts', `(() => {${source.slice(from, to)} return [rematch, ...offers]; })()`).code, scope) as any[];
    return all.map(each => { each.onPress(); return [each.label, each.main, calls.at(-1)]; });
  };
  expect(buttons({}, true)).toEqual([['Play the full match', true, 'army']]);
  expect(buttons({}, false)).toEqual([['Try again', true, [true, 'short']], ['Full match', false, 'army']]);
  expect(buttons(undefined, true)).toEqual([['Play again', true, 'full']]);
  expect(buttons(undefined, true, { ghost: false })).toEqual([['Play the Sky King', true, 'Sky']]);
  expect(buttons(undefined, true, { ghost: true })).toEqual([['Play again', true, 'full']]);
});

it('ends both first and repeat wins regardless of crown ownership', async () => {
  for (const won of [[], [{ king: 'Mud', power: 'March', at: 4 }]]) {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'kingdown.crowns' ? JSON.stringify({ won }) : null });
    try {
      const p = page({ powers: true });
      await p.done;
      expect(crownWaits(p.scope.game, 1)).toBe(!won.length);
      expect(p.scope.resigned).toBe(1);
      expect(p.scope.showResult).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  }
});
