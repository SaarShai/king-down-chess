import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { playDetail, resumeLabel } from './home';
import { text } from './texts';

const source = readFileSync(new URL('./home.ts', import.meta.url), 'utf8');
const css = ['menus.css', 'paper-skin-screens.css'].map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');

it('names the bot and shows the chosen powers and clock under Play, including the increment', () => {
  expect(playDetail({ level: 'casual', setup: 'pieces' })).toBe('Friendly Bot · You start');
  expect(playDetail({ level: 'clever', setup: 'both' }, 'fast')).toBe('Focused Bot · With powers and cards · 3 min + 3 s');
  expect(playDetail({ level: 'club', setup: 'cards' }, 'off')).toBe('Fierce Bot · ' + text.withCards);
});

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
