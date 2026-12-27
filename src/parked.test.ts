import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The parked features of round 3 (docs/PARKED.md) have no player entry point. Their source stays. */
const read = (path: string): string => readFileSync(path, 'utf8');
const sources = (dir: string): string[] => readdirSync(dir).filter(name => name.endsWith('.ts') && !name.includes('.test.')).map(name => join(dir, name));

describe('parked entry points', () => {
  const page = read('index.html'), account = read('src/plugin/index.html');

  it('New game has no pass-and-play choice', () => {
    expect(page).not.toMatch(/id="mode-two"|value="two"/);
  });

  it('no New game army or rematch seats two people on one device', () => {
    expect(read('src/main.ts')).not.toMatch(/\['human', 'human'\]/);
    expect(read('src/screen/play.ts')).toMatch(/rematch \? rematchPlayers\(sides\)/);
    expect(read('src/ui/home.ts')).not.toMatch(/Two players on this device/);
  });

  it('a saved link game does not restore the Send your turn mode', () => {
    expect(read('src/screen/play.ts')).not.toMatch(/linkSide = (saved|s)\.link|linkSide = s\.link ===/);
  });

  it('the menu has no Send the game link button', () => {
    expect(page).not.toMatch(/id="share"|Send the game link/);
  });

  it('Review starts no key-moment search', () => {
    expect(read('src/screen/play.ts')).not.toMatch(/listMoments\(\)/);
  });

  it('/play/ has no code typing and no code tiles', () => {
    expect(account).not.toMatch(/id="join-code"|id="join-entry"|id="friend-code"|game-code/);
    expect(read('src/plugin/screens/setup.ts')).not.toMatch(/Join with a code|id="token"|join-form/);
  });

  it('the QA steps do not ask for code typing', () => {
    expect(read('docs/qa/plugin-qa-protocol.md')).not.toMatch(/join with a code|type (the|a) code/i);
  });

  it('the new interface (next.html) keeps other parked features out', () => {
    const files = ['next.html', ...sources('src/interface'), ...sources('src/interface/play'), ...sources('src/interface/ui'), ...sources('src/interface/gauntlet'), ...sources('src/interface/daily-puzzles'), ...sources('src/interface/learn'), 'src/interface/ui/kit.js'];
    for (const file of files) {
      // The live Learn catalogue shares a word with the parked feature. Keep checking paths to the old lessons.
      const source = read(file).replace(/'\.\.?\/lesson-words(?:\.json)?'/g, "''")
        .replace(/\b(?:LessonText|lessonText|lessonLine|lessonWords|beastLesson)\b/g, '');
      // Learn labels its puzzle previews “Lesson”. Its tests cover imports from the parked lessons.
      const copy = file === 'src/interface/learn/screens.ts' ? source.replace(/lessonPreview|\blesson\b/gi, '')
        // The book of Learn in the hall shows the same live lessons.
        : file === 'src/interface/learn/hall-book.ts' ? source.replace(/(?<![/'])\w*lesson\w*/gi, '') : source.replace("import('../clips/lesson')", '')
          // The badges of an account stand as statues on the page of the player and on the shelf.
          .replace(/\b(?:withOwnBadges|badges)\b/g, '')
          // A development scene wins one of them, and the list of earlier Dailies begins with today.
          .replace(file.endsWith('/play/scenes.ts') ? /\bbadge\b/g : file.endsWith('/daily-puzzles/earlier.ts') ? /\btoday\b/gi : /(?!)/, '');
      expect(copy, file).not.toMatch(/workshop|lesson|trick|badge|today|collection|two players|pass-and-play|game link|game code|keyMoments|listMoments|\/api\/friends/i);
    }
  });

  it('no old screen reaches named invitations or the invitation inbox', () => {
    const files = ['src/online/runtime.ts', ...sources('src/account-game'), ...sources('src/plugin/screens')];
    for (const file of files) expect(read(file), file).not.toMatch(/\/api\/friends|\/decline'|kingdown_friends|kingdown_decline_invite|recipient_(id|handle)|invitations/);
  });
});
