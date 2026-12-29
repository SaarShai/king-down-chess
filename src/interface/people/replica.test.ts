import { expect, it } from 'vitest';
import { Game } from '../../game';
import haste from '../../match/fixtures/legacy-haste.json';
import type { LoggedCommand, View } from '../../match/protocol';
import { parseSq } from '../../rules/engine';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { toFen, wireFen } from '../../rules/setup';
import { DraftTurn } from '../play/turn';
import { lastTurnOf, playCommands, positionOf, previewDraft, replicaOf, restage, turnActions } from './replica';
import { replayHistory } from '../../plugin/screens/board-model';

function setup(fen: string, rules: Partial<Rules> = {}) {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, ...rules }); game.load(game.context.fromFen(fen)); return { game, draft: new DraftTurn(game) };
}
/** The LANs that `commit()` plays, on a second copy of the same game. */
function committed(fen: string, rules: Partial<Rules>, act: (draft: DraftTurn) => void): string[] {
  const { game, draft } = setup(fen, rules); act(draft);
  const start = game.history.length; draft.commit();
  return game.history.slice(start).map(ply => ply.lan);
}
const HASTE = { kings: [{ king: 'Flame', power: 'Haste' }, null] } as Partial<Rules>;

it('gives the same turn actions as commit, with no change to the game', () => {
  const cases: [string, Partial<Rules>, (draft: DraftTurn) => void][] = [
    ['7k/8/8/8/8/8/P7/K7 w - - 0 1', {}, d => d.stage(d.at(parseSq('a2'), parseSq('a3'))[0])],
    ['7k/7p/8/8/8/8/7P/KN6 w - - 0 1', HASTE, d => { d.arm('haste'); d.stage(d.at(parseSq('b1'), parseSq('c3'))[0]); }],
    ['7k/7p/8/8/8/8/7P/KN6 w - - 0 1', HASTE, d => { d.arm('haste'); d.stage(d.at(parseSq('b1'), parseSq('c3'))[0]); d.stage(d.at(parseSq('c3'), parseSq('d5'))[0]); }],
    ['7k/8/5p2/4p3/3S4/8/8/K7 w - - 0 1', {}, d => { d.bite(parseSq('d4'), parseSq('e5')); d.bite(parseSq('d4'), parseSq('f6')); }],
    ['7k/8/5p2/4p3/3S4/8/8/K7 w - - 0 1', {}, d => d.bite(parseSq('d4'), parseSq('e5'))],
  ];
  for (const [fen, rules, act] of cases) {
    const { game, draft } = setup(fen, rules); act(draft);
    const before = toFen(game.pos), lans = turnActions(draft);
    expect(lans).toEqual(committed(fen, rules, act));
    expect(toFen(game.pos)).toBe(before); expect(game.history).toHaveLength(0);
  }
  // A Haste turn after one move ends with the pass.
  expect(committed(cases[1][0], HASTE, cases[1][2]).at(-1)).toBe('--');
  expect(turnActions(setup('7k/8/8/8/8/8/P7/K7 w - - 0 1').draft)).toBeUndefined();
});

it.each([
  { side: 'White', halfmove: 99, fen: '7k/8/8/r3r3/8/8/8/R5K1 w - - 99 60', rules: HASTE, from: 'a1', to: 'a2', status: 'draw50', actions: ['Ra1-a2!H'] },
  { side: 'White', halfmove: 98, fen: '7k/8/8/r3r3/8/8/8/R5K1 w - - 98 60', rules: HASTE, from: 'a1', to: 'a2', status: 'playing', actions: ['Ra1-a2!H', '--'] },
  { side: 'Black', halfmove: 99, fen: 'r5k1/8/8/8/R3R3/8/8/7K b - - 99 60', rules: { kings: [null, { king: 'Flame', power: 'Haste' }] } as Partial<Rules>, from: 'a8', to: 'a7', status: 'draw50', actions: ['Ra8-a7!H'] },
  { side: 'Black', halfmove: 98, fen: 'r5k1/8/8/8/R3R3/8/8/7K b - - 98 60', rules: { kings: [null, { king: 'Flame', power: 'Haste' }] } as Partial<Rules>, from: 'a8', to: 'a7', status: 'playing', actions: ['Ra8-a7!H', '--'] },
])('sends the whole $side Haste turn from halfmove $halfmove, and no more', ({ fen, rules, from, to, status, actions }) => {
  const act = (draft: DraftTurn) => { draft.arm('haste'); draft.stage(draft.at(parseSq(from), parseSq(to))[0]); };
  const { game, draft } = setup(fen, rules); act(draft);
  expect(game.context.status(draft.now)).toBe(status);
  expect(committed(fen, rules, act)).toEqual(actions);
  expect(turnActions(draft)).toEqual(actions);
});

it('stages moves again only while they are legal', () => {
  const { draft } = setup('7k/7p/8/8/8/8/7P/KN6 w - - 0 1', HASTE);
  draft.arm('haste'); draft.stage(draft.at(parseSq('b1'), parseSq('c3'))[0]);
  const lans = draft.steps.map(s => draft.game.context.toLan(s.before, s.move));
  const again = new DraftTurn(draft.game); expect(restage(again, lans)).toBe(true); expect(again.length).toBe(1);
  expect(restage(new DraftTurn(draft.game), ['a1a8'])).toBe(false);
});

function viewOf(game: Game, initial: string, actions: string[], extra: Partial<View> = {}): View {
  return { game_id: 'g', revision: actions.length, seat: 0, fen: toFen(game.pos), rules: game.rules, history: { initial_fen: initial, actions }, last_commands: [], status: 'playing', action: 'ready', turn: game.pos.turn, ...extra } as unknown as View;
}

it('keeps only permitted first moves in preview order after Undo, including duplicates', () => {
  const rules: Partial<Rules> = { hands: [['Haste'], ['Haste']] };
  const { game } = setup(haste.initialFen, rules);
  const frame = (g: Game) => ({
    fen: toFen(g.pos), turn: g.pos.turn, status: g.status, in_check: g.inCheck,
    moves: g.legal.map(move => ({ lan: g.context.toLan(g.pos, move), move })),
  });
  const first = frame(game), next = frame(setup(haste.fens[0], rules).game);
  const play = first.moves.find(m => m.lan === haste.actions[0])!, again = structuredClone(play);
  const [other, extra] = first.moves.filter(m => m !== play);
  first.moves = [play, extra, other, again];
  const actions = [play.lan], view = viewOf(game, haste.initialFen, [], { engine_fingerprint: haste.engine });
  const preview = { game_id: view.game_id, revision: view.revision, engine_fingerprint: haste.engine, actions, positions: [first, next] };
  const draftFor = (legal: string[]) => previewDraft(game, { ...view, legal }, actions, preview);
  const exact = draftFor(first.moves.map(m => m.lan))!;
  exact.undo();
  expect(exact.serverStep!.moves).not.toBe(first.moves);
  expect(exact.serverStep!.moves[1]).toBe(extra);
  const draft = draftFor([other.lan, play.lan, other.lan, play.lan])!;
  expect(draft.steps[0].move).toBe(play.move);
  expect(draft.serverStep!.moves).toBe(next.moves);
  draft.undo();
  expect(draft.serverStep!.moves).toEqual([play, other, again]);
  expect(draft.legal[2]).toBe(again.move);
  expect(draftFor([play.lan, extra.lan, other.lan, 'missing'])).toBeUndefined();
  expect(draftFor([other.lan])).toBeUndefined();
});

it('replays a pre-cap online history without changing its wire rules', () => {
  const fen = '7k/ppppppp1/S6p/2nnbbr1/8/8/8/7K w - - 0 1', actions = ['Sa6xa7xb7xc7xd7xe7xf7xg7xh6xg5xf5xe5xd5xc5'];
  const { game } = setup(fen, { beastChainMax: 0 });
  expect(game.playLan(actions)).toBe(1);
  const view = JSON.parse(JSON.stringify(viewOf(game, fen, actions)));
  delete view.rules.beastChainMax;
  expect(replicaOf(view)?.pos).toEqual(game.pos);
  expect(positionOf(view)?.rules.beastChainMax).toBe(0);
  expect(replayHistory(view, view.rules)?.map(step => step.lan)).toEqual(actions);
  expect(view.rules).not.toHaveProperty('beastChainMax');
});

it('builds the copy from the history and refuses a copy that does not reach the view FEN', () => {
  const initial = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', { game } = setup(initial);
  game.play(game.legal.find(m => m.from === parseSq('e2') && m.to === parseSq('e3'))!); expect(game.history).toHaveLength(1);
  const lans = game.history.map(h => h.lan), view = viewOf(game, initial, lans);
  expect(toFen(replicaOf(view)!.pos)).toBe(view.fen);
  expect(replicaOf({ ...view, fen: initial })).toBeUndefined();
  expect(replicaOf({ ...view, history: undefined })).toBeUndefined();
});

it.each([[10, 11, 'playing'], [99, 100, 'draw50']] as const)('restores the opponent turn after an archived Maester pawn swap at count %i', (before, after, status) => {
  const initial = `7k/8/8/8/3P4/3M4/8/K7 w - - ${before} 50`, { game } = setup(initial);
  const actions = ['Md3<>d4'];
  const view = viewOf(game, initial, actions, {
    engine_fingerprint: 'sha256:3643657990973c8678d687f60f1ff630b5cf6046183b19673094d62db38916bf',
    fen: `7k/8/8/8/3M4/3P4/8/K7 b - - ${after} 50`, status: status === 'draw50' ? 'finished' : 'playing', turn: 1, seat: 1,
    last_commands: [{ seq: 1, seat: 0, at: 'a', action: { type: 'turn', actions } }],
  });
  const copy = replicaOf(view);
  expect(copy).toBeDefined();
  expect(toFen(copy!.pos)).toBe(view.fen);
  expect(copy!.status).toBe(status);
  expect(lastTurnOf(copy!, view)?.steps.map(step => step.lan)).toEqual(actions);
});

it('plays new commands in order and refuses a gap or another FEN', () => {
  const initial = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  const server = setup(initial).game, local = setup(initial).game;
  const e3 = server.legal.find(m => m.from === parseSq('e2') && m.to === parseSq('e3'))!; const lan = server.context.toLan(server.pos, e3); server.play(e3);
  const commands: LoggedCommand[] = [{ seq: 1, seat: 1, action: { type: 'draw', choice: 'offer' }, at: 'a' }, { seq: 2, seat: 0, action: { type: 'turn', actions: [lan] }, at: 'b' }];
  const next = { revision: 2, fen: toFen(server.pos), last_commands: commands } as unknown as View;
  expect(playCommands(setup(initial).game, 0, { ...next, last_commands: [commands[1]] })).toBeUndefined();
  expect(playCommands(setup(initial).game, 0, { ...next, fen: initial })).toBeUndefined();
  const turns = playCommands(local, 0, next)!;
  expect(turns).toHaveLength(1); expect(turns[0]).toMatchObject({ seq: 2, seat: 0 }); expect(turns[0].steps.map(s => s.lan)).toEqual([lan]);
  expect(toFen(local.pos)).toBe(next.fen);
});

it('advances an archived Haste replica across a held action and its pass', () => {
  const { game } = setup(haste.initialFen, { hands: [['Haste'], ['Haste']] });
  for (const [i, lan] of haste.actions.entries()) {
    const next = viewOf(game, haste.initialFen, haste.actions.slice(0, i + 1), {
      engine_fingerprint: haste.engine, fen: haste.fens[i],
      last_commands: [{ seq: i + 1, seat: 0, at: 'a', action: { type: 'turn', actions: [lan] } }],
    });
    expect(playCommands(game, i, next)?.[0].steps.map(s => s.lan)).toEqual([lan]);
    expect(game.pos.ply).toBe(i + 1);
    expect(replicaOf(next)?.pos).toEqual(game.pos);
  }
  expect(toFen(game.pos)).toBe(haste.fens[1].replace('u1.0', 'p2/u1.0'));
});

it('advances a current-engine replica on wire FENs that omit the action count', () => {
  const server = setup(haste.initialFen, { hands: [['Haste'], ['Haste']] }).game, local = setup(haste.initialFen, { hands: [['Haste'], ['Haste']] }).game;
  for (const [i, lan] of haste.actions.entries()) {
    expect(server.playLan([lan])).toBe(1);
    expect(toFen(server.pos).split(' ')[6]).toMatch(/^p\d+\//);
    const next = viewOf(server, haste.initialFen, haste.actions.slice(0, i + 1), {
      fen: wireFen(toFen(server.pos)), last_commands: [{ seq: i + 1, seat: 0, at: 'a', action: { type: 'turn', actions: [lan] } }],
    });
    expect(next.fen.split(' ')[6] ?? '').not.toMatch(/(^|\/)p\d/);
    expect(playCommands(local, i, next)?.[0].steps.map(s => s.lan)).toEqual([lan]);
    expect(local.pos).toEqual(server.pos);
    expect(replicaOf(next)?.pos).toEqual(server.pos);
  }
});

it('finds the opponent turn at the end of the history', () => {
  const initial = '4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 1', { game } = setup(initial);
  game.playLan([game.context.toLan(game.pos, game.legal.find(m => m.from === parseSq('e2') && m.to === parseSq('e3'))!)]);
  game.playLan([game.context.toLan(game.pos, game.legal.find(m => m.from === parseSq('e7') && m.to === parseSq('e6'))!)]);
  const lans = game.history.map(h => h.lan);
  const commands: LoggedCommand[] = [{ seq: 1, seat: 0, action: { type: 'turn', actions: [lans[0]] }, at: 'a' }, { seq: 2, seat: 1, action: { type: 'turn', actions: [lans[1]] }, at: 'b' }, { seq: 3, seat: 1, action: { type: 'draw', choice: 'offer' }, at: 'c' }];
  const turn = lastTurnOf(game, viewOf(game, initial, lans, { seat: 0, last_commands: commands }))!;
  expect(turn).toMatchObject({ seq: 2, at: 'b' }); expect(turn.steps.map(s => s.lan)).toEqual([lans[1]]);
  expect(toFen(turn.steps[0].after)).toBe(toFen(game.pos));
  expect(lastTurnOf(game, viewOf(game, initial, lans, { seat: 1, last_commands: commands }))).toBeUndefined();
});
