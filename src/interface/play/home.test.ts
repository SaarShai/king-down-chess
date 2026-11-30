import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { resumeLabel } from './home';
import { text } from './texts';

const source = readFileSync(new URL('./home.ts', import.meta.url), 'utf8');
const css = ['menus.css', 'paper-skin-screens.css'].map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');

it('the preview card is the Continue button: its name says the action, the opponent, the state and the turn', () => {
  expect(resumeLabel(text.computer, 'Your move', 4)).toBe(`${text.resume}: ${text.computer} · Your move · Turn 4`);
  expect(resumeLabel('Ada', 'Their move · 2 days', 11)).toBe(`${text.resume}: Ada · Their move · 2 days · Turn 11`);
  // One control: the card is a real button with the game on it; there is no separate Continue button.
  expect(source).toMatch(/el\('button', 'home-card home-resume'\); resume\.type = 'button';/);
  expect(source).not.toMatch(/home-continue|button\(text\.resume/);
  expect(css).not.toMatch(/home-continue/);
});

it('the home preview shows Symbols, not painted figures', () => {
  expect(source).toMatch(/miniBoard\(preview, art\.symbol\)/);
  expect(source).not.toMatch(/art\.figure|mini-painted/);
  expect(css).not.toMatch(/mini-painted/);
});
