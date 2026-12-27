import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sync, type Row, type Section } from '../../../account/sync';
import { FEEL_PROFILES } from '../../../ai/feel';
import { Game } from '../../../game';
import { A, K, P, Q, S, colorOf, typeOf, type Move, type Position } from '../../../rules/engine';
import { toFen } from '../../../rules/setup';
import { savedGame } from '../../../screen/save';
import { BATTLES, BATTLE_LEVEL, FIRST_BATTLE, KINGS_LIGHT, battleAt, battleDraft, battleGame } from './battle';
import { recording } from '../match-replay';
import { SKILLS, SaveWriter, readStored, snapshot, type Prefs } from '../saved';
import { DEFAULT_OPTIONS, changeDraft, createDraft, firstArmy, quickDraft, rollBotKing, startOf } from '../new-game';
import { summaryOfGame } from '../result-share';
import { DraftTurn } from '../turn';

const store = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
};
beforeEach(() => { vi.stubGlobal('localStorage', store()); });
afterEach(() => { vi.unstubAllGlobals(); });
const prefs: Prefs = { skill: SKILLS[BATTLE_LEVEL], coords: true, sound: true, pace: 'normal' };
const lan = (game: Game, move: Move) => game.context.toLan(game.pos, move);
/** Two whole turns, always the first legal move: any play will do. */
const play = (game: Game, n = 4) => { for (let i = 0; i < n && game.status === 'playing'; i++) game.play(game.legal[0]); return game; };

it('ends the fixed start when the draft becomes another new game', () => {
  const draft = battleDraft();
  for (const next of [changeDraft(draft, {}), changeDraft(draft, { setup: 'both' }), quickDraft(draft), rollBotKing(draft), firstArmy(draft, true), firstArmy(draft, false), firstArmy(quickDraft(draft), true)]) {
    const live = startOf(next);
    expect(next.fen).toBeUndefined();
    expect(battleAt(live)).toBeUndefined();
    expect(toFen(live.pos)).toBe(toFen(next.game.pos)); // the shown army is the played one
  }
  expect(battleAt(startOf(draft))).toBe(FIRST_BATTLE);
});

it('opens the first battle on what the two exercises taught: a shot over a pawn and a chain of three', () => {
  const game = battleGame(), lans = game.legal.map(m => lan(game, m)), black = { ...game.pos, turn: 1 as const };
  expect(lans).toEqual(expect.arrayContaining(['Ac4*e6', 'Sg4xf5xe6xd5']));
  // The enemy is on both of them already.
  expect(game.context.legalMoves(black).map(m => game.context.toLan(black, m))).toEqual(expect.arrayContaining(['d5xc4', 'f5xg4']));
});

it('opens the second battle on what is new: one step of the King saves the Archer and the Beast', () => {
  const game = battleGame(KINGS_LIGHT), { context, pos } = game, target = (position: Position) => context.legalMoves({ ...position, turn: 1 }).flatMap(m => m.captures).map(s => typeOf(position.board[s]));
  expect(game.rules.kings).toEqual([{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'Darkness' }]);
  expect(game.rules.hands).toEqual([[], []]);
  expect(target(pos)).toEqual(expect.arrayContaining([A, S]));
  const step = game.legal.find(m => lan(game, m) === 'Ke2-e3')!, after = target(context.makeMove(pos, step));
  expect(after).not.toContain(A); expect(after).not.toContain(S);
  expect(battleDraft({}, KINGS_LIGHT)).toMatchObject({ setup: 'powers', level: BATTLE_LEVEL, player: 0, fen: KINGS_LIGHT.fen });
  expect(battleDraft().setup).toBe('pieces');
});

describe.each([...BATTLES, KINGS_LIGHT])('battle $id', battle => {
  const start = () => battleGame(battle);
  /** The same board with the other side to move. */
  const turned = (game: Game): Position => ({ ...game.pos, turn: 1 });

  it('is a small fight with one king a side, White first', () => {
    const { pos, status } = start(), count = (side: number) => pos.board.filter(c => c && colorOf(c) === side);
    expect([status, pos.turn]).toEqual(['playing', 0]);
    for (const side of [0, 1]) {
      expect(count(side).length).toBeGreaterThanOrEqual(7); expect(count(side).length).toBeLessThanOrEqual(9);
      expect([...count(side)].filter(c => typeOf(c) === K)).toHaveLength(1);
      expect([...count(side)].filter(c => typeOf(c) === P).length).toBeLessThanOrEqual(5);
    }
    expect([...pos.board.slice(0, 8), ...pos.board.slice(56)].some(c => c && typeOf(c) === P)).toBe(false);
  });
  it('lets the Archer and the Beast act on turn 1', () => {
    const { legal, pos } = start();
    for (const type of [A, S]) expect(legal.some(m => typeOf(pos.board[m.from]) === type)).toBe(true);
  });
  it('gives no check, no mate and no free Queen on the first move of either side', () => {
    const game = start(), { context } = game, black = turned(game);
    expect([context.inCheck(game.pos), context.inCheck(black)]).toEqual([false, false]);
    for (const [pos, moves] of [[game.pos, game.legal], [black, context.legalMoves(black)]] as const) for (const move of moves) {
      const after = context.makeMove(pos, move);
      expect(move.captures.some(s => typeOf(pos.board[s]) === Q), context.toLan(pos, move)).toBe(false);
      if (pos.turn === 0) expect(context.inCheck(after), context.toLan(pos, move)).toBe(false);
      else expect(context.inCheck(after) && !context.legalMoves(after).length, context.toLan(pos, move)).toBe(false);
    }
  });
  it('keeps its place through a save, a reload and the account', async () => {
    const game = start(), writer = new SaveWriter(() => {});
    writer.replace();
    expect(writer.game(snapshot(new DraftTurn(game)), prefs, true)).toBe(true);
    // Before the first move the battle already continues, and it is still the battle.
    expect(readStored().kind).toBe('resume');
    expect(battleAt(readStored().resume!.game)).toBe(battle);

    play(game);
    const save = snapshot(new DraftTurn(game));
    expect(save).toMatchObject({ back: '', fen: battle.fen, white: 'human', black: 'ai' });
    expect(writer.game(save, prefs, true)).toBe(true);
    const again = readStored();
    expect(again).toMatchObject({ kind: 'resume', save: { skill: 'beginner' } });
    expect(again.resume!.player).toBe(0);
    expect(toFen(again.resume!.game.pos)).toBe(toFen(game.pos));
    expect(again.resume!.game.history.map(h => h.lan)).toEqual(game.history.map(h => h.lan));
    expect(battleAt(again.resume!.game)).toBe(battle);

    let row: Row = {};
    const remote = { userId: 'p', pull: async () => structuredClone(row), push: async (part: Row) => { for (const s of Object.keys(part) as Section[]) row = { ...row, [s]: part[s] }; return structuredClone(row); } };
    const access = { blocked: () => false, accepts: () => true };
    await new Sync(localStorage, remote, () => {}, access).pull();
    const other = store();
    await new Sync(other, remote, () => {}, access).pull();
    const synced = savedGame(JSON.parse(other.getItem('kingdown.save')!));
    expect(toFen(synced.pos)).toBe(toFen(game.pos));
    expect(battleAt(synced)).toBe(battle);
  });
  it('reviews from its own first position', () => {
    const game = play(start()), { frame, length } = recording(game);
    expect(length).toBe(4);
    expect(toFen(frame(0).position)).toBe(battle.fen);
    expect(summaryOfGame(game, 0, { resigned: 0, level: BATTLE_LEVEL })).toMatchObject({ outcome: 'loss', ending: 'resign' });
  });
  it('has short words for the player', () => {
    expect(battle.title.split(' ').length).toBeLessThanOrEqual(4);
    expect(battle.line.length).toBeLessThanOrEqual(70);
    expect(battle.line).not.toMatch(/\btake|computer\b/i);
  });
});

describe('the battle draft', () => {
  it('is a Friendly game of pieces only for White, with no clock and no arrangement', () => {
    const stored = { ...DEFAULT_OPTIONS, speed: 'fast', arrangement: 'manual' } as const;
    const draft = battleDraft({ level: 'club', sideChoice: 'dark', setup: 'both', options: stored });
    expect(draft).toMatchObject({ setup: 'pieces', level: 'casual', sideChoice: 'light', player: 0, back: '', fen: FIRST_BATTLE.fen, options: { arrangement: 'random' } });
    expect(draft.options.speed).toBeUndefined();
    expect(FEEL_PROFILES[SKILLS[draft.level]].label).toBe('Friendly');
    expect(toFen(draft.game.pos)).toBe(FIRST_BATTLE.fen);
    const live = startOf(draft);
    expect(live).not.toBe(draft.game);
    expect(battleAt(live)).toBe(FIRST_BATTLE);
    const full = startOf(createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' }));
    expect(live.rules).toEqual({ ...full.rules, promotionSet: 'standard' });
    expect(battleAt(new Game(createDraft({ setup: 'pieces', level: 'casual', sideChoice: 'light' }).back))).toBeUndefined();
  });
  it('names each battle by its own start', () => {
    expect(new Set(BATTLES.map(b => b.fen)).size).toBe(3);
    expect(new Set(BATTLES.map(b => b.id)).size).toBe(3);
  });
  it('is a new game each time', () => {
    const one = battleGame(), two = battleGame();
    one.play(one.legal[0]);
    expect(two.history).toHaveLength(0);
    expect(lan(two, two.legal[0])).toBe(one.history[0].lan);
  });
});
