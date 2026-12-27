import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { gameJSON } from '../../screen/save';
import { SAVE_KEY } from '../../screen/save';
import { DraftTurn } from './turn';
import { readStored, snapshot } from './saved';
import { battleGame } from './first/battle';

// The page's real reply(), offer, accept and result words, with the search and the scene held by the test.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const names = ['reply', 'crownAnswered', 'takeCrown', 'fallen', 'resultLine'];
const code = transformSync(file.pathname, parseSync(file.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? '')).map(node => source.slice(node.start, node.end)).join('\n')).code
  .replace('import("../crown/offer")', 'loadOffer()');
const noop = () => {};

function page({ open = false, offer = true, load = true } = {}) {
  let answer: { onAccept(line: string): void; onDecline(): void } | undefined;
  const restore = vi.fn(), saves: unknown[] = [], think = vi.fn(async () => ({ move: 'reply' }));
  const game = { pos: { turn: 1, board: [] }, status: 'playing', history: [{ pos: { turn: 0 } }] as { pos: object }[], legal: [], context: {}, inCheck: false,
    play() { game.history.push({ pos: game.pos }); game.pos = { ...game.pos, turn: 0 }; } };
  const scope: any = {
    game, cpu: () => 1, player: 0, generation: 1, thinking: false, ended: false, acting: '', fault: null, crown: open ? { at: 14, open: true } : undefined, crownScreen: undefined, resigned: null, liveGame: true,
    loadOffer: async () => { if (!load) throw new Error('offline'); return { openCrownOffer: (options: typeof answer) => { answer = options; return { close: noop, restore }; } }; },
    engine: { think }, legalBotMove: (_: unknown, move: unknown) => move, gameBotOptions: () => ({}), SKILLS: {}, gameLevel: 'casual', gauntletSkill: null, gauntletPolicy: undefined, later: noop,
    normalBotMatch: () => true, battleAt: () => undefined, crownTurn: (_: unknown, turn: number | null) => turn, crownOffer: (_: unknown, ask: { askedAt?: number }) => offer && ask.askedAt === undefined ? 14 : null,
    save: () => { saves.push(JSON.parse(JSON.stringify([scope.crown ?? null, scope.resigned]))); }, showResult: vi.fn(), pacedReplies: () => false, performance, calm: () => true, pieceView: 'figures', boardStyle: 'paper', boardHost: {},
    findKing: () => 60, rivalName: () => 'Shadow King', arena: {}, sound: true, motion: 'normal', board: undefined, stopGameTime: noop, holdCoach: noop, update: noop, announce: noop, passTurn: noop, lastReplySteps: () => [], replyText: () => '', openingWords: () => '',
    drama: { thinking: noop, replied: noop }, coach: null, turnText: () => '', turnActions: () => [], animate: async () => {}, cards: () => false, effectEndLines: () => [], sentence: () => '', inspected: null, DraftTurn: class {}, endReply: null, colorOf: () => 0,
    sideText: {}, text: { resigned: 'You resigned.', win: 'You win' }, focusFault: noop, crownLine: (rival: string) => `The ${rival} gave up his crown.`, mercyMate: () => '', timedOutGame: false,
  };
  game.context = {}; (game as any).rules = { kings: [null, null] };
  scope.game.pos.board = Array(64).fill(0);
  runInNewContext(code, scope);
  return { scope, saves, think, restore, wait: () => vi.waitFor(() => expect(answer).toBeDefined()).then(() => answer!), done: scope.reply() as Promise<void> };
}

it('holds the offer in the save while it is open, and an accepted crown is the player’s win with no Bot move', async () => {
  const p = page(); const offer = await p.wait();
  expect(p.saves).toEqual([[{ at: 14, open: true }, null]]);
  offer.onAccept('');
  await p.done;
  expect(p.scope.resigned).toBe(1);
  expect(p.scope.liveGame).toBe(false);
  expect(p.saves.at(-1)).toEqual([{ at: 14 }, 1]);
  expect(p.scope.showResult).toHaveBeenCalledOnce();
  expect(p.scope.game.history).toHaveLength(1);
  expect(p.scope.resultLine()).toBe('The Shadow King gave up his crown.');
});

it('plays the move that he had found when the player goes on, and remembers the turn of the offer', async () => {
  const p = page(); (await p.wait()).onDecline();
  await p.done;
  expect(p.think).toHaveBeenCalledOnce();
  expect(p.scope.game.history).toHaveLength(2);
  expect(p.scope.crown).toEqual({ at: 14 });
  expect(p.scope.resigned).toBeNull();
  expect(p.scope.showResult).not.toHaveBeenCalled();
});

it('gets the king off his knee when the player goes on, and leaves him there when the crown is taken', async () => {
  const p = page(), calls: string[] = [];
  p.scope.board = { crown: (_: number, act: string) => calls.push(act), setPosition: () => calls.push('position') };
  const offer = await p.wait() as any, show = (...phases: string[]) => { calls.length = 0; phases.forEach(offer.pixelPose); return calls; };
  expect(show('lift', 'hold', 'accept', 'clear')).toEqual(['yield', 'position']);
  expect(show('lift', 'hold', 'return', 'clear')).toEqual(['yield', 'rise', 'position']);
  offer.onDecline();
  await p.done;
});

it('stands again after a reload, before any search', async () => {
  const p = page({ open: true }); const offer = await p.wait();
  expect(p.restore).toHaveBeenCalledOnce();
  expect(p.think).not.toHaveBeenCalled();
  offer.onDecline();
  await p.done;
  expect(p.scope.game.history).toHaveLength(2);
});

it('changes nothing after the player has left the match, and plays on when the scene cannot load', async () => {
  const left = page(); const offer = await left.wait();
  left.scope.generation = 2; offer.onAccept('');
  await new Promise(resolve => setTimeout(resolve, 5));
  expect(left.scope.resigned).toBeNull();
  expect(left.scope.showResult).not.toHaveBeenCalled();
  const offline = page({ load: false });
  await offline.done;
  expect(offline.scope.game.history).toHaveLength(2);
  expect(offline.scope.fault).toBeNull();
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
  const buttons = (fight: object | undefined, won: boolean) => {
    const calls: unknown[] = [], node = () => ({ append: noop, setAttribute: noop, querySelector: node, id: '', classList: { add: noop } }) as any;
    const scope: any = { fight, won, lost: !won, startOver: (_: unknown, run: () => void) => run(), boardDrawn: true, sheet: { next: 'Play Black' }, text: { rematch: 'Play again' }, el: node, start: () => calls.push('full'), wholeArmy: () => calls.push('army'),
      battleAgain: (_: unknown, win: boolean) => win ? 'next battle' : 'same battle', startBattle: (_: unknown, battle: string) => calls.push(battle), resultOffers: () => [],
      button: (label: string, { kind, onPress }: any) => ({ ...node(), label, main: kind === 'main', onPress }) };
    const all = runInNewContext(transformSync('main.ts', `(() => {${source.slice(from, to)} return [rematch, ...offers]; })()`).code, scope) as any[];
    return all.map(each => { each.onPress(); return [each.label, each.main, calls.at(-1)]; });
  };
  expect(buttons({}, true)).toEqual([['Bring your whole army', true, 'army'], ['New battle', false, 'next battle']]);
  expect(buttons({}, false)).toEqual([['Try again', true, 'same battle'], ['Full match', false, 'army']]);
  expect(buttons(undefined, true)).toEqual([['Play again', true, 'full']]);
});
