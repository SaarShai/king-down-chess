// The Daily Puzzles screens and seams in Node: the view models, the words, the share card drawing and the
// main.ts seams. The browser proof of a whole run is tools/verify-daily-puzzles.mjs.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- tools/lib/model-names.mjs has JSDoc types only
import { findModelNames as findNames } from '../../../tools/lib/model-names.mjs';
import { firstState, recordMiss, recordSolve, setPuzzles, type DailyPuzzleState } from '../../puzzles/daily';
import { DAILY_SETS } from '../../puzzles/daily-sets';
import { DAILY_NEW, SEASON_1 } from '../../puzzles/season-1';
import { judgeTurn, puzzleGame } from '../../puzzles/play';
import { isPuzzleLink, puzzlePrompt } from './controller';
import { puzzleChronicleView, puzzleStartView, sealName, sealNodes } from './screens';
import { cardLink, drawDailyShareCard, dailyShareFilename } from './share';
import type { CardContext } from '../play/result-share';

const findModelNames = findNames as (text: string) => { word: string }[];
const main = readFileSync('src/interface/play/main.ts', 'utf8');
const day = new Date(2026, 10, 30, 12);
const complete = (misses: number[]): DailyPuzzleState => {
  let s = firstState();
  for (const n of misses) { for (let i = 0; i < n; i++) s = recordMiss(s); s = recordSolve(s, day); }
  return s;
};

describe('the Daily Puzzles seams of main.ts', () => {
  it('loads the puzzle code only by a dynamic import, for a ?daily=1 or ?puzzles=1 link', () => {
    expect(main).not.toMatch(/^import[^\n]*from '\.\.\/daily-puzzles\//m);
    expect(main).not.toMatch(/^import[^\n]*from '\.\.\/\.\.\/puzzles/m);
    expect(main).toMatch(/const daily = route\.practice === 'daily' \|\| puzzleLink\(\)/);
    expect(main).toMatch(/if \(daily\) void loadPage\('daily', \(\) => import\('\.\.\/daily-puzzles\/controller'\), free\)/);
    expect(main).toMatch(/if \(!mountLinkedPuzzle\(shell\.route\) && gauntletLink\(\)\) void import\('\.\.\/gauntlet\/controller'\)/);
    expect(main).toMatch(/q\.get\('daily'\) === '1' \|\| q\.get\('puzzles'\) === '1'/);
  });
  it('a puzzle turn goes to the run before the Bot or the result card', () => {
    const hook = main.indexOf('if (gauntletActive && puzzleJudged(mine)) return;'), result = main.indexOf("if (game.status !== 'playing') { showResult(undefined, recorded); return; }\n  if (!air && checkWasInFlight");
    expect(hook).toBeGreaterThan(0);
    expect(hook).toBeLessThan(result);
    expect(main).toContain('if (!gauntletRun?.turnDone?.(judged)) return false;');
  });
  it('knows its links', () => {
    for (const search of ['?daily=1', '?puzzles=1', '?x=2&daily=1']) expect(isPuzzleLink(search), search).toBe(true);
    for (const search of ['', '?daily=2026-11-30', '?gauntlet=1', '?daily=0', '?puzzles=0']) expect(isPuzzleLink(search), search).toBe(false);
  });
});

describe('the screens', () => {
  it('the strip seals: gold for a solved puzzle, a ring for the puzzle in play, and no sign of a wrong move', () => {
    let s = recordSolve(firstState(), day);
    s = recordSolve(recordMiss(s), day);
    expect(sealNodes(s).map(n => n.status)).toEqual(['won-clean', 'won-clean', 'current']);
    expect(sealNodes(recordMiss(s))).toEqual(sealNodes(recordSolve(recordSolve(firstState(), day), day)));
    expect(sealName(2)).toBe('Seal III · Crown');
  });
  it('the Start folio offers Begin, then Resume at the puzzle in play', () => {
    const fresh = puzzleStartView({ state: firstState(), puzzles: setPuzzles(1) });
    expect(fresh).toMatchObject({ heading: 'Daily Puzzles', action: 'Start' });
    expect(fresh.stops.map(stop => stop.seal)).toEqual(['Seal I · Warm-up', 'Seal II · Tactic', 'Seal III · Crown']);
    expect(fresh.stops).toHaveLength(3);
    const later = puzzleStartView({ state: recordSolve(firstState(), day), puzzles: setPuzzles(1) });
    expect(later.action).toBe('Continue · Puzzle 2');
    expect(puzzleStartView({ state: recordSolve(recordMiss(firstState()), day), puzzles: setPuzzles(1) })).toEqual(later);
  });
  it('the Chronicle names the next run and no parked word', () => {
    const view = puzzleChronicleView(complete([0, 1, 0]));
    expect(view.heading).toBe('Daily #1 Complete!');
    expect(view.next).toBe('3 new puzzles tomorrow.');
    expect(view.seals.map(seal => seal.result)).toEqual(['First try', 'Solved', 'First try']);
    expect(puzzleChronicleView(complete([9, 9, 9])).seals.map(seal => seal.result)).toEqual(['Solved', 'Solved', 'Solved']);
    expect(view.streak).toBe('1-day streak');
  });
  it('"Get a draw this turn": one turn, and its right answer ends the game in a draw', () => {
    // Include old saves and their direct links even when the current set has a different goal.
    const saves = [...SEASON_1, ...DAILY_NEW].filter(p => p.goal === 'only-save');
    expect(saves).toHaveLength(12);
    for (const p of saves) {
      const game = puzzleGame(p), solver = game.pos.turn;
      expect(game.playLan(p.solutionLans), p.id).toBe(p.solutionLans.length);
      expect(game.history.every(h => h.pos.turn === solver), p.id).toBe(true);
      expect(['stalemate', 'drawMaterial', 'draw50'], p.id).toContain(game.status);
      expect(judgeTurn(p, game).kind, p.id).toBe('solved');
      expect(puzzlePrompt(p)).toBe('Get a draw this turn.');
    }
  });
  it('every word a player sees: owner vocabulary, no parked word, no model name', () => {
    const texts = [...DAILY_SETS.flatMap((_, i) => setPuzzles(i + 1).flatMap(p => [puzzlePrompt(p), p.explanation])),
      JSON.stringify(puzzleStartView({ state: recordMiss(firstState()), puzzles: setPuzzles(1) })), JSON.stringify(puzzleChronicleView(complete([0, 2, 0])))];
    for (const text of texts) {
      expect(findModelNames(text), text).toEqual([]);
      expect(text).not.toMatch(/\b(today|take|takes|taken|took|vault|stratus|mud|computer|lesson|trick|badge|hearts?|lives|retry|missed)\b/i);
    }
  });
});

describe('the share card', () => {
  it('draws on a 1200x630 context with no error and names the file by set', () => {
    const calls: string[] = [], words: string[] = [];
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10 }) : key === 'createLinearGradient' || key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...args: unknown[]) => { calls.push(String(key)); if (key === 'fillText') words.push(String(args[0])); },
      set: (target, key, value) => { target[key] = value; return true; },
    }) as unknown as CardContext;
    const s = complete([0, 2, 0]);
    drawDailyShareCard(s, ctx);
    expect(calls.filter(c => c === 'fillText').length).toBeGreaterThan(10);
    expect(dailyShareFilename(s)).toBe('king-down-daily-1.png');
    const printed = words.join('');
    for (const text of ['DAILY PUZZLES #1', '30 NOV 2026', 'ALL 3 SOLVED', 'FIRST TRY']) expect(printed).toContain(text);
    expect(printed).not.toContain('RETRY');
    words.length = 0;
    drawDailyShareCard({ ...s, activeSetNumber: 84, completedSetNumber: 84, streak: 0 }, ctx);
    expect(words.join('')).toContain('DAILY PUZZLES #84');
    expect(words.join('')).toContain('21 FEB 2027');
    expect(words.join('')).not.toContain('STREAK');
  });
  it('prints the address of the Daily page, and that page opens the puzzles', () => {
    expect(cardLink()).toBe('kingdown.dev/daily.html');
    const page = readFileSync('public/' + cardLink().split('/')[1], 'utf8'), href = 'https://' + cardLink();
    let target = '';
    runInNewContext(page.match(/<script>([\s\S]*?)<\/script>/)![1], { URL, location: { href, replace: (url: string) => { target = url; } } });
    expect(new URL(target).pathname).toBe('/next.html');
    expect(isPuzzleLink(new URL(target).search)).toBe(true);
  });
});
