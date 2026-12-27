import { describe, expect, it, vi } from 'vitest';
import { deferBoard } from './deferred-board';
import type { Board } from './board-api';
import { GameRules } from '../game-rules';
import { startPosition } from '../rules/setup';

function fake(log: string[], name: string, fail = false): Board {
  const rec = (m: string) => (...args: unknown[]) => { log.push(`${name}.${m}${args.length ? ':' + JSON.stringify(args[0] instanceof Object && 'board' in (args[0] as object) ? 'pos' : args[0]) : ''}`); };
  return {
    ready: () => (fail ? Promise.reject(new Error('no first frame')) : Promise.resolve()),
    setSkin: async () => {}, setPosition: rec('setPosition'), play: vi.fn(async () => ({ durationMs: 0, blockedMs: 0, skipped: false })),
    showEffect: () => true, clearEffect: rec('clearEffect'), setMotion: rec('setMotion'), skip: rec('skip'), pause: rec('pause'), resume: rec('resume'),
    setSymbols: rec('setSymbols'), highlight: rec('highlight'), mark: rec('mark'), select: rec('select'), arrive: rec('arrive'), dispose: rec('dispose'), flip: rec('flip'), setCoordinates: rec('setCoordinates'),
  };
}

describe('deferBoard', () => {
  it('replays the calls made before the load in a fixed order, then forwards', async () => {
    const log: string[] = [];
    let release!: (b: Board) => void;
    const board = deferBoard(() => new Promise<Board>(r => { release = r; }), () => fake(log, 'painted'));
    board.flip(true); board.setPosition(startPosition(), new GameRules()); board.setMotion('fast', false); board.select(12, [28]);
    expect(board.engine).toBe('pending');
    release(fake(log, 'paper'));
    await board.ready();
    expect(board.engine).toBe('papercraft');
    expect(log).toEqual(['paper.setMotion:"fast"', 'paper.flip:true', 'paper.setPosition:"pos"', 'paper.select:12']);
    board.skip();
    expect(log.at(-1)).toBe('paper.skip');
    expect(board.rush?.()).toBe(false); // a board that cannot play faster
    board.skip(false); // Undo: the picture must know that the move is taken back
    expect(log.at(-1)).toBe('paper.skip:false');
  });

  it('keeps the Coordinates setting for the board that loads and for the board that takes over', async () => {
    const log: string[] = [];
    let release!: (b: Board) => void, lost!: (error: unknown) => void;
    const board = deferBoard(l => { lost = l; return new Promise<Board>(r => { release = r; }); }, () => fake(log, 'painted'));
    board.flip(true); board.setCoordinates(false);
    release(fake(log, 'paper'));
    await board.ready();
    expect(log).toEqual(['paper.flip:true', 'paper.setCoordinates:false']);
    board.setCoordinates(true);
    expect(log.at(-1)).toBe('paper.setCoordinates:true');
    log.length = 0;
    lost(new Error('The WebGL context stays lost.'));
    expect(log).toEqual(['paper.dispose', 'painted.flip:true', 'painted.setCoordinates:true']);
  });

  it('falls back to the painted board with the same state when the load fails', async () => {
    const log: string[] = [];
    const board = deferBoard(() => Promise.reject(new Error('WebGL2 is not available')), () => fake(log, 'painted'));
    board.setPosition(startPosition());
    await board.ready();
    expect(board.engine).toBe('painted');
    expect(log).toEqual(['painted.setPosition:"pos"']);
  });

  it('names the pixel board as its engine, and the painted board after a failed load', async () => {
    const drawn = deferBoard(async () => fake([], 'pixel'), () => fake([], 'painted'), 'pixel');
    await drawn.ready();
    expect(drawn.engine).toBe('pixel');
    const failed = deferBoard(async () => fake([], 'pixel', true), () => fake([], 'painted'), 'pixel');
    await failed.ready();
    expect(failed.engine).toBe('painted');
  });

  it('falls back when the paper board cannot draw its first frame', async () => {
    const log: string[] = [];
    const board = deferBoard(async () => fake(log, 'paper', true), () => fake(log, 'painted'));
    await board.ready();
    expect(board.engine).toBe('painted');
    expect(log).toContain('paper.dispose');
  });

  it('changes figures on the same table and keeps its state on the flat Pixel fallback', async () => {
    let lost!: (error: unknown) => void;
    const calls: string[] = [];
    const stone = fake(calls, 'stone'), flat = fake(calls, 'flat');
    const changed = vi.fn(async () => true), marked = vi.spyOn(flat, 'showEffect');
    stone.setFigures = changed;
    const board = deferBoard(async fail => { lost = fail; return stone; }, () => flat, 'papercraft', () => 'pixel');
    board.flip(true); board.setPosition(startPosition(), new GameRules());
    expect(await board.setFigures!('pixel')).toBe(true);
    expect(changed).toHaveBeenCalledExactlyOnceWith('pixel');
    board.select(12, [28]); board.showEffect('frozen', 12, 2);
    expect(calls).toEqual(['stone.flip:true', 'stone.setPosition:"pos"', 'stone.select:12']);
    lost(new Error('WebGL context lost'));
    expect(board.engine).toBe('pixel');
    expect(calls.slice(3)).toEqual(['stone.dispose', 'flat.flip:true', 'flat.setPosition:"pos"', 'flat.select:12']);
    expect(marked).toHaveBeenCalledExactlyOnceWith('frozen', 12, 2);
    expect(await board.setFigures!('pixel')).toBe(true);
    expect(await board.setFigures!('paper')).toBe(false);
  });

  it('a loaded board that loses its renderer for good gives way to the painted board with the same state', async () => {
    const log: string[] = [];
    let lost!: (error: unknown) => void;
    const painted = fake(log, 'painted');
    const board = deferBoard(async l => { lost = l; return fake(log, 'paper'); }, () => painted);
    board.flip(true); board.setPosition(startPosition(), new GameRules());
    await board.ready();
    board.select(12, [28]); board.pause();
    expect(board.engine).toBe('papercraft');
    log.length = 0;
    lost(new Error('The WebGL context stays lost.'));
    expect(board.engine).toBe('painted');
    expect(log).toEqual(['paper.dispose', 'painted.flip:true', 'painted.setPosition:"pos"', 'painted.select:12', 'painted.pause']);
    lost(new Error('again'));                                   // a second report is a no-op
    expect(log.filter(x => x === 'paper.dispose')).toHaveLength(1);
    await board.play({ from: 12, to: 28, captures: [] });
    expect(painted.play).toHaveBeenCalledOnce();
    board.skip();
    expect(log.at(-1)).toBe('painted.skip');
  });

  it('replays changes made while the painted fallback chunk loads', async () => {
    const log: string[] = [];
    const painted = fake(log, 'painted');
    let lost!: (error: unknown) => void;
    let release!: (board: Board) => void;
    const pending = new Promise<Board>(resolve => { release = resolve; });
    const board = deferBoard(async onLoss => { lost = onLoss; return fake(log, 'paper'); }, () => pending);
    await board.ready();
    lost(new Error('The WebGL context stays lost.'));
    expect(board.engine).toBe('pending');
    board.setPosition(startPosition());
    board.flip(true);
    const play = board.play({ from: 12, to: 28, captures: [] });
    release(painted);
    await play;
    expect(log).toEqual(['paper.dispose', 'painted.flip:true', 'painted.setPosition:"pos"']);
    expect(painted.play).toHaveBeenCalledOnce();
  });

  it('a board lost after a move gives way to a painted board that shows the position after that move', async () => {
    const rules = new GameRules(), before = startPosition(), move = rules.legalMoves(before).find(m => m.from === 12 && m.to === 28)!;
    const after = rules.makeMove(before, move);
    for (const during of [false, true]) {
      let lost!: (error: unknown) => void;
      const paper = fake([], 'paper'), painted = fake([], 'painted');
      if (during) paper.play = vi.fn(() => new Promise<never>(() => {}));   // the context goes while the move plays
      const shown = vi.spyOn(painted, 'setPosition');
      const board = deferBoard(async l => { lost = l; return paper; }, () => painted);
      board.setPosition(before, rules);
      await board.ready();
      const played = board.play(move, after);
      if (!during) await played;
      await Promise.resolve();
      lost(new Error('The WebGL context stays lost.'));
      expect(board.engine).toBe('painted');
      expect(shown).toHaveBeenCalledOnce();
      expect(shown.mock.calls[0][0]).toEqual(after);
      expect(shown.mock.calls[0][0]).not.toBe(after);                       // a copy: the caller may change its own object
    }
  });

  it('a check or a king fall keeps the position', async () => {
    let lost!: (error: unknown) => void;
    const painted = fake([], 'painted'), shown = vi.spyOn(painted, 'setPosition'), rules = new GameRules(), before = startPosition();
    const board = deferBoard(async l => { lost = l; return fake([], 'paper'); }, () => painted);
    board.setPosition(before, rules);
    await board.ready();
    await board.play({ kind: 'fall', square: 4 }, rules.makeMove(before, rules.legalMoves(before)[0]));
    lost(new Error('lost'));
    expect(shown.mock.calls[0][0]).toEqual(before);
  });

  it('a loss report before the first frame or after dispose does nothing', async () => {
    const log: string[] = [];
    let lost!: (error: unknown) => void;
    let release!: (b: Board) => void;
    const fallback = vi.fn(() => fake(log, 'painted'));
    const board = deferBoard(l => { lost = l; return new Promise<Board>(r => { release = r; }); }, fallback);
    lost(new Error('early'));
    expect(fallback).not.toHaveBeenCalled();
    release(fake(log, 'paper'));
    await board.ready();
    board.dispose();
    lost(new Error('late'));
    expect(fallback).not.toHaveBeenCalled();
    expect(log).toEqual(['paper.dispose']);
  });

  it('waits for the board before it plays', async () => {
    const log: string[] = [], paper = fake(log, 'paper');
    const board = deferBoard(async () => paper, () => fake(log, 'painted'));
    board.setPosition(startPosition());
    await board.play({ from: 12, to: 28, captures: [] });
    expect(paper.play).toHaveBeenCalledOnce();
  });

  it('answers a mark before the load from the rules', () => {
    const board = deferBoard(() => new Promise<Board>(() => {}), () => { throw new Error('unused'); });
    board.setPosition(startPosition(), new GameRules());
    expect(typeof board.showEffect('frozen', 12, 1)).toBe('boolean');
    expect(() => board.showEffect('frozen', 30, 1)).toThrow(/piece/);
  });

  it('awaits fallback when play() races a failing ready(), calls ready() once, and keeps prior rules across setPosition(next)', async () => {
    const log: string[] = [];
    const paperReady = vi.fn(async () => { throw new Error('no first frame'); });
    const paper: Board = { ...fake(log, 'paper'), ready: paperReady };
    const painted = fake(log, 'painted');
    const board = deferBoard(async () => paper, () => painted);
    const rules = new GameRules();
    board.setPosition(startPosition(), rules);
    board.setPosition(startPosition());
    await board.play({ from: 12, to: 28, captures: [] });
    expect(paper.play).not.toHaveBeenCalled();
    expect(painted.play).toHaveBeenCalledOnce();
    expect(paperReady).toHaveBeenCalledTimes(1);
    expect(log.some(x => x.startsWith('painted.setPosition'))).toBe(true);
  });
});
