// The Solo Gauntlet seams of the game page: main.ts loads the controller only for a Gauntlet link, and the run
// counts the player's turns and captures. The browser proof of the whole run is tools/verify-gauntlet.mjs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildBattleGame, createDailyRun, pickStarter } from '../../gauntlet';
import { battleCounts, mountGauntlet } from './controller';

const main = readFileSync('src/interface/play/main.ts', 'utf8');

describe('the Gauntlet seams of main.ts', () => {
  it('loads the Gauntlet code only by a dynamic import', () => {
    expect(main).not.toMatch(/^import[^\n]*from '\.\.\/(gauntlet\/|\.\.\/gauntlet)/m);
    expect(main).toMatch(/if \(!mountLinkedPuzzle\(shell\.route\) && gauntletLink\(\)\) void import\('\.\.\/gauntlet\/controller'\)/);
    expect(main).toMatch(/^shell\.start\(\);$/m);
  });
  it('a Gauntlet battle writes its run, never the saved game or its settings', () => {
    expect(main).toMatch(/gauntletActive \? void gauntletRun\?\.moved\(game, draft\) : writer\.game\(/);
    expect(main).toMatch(/if \(gauntletActive\) return; \/\/ a Gauntlet battle keeps the settings/);
    expect(main).toMatch(/const back = gauntletActive \|\| markResult\(/);
    expect(main).toMatch(/gameBotOptions\(current, gauntletSkill \?\? SKILLS\[gameLevel\]/);
    expect(main).toMatch(/const keep = fromHome \|\| freshDraft \|\| gauntletActive \? undefined : board;/);
  });
  it('the link test matches the run parser', () => {
    const link = new RegExp(/\/(\[\?&\]\(\?:daily\|gauntlet\|gauntletTest\|puzzles\)=[^/]+)\/\.test\(location\.search\)/.exec(main)![1]);
    for (const search of ['?daily=1', '?puzzles=1', '?daily=2026-11-29&gauntletTest=1', '?gauntlet=seed:abc', '?x=1&gauntlet=1', '?gauntletTest=1']) expect(link.test(search), search).toBe(true);
    for (const search of ['', '?daily=', '?daily=0', '?gauntlet=0&x=1', '?try=archer', '?dailyx=1']) expect(link.test(search), search).toBe(false);
  });
});

describe('the controller', () => {
  it('mounts nothing for a page with no Gauntlet link', () => {
    expect(mountGauntlet({ play: async () => {}, stop() {}, home() {}, announce() {} }, '?try=archer')).toBeNull();
  });
  it('counts the player turns and the pieces that the player captures', () => {
    const run = pickStarter(createDailyRun('2026-11-29'), 0);
    const { game } = buildBattleGame(run);
    expect(battleCounts(game)).toEqual({ turns: 0, captures: 0 });
    expect(game.playLan(['e2-e4', 'd7-d5', 'e4xd5'])).toBe(3);
    expect(battleCounts(game)).toEqual({ turns: 2, captures: 1 });
  });
});
