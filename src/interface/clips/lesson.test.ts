import { lessonText } from '../lesson-words';
import guide from 'virtual:field-guide';
import { afterEach, expect, it, vi } from 'vitest';
import { CLIPS } from './clips';
import { artFor, clipsOf, matchLines, ruleClips } from './lesson';

vi.mock('./lesson.css', () => ({}));
vi.mock('../../render/pixel/PixelBoardSheet', () => ({ loadPixelArt: async () => ({}) }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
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
it('a picture without an answer gives up in the end, and the next page asks again', async () => {
  vi.useFakeTimers(); let asked = 0, answers = false;
  vi.stubGlobal('Image', class { src = ''; constructor() { asked++; } decode() { return answers ? Promise.resolve() : new Promise(() => {}); } });
  const first = expect(artFor(['late'])).rejects.toThrow('No answer'); await vi.advanceTimersByTimeAsync(10_000); await first; const before = asked;
  answers = true; const art = await artFor(['late']); await vi.advanceTimersByTimeAsync(20_000); expect((art.picture('late') as HTMLImageElement).src, 'a picture that came stays').toContain('late'); expect(asked).toBeGreaterThan(before);
});

it('ties the capture ban in All rules to playing Firewall', () => {
  expect(matchLines().find(line => line.includes('cannot capture next turn'))).toMatch(/^After you play Firewall,/);
});

it('names the Beast in the three-capture rule after the Archer', () => {
  expect(matchLines().find(line => line.includes('up to three times'))).toMatch(/^Your Beast can capture up to three times in one turn\./);
});

it('only using the power spends the move', () => {
  expect(matchLines().find(line => line.includes('except for Freeze and Ice Wall'))).toMatch(/^Using a power takes your move/);
});

it('counts a free mark on the board when the turn clock expires', () => {
  expect(matchLines().find(line => line.startsWith('The turn clock'))).toContain('no move and placed no free mark');
});

it('explains a single use per card and immediate victory on resignation', () => {
  expect(lessonText('rule/cards')).toMatchObject({ line: 'In a regular deal, you both get the same four cards.', second: 'You can play each of your cards once.' });
  expect(lessonText('rule/crown')?.line).toBe('When the Bot gives up, you win.');
});

it.each(['king/Earth', 'card/Leap', 'power/Leap'])('keeps the full Leap explanation direct in %s', id => {
  const line = lessonText(id)?.line;
  expect(line).toContain('your pawns');
  expect(line).not.toContain('your own pawns');
});
