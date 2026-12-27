import { expect, it, vi } from 'vitest';
import * as store from '../../ports/clients/1.0-8.mjs';
import * as flight from '../../ports/clients/1.1-9.mjs';
import { createMatch, createPinnedMatch, type MatchSnapshot } from '../../src/match';
import type { DraftPosition, DraftPreview, View } from '../../src/match/protocol';
import { sharedPromotion } from '../../src/match/readers';
import { peopleController } from '../../src/interface/people/controller';
import { memoryStorage } from '../../src/interface/people/fake-server';
import { turnActions } from '../../src/interface/people/replica';
import { armKey } from '../../src/interface/play/turn';
import { Game } from '../../src/game';
import { parseSq, type Move } from '../../src/rules/engine';
import { toFen } from '../../src/rules/setup';
import { wireFen } from '../../src/rules/wire-fen';
import { ONLINE_PROMOTION } from '../../src/rules/readings';
import { choicesFrom, draftChoices, previewSteps, sendActions } from '../../src/plugin/screens/board-model';
import { matchMove, moveChoices } from '../../src/muse/match-words';
import { boardWords } from '../../src/muse/board-words';
import { records, type Recording } from './records';

const apps = { 'App Store 1.0 (8)': store, 'TestFlight 1.1 (9)': flight };
const position = (s: MatchSnapshot): DraftPosition => ({
  fen: wireFen(s.fen), moves: s.moves, turn: s.turn, status: s.status, in_check: s.inCheck,
});
const boardAndSide = (fen: string) => fen.split(' ').slice(0, 2).join(' ');

it('offers lineup promotion to new readers and preserves the original bytes in both old readers', () => {
  expect(ONLINE_PROMOTION).toBe('lineup');
  const storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  try {
    for (const app of Object.values(apps)) {
      const game = new Game('RNBQKBNR', { promotionSet: 'lineup:RNBQKBNR:RNBQKBNR' });
      const early = { back: game.backRank, fen: toFen(game.pos), rules: game.rules, moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', resigned: null };
      // Change only the promotion field on this version's own playable save.
      const classic = { ...early, rules: new app.Game(game.backRank).rules };
      storage.setItem('kingdown.save', JSON.stringify(classic));
      expect(app.readStored().kind).toBe('resume');
      const changed = { ...classic, rules: { ...classic.rules, promotionSet: game.rules.promotionSet } };
      expect(app.savedGame(early).history).toHaveLength(2);
      const late = { ...early, back: '', fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1', moves: ['a7-a8=Q'] };
      expect(app.savedGame({ ...late, rules: classic.rules }).history).toHaveLength(1);
      expect(() => app.savedGame(late)).toThrow(TypeError);
      for (const save of [changed, early, late]) {
        const raw = JSON.stringify(save);
        storage.setItem('kingdown.save', raw);
        const read = app.readStored();
        expect(read.kind).toBe('kept');
        expect(read.save).toEqual(save === late ? null : save);
        expect(read.raw).toBe(raw);
        expect(storage.getItem('kingdown.save')).toBe(raw);
      }
    }
  } finally { vi.unstubAllGlobals(); }
});

/** Use each old engine and its unmodified tap model. Compare the actual move and board.
 * These clients do not yet have reverse Lift, the Beast cap or a lineup reader. */
function oldPlayers(record: Recording, initial: MatchSnapshot) {
  return Object.entries(apps).map(([name, app]) => {
    const rules = record.legacy ? { ...initial.rules, promotionSet: sharedPromotion(record.setup.promotion, 0) ?? 'standard' } : initial.rules;
    const game = new app.Game(undefined, rules);
    game.load(game.context.fromFen(wireFen(initial.fen)));
    return { name, app, game };
  });
}

function oldTurn(players: ReturnType<typeof oldPlayers>, record: Recording, revision: number, after: MatchSnapshot) {
  const actions = (record.legacy ?? record).turns[revision];
  const finish = record.legacy && revision === record.turns.length - 1;
  for (const { name, app, game } of players) {
    const draft = new app.DraftTurn(game);
    if (finish) expect(draft.legal.map((m: Move) => game.context.toLan(draft.now, m))).not.toContain(record.turns[revision][0]);
    for (const lan of actions) {
      const move = draft.legal.find((m: Move) => game.context.toLan(draft.now, m) === lan);
      expect(move, `${name} cannot play ${lan}`).toBeDefined();
      if (record.reverseLift) {
        draft.arm('skylift');
        expect(draft.at(move.to, move.from)).toHaveLength(0);
        expect(draft.at(move.from, move.to)).toContain(move);
      }
      if (!move.pass) draft.stage(move);
    }
    expect(draft.canFinish, name).toBe(true);
    draft.commit();
    const expected = finish ? record.legacy!.final + ' ' + after.fen.split(' ')[1] : boardAndSide(after.fen);
    expect(boardAndSide(app.toFen(game.pos)), name).toEqual(expected);
    expect(game.status, name).toBe(after.status);
  }
}

/** Replay the worker frames one prefix at a time, just as /preview returns them. */
async function replay(record: Recording) {
  const match = record.engine ? await createPinnedMatch(record.setup, record.engine) : await createMatch(record.setup);
  try {
    const { engine, initialFen } = JSON.parse(await match.exportSave());
    let snapshot = await match.snapshot();
    const players = oldPlayers(record, snapshot);
    for (const [revision, actions] of record.turns.entries()) {
      const start = snapshot, seat = start.turn;
      const view: View = {
        rating_policy: 'casual', created_at: new Date(0).toISOString(), abort_open: false, speed: 'daily', days_per_move: 3,
        in_check: start.inCheck, draw_offer: null, rematch_offer: null,
        game_id: 'match', engine_fingerprint: engine, revision, rules: start.rules, history: { initial_fen: wireFen(initialFen), actions: start.history },
        fen: wireFen(start.fen), turn: seat, seat, status: 'playing', action: 'ready', kind: 'friend', legal: start.legal,
        server_now: new Date(0).toISOString(), deadline_at: null, last_commands: [], opponent: null,
      };
      if (record.setup.kings?.includes('icewall') && revision === 2)
        expect(start.legal.includes('!W:d1')).toBe(!!record.engine);
      if (record.name === 'Three Beast captures') expect(start.legal.some(lan => lan.split('x').length > 4)).toBe(false);
      const preview: DraftPreview = { game_id: view.game_id, revision, engine_fingerprint: engine, actions: [], positions: [position(start)] };
      const page = peopleController({ userId: 'player', storage: memoryStorage(), pageEngine: 'different', server: {
        game: async () => view, seen: async () => {}, command: vi.fn(), join: vi.fn(), preview: vi.fn(),
        draft: async (id, input) => {
          expect(id).toBe(view.game_id);
          expect(input).toEqual({ engine_fingerprint: engine, expected_revision: revision, actions: preview.actions });
          return structuredClone(preview);
        },
      } });
      await page.open(view.game_id);
      expect(page.state().engine).toBe('server');
      const context = page.state().game!.context;
      for (const lan of actions) {
        const frame = preview.positions.at(-1)!, pos = context.fromFen(frame.fen), draft = page.state().draft!;
        const steps = previewSteps(view, preview, context)!;
        const choices = draftChoices(view, pos, steps, context, frame);
        expect(choices.map(c => c.lan)).toEqual(snapshot.legal);
        expect(draft.legal.map(m => context.toLan(draft.now, m))).toEqual(snapshot.legal);
        expect(moveChoices(start.rules, frame.fen, snapshot.legal).map(m => m.id).sort()).toEqual([...snapshot.legal].sort());
        expect(matchMove(start.rules, frame.fen, snapshot.legal, lan)).toMatchObject({ kind: 'one', move: { id: lan } });
        const chosen = choices.find(c => c.lan === lan)!;
        expect(chosen, `unavailable action ${lan}`).toBeDefined();
        const move = draft.legal.find(m => context.toLan(draft.now, m) === lan)!;
        const key = armKey(move);
        if (key) page.arm(key);
        const from = record.reverseLift ? move.to : move.from, to = record.reverseLift ? move.from : move.to;
        if (!move.pass) expect(choicesFrom(choices, from).some(c => c.lan === lan)).toBe(true);
        snapshot = await match.apply({ expectedRevision: snapshot.revision, id: 'ply-' + snapshot.revision, lan });
        preview.actions.push(lan); preview.positions.push(position(snapshot));
        if (move.captures.length > 1) {
          for (const capture of move.captures) page.bite(from, capture);
          expect(draft.targets(from)).toEqual([]);
          expect(draft.captures.at(-1)).toBe(parseSq('c7'));
        } else if (!move.pass) {
          const tap = draft.at(from, to).find(m => draft.canonical(m) === move);
          expect(tap, lan).toBeDefined();
          expect(await page.stage(tap!)).toBe(true);
        }
        const chat = previewSteps(view, preview, context)!;
        expect(wireFen(toFen(chat.at(-1)!.pos))).toBe(wireFen(snapshot.fen));
        if (!move.pass) expect(wireFen(toFen(page.state().position!))).toBe(wireFen(snapshot.fen));
        if (lan !== '--' && snapshot.turn === seat) {
          const pass = snapshot.legal.includes('--');
          expect(page.state().canSend).toBe(pass);
          if (pass) expect(turnActions(page.state().draft!)).toEqual([...preview.actions, '--']);
        }
      }
      const last = preview.positions.at(-1)!;
      expect(sendActions(previewSteps(view, preview, context)!, context.fromFen(last.fen), seat, context, last)).toEqual(actions);
      expect(turnActions(page.state().draft!)).toEqual(actions);
      expect(page.state().canSend).toBe(true);
      const words = boardWords(snapshot.rules, last.fen, seat);
      expect(words.status.includes('Checkmate')).toBe(snapshot.status === 'checkmate');
      const grid = words.grid.split('\n').slice(0, 8).map(row => row.slice(2).replaceAll(' ', '').replace(/\.+/g, blanks => String(blanks.length)));
      expect(seat ? grid.reverse().map(row => [...row].reverse().join('')).join('/') : grid.join('/')).toBe(last.fen.split(' ')[0]);
      oldTurn(players, record, revision, snapshot);
      page.stop();
    }
    expect(snapshot.fen.split(' ')[0]).toBe(record.final);
    expect(snapshot.status).toBe(record.mate ? 'checkmate' : 'playing');
    if (record.mate) expect(snapshot.legal).toEqual([]);
  } finally { await match.close(); }
}

it('has at least ten different recordings', () => expect(new Set(records.map(r => r.name)).size).toBeGreaterThanOrEqual(10));
for (const record of records) it(record.name, () => replay(record), 15_000);
