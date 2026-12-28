import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import type { Color, Move } from '../../rules/engine';
import { drama } from './drama';
import { DraftTurn } from './turn';
import { arenaAudio, shoved, special } from './arena-audio';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../../render/audio-context';

const crowd = vi.hoisted(() => ({ warm: vi.fn(), turn: vi.fn(), end: vi.fn(), stop: vi.fn(), reset: vi.fn() }));
vi.mock('../../render/crowd', () => crowd);
const voices = vi.hoisted(() => ({ warm: vi.fn(), open: vi.fn(), say: vi.fn(), has: vi.fn(() => true), move: vi.fn(), target: vi.fn(), tap: vi.fn(), fade: vi.fn(), drop: vi.fn(), skipped: vi.fn(), end: vi.fn(), stop: vi.fn(), reset: vi.fn() }));
vi.mock('../../render/voices', () => voices);
/** Each test has its own listeners: those of the test before hear nothing more. */
const heard = vi.hoisted(() => [] as (() => void)[]);
vi.mock('./drama', async original => {
  const real = await original<typeof import('./drama')>();
  return { ...real, onDrama: (...args: Parameters<typeof real.onDrama>) => { const off = real.onDrama(...args); heard.push(off); return off; } };
});
afterEach(() => { drama.left(); heard.splice(0).forEach(off => off()); vi.unstubAllGlobals(); resetSharedAudioContextForTest(); });

it('keeps the crowd unavailable even with a stored preference and lets the figures speak from the start', () => {
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'kingdown.crowd' ? 'on' : null, setItem: vi.fn() });
  const audio = arenaAudio(true);
  expect(audio.voices).toBe(true);
  audio.setCrowd(true);
  expect(audio.crowd).toBeUndefined();
  expect(localStorage.setItem).not.toHaveBeenCalled();
});

it('ignores staged captures, undone moves, thought, restored turns, replay and hidden boards', async () => {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  getSharedAudioContext();
  const audio = arenaAudio(true, undefined, true), game = new Game();
  game.load(game.context.fromFen('4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9'));
  const move = game.legal.find(m => m.captures.length)!;
  const draft = new DraftTurn(game);
  drama.start(game, game.pos, 0, 'bot', false, false);
  expect(crowd.warm).not.toHaveBeenCalled();
  audio.boardReady();
  await vi.dynamicImportSettled();
  expect(crowd.warm).toHaveBeenCalledOnce();
  draft.stage(move);
  drama.staged(game.context, game.pos, move, draft.position);
  drama.contact({ before: game.pos, move }, move.captures[0], true);
  draft.undo();
  drama.undone(game.context, move, draft.position);
  drama.thinking();
  expect(crowd.turn).not.toHaveBeenCalled();
  draft.stage(move);
  draft.commit();
  drama.committed(game, 0);
  expect(crowd.turn).not.toHaveBeenCalled();
  drama.handOver(true, game);
  expect(crowd.turn).toHaveBeenCalledOnce();
  expect(crowd.turn.mock.calls[0][0][0].captured[0].piece).toBe('bishop');
  drama.left();
  drama.start(game, game.pos, 0, 'online', false, false);
  const before = game.pos, reply = game.legal[0];
  game.play(reply);
  drama.replied(game.context, before, reply, game.pos);
  drama.handOver(false, game);
  let settle!: () => void;
  audio.revealed(new Promise<void>(done => { settle = done; }));
  expect(crowd.turn).toHaveBeenCalledOnce();
  settle();
  await Promise.resolve();
  expect(crowd.turn).toHaveBeenCalledTimes(2);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  drama.ended(game, 'resignation');
  audio.revealed();
  expect(crowd.stop).toHaveBeenCalled();
  expect(crowd.end).not.toHaveBeenCalled();
});

it('lets your own figures speak at a blow, a fall and the end, and keeps the other army and a muted game silent', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  getSharedAudioContext();
  const game = new Game(), audio = arenaAudio(true, () => game);
  game.load(game.context.fromFen('4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9'));
  const move = game.legal.find(m => m.captures.length)!, king = game.context.rules.kings[0]?.king;
  drama.start(game, game.pos, 0, 'bot', false, false);
  audio.boardReady();
  await vi.dynamicImportSettled();
  voices.say.mockClear();
  drama.contact({ before: game.pos, move }, move.captures[0], true);
  expect(voices.say.mock.calls.map(call => [call[0], call[2]])).toEqual([['queen', 'take']]);
  if (king) expect(voices.say.mock.calls[0][1]).toBe(king);
  voices.say.mockClear();
  drama.start(game, game.pos, 1, 'bot', false, false);
  drama.contact({ before: game.pos, move }, move.captures[0], true);
  expect(voices.say.mock.calls.map(call => [call[0], call[2]])).toEqual([['bishop', 'fall']]);
  voices.say.mockClear();
  drama.ended(game, 'resignation');
  expect(voices.say).toHaveBeenCalledOnce();
  expect(['win', 'lose']).toContain(voices.say.mock.calls[0][2]);
  drama.start(game, game.pos, 0, 'bot', false, false);
  audio.setVoices(false);
  voices.say.mockClear();
  drama.contact({ before: game.pos, move }, move.captures[0], true);
  expect(voices.say).not.toHaveBeenCalled();
});

/** Play one action as main.ts does: it is told, then each blow lands. Gives what the voices were asked to say. */
async function captures(fen: string, pick: (move: Move) => boolean, you: Color, mode: 'bot' | 'online' = 'bot', rules?: 'classic') {
  heard.splice(0).forEach(off => off());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  getSharedAudioContext();
  const game = rules ? new Game(undefined, { ...new Game().rules, classicChess: true }) : new Game(), audio = arenaAudio(true, () => game);
  game.load(game.context.fromFen(fen));
  drama.start(game, game.pos, you, mode, false, false);
  audio.boardReady();
  await vi.dynamicImportSettled();
  voices.say.mockClear();
  const move = game.legal.find(pick)!, before = game.pos;
  expect(move).toBeTruthy();
  const blows = () => { for (const square of move.captures) drama.contact({ before, move }, square, true); };
  const asked = () => voices.say.mock.calls.map(([piece, , moment, { nth, horn, live }]) => [piece, moment, ...nth === undefined ? [] : [nth + 1], ...horn ? ['horn first'] : [], ...live ? ['board has shown it'] : []].join(' '));
  if (before.turn === you) {
    const draft = new DraftTurn(game);
    draft.stage(move);
    drama.staged(game.context, before, move, draft.position);
  } else { game.play(move); drama.replied(game.context, before, move, game.pos); }
  return { game, audio, move, blows, asked, undo: () => drama.undone(game.context, move, before) };
}
const takes = (...squares: number[]) => (move: Move) => move.captures.join() === squares.join();

it('has one speaker for a capture: the figure of yours that captures, or the one that is captured, never both', async () => {
  voices.say.mockReturnValue(true as never);
  const step = '4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9', shot = '4k3/pp3ppp/8/8/3b4/8/PP1A1PPP/4K3 w - - 0 9', holy = '4k3/pp4pp/8/3r4/2L5/8/PP4PP/4K3 w - - 0 9';
  const told = async (...from: Parameters<typeof captures>) => { const scene = await captures(...from); scene.blows(); drama.left(); return scene.asked(); };
  expect(await told(step, takes(27), 0)).toEqual(['queen take']);
  expect(await told(step, takes(27), 1)).toEqual(['bishop fall']);
  expect(await told(shot, takes(27), 0)).toEqual(['archer take']);
  expect(await told(shot, takes(27), 1)).toEqual(['bishop fall']);
  expect(await told(holy, takes(35), 0)).toEqual(['paladin leave']); // his farewell, not a second line for the capture
  expect(await told(holy, takes(35), 1)).toEqual(['rook fall']);
  expect(await told(holy.replace('r', 'p'), takes(35), 0)).toEqual(['paladin take']); // he stays after a pawn
  const chain = '4k2r/6bp/p4n2/1p2p3/3S4/2P5/PP3P1P/R3K3 w - - 0 9';
  expect(await told(chain, takes(36, 45, 54), 0)).toEqual(['beast take', 'beast again 1', 'beast again 2']); // the queue keeps the last that waits
  expect(await told(chain, takes(36, 45, 54), 1)).toEqual(['pawn fall', 'knight fall', 'bishop fall']);
  const ogre = '4k3/pp4pp/8/8/3r4/3O4/PP4PP/4K3 w - - 0 9';
  expect(await told(ogre, move => !!move.shove && move.captures.length === 0 && move.to === 27, 0)).toEqual(['ogre shoo']);
  expect(await told(ogre, takes(27), 0)).toEqual(['ogre take']);
  const passing = '4k3/pp4pp/8/3pP3/8/8/PP4PP/4K3 w - d6 0 9';
  expect(await told(passing, move => move.captures.includes(35), 0, 'bot', 'classic')).toEqual(['pawn take']);
  expect(await told(passing, move => move.captures.includes(35), 1, 'bot', 'classic')).toEqual(['pawn fall']);
  const crown = '1r6/P3k1pp/8/8/8/8/1P4PP/4K3 w - - 0 9';
  expect(await told(crown, move => move.captures.includes(57) && !!move.promo, 0)).toEqual(['pawn promote']); // not a second line for the capture
  expect(await told(crown, move => move.captures.includes(57) && !!move.promo, 1)).toEqual(['rook fall']);
  const horn = '4k3/pp1b2pp/8/8/8/8/PP1Q2PP/4K3 w - - 0 9';
  expect(await told(horn, takes(51), 0)).toEqual(['queen take horn first']);
  expect(await told(horn, takes(51), 1)).toEqual(['king check horn first', 'bishop fall horn first']); // the king matters more: the voices keep his line
  voices.say.mockReset();
});

it('takes a line back with Undo, and hears a last word to its end', async () => {
  const { asked, blows, undo } = await captures('4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9', takes(27), 0);
  blows();
  expect(asked()).toEqual(['queen take']);
  voices.drop.mockClear();
  undo();
  expect(voices.drop).toHaveBeenCalledOnce();
  voices.stop.mockClear();
  drama.ended(new Game(), 'resignation');
  expect(voices.end).toHaveBeenCalled();
  expect(voices.stop).not.toHaveBeenCalled(); // stop() cuts the word
});

it('drops a late line about your own move when the rival moves', async () => {
  const { game, blows, move } = await captures('4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9', takes(27), 0);
  blows();
  game.play(move);
  const before = game.pos, reply = game.legal[0];
  voices.drop.mockClear();
  game.play(reply);
  drama.replied(game.context, before, reply, game.pos);
  expect(voices.drop).toHaveBeenCalledOnce();
});

it('waits in a friend’s game until the board has shown the move, and the king then waits for no horn', async () => {
  const { audio, asked, blows } = await captures('4k3/pp1b2pp/8/8/8/8/PP1Q2PP/4K3 w - - 0 9', takes(51), 1, 'online');
  let shown!: () => void;
  audio.revealed(new Promise<void>(done => { shown = done; }));
  expect(asked()).toEqual([]);
  blows();
  expect(asked()).toEqual(['bishop fall']);
  shown();
  await Promise.resolve();
  expect(asked().at(-1)).toBe('king check board has shown it');
});

it('gives a special move to the figure that has something to say about it', () => {
  const at = (piece: string, side = 0) => ({ piece, side, square: 9 }) as never;
  const who = (facts: object) => special({ by: 0, yours: true, piece: 'ogre', from: 1, to: 2, captured: [], cast: null, check: null, ...facts } as never).map(line => line.join(' '));
  const card = (name: string) => ({ kind: 'card', name, via: null });
  expect(who({ pushed: at('pawn') })).toEqual(['pawn pushed', 'ogre shove']);
  expect(who({ pushed: at('rook') })).toEqual(['rook pushed', 'ogre heave', 'ogre shove']);
  expect(who({ pushed: at('rook', 1) })).toEqual(['ogre shoo']);
  expect(who({ piece: 'maester', swapped: at('king') })).toEqual(['maester swap-king', 'king swapped']);
  expect(who({ piece: 'bishop', swapped: at('king'), cast: card('SkyLift') })).toEqual([]);
  expect(who({ piece: 'knight', cast: card('Salvation') })).toEqual(['knight back']);
  expect(who({ piece: 'pawn', promo: 'queen', cast: card('Sacrifice') })).toEqual(['queen back', 'pawn given']);
  expect(who({ piece: 'pawn', promo: 'queen' })).toEqual(['pawn promote']);
  expect(who({ piece: 'pawn', promo: 'queen', cast: card('March') })).toEqual(['pawn promote']);
  expect(who({ piece: 'bishop', leapt: true, cast: card('Vault') })).toEqual(['bishop leap']);
  expect(who({ piece: 'king', castled: true })).toEqual(['rook castle']);
  expect(who({})).toEqual([]);
  const by = (side: number, pushed: string, own: number) => shoved({ by: side, pushed: at(pushed, own) } as never);
  expect([by(1, 'archer', 0), by(1, 'rook', 0), by(1, 'pawn', 0), by(1, 'rook', 1)]).toEqual(['archer', 'rook', null, null]);
});

it('counts the bites that stand on the board, also when a quick next bite skips a blow or Undo takes one back', async () => {
  const fen = '4k2r/6bp/p4n2/1p2p3/3S4/2P5/PP3P1P/R3K3 w - - 0 9';
  const { game, move, asked } = await captures(fen, takes(36), 0);
  const bite = (square: number) => ({ ...move, captures: [square], to: square });
  const stage = (square: number) => drama.staged(game.context, game.pos, bite(square), game.pos), land = (square: number) => drama.contact({ before: game.pos, move: bite(square) }, square, true);
  land(36); stage(45); land(45);
  expect(asked()).toEqual(['beast take', 'beast again 1']);
  drama.undone(game.context, bite(45), game.pos); // after its blow
  stage(45); land(45);
  expect(asked().at(-1)).toBe('beast again 1');
  drama.undone(game.context, bite(45), game.pos);
  stage(45);
  drama.undone(game.context, bite(45), game.pos); // before its blow
  stage(45); stage(54); land(54); // the next victim comes before the blow
  expect(asked().at(-1)).toBe('beast again 2');
});

it('lets the king say the line of the power that he uses', async () => {
  const { game, move, asked } = await captures('4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9', takes(27), 0);
  const cast = (power: Move['power']) => { voices.say.mockClear(); drama.staged(game.context, game.pos, { ...move, to: move.from, captures: [], power }, game.pos); return asked(); };
  expect(cast('ward')).toEqual(['king power 2']);
  expect(cast('freeze')).toEqual(['king power 1']);
  expect(cast('sacrifice')).toEqual([]); // the pawn or the figure that comes back speaks
});

it('keeps the word and the counts when a puzzle opens its board again after a reply, and stops when the player leaves', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  getSharedAudioContext();
  const game = new Game(), audio = arenaAudio(true, () => game);
  const open = (mode: 'puzzle' | 'bot' = 'puzzle') => drama.start(game, game.pos, 0, mode, false, false);
  open();
  audio.boardReady();
  await vi.dynamicImportSettled();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  voices.reset.mockClear();
  drama.left();
  vi.advanceTimersByTime(100);
  open();
  vi.advanceTimersByTime(2000);
  expect(voices.reset).not.toHaveBeenCalled();
  drama.left();
  vi.advanceTimersByTime(600);
  expect(voices.reset).toHaveBeenCalledOnce();
  open('bot');
  voices.reset.mockClear();
  drama.left();
  expect(voices.reset).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

it('lets your own king open a new match once, and no puzzle, exercise, continued or finished match', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('AudioContext', class { state = 'running'; });
  getSharedAudioContext();
  voices.open.mockClear(); voices.warm.mockClear();
  const game = new Game(), audio = arenaAudio(true, () => game), mine = game.rules.kings[0]?.king ?? 'Spirit';
  const enter = (mode: Parameters<typeof drama.start>[3], ended = false, arranging = false) => {
    drama.left(); drama.start(game, game.pos, 0, mode, ended, arranging);
    audio.boardReady(); audio.open();
  };
  enter('bot');
  expect(voices.open, 'the voices are still on their way').not.toHaveBeenCalled();
  await vi.dynamicImportSettled();
  expect(voices.open.mock.calls).toEqual([[mine]]);
  expect(voices.warm.mock.lastCall?.[3], 'his line loads first').toBe(true);
  audio.open(); audio.warm();
  expect(voices.open).toHaveBeenCalledOnce();
  expect(voices.warm.mock.lastCall?.[3]).toBe(false);
  for (const mode of ['puzzle', 'try'] as const) enter(mode);
  enter('bot', true); enter('bot', false, true);
  expect(voices.open).toHaveBeenCalledOnce();
  enter('online');
  expect(voices.open).toHaveBeenCalledTimes(2);
  audio.setVoices(false); enter('bot');
  expect(voices.open).toHaveBeenCalledTimes(2);
  audio.setVoices(true);
  game.play(game.legal[0]); enter('bot');
  expect(voices.open).toHaveBeenCalledTimes(2);
});
