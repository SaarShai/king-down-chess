import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A finger pulls a card upward (card-lift.ts). Any sheet that lets the page pan on a card
// takes the swipe away from it; oak/match.css outranks lift.css, so its rule decides.
const root = join(__dirname);
const sheets = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? sheets(join(dir, entry.name)) : entry.name.endsWith('.css') ? [join(dir, entry.name)] : []);

describe('a card in the hand owns the touch', () => {
  it('no sheet lets the page pan on a card', () => {
    const panning: string[] = [];
    for (const file of sheets(root)) {
      const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, selector, body] of text.matchAll(/([^{};]+)\{([^{}]*touch-action:[^{}]*)\}/g)) {
        if (/\.play-card(?![-\w])(?![^,]*\s)/.test(selector.trim()) && !/touch-action:\s*none/.test(body)) {
          panning.push(`${file.slice(root.length + 1)}: ${selector.trim()}`);
        }
      }
    }
    expect(panning).toEqual([]);
  });

  it('the oak match sheet, which wins the cascade, keeps touch-action none', () => {
    const text = readFileSync(join(root, 'oak/match.css'), 'utf8');
    expect(text).toMatch(/\.play-game \.play-own \.play-card \{ touch-action: none; \}/);
  });
});
