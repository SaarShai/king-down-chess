import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { botPaceMs, PACE_KEY, paceWaitMs, thinkPauseOn } from '../../ai/pace';
import type { SkillName } from '../../ai/skill';
import { later as clockLater, setFxMotion } from './fx/clock';

const noop = () => {};
const filename = new URL('./main.ts', import.meta.url);
const source = readFileSync(filename, 'utf8');
const declarations = parseSync(filename.pathname, source).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['reply', 'pacedReplies'].includes(node.id?.name ?? ''));
// Run the Play page's real reply() and its real pacedReplies() with the real pace module and a recording timer.
const page = transformSync(filename.pathname, declarations.map(node => source.slice(node.start, node.end)).join('\n')).code;

const SEED = 77, LEGAL = 30, SEARCH_MS = 200;

/** A computer turn of `actions` actions. `saved` is the Think pause setting; `search` is the page link's query. */
function turn({ saved = false, search = '', skill = 'beginner' as SkillName, gauntletSkill = null as SkillName | null, actions = 1, searchMs = SEARCH_MS,
  realClock = false } = {}) {
  const timers: { ms: number; run: () => void }[] = [];
  let now = 1000;
  const game = {
    pos: { turn: 0 }, status: 'playing', history: [] as unknown[], legal: Array.from({ length: LEGAL }), inCheck: false, context: {},
    play(m: unknown) { game.history.push({ pos: game.pos, move: m }); game.pos = { turn: game.history.length < actions ? 0 : 1 }; },
  };
  const scope: Record<string, unknown> = {
    thinkPause: saved, location: { search }, URLSearchParams, thinkPauseOn, botPaceMs, paceWaitMs,
    later: realClock ? clockLater : (ms: number, run: () => void) => { timers.push({ ms, run }); },
    performance: { now: () => now },
    engine: { think: async () => { now += searchMs; return { move: { from: 8, to: 16, captures: [] } }; } },
    gameBotOptions: () => ({ candidates: { seed: SEED } }), legalBotMove: (_game: unknown, move: unknown) => move,
    game, cpu: () => 0, player: 1, generation: 1, SKILLS: [skill], gameLevel: 0, gauntletSkill, gauntletPolicy: undefined,
    thinking: false, inspected: null, acting: '', fault: null, notice: '', last: '', lastActions: [], replySteps: [], draft: null, endReply: null,
    holdCoach: noop, coach: null, update: noop, announce: noop, save: noop, passTurn: noop, showResult: noop, focusFault: noop, armResult: noop,
    calm: () => true, pieceView: 'figures', casting: undefined, board: undefined, animate: () => Promise.resolve(),
    turnText: () => '', turnActions: () => [], effectEndLines: () => [], sentence: () => '', cards: () => [], replyText: () => '', lastReplySteps: () => [],
    drama: { thinking: noop, replied: noop }, crown: undefined, normalBotMatch: () => false,
    text: { computerFailed: 'failed', check: '', ready: '' }, sideText: { computerFailed: '', staysSaved: '' }, DraftTurn: class {},
  };
  runInNewContext(page, scope, { filename: filename.pathname });
  return { scope, game, timers, reply: () => (scope.reply as () => Promise<void>)() };
}
const due = (skill: SkillName, searchMs = SEARCH_MS) => paceWaitMs(botPaceMs(skill, LEGAL, SEED), searchMs);

it('saves the Think pause setting under its own key, apart from Motion speed', () => {
  expect(PACE_KEY).toBe('kingdown.think-pause');
  expect(source).toContain("let thinkPause = stored(PACE_KEY, ['off', 'on']) === 'on';");
  expect(source).toContain("setThinkPause: toggle(on => { thinkPause = on; store(PACE_KEY, on ? 'on' : 'off'); })");
  // No default-on rule is left: a real player gets no pause until the setting or the link asks for it.
  expect(source).not.toContain('navigator.webdriver');
});

it('pace OFF (the default): the reply plays with no think pause', async () => {
  const { game, timers, reply } = turn();
  await reply();
  expect(timers).toEqual([]);
  expect(game.history).toHaveLength(1);
});

it('pace ON by the setting: the reply waits the think pause less the search time, and plays nothing before it ends', async () => {
  for (const skill of ['beginner', 'casual'] as const) {
    const { game, timers, reply } = turn({ saved: true, skill });
    const done = reply();
    await vi.waitFor(() => expect(timers).toHaveLength(1));
    expect(due(skill)).toBeGreaterThan(0);
    expect(timers[0].ms).toBe(due(skill));
    // The timer has not fired: the Bot Brain has played no action.
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(game.history).toHaveLength(0);
    timers[0].run();
    await done;
    expect(game.history).toHaveLength(1);
    expect(timers).toHaveLength(1);
  }
});

it('the link wins over the setting: ?pace=1 turns the pause on and ?pace=0 turns it off', async () => {
  const on = turn({ search: '?pace=1' }), running = on.reply();
  await vi.waitFor(() => expect(on.timers).toHaveLength(1));
  expect(on.timers[0].ms).toBe(due('beginner'));
  expect(on.game.history).toHaveLength(0);
  on.timers[0].run();
  await running;
  expect(on.game.history).toHaveLength(1);

  const off = turn({ saved: true, search: '?pace=0' });
  await off.reply();
  expect(off.timers).toEqual([]);
  expect(off.game.history).toHaveLength(1);
});

it('pace ON: Fierce, Sovereign Boss and a Gauntlet battle do not pause', async () => {
  for (const options of [{ skill: 'club' as const }, { skill: 'strong' as const }, { skill: 'beginner' as const, gauntletSkill: 'beginner' as const }]) {
    const { game, timers, reply } = turn({ saved: true, ...options });
    await reply();
    expect(timers, JSON.stringify(options)).toEqual([]);
    expect(game.history).toHaveLength(1);
  }
});

it('pace ON: a search that took longer than the pause adds no wait', async () => {
  const { game, timers, reply } = turn({ saved: true, searchMs: 5000 });
  await reply();
  expect(timers).toEqual([]);
  expect(game.history).toHaveLength(1);
});

it('pace ON: only the first action of a reply pauses', async () => {
  const { game, timers, reply } = turn({ saved: true, actions: 2 });
  const done = reply();
  await vi.waitFor(() => expect(timers).toHaveLength(1));
  timers[0].run();
  await done;
  expect(game.history).toHaveLength(2);
  expect(timers).toHaveLength(1);
});

it('pace ON: a new game during the pause drops the reply', async () => {
  const { scope, game, timers, reply } = turn({ saved: true });
  const done = reply();
  await vi.waitFor(() => expect(timers).toHaveLength(1));
  scope.generation = 2;
  timers[0].run();
  await done;
  expect(game.history).toHaveLength(0);
});

/** Runs `body` against the real effect clock. Frames are recorded but never fire, so only Motion speed can end a wait. */
async function withRealClock(body: (frames: unknown[]) => Promise<void>) {
  const frames: unknown[] = [];
  vi.stubGlobal('requestAnimationFrame', (step: unknown) => frames.push(step));
  vi.stubGlobal('cancelAnimationFrame', noop);
  try {
    await body(frames);
  } finally {
    setFxMotion('normal', false);
    vi.unstubAllGlobals();
  }
}

it('pace ON with Motion speed Off: the real later() ends the pause at once and the reply plays', async () => {
  await withRealClock(async frames => {
    setFxMotion('off', false);
    const { game, reply } = turn({ saved: true, realClock: true });
    await reply();
    expect(frames).toEqual([]);
    expect(game.history).toHaveLength(1);
  });
});

it('pace ON: a switch to Motion speed Off during the pause ends the wait and the reply plays', async () => {
  await withRealClock(async frames => {
    setFxMotion('normal', false);
    const { game, reply } = turn({ saved: true, realClock: true });
    const done = reply();
    // The pause waits on a frame that never fires.
    await vi.waitFor(() => expect(frames.length).toBeGreaterThan(0));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(game.history).toHaveLength(0);
    setFxMotion('off', false);
    await done;
    expect(game.history).toHaveLength(1);
  });
});
