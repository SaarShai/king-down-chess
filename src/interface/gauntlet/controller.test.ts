// The Solo Gauntlet seams of the game page: main.ts loads the controller only for a Gauntlet link, and the run
// counts the player's turns and captures. The browser proof of the whole run is tools/verify-gauntlet.mjs.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RUN_KEY, buildBattleGame, createDailyRun, createPracticeRun, pickStarter, resolveBattle, saveRun, startBattle } from '../../gauntlet';
import { battleCounts, hasResumableGauntlet, mountGauntlet } from './controller';

const main = readFileSync('src/interface/play/main.ts', 'utf8');

describe('the Gauntlet seams of main.ts', () => {
  it('loads the Gauntlet code only by a dynamic import', () => {
    expect(main).not.toMatch(/^import[^\n]*from '\.\.\/(gauntlet\/|\.\.\/gauntlet)/m);
    expect(main).toMatch(/if \(!mountLinkedPuzzle\(shell\.route\) && gauntletLink\(\)\) void import\('\.\.\/gauntlet\/controller'\)/);
    expect(main).toMatch(/^shell\.start\(\);$/m);
  });
  it('a Gauntlet battle writes its run, never the saved game or its settings', () => {
    expect(main).toMatch(/gauntletActive \? void gauntletRun\?\.moved\(game, draft\)\s*:\s*boardPlayer === playerRevision\(\) && keeping\.save\(snapshot\([^\n]+state => writer\.game\(state, prefs\(\), step\)\)/);
    expect(main).toMatch(/if \(gauntletActive && gauntletPrompt === null\) return; \/\/ a Gauntlet battle keeps the settings/);
    expect(main).toMatch(/const back = gauntletActive \|\| resultSeen;/);
    // The result mark and the score against the Bot kings belong to a normal game only.
    expect(main).toMatch(/function rememberSoloResult\(\) \{\n  if \(onlineActive \|\| gauntletActive\) return;\n[^]{0,200}markResult\(record\)/);
    expect(main.match(/\bmarkResult\(/g)).toHaveLength(1);
    expect(main).toMatch(/gameBotOptions\(current, gauntletSkill \?\? SKILLS\[gameLevel\]/);
    // Only the short lessons, which carry data-seal, and the Daily trap keep the board between two positions.
    expect(main).toMatch(/const keep = fromHome \|\| freshDraft \|\| gauntletActive && !screen\?\.dataset\.seal && screen\?\.dataset\.puzzle !== 'daily' \? undefined : board;/);
    // A change of board style opens a new table, like a start from Home.
    expect(main).toMatch(/const keep = retainedBoard\(fromHome \|\| nextStyle, !!freshDraft, !!keepBoard\);/);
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

describe('the saved Gauntlet query', () => {
  afterEach(() => vi.unstubAllGlobals());
  const savedGame = (raw: string | null = null) => {
    const storage = {
      getItem: (key: string) => key === RUN_KEY ? raw : null,
      setItem: (_key: string, value: string) => { raw = value; },
      removeItem: () => { raw = null; },
    };
    vi.stubGlobal('localStorage', storage);
    return storage;
  };

  it('reads Practice metadata for battles and drafts without a preview URL', () => {
    const storage = savedGame();
    const run = startBattle({ ...createPracticeRun('return'), playerBack: 'ROBQKBNR', battleIndex: 2 });
    saveRun(run, storage);
    expect(hasResumableGauntlet()).toEqual({ battleIndex: 2, warbandName: 'Ogre Host' });
    saveRun(resolveBattle(run, 'win'), storage);
    expect(hasResumableGauntlet()).toEqual({ battleIndex: 2, warbandName: 'Ogre Host' });
    saveRun(pickStarter(createDailyRun('2026-11-29'), 0), storage);
    expect(hasResumableGauntlet('daily')).toMatchObject({ battleIndex: 0 });
    expect(hasResumableGauntlet()?.battleIndex).toBe(2);
  });

  it('ignores empty, invalid, untouched and finished slots', () => {
    const storage = savedGame();
    expect(hasResumableGauntlet()).toBeNull();
    storage.setItem(RUN_KEY, '{');
    expect(hasResumableGauntlet()).toBeNull();
    const untouched = createPracticeRun('untouched');
    saveRun(untouched, storage);
    expect(hasResumableGauntlet()).toBeNull();
    const run = pickStarter(untouched, 0);
    saveRun(resolveBattle({ ...run, hearts: 1 }, 'loss'), storage);
    expect(hasResumableGauntlet()).toBeNull();
  });
});
