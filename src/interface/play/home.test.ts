import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { introDone, resumeLabel } from './home';
import { text } from './texts';

afterEach(() => vi.unstubAllGlobals());

const source = readFileSync(new URL('./home.ts', import.meta.url), 'utf8');
const css = ['menus.css', 'paper-skin-screens.css'].map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');

it('the preview card is the Continue button: its name says the action, the opponent, the state and the turn', () => {
  expect(resumeLabel(text.computer, 'Your turn', 4)).toBe(`${text.resume}: ${text.computer} · Your turn · Turn 4`);
  expect(resumeLabel('Ada', 'Their turn · 2 days', 11)).toBe(`${text.resume}: Ada · Their turn · 2 days · Turn 11`);
  // One control: the card is a real button with the game on it; there is no separate Continue button.
  expect(source).toMatch(/el\('button', 'home-card home-resume'\); resume\.type = 'button';/);
  expect(source).not.toMatch(/home-continue|button\(text\.resume/);
  expect(css).not.toMatch(/home-continue/);
});

it('the wide preview follows the player setting and keeps symbols for small multi-game boards', () => {
  expect(source).toContain('wide && art.figures');
  expect(source).toContain('miniBoard(preview, art.symbol, rest)');
  expect(source).not.toMatch(/art\.figure\(|mini-painted/);
  expect(css).not.toMatch(/mini-painted/);
});

it('keeps Daily Puzzles and Gauntlet in the utilities and the signed-in games in their strip', () => {
  expect(source).toContain('home-topbar-modes');
  expect(source).toContain('home-daily-btn');
  expect(source).toContain("button('Daily Puzzles'");
  expect(source).not.toContain("dailyBtn.setAttribute('aria-label'");
  expect(source).toContain("dailyBtn.setAttribute('aria-describedby'");
  expect(source).toContain('home-gauntlet-btn');
  expect(source).toMatch(/gauntletBtn\.hidden = !gauntletEnabled\(\)/);
  expect(source).not.toContain('home-guide-btn');
  expect(source).toContain('home-strip');
  expect(source).toContain('const newGame = button(text.newGame, {');
  expect(source).not.toContain('home-summary');
  const menus = readFileSync(new URL('./menus.ts', import.meta.url), 'utf8');
  expect(menus).not.toMatch(/settings-learn|Field Guide/);
  expect(source).toContain('modes.append(friend, dailyBtn, learn, guide, gauntletBtn)');
  expect(source).toContain("button('Guide', { onPress: d.onGuide })");
  expect(source).toContain("button('Learn', { onPress: () => d.onLearn() })");
  const fg = readFileSync(new URL('./field-guide/page.ts', import.meta.url), 'utf8');
  expect(fg).toContain("const short = ['Pieces', 'Kings', 'Cards'];");
  expect(fg).not.toContain("'Start'");
});

it('Home offers the film only to a player who has not seen it and has no progress', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
  const none = { resume: null, people: [] };
  expect(introDone(none)).toBe(false);
  expect(introDone({ ...none, resume: {} } as never)).toBe(true);
  expect(introDone({ ...none, people: [{}] } as never)).toBe(true);
  for (const key of ['kingdown.film-seen', 'kingdown.learn.v1', 'kingdown.dailyPuzzles.v1', 'kingdown.gauntlet.run.v1']) {
    store.set(key, '1'); expect(introDone(none), key).toBe(true); store.clear();
  }
});
it('Home offers Sign in beside Settings only to a signed-out player of a build with sign-in', () => {
  expect(source).toMatch(/signIn\.hidden = !d\.account\?\.canSignIn;\s*end\.append\(signIn, settingsBtn\)/);
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main).toContain("const canSignIn = () => peopleStatus === 'ready' && !!people?.canSignIn && !people.signedIn;");
  expect(main).toContain('onSignIn: accountSignIn');
});
