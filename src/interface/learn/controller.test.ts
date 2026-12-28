// The Learn controller in Node: the run with fake screens, a fake page and real puzzle games, and the seams of
// main.ts. The browser proof of all 20 puzzles is tools/verify-learn.mjs.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '../../game';
import { CAMPAIGN } from '../../puzzles/campaign';
import { LEARN_KEY, firstState, recordSolve, type LearnState } from '../../puzzles/campaign-store';
import { judgeTurn, puzzleGame, solutionTurns } from '../../puzzles/play';
import { NOT_THIS_MOVE } from '../play/wrong-move';
import {
  HINT_UNDO, LINK_KEY, SOLVED_PAUSE_MS, boardHint, goalLine, hintWords, hintsOn, learnLink, mountLearn,
  type BoardHint, type LearnEnv, type LearnHost, type LearnScreens,
} from './controller';
import type { CheerView } from './screens';

const main = readFileSync('src/interface/play/main.ts', 'utf8');
const day = new Date(Date.UTC(2026, 11, 1, 12));
const HINTS = '?learn=1&hints=on';
const flush = () => new Promise<void>(done => setTimeout(done, 0));
const solvedTo = (n: number): LearnState => CAMPAIGN.slice(0, n).reduce((s, step) => recordSolve(s, step.puzzle.id, day), firstState());

/** A run with fake screens and a fake page: each call is in `log`. */
function harness({ saved = null, search = '?learn=1', warm = 0, afterWarmup = false, practice = false, toMap }: { saved?: LearnState | null; search?: string; warm?: number; afterWarmup?: boolean; practice?: boolean; toMap?: () => boolean } = {}) {
  const log: string[] = [];
  const games: Game[] = [], tiers: string[] = [], hints: (BoardHint | null)[] = [], notices: string[] = [], said: string[] = [];
  let state = saved, map: { onPlay(i: number): void; onBack(): void } | null = null, mapState: LearnState | null = null;
  let cheer: { view: CheerView; actions: { onNext(): void; onMap(): void } } | null = null;
  let strip: { index: number; actions: { onHint?(): void } } | null = null;
  let completeHints: boolean | undefined;
  let complete: { onAgain(): void; onDaily(): void; onHome(): void } | null = null;
  const view = <M>(name: string, update: (m: M) => void = () => {}) => ({
    element: {} as HTMLElement, update, focus: () => log.push(`focus ${name}`), dispose: () => log.push(`dispose ${name}`),
  });
  const screens: LearnScreens = {
    map: (s, actions) => { mapState = s; map = actions; log.push('map'); return view('map'); },
    strip: (index, actions) => { strip = { index, actions }; log.push(`strip ${index + 1}`); return view<number>('strip', at => { strip!.index = at; log.push(`strip ${at + 1}`); }); },
    cheer: (v, actions) => { cheer = { view: v, actions }; log.push('cheer'); return view('cheer'); },
    complete: (_s, actions, hints) => { complete = actions; completeHints = hints; log.push('complete'); return view('complete'); },
    frame: on => log.push(`frame ${on}`),
  };
  const env: LearnEnv = {
    seals: () => warm,
    load: () => state,
    save: s => { state = s; },
    dropParam: key => log.push(`drop ${key}`),
    go: url => log.push(`go ${url}`),
    now: () => day,
  };
  const host: LearnHost = {
    afterWarmup,
    ...(practice && { practice: (_back: () => void, replay?: 0 | 2) => { log.push(`opening ${replay ?? 'next'}`); return view('opening'); } }),
    play: async ({ game, prompt, boss }) => { games.push(game); tiers.push(boss.tier); log.push(`play ${prompt}`); },
    notice: line => notices.push(line),
    solved: line => log.push(`solved ${line}`),
    home: () => log.push('home'),
    toMap,
    announce: line => said.push(line),
    draft: () => undefined,
    hint: h => hints.push(h),
    reduced: () => false,
  };
  const run = mountLearn(host, search, screens, env);
  return {
    run, log, games, tiers, hints, notices, said,
    get state() { return state; }, set state(s) { state = s; }, get map() { return map!; }, get mapState() { return mapState; },
    get cheer() { return cheer; }, get strip() { return strip; }, get complete() { return complete; }, get completeHints() { return completeHints; },
    board: () => games.at(-1)!,
  };
}

/** Play the solver's actions of the written line, turn by turn, as the board would. */
async function solveOn(h: ReturnType<typeof harness>, index: number) {
  const p = CAMPAIGN[index].puzzle;
  for (const turn of solutionTurns(p).filter(t => t.solver)) {
    const game = h.board();
    expect(game.playLan(turn.lans), `${p.id} ${turn.lans}`).toBe(turn.lans.length);
    expect(h.run.turnDone(game)).toBe(true);
    await flush();
  }
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the Learn seams of main.ts', () => {
  it('loads the Learn code only by a dynamic import, for a ?learn= link', () => {
    expect(main).not.toMatch(/^import[^\n]*from '\.\.\/learn\//m);
    expect(main).toMatch(/if \(!daily && route\.practice !== 'learn' && !learnLink\(\)\) return false;/);
    expect(main).toMatch(/else void loadPage\('learn', \(\) => import\('\.\.\/learn\/controller'\), free\)/);
    expect(main).toMatch(/shell\.start\(\);[\s\S]*?if \(!mountLinkedPuzzle\(shell\.route\) && gauntletLink\(\)\)/);
  });
  it('a Learn link never opens the saved game', () => {
    expect(main).toMatch(/if \(route\.place === 'game'\) \{\n {4}if \(mountLinkedPuzzle\(route\)\) return;[\s\S]*?const now = readStored\(\);/);
  });
  it('the link test of main.ts matches the controller parser', () => {
    const link = new RegExp(/const learnLink = \(\) => \/(.+?)\/\.test\(new URLSearchParams\(location\.search\)\.get\('learn'\)/.exec(main)![1]);
    for (let n = 1; n <= 20; n++) expect(link.test(String(n)), String(n)).toBe(true);
    for (const value of ['', '0', '21', '01', 'x', '1x']) expect(link.test(value), value).toBe(false);
    // The page and the controller accept the same values: a value that main.ts refuses never opens a Learn screen.
    for (const value of ['', '0', '00', '01', '09', '1', '2', '9', '10', '19', '20', '21', '99', '100', '-1', '1 ', ' 1', 'x', '1x', '1.0', '+1']) {
      expect(learnLink(`?learn=${encodeURIComponent(value)}`) !== null, JSON.stringify(value)).toBe(link.test(value));
    }
  });
  it('a puzzle start that waits for the board code stops when the player leaves (no normal game, no kingdown.save)', () => {
    // tools/verify-learn.mjs holds the board code and presses Leave in the wait; this pins the guard in start().
    expect(main).toMatch(/const battle = gauntletActive \? gauntletOpen : -1;/);
    expect(main).toMatch(/if \(battle >= 0 && \(!gauntletActive \|\| battle !== gauntletOpen\)\) return;/);
    expect(main).toMatch(/function leaveGauntlet\(\) \{\n {2}if \(gauntletActive\) \{\n {4}gauntletOpen\+\+;/);
  });
  it('a puzzle menu has no Resign', () => {
    expect(main).toMatch(/showResign: !ended && !gauntletPrompt && !screen\.hasAttribute\('data-confirming'\),/);
  });
  it('opens Learn from Home. Reading a rule in a match never exits to Learn', () => {
    expect(main).toContain("onLearn: afterWarmup => shell.go({ place: 'play', practice: 'learn', afterWarmup })");
    expect(main.match(/onLearn:/g)).toHaveLength(1);
    expect(main).toContain('openGameGuide(book)');
    expect(main).not.toMatch(/learnEntry/);
  });
});

describe('the link and the words', () => {
  it('reads ?learn=1 as the map and ?learn=2 to ?learn=20 as a puzzle', () => {
    expect(learnLink('?learn=1')).toBe(0);
    expect(learnLink('?x=1&learn=7')).toBe(6);
    expect(learnLink('?learn=20')).toBe(19);
    for (const search of ['', '?learn=0', '?learn=21', '?learn=x', '?learnEntry=1']) expect(learnLink(search), search).toBeNull();
  });
  it('each goal line has 12 words at most, in the player words', () => {
    for (const step of CAMPAIGN) {
      const line = goalLine(step.puzzle);
      expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(12);
      expect(line, line).not.toMatch(/\btak(e|es|en|ing)\b|Computer|fairy|SkyLift|Vault/i);
    }
  });
  it('a hint shows the piece first, then the target', () => {
    const game = puzzleGame(CAMPAIGN[0].puzzle), hint = { squares: ['f4', 'h6'] };
    expect(boardHint(hint, 1, game)).toEqual({ squares: ['f4'] });
    expect(boardHint(hint, 2, game)).toEqual({ squares: ['f4', 'h6'] });
    expect(hintWords({ squares: ['f4'] }, 1)).toBe('Hint: Start on f4.');
    expect(hintWords({ squares: ['d1', 'd5'], card: 'Burn' }, 2)).toBe('Hint: Play the Burn card. d1 to d5.');
    expect(hintWords({ squares: ['e4'], power: true }, 1)).toBe('Hint: Use your King’s power. Start on e4.');
    expect(hintWords({ squares: ['h1'], card: 'Vault' }, 1)).toBe('Hint: Play the Hop card. Start on h1.');
  });
  it('a Firewall hint marks the own King, where the board stages it', () => {
    const c8 = CAMPAIGN.findIndex(s => s.puzzle.id.startsWith('tc-c8'));
    const game = puzzleGame(CAMPAIGN[c8].puzzle);
    game.playLan(['Bb1~h4', 'Kd8-e8']);
    expect(boardHint({ squares: [], card: 'Firewall' }, 1, game)).toEqual({ squares: ['g1'], card: 'Firewall' });
  });
});

describe('the run', () => {
  it('continues a warm-up directly, counts the shared board once, and offers the next new challenge', async () => {
    vi.useFakeTimers();
    const h = harness({ warm: 3, afterWarmup: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.log).not.toContain('map');
    expect(h.run.exit.label).toBe('Learn map');
    expect(h.board().pos).toEqual(puzzleGame(CAMPAIGN[2].puzzle).pos);
    expect(h.state!.solved).toEqual([CAMPAIGN[1].puzzle.id]);
    const game = h.board();
    game.playLan(CAMPAIGN[2].puzzle.solutionLans);
    expect(h.run.turnDone(game)).toBe(true);
    await vi.advanceTimersByTimeAsync(SOLVED_PAUSE_MS);
    expect(h.cheer!.view.action).toBe('Next puzzle'); // a name does not fit on the button
    h.cheer!.actions.onNext();
    expect(h.board().pos).toEqual(puzzleGame(CAMPAIGN[3].puzzle).pos);
    expect(h.state!.solved).toHaveLength(2);
  });

  it('the board follows the book through the returning Queen puzzle and the last cards', () => {
    const h = harness({ practice: true, warm: 3, saved: solvedTo(20) });
    for (const index of [5, 0, 17, 19]) h.map.onPlay(index);
    expect(h.tiers).toEqual(['Puzzle 7', 'Puzzle 8', 'Puzzle 20', 'Puzzle 22']);
    expect(harness({ search: '?learn=18' }).tiers).toEqual(['Puzzle 18']);
  });

  it('the next puzzle is an opening board while one is left, also for a player with campaign wins', () => {
    for (const [warm, saved, opened] of [[0, null, 'opening 0'], [1, null, 'opening next'], [2, null, 'opening 2'], [0, solvedTo(7), 'opening 0']] as const) {
      const h = harness({ warm, saved, afterWarmup: true, practice: true });
      expect(h.log).toContain(opened);
      expect(h.games).toHaveLength(0);
      expect(h.log).not.toContain('map');
    }
    expect(harness({ warm: 3, afterWarmup: true, practice: true }).board().pos).toEqual(puzzleGame(CAMPAIGN[2].puzzle).pos);
  });

  it('a returning player keeps progress and can still go to the map and replay the shared board', () => {
    const prior = solvedTo(7);
    const h = harness({ saved: prior, warm: 3, afterWarmup: true });
    expect(h.board().pos).toEqual(puzzleGame(CAMPAIGN[7].puzzle).pos);
    const finished = harness({ saved: solvedTo(CAMPAIGN.length), warm: 3, afterWarmup: true });
    expect(finished.games).toHaveLength(0);
    expect(finished.mapState!.solved).toHaveLength(CAMPAIGN.length);
    finished.map.onPlay(1);
    expect(finished.board().pos).toEqual(puzzleGame(CAMPAIGN[1].puzzle).pos);
  });

  it('opens the map first, with no strip and no board', () => {
    const h = harness();
    expect(h.log).toEqual(['map', 'focus map']);
    expect(h.mapState).toEqual(firstState());
    expect(h.games).toEqual([]);
  });

  it('a seal opens its puzzle on the board: the strip and the goal in the narrator', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    expect(h.log).toContain('dispose map');
    expect(h.log).toContain('frame true');
    expect(h.log).toContain('strip 1');
    expect(h.log).toContain(`play ${goalLine(CAMPAIGN[0].puzzle)}`);
    // The page says the side and the goal itself (main.ts).
    expect(h.said).toEqual([]);
    expect(h.board().history).toEqual([]);
  });

  it('a locked seal does nothing; ?learn=<n> opens that puzzle directly', async () => {
    const h = harness();
    h.map.onPlay(5);
    await flush();
    expect(h.games).toEqual([]);
    const direct = harness({ search: '?learn=13' });
    await flush();
    expect(direct.log).toContain('strip 13');
    expect(direct.board().pos).toEqual(puzzleGame(CAMPAIGN[12].puzzle).pos);
  });

  it('hints are parked: the strip has no Hint and the end screen counts none, unless the link asks for hints', async () => {
    const h = harness({ saved: solvedTo(19) });
    h.map.onPlay(19);
    await flush();
    expect(h.strip!.actions.onHint).toBeUndefined();
    expect(hintsOn('?learn=1')).toBe(false);
    expect(hintsOn('?learn=1&hints=on')).toBe(true);
    const on = harness({ search: HINTS });
    on.map.onPlay(0);
    await flush();
    expect(on.strip!.actions.onHint).toBeTypeOf('function');
  });

  it('Hint shows the piece, then also the target, and records each new level once', async () => {
    const h = harness({ search: HINTS });
    h.map.onPlay(0);
    await flush();
    const id = CAMPAIGN[0].puzzle.id;
    h.strip!.actions.onHint!();
    expect(h.hints.at(-1)).toEqual({ squares: ['f4'] });
    expect(h.state!.hintsUsed).toEqual({ [id]: 1 });
    expect(h.said.at(-1)).toBe('Hint: Start on f4.');
    h.strip!.actions.onHint!();
    expect(h.hints.at(-1)).toEqual({ squares: ['f4', 'h6'] });
    h.strip!.actions.onHint!();
    expect(h.state!.hintsUsed).toEqual({ [id]: 2 });
    h.run.moved();
    expect(h.hints.at(-1)).toBeNull();
  });

  it('a card hint names the card to press', async () => {
    const h = harness({ saved: solvedTo(12), search: HINTS });
    h.map.onPlay(12);
    await flush();
    h.strip!.actions.onHint!();
    expect(h.hints.at(-1)).toEqual({ squares: ['d1'], card: 'Burn' });
  });

  it('after a wrong action on the board, Hint asks for an undo', async () => {
    const h = harness({ search: HINTS });
    h.map.onPlay(0);
    await flush();
    h.board().playLan(['Kb1-a1']);
    h.strip!.actions.onHint!();
    expect(h.notices).toEqual([HINT_UNDO]);
    expect(h.state?.hintsUsed ?? {}).toEqual({});
  });

  it('a wrong move: only "Not this move.", the move goes back on the same board, and one miss; the Bot does not reply', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    const first = h.board(), start = first.pos;
    expect(first.playLan(['Kb1-a1'])).toBe(1);
    expect(h.run.turnDone(first)).toBe(true);
    // Before any wait: the board stands ready for the next try, and no new board opens.
    expect(h.games).toEqual([first]);
    expect(first.pos).toEqual(start);
    expect(first.history).toEqual([]);
    expect(h.notices).toEqual([NOT_THIS_MOVE]);
    expect(h.state!.misses).toEqual({ [CAMPAIGN[0].puzzle.id]: 1 });
    expect(h.state!.solved).toEqual([]);
    await flush();
    await solveOn(h, 0);
    expect(h.games).toEqual([first]);
    expect(h.state!.solved).toEqual([CAMPAIGN[0].puzzle.id]);
  });

  it('a wrong later turn goes back alone: the right turn and the answer of the Bot stay', async () => {
    const index = CAMPAIGN.findIndex(s => solutionTurns(s.puzzle).filter(t => t.solver).length > 1), h = harness({ saved: solvedTo(CAMPAIGN.length) });
    h.map.onPlay(index);
    await flush();
    const game = h.board(), [right, reply] = solutionTurns(CAMPAIGN[index].puzzle);
    game.playLan(right.lans);
    expect(h.run.turnDone(game)).toBe(true);
    await flush();
    const before = game.pos, wrong = game.legal.find(m => { const next = game.context.makeMove(game.pos, m); return next.turn !== before.turn && game.context.status(next) === 'playing'; })!;
    game.play(wrong);
    expect(h.run.turnDone(game)).toBe(true);
    expect(h.board()).toBe(game);
    expect(game.pos).toBe(before);
    expect(game.history.map(x => x.lan)).toEqual([...right.lans, ...reply.lans]);
    expect(h.notices).toEqual([NOT_THIS_MOVE]);
  });

  it('the natural wrong try (the campaign trap) gets the same three words: no reason and no clue', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    const first = h.board(), trap = CAMPAIGN[0].trap;
    expect(first.playLan([trap.lan])).toBe(1);
    expect(h.run.turnDone(first)).toBe(true);
    await flush();
    expect(h.board().history).toEqual([]);
    expect(h.notices).toEqual([NOT_THIS_MOVE]);
    expect(h.state!.misses).toEqual({ [CAMPAIGN[0].puzzle.id]: 1 });
  });

  it('each campaign trap is a legal first action that the judge refuses with its reason', () => {
    for (const step of CAMPAIGN) {
      const game = puzzleGame(step.puzzle);
      expect(game.playLan([step.trap.lan]), step.puzzle.id).toBe(1);
      // A free first action (a Freeze): the turn ends with the first legal action that ends it.
      while (game.pos.turn === game.history[0].pos.turn && game.status === 'playing') game.play(game.legal.find(m => game.context.makeMove(game.pos, m).turn !== game.pos.turn) ?? game.legal[0]);
      expect(judgeTurn(step.puzzle, game, step.trap), step.puzzle.id).toEqual({ kind: 'wrong', trapWhy: step.trap.why });
    }
  });

  it('a solve records the puzzle, shows the board win first, then the cheer card with Next puzzle', async () => {
    vi.useFakeTimers();
    const h = harness();
    h.map.onPlay(0);
    await vi.advanceTimersByTimeAsync(0);
    const game = h.board();
    game.playLan(CAMPAIGN[0].puzzle.solutionLans);
    expect(h.run.turnDone(game)).toBe(true);
    expect(h.log).toContain('solved Checkmate.');
    expect(h.state!.solved).toEqual([CAMPAIGN[0].puzzle.id]);
    expect(h.state!.current).toBe(1);
    expect(h.cheer).toBeNull();
    await vi.advanceTimersByTimeAsync(SOLVED_PAUSE_MS);
    expect(h.cheer!.view).toEqual({ tag: 'Puzzle solved', line: CAMPAIGN[0].cheer, action: 'Next puzzle' });
    expect(h.log.at(-1)).toBe('focus cheer');
    h.cheer!.actions.onNext();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.log).toContain('strip 2');
    expect(h.board().pos).toEqual(puzzleGame(CAMPAIGN[1].puzzle).pos);
  });

  it('a two-turn puzzle plays the written Bot reply, then judges the second turn', async () => {
    const index = CAMPAIGN.findIndex(s => s.puzzle.id.startsWith('tc-c6'));
    const h = harness({ saved: solvedTo(index) });
    h.map.onPlay(index);
    await flush();
    const game = h.board();
    game.playLan(['R@g1!R']);
    expect(h.run.turnDone(game)).toBe(true);
    await flush();
    expect(game.history.map(x => x.lan)).toEqual(['R@g1!R', 'Kg8-h8']);
    expect(h.board()).toBe(game);
    // The page says the reply itself; the controller sends nothing that would cut it off.
    expect(h.said).toEqual([]);
    // The second turn's goal counts down.
    expect(h.log.filter(l => l.startsWith('play '))).toEqual(['play Mate in 2. 2 captured pieces can come back.', 'play Now mate in 1. 2 captured pieces can come back.']);
    game.playLan(['!S:f6=B']);
    expect(h.run.turnDone(game)).toBe(true);
    expect(h.state!.solved).toContain(CAMPAIGN[index].puzzle.id);
  });

  it('every puzzle solves by its written line, to the end screen; the end screen leads on', async () => {
    vi.useFakeTimers();
    const h = harness();
    h.map.onPlay(0);
    for (let index = 0; index < CAMPAIGN.length; index++) {
      await vi.advanceTimersByTimeAsync(0);
      expect(h.strip!.index, `puzzle ${index + 1}`).toBe(index);
      const p = CAMPAIGN[index].puzzle;
      for (const turn of solutionTurns(p).filter(t => t.solver)) {
        expect(h.board().playLan(turn.lans), p.id).toBe(turn.lans.length);
        expect(h.run.turnDone(h.board())).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(h.state!.solved.length, p.id).toBe(index + 1);
      await vi.advanceTimersByTimeAsync(SOLVED_PAUSE_MS);
      expect(h.cheer!.view.action).toBe(index === CAMPAIGN.length - 1 ? 'See the result' : 'Next puzzle');
      h.cheer!.actions.onNext();
    }
    expect(h.log.at(-1)).toBe('focus complete');
    expect(h.log).toContain('dispose strip');
    expect(h.state!.completedAt).toBe(day.toISOString());
    expect(h.completeHints).toBe(false);
    h.complete!.onDaily();
    expect(h.log.slice(-2)).toEqual([`drop ${LINK_KEY}`, 'go ?daily=1']);
  });

  it('after the campaign, any puzzle plays again and the progress stays', async () => {
    const all = solvedTo(CAMPAIGN.length);
    const h = harness({ saved: all });
    expect(h.mapState!.solved.length).toBe(20);
    h.map.onPlay(7);
    await flush();
    expect(h.log).toContain('strip 8');
    expect(h.state!.solved.length).toBe(20);
  });

  it('Home on the map removes the screens and the link value; the progress stays', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    await solveOn(h, 0);
    h.run.exit.go();
    h.map.onBack();
    expect(h.log).toEqual(expect.arrayContaining(['dispose strip', 'frame false', `drop ${LINK_KEY}`, 'home']));
    expect(h.log.indexOf(`drop ${LINK_KEY}`)).toBeLessThan(h.log.indexOf('home'));
    expect(h.state!.solved).toEqual([CAMPAIGN[0].puzzle.id]);
    // After the leave the run takes no turn and opens nothing.
    const n = h.games.length;
    expect(h.run.turnDone(h.board())).toBe(false);
    h.map.onPlay(1);
    await flush();
    expect(h.games.length).toBe(n);
  });

  it('the game page leave (Home from the menu) cleans up once', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    h.run.leave();
    h.run.leave();
    expect(h.log.filter(line => line === `drop ${LINK_KEY}`)).toHaveLength(1);
    expect(h.log).not.toContain('home');
  });

  it('a puzzle from the map goes back to the map; a direct puzzle goes Home', async () => {
    const h = harness({ saved: solvedTo(3), toMap: () => false });
    h.map.onPlay(3);
    await flush();
    expect(h.run.exit.label).toBe('Learn map');
    h.run.exit.go();
    expect(h.log.at(-2)).toBe('map');
    expect(h.log).not.toContain('home');
    h.map.onBack();
    expect(h.log.at(-1)).toBe('home');

    const direct = harness({ saved: solvedTo(3), search: '?learn=3' });
    await flush();
    expect(direct.run.exit.label).toBe('Home');
    direct.run.exit.go();
    expect(direct.log.at(-1)).toBe('home');
    expect(direct.log).not.toContain('map');
  });

  it('leaves the map to the page when the history goes back to it', async () => {
    let behind = false;
    const h = harness({ toMap: () => behind });
    h.map.onPlay(0);
    await flush();
    behind = true;
    h.run.exit.go();
    expect(h.log.filter(x => x === 'map'), 'the page opens the map again').toHaveLength(1);
    expect(h.run.turnDone(h.board()), 'the puzzle takes no more turns').toBe(false);
  });

  it('a reload opens the map with the saved progress', () => {
    const h = harness({ saved: solvedTo(3) });
    expect(h.log[0]).toBe('map');
    expect(h.mapState!.solved).toEqual(CAMPAIGN.slice(0, 3).map(s => s.puzzle.id));
  });

  it('a miss keeps the puzzles that another tab solved after this one opened', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    h.state = solvedTo(6);
    expect(h.board().playLan(['Kb1-a1'])).toBe(1);
    expect(h.run.turnDone(h.board())).toBe(true);
    expect(h.state!.solved).toEqual(solvedTo(6).solved);
  });

  it('a miss keeps the move that the player did in the Guide over this puzzle', async () => {
    const h = harness();
    h.map.onPlay(0);
    await flush();
    h.state = { ...solvedTo(0), tried: ['archer'] };
    expect(h.board().playLan(['Kb1-a1'])).toBe(1);
    expect(h.run.turnDone(h.board())).toBe(true);
    expect(h.state!.tried).toEqual(['archer']);
  });
});

describe('the page storage', () => {
  it('writes only kingdown.learn.v1, never kingdown.save, and removes the link value', async () => {
    const data = new Map<string, string>(), keys: string[] = [];
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { keys.push(k); data.set(k, v); },
      removeItem: (k: string) => { keys.push(k); data.delete(k); },
    });
    const urls: string[] = [];
    vi.stubGlobal('location', { href: 'https://kingdown.test/?learn=1&x=2', search: '?learn=1&x=2' });
    vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, url: URL | string) => urls.push(String(url)) });
    const games: Game[] = [];
    const host: LearnHost = {
      play: async ({ game }) => { games.push(game); }, notice() {}, solved() {}, home() {}, announce() {}, draft: () => undefined, hint() {},
    };
    const screens: LearnScreens = {
      map: (_s, a) => { queueMicrotask(() => a.onPlay(0)); return { element: {} as HTMLElement, update() {}, focus() {}, dispose() {} }; },
      strip: () => ({ element: {} as HTMLElement, update() {}, focus() {}, dispose() {} }),
      cheer: () => ({ element: {} as HTMLElement, update() {}, focus() {}, dispose() {} }),
      complete: () => ({ element: {} as HTMLElement, update() {}, focus() {}, dispose() {} }),
      frame() {},
    };
    const run = mountLearn(host, location.search, screens);
    await flush();
    const game = games[0];
    game.playLan(CAMPAIGN[0].puzzle.solutionLans);
    run.turnDone(game);
    run.leave();
    expect(new Set(keys)).toEqual(new Set([LEARN_KEY]));
    expect(data.has('kingdown.save')).toBe(false);
    expect(JSON.parse(data.get(LEARN_KEY)!).solved).toEqual([CAMPAIGN[0].puzzle.id]);
    expect(urls).toEqual(['https://kingdown.test/?x=2']);
  });
});
