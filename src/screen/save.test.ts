import { afterEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS as SYNCED } from '../account/sync';
import { gameJSON, readSave, savedGame, SAVE_KEY, SETTINGS, storedSettings, writeSave, type Save, type SaveRead } from './save';
import { settingsOf } from './settings';
import { toFen } from '../rules/setup';
import { POWERS_BALANCED, RULES_2017 } from '../rules/rules';
import { Game } from '../game';
import { DARK_ROOK_CASES, DARK_ROOK_SAVE } from '../render/papercraft/pick-fixtures.mjs';

it('replays the legal tail of an older Archer ending without reviving play or accepting a bad step', () => {
  const save = { back: '', fen: '7k/8/8/2p5/8/2A5/8/4K3 w - - 0 1', moves: ['Ac3*c5', 'Kh8-h7', 'Ac3-c4'] };
  for (const moves of [save.moves, [...save.moves, 'Kh7-h2']]) {
    const game = savedGame({ ...save, moves });
    expect(game.history.map(h => h.lan)).toEqual(save.moves);
    expect(game.status).toBe('drawMaterial');
    expect(game.playLan(['Kh7-h6'])).toBe(0);
  }
  expect(savedGame({ ...save, fen: '7k/8/8/8/8/8/8/KN6 w - - 0 1', moves: ['Nb1-c3'] }).history).toHaveLength(0);
});

const controls = { skill: 'club', coords: true, sound: false, queen: true, pace: 'fast', threats: false, labels: false } as const;

describe("the save's settings fields", () => {
  it('are the fields that account/sync.ts syncs as settings', () => {
    expect([...SETTINGS]).toEqual(SYNCED);
  });

  it('settingsNow writes each of them, in this order, and no other field', () => {
    expect(Object.keys(settingsOf(controls))).toEqual([...SETTINGS]);
  });

  it('copies the plain control values; Piece letters is written only when on', () => {
    expect(JSON.stringify(settingsOf(controls))).toBe('{"skill":"club","coords":true,"sound":false,"queen":true,"pace":"fast","threats":false}');
    expect(settingsOf({ ...controls, labels: true }).labels).toBe(true);
  });
});

/** localStorage stand-in. */
const storage = (fail = false) => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { if (fail) throw new Error('QuotaExceededError'); m.set(k, v); }, m };
};

describe('the autosave', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const game: Save = { back: 'RNBQKBNR', fen: '', moves: ['e2-e4'], white: 'human', black: 'ai', coords: true, resigned: null };

  it('writes the snapshot it gets under kingdown.save, and reads it back', () => {
    const s = storage();
    vi.stubGlobal('localStorage', s);
    expect(readSave()).toEqual({ save: null, unreadable: false });
    expect(writeSave(game)).toBe(true);
    expect(SAVE_KEY).toBe('kingdown.save');
    expect(s.m.get('kingdown.save')).toBe(JSON.stringify(game));
    expect(readSave()).toEqual({ save: game, unreadable: false });
  });

  it('distinguishes unreadable stored data from no save and leaves its raw bytes alone', () => {
    const s = storage();
    vi.stubGlobal('localStorage', s);
    s.m.set(SAVE_KEY, '{');
    expect(readSave()).toEqual({ save: null, unreadable: true, raw: '{' });
    expect(s.m.get(SAVE_KEY)).toBe('{');
    s.m.set(SAVE_KEY, JSON.stringify({ ...game, moves: 'e2-e4' }));
    expect(readSave()).toEqual({ save: null, unreadable: true, raw: JSON.stringify({ ...game, moves: 'e2-e4' }) });
    expect(s.m.get(SAVE_KEY)).toBe(JSON.stringify({ ...game, moves: 'e2-e4' }));
  });

  it('keeps the settings of stored data whose game cannot replay, and only those fields', () => {
    const s = storage();
    vi.stubGlobal('localStorage', s);
    expect(storedSettings()).toBeNull();
    s.m.set(SAVE_KEY, '{');
    expect(storedSettings()).toBeNull();
    s.m.set(SAVE_KEY, JSON.stringify({ moves: [], pace: 'off', sound: false }));
    expect(readSave()).toEqual({ save: null, unreadable: true, raw: JSON.stringify({ moves: [], pace: 'off', sound: false }) });
    expect(storedSettings()).toEqual({ pace: 'off', sound: false });
    expect(s.m.get(SAVE_KEY)).toBe(JSON.stringify({ moves: [], pace: 'off', sound: false }));
  });

  it('plays on without a save when the storage refuses it (private mode, a full quota)', () => {
    vi.stubGlobal('localStorage', storage(true));
    expect(writeSave(game)).toBe(false);
    expect(readSave()).toEqual({ save: null, unreadable: false });
  });

  it('does not treat a denied storage read as existing unreadable saved data', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new DOMException('Denied', 'SecurityError'); } });
    expect(readSave()).toEqual({ save: null, unreadable: false, failed: true });
  });
});

describe('saved game candidates', () => {
  const base = { back: 'RNBQKBNR', fen: '', white: 'human', black: 'human', coords: true, resigned: null } as const;
  it.each([
    ['army without stored rules', { ...base, moves: ['e2-e4', 'c7-c5', 'Ng1-f3', 'd7-d6'] }],
    ['stored older rules', { ...base, rules: RULES_2017, moves: ['e2-e4', 'e7-e5'] }],
    ['fairy FEN and history', { ...base, back: '', fen: '3r3k/8/2p3p1/5p2/A3S3/8/8/K2L4 w - - 0 1', moves: ['Ld1xd8', 'Kh8-h7', 'Aa4*c6', 'Kh7-h8', 'Se4xf5xg6'] }],
  ])('continues and reloads a supported legacy %s', (_name, save) => {
    const game = savedGame(save);
    expect(game.history.map(h => h.lan)).toEqual(save.moves);
    expect(game.status).toBe('playing');
    const next = game.legal[0], lan = game.context.toLan(game.pos, next);
    game.play(next);
    const continued = { ...save, moves: [...save.moves, lan] }, reloaded = savedGame(continued);
    expect(toFen(reloaded.pos)).toBe(toFen(game.pos));
    expect(reloaded.status).toBe(game.status);
    expect(reloaded.legal).toEqual(game.legal);
    expect(reloaded.history.map(h => h.lan)).toEqual(continued.moves);
    expect(reloaded.rules).toEqual(game.rules);
  });

  it.each([
    { ...base, back: 'bad', moves: [] },
    { ...base, back: '', fen: 'bad', moves: [] },
    { ...base, rules: { kings: null }, moves: [] },
    { ...base, rules: 'new-format', moves: [] },
    { ...base, moves: [null] },
  ])('refuses an unreadable candidate without changing its source or another game ($back)', save => {
    const current = savedGame({ ...base, moves: ['d2-d4'] }), before = toFen(current.pos), raw = JSON.stringify(save);
    expect(() => savedGame(save)).toThrow();
    expect(JSON.stringify(save)).toBe(raw);
    expect(toFen(current.pos)).toBe(before);
    expect(current.history.map(h => h.lan)).toEqual(['d2-d4']);
  });

  it.each([0, 2])('keeps the full source and returns its %s legal actions', count => {
    const save = { ...base, moves: [...['e2-e4', 'e7-e5'].slice(0, count), 'Qd1-d8', 'Nb8-c6'] };
    const raw = JSON.stringify(save), s = storage();
    vi.stubGlobal('localStorage', s);
    s.m.set(SAVE_KEY, raw);
    try {
      expect(savedGame(save).history.map(h => h.lan)).toEqual(save.moves.slice(0, count));
      expect(readSave()).toMatchObject({ save, unreadable: false, partial: true, raw });
      expect(s.m.get(SAVE_KEY)).toBe(raw);
    } finally { vi.unstubAllGlobals(); }
  });

  it.each([
    ['drawRepetition', { back: base.back, fen: '', moves: ['Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8', 'Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8'] }, 'e2-e4'],
    ['draw50', { back: '', fen: '7k/p7/8/8/8/8/8/KR6 w - - 99 1', moves: ['Rb1-b2'] }, 'a7-a6'],
  ])('keeps the valid part and full source after %s', (status, prefix, extra) => {
    const valid = { ...base, ...prefix, rules: { classicChess: true } };
    const ended = savedGame(valid);
    expect(ended.status).toBe(status);
    expect(ended.history.map(h => h.lan)).toEqual(prefix.moves);
    const save = { ...valid, moves: [...prefix.moves, extra] };
    const raw = JSON.stringify(save), s = storage();
    vi.stubGlobal('localStorage', s);
    s.m.set(SAVE_KEY, raw);
    try {
      const recovered = savedGame(save);
      expect(recovered.status).toBe(status);
      expect(recovered.history.map(h => h.lan)).toEqual(prefix.moves);
      expect(toFen(recovered.pos)).toBe(toFen(ended.pos));
      expect(readSave()).toEqual({ save, unreadable: false, partial: true, raw });
      expect(s.m.get(SAVE_KEY)).toBe(raw);
      expect(JSON.stringify(save)).toBe(raw);
    } finally { vi.unstubAllGlobals(); }
  });

  it.each([
    ['Freeze', '4k3/8/8/3n4/3O4/8/8/4K3 w - - 0 1', ['!F:d5', 'Od4>d5-d6', 'Nd6-f7']],
    ['IceWall', '2r1k3/8/8/8/3N4/8/8/4K3 w - - 0 1', ['!W:d4', 'Nd4-c6', 'Rc8xc6']],
  ] as const)('keeps two actions when a moved piece keeps its %s mark', (power, fen, moves) => {
    const rules = { ...new Game('RNBQKBNR', { markFree: true, kings: [{ king: 'Frost', power }, null] }).rules };
    const game = savedGame({ ...base, back: '', fen, moves: [...moves], rules });
    expect(game.history.map(h => h.lan)).toEqual(moves.slice(0, 2));
    expect(game.legal.map(m => game.context.toLan(game.pos, m))).not.toContain(moves[2]);
  });

  it('continues the historical spent-Strike FEN without restoring the spent use', () => {
    const save = { ...base, back: '', fen: '7k/8/8/8/8/8/8/K6R w - - 0 1 w', moves: [], rules: { kings: [{ king: 'Flame', power: 'Strike' }, null] } };
    const game = savedGame(save);
    expect(game.pos.used).toEqual([1, 0]);
    const move = game.legal[0], lan = game.context.toLan(game.pos, move);
    game.play(move);
    const reloaded = savedGame({ ...save, moves: [lan] });
    expect(toFen(reloaded.pos)).toBe(toFen(game.pos));
    expect(reloaded.pos.used).toEqual([1, 0]);
  });

  it.each([
    { card: 'Strike', mark: '!', moves: ['e2-e3', 'e7-e6'], next: ['Qd1-e2', 'Qd8-e7', 'Qe2-d1'] },
    { card: 'March', mark: '!M', moves: ['e2-e3', 'e7-e6', 'd2-d3', 'b7-b6'], next: ['d3-d5', 'b6-b4', 'e3-e5'] },
  ])('restores and undoes old $card moves and both Mirror copies', ({ card, mark, moves, next: [a, b, again] }) => {
    const hand = [card, 'Mirror', 'MirrorB'], mud = { king: 'Mud', power: 'March' };
    const kings = card === 'March' ? [mud, mud] : [null, null];
    const start = { ...base, rules: { ...POWERS_BALANCED, kings, hands: [hand, hand] }, moves };
    const plain = savedGame({ ...start, moves: [...moves, a, b] });
    const before = toFen(plain.positionAfter(moves.length)), after = toFen(plain.pos);
    // Only Black can use Mirror. White has not yet seen an opposing card.
    const opening = [['', 1], ['!Z', 4]] as const, replies = [...opening, ['!Y', 2]] as const;
    for (const [white, whiteBit] of opening) for (const [black, blackBit] of replies) {
      const pair = [a + mark + white, b + mark + black];
      const game = savedGame({ ...start, moves: [...moves, ...pair] });
      expect(game.history.map(h => h.lan)).toEqual([...moves, ...pair]);
      const end = `${after} u${whiteBit}.${blackBit}/y${card}.${card}`;
      expect(toFen(game.pos)).toBe(end);
      expect(game.legal.map(m => game.context.toLan(game.pos, m))).toContain(again);
      expect(game.playLan([again + mark + white], 'recorded')).toBe(0); // already spent
      game.undo(); game.undo();
      expect(toFen(game.pos)).toBe(before);
      expect(game.playLan(pair, 'recorded')).toBe(2);
      expect(toFen(game.pos)).toBe(end);
    }
  });
});

describe('the replay of the stored text (readSave)', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const base = { back: 'RNBQKBNR', fen: '', white: 'human', black: 'ai', coords: true, resigned: null } as const;
  const byFen = { ...base, back: '', fen: '3r3k/8/2p3p1/5p2/A3S3/8/8/K2L4 w - - 0 1' };
  /** The rule of the result: one full replay of the text in a new game. */
  const full = (raw: string): SaveRead => {
    try { const s = JSON.parse(raw); return { save: s, unreadable: false, ...(savedGame(s).history.length < s.moves.length && { partial: true as const, raw }) }; }
    catch { return { save: null, unreadable: true, raw }; }
  };

  it('does not replay the same text again, and replays only the moves that changed', () => {
    const s = storage(), play = vi.spyOn(Game.prototype, 'play'), moves = ['e2-e4', 'e7-e5', 'Ng1-f3', 'Nb8-c6'];
    vi.stubGlobal('localStorage', s);
    s.m.set(SAVE_KEY, JSON.stringify(byFen)); readSave(); // another start: no game of an earlier test continues
    s.m.set(SAVE_KEY, JSON.stringify({ ...base, moves })); play.mockClear(); readSave();
    expect(play).toHaveBeenCalledTimes(4); // a new start: the full replay
    play.mockClear(); readSave(); readSave();
    expect(play).not.toHaveBeenCalled(); // the same text
    const count = (save: object) => { s.m.set(SAVE_KEY, JSON.stringify(save)); play.mockClear(); const read = readSave(); return [read.partial ?? false, play.mock.calls.length]; };
    expect(count({ ...base, moves: [...moves, 'Bf1-c4'], staged: 1 })).toEqual([false, 1]); // a staged step
    expect(count({ ...base, moves: [...moves, 'Bf1-c4'] })).toEqual([false, 0]); // End turn: the same moves
    expect(count({ ...base, moves: [...moves, 'Bf1-c4', 'Ng8-f6'], gameAt: 5 })).toEqual([false, 1]); // the reply
    expect(count({ ...base, moves })).toEqual([false, 0]); // Undo
    expect(count({ ...base, moves: [...moves.slice(0, 3), 'd7-d6', 'd2-d4'] })).toEqual([false, 2]); // another line from move 4
    expect(count({ ...base, moves: [...moves, 'Qd1-d8', 'a7-a6'] })).toEqual([true, 1]); // a move that is not legal: the valid part stays
    expect(count({ ...base, moves, rules: { classicChess: true } })).toEqual([false, 4]); // other rules: a new start
  });

  it('gives the result of a full replay for each text, in each order of texts', () => {
    const s = storage();
    vi.stubGlobal('localStorage', s);
    let seed = 20261129;
    const draw = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const starts: object[] = [base, { ...base, rules: RULES_2017 }, byFen, { ...base, rules: { classicChess: true } },
      { ...base, rules: { ...new Game('RNBQKBNR', { kings: [{ king: 'Flame', power: 'Strike' }, { king: 'Frost', power: 'Freeze' }] }).rules } }];
    const repeat = ['Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8', 'Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8'];
    const check = (raw: string) => { s.m.set(SAVE_KEY, raw); expect(readSave()).toEqual(full(raw)); };
    // A draw by repetition, one move after it, and the way back through the same texts.
    const draws = { ...base, rules: { classicChess: true } };
    for (const n of [8, 9, 7, 8, 6, 9, 0, 8]) check(JSON.stringify({ ...draws, moves: [...repeat, 'e2-e4'].slice(0, n) }));
    for (let round = 0; round < 12; round++) {
      const start = starts[draw(starts.length)], game = savedGame({ ...start, moves: [] }), moves: string[] = [];
      for (let step = 0; step < 40; step++) {
        const act = draw(10);
        if (act < 6 && game.status === 'playing') { const m = game.legal[draw(game.legal.length)]; moves.push(game.context.toLan(game.pos, m)); game.play(m); }
        else if (act < 8 && moves.length) { game.undo(); moves.pop(); }
        const save = { ...start, moves: [...moves] }, kind = draw(12);
        check(JSON.stringify(kind === 0 ? { ...save, moves: [...moves, 'Qd1-d8', 'a7-a6'] } // a move that is not legal
          : kind === 1 && moves.length > 2 ? { ...save, moves: [...moves.slice(0, 2), 'zz', ...moves.slice(2)] }
          : kind === 2 ? { ...save, moves: 'e2-e4' } // unreadable
          : kind === 3 ? { ...save, back: 'bad' }
          : kind === 4 ? { ...save, staged: 1, gameAt: step } : save));
        if (kind === 5) check('{');
        if (kind === 6) check(JSON.stringify(starts[draw(starts.length)]).replace('}', ',"moves":["e2-e4"]}')); // another game in the key
      }
    }
  });

  it('keeps no half-played game after a fault in a replay', () => {
    const s = storage(), moves = ['d2-d4', 'd7-d5'];
    vi.stubGlobal('localStorage', s);
    const read = (m: string[]) => { const raw = JSON.stringify({ ...base, moves: m }); s.m.set(SAVE_KEY, raw); return [readSave(), full(raw)]; };
    let [got, want] = read(moves); expect(got).toEqual(want);
    vi.spyOn(Game.prototype, 'playLan').mockImplementationOnce(() => { throw new Error('fault'); });
    const raw = JSON.stringify({ ...base, moves: [...moves, 'c2-c4'] }); s.m.set(SAVE_KEY, raw);
    expect(readSave()).toEqual({ save: null, unreadable: true, raw });
    expect(readSave()).toEqual(full(raw)); // the next read replays in full
    [got, want] = read(moves); expect(got).toEqual(want);
  });
});


describe('atomic game time', () => {
  afterEach(() => vi.unstubAllGlobals());
  const game: Save = { back: 'RNBQKBNR', fen: '', moves: ['e2-e4'], white: 'human', black: 'human', coords: true, resigned: null, gameAt: 500 };

  it('writes the game and time once without reading the sync record', () => {
    const s = storage(), set = vi.fn(s.setItem), get = s.getItem;
    vi.stubGlobal('localStorage', { ...s, setItem: set, getItem: (key: string) => {
      if (key === 'kingdown.sync') throw new Error('sync read denied');
      return get(key);
    } });
    expect(writeSave(game)).toBe(true);
    expect(set.mock.calls).toEqual([[SAVE_KEY, JSON.stringify(game)]]);
    expect(readSave().save).toEqual(game);
  });

  it('keeps both the old game and its time if the one write fails', () => {
    const s = storage(true);
    s.m.set(SAVE_KEY, JSON.stringify(game));
    vi.stubGlobal('localStorage', s);
    expect(writeSave({ ...game, moves: ['d2-d4'], gameAt: 600 })).toBe(false);
    expect(readSave().save).toEqual(game);
  });

  it('does not count game time or recovery status as a player change', () => {
    expect(gameJSON(game)).toBe(gameJSON({ ...game, gameAt: 600, recovery: 500 }));
    expect(gameJSON(game)).toBe(gameJSON({ ...game, clock: { initialMs: 180_000, incrementMs: 3_000, leftMs: 90_000, started: true } }));
  });
});

describe('the forced save of the pick checks', () => {
  it('replays as a saved game: Dark has the turn, and a Rook stands in front of each pawn of the cases', () => {
    const fen = toFen(savedGame(DARK_ROOK_SAVE).pos), rows = fen.split(' ')[0].split('/');
    expect(fen.split(' ')[1]).toBe('b');
    expect(rows[4]).toBe('4P3');
    for (const { pawn, front } of DARK_ROOK_CASES) {
      expect(rows[7 - (front >> 3)][front % 8]).toBe('r');
      expect(rows[7 - (pawn >> 3)][pawn % 8]).toBe('p');
    }
  });
});
