import guide from 'virtual:field-guide';
import { expect, it, vi } from 'vitest';
import { CLIPS } from './clips';
import { clipsOf, ruleClips } from './lesson';

vi.mock('./lesson.css', () => ({}));
const page = (id: string) => clipsOf(guide.entries.find(e => e.id === id)!).map(([clip]) => clip);

it('a clip comes to its page by its name', () => {
  expect(['piece/A', 'piece/O', 'card/Vault', 'card/Firewall', 'power/IceWall'].map(page)).toEqual([['archer'], ['ogre'], ['hop'], ['firewall'], ['icewall']]);
  expect(page('power/Mercy')).toEqual(['shelter', 'mercy']);
});
it('a power and a card with the same name do not share a start', () => {
  for (const e of guide.entries) for (const [id] of clipsOf(e)) {
    const mode = CLIPS.find(c => c.id === id)!.mode;
    if (e.section === 'card') expect(mode, e.id).toBe('cards'); if (e.section === 'power') expect(mode, e.id).toBe('powers');
  }
});
it('each clip has a place in the Guide, and a page with two clips names them', () => {
  const rules = ruleClips(guide.entries).map(c => c.id), pages = guide.entries.map(clipsOf);
  expect(guide.entries.filter((_, i) => !pages[i].length).map(e => e.id), 'pages without a clip').toEqual([]);
  expect(rules).toEqual(expect.arrayContaining(['turn', 'cards', 'draw']));
  expect(new Set([...rules, ...pages.flat().map(([id]) => id)])).toEqual(new Set(CLIPS.map(c => c.id)));
  for (const parts of pages) if (parts.length > 1) expect(parts.every(([, name]) => name)).toBe(true);
});
