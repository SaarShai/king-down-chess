import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALWAYS_ON, DEAL_CARDS, cardLabel, kingLabelText } from './cards';
import { ENCOUNTERS, TIERS, generateLadder, generateStarters } from './encounters';
import { applyDraft, createDailyRun, createPracticeRun, pickStarter, resolveBattle } from './run';

type Finder = (text: string) => { word: string; line: number }[];
const { findModelNames } = (await import(new URL('../../tools/lib/model-names.mjs', import.meta.url).href)) as { findModelNames: Finder };

/** Every text a player can see from the Gauntlet core. */
function playerTexts(): string[] {
  const out = new Set<string>();
  for (const e of ENCOUNTERS) { out.add(e.title); out.add(e.subtitle); }
  for (const t of TIERS) out.add(t.tierLabel);
  for (const c of DEAL_CARDS) out.add(cardLabel(c));
  for (const k of [...ALWAYS_ON, ...ENCOUNTERS.flatMap(e => e.bossKings)]) out.add(kingLabelText(k));
  for (let i = 0; i < 400; i++) {
    for (const b of generateLadder('practice', `v${i}`)) { out.add(b.title); out.add(b.subtitle); out.add(b.tierLabel); }
    for (const w of generateStarters('practice', `v${i}`)) { out.add(w.title); out.add(w.subtitle); }
    let s = pickStarter(i % 2 ? createPracticeRun(`v${i}`) : createDailyRun(`2027-0${1 + (i % 9)}-1${i % 10}`), 0);
    while (s.status === 'playing' || s.status === 'drafting') {
      if (s.status === 'drafting') for (const o of s.pendingDraft!) { out.add(o.title); out.add(o.subtitle); }
      s = s.status === 'playing' ? resolveBattle(s, 'win') : applyDraft(s, s.pendingDraft![i % 3].id);
    }
  }
  return [...out];
}

describe('gauntlet vocabulary', () => {
  const texts = playerTexts();

  it('shows no model name, internal skill name or old word to the player', () => {
    expect(texts.length).toBeGreaterThan(100);
    for (const t of texts) {
      expect(findModelNames(t), t).toEqual([]);
      expect(t, t).not.toMatch(/\b(beginner|casual|clever|club|strong)\b/i);
      expect(t, t).not.toMatch(/stratus|vault|fairy|\btak(e|es|en|ing)\b/i);
    }
    expect(texts).toContain('Hop');
    expect(texts).toContain('Sky Lift');
    expect(texts).toContain('Sky King · Flight');
  });

  it('holds no model name in the Gauntlet source files', () => {
    const dir = new URL('.', import.meta.url);
    for (const f of readdirSync(dir).filter(n => n.endsWith('.ts'))) expect(findModelNames(readFileSync(new URL(f, dir), 'utf8')), f).toEqual([]);
  });
});
