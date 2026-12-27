import guide from 'virtual:field-guide';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DEAL } from '../../content/cards';
import { K, colorOf, sqName, typeOf } from '../../rules/engine';
import { CLIPS } from './clips';
import { heightOf } from './draw';
import { sentence } from '../play/texts';
import { clipsOf, nextPage } from './lesson';
import { compile } from './script';
import { Attempt } from './turn';
import { linesThatDo } from './turn-goal';
import { TURNS } from './turns';

vi.mock('./lesson.css', () => ({}));
const entries = new Set(guide.entries.map(e => e.id));

it('Next goes from the Archer through every page with a turn, and ends at the match', () => {
  const done = new Set<string>(); let page = 'piece/A';
  while (page !== 'match' && done.size < 99) {
    const entry = guide.entries.find(e => e.id === page)!, clips = clipsOf(entry).map(([id]) => id).filter(id => id in TURNS); expect(clips, page).not.toHaveLength(0); expect(done).not.toContain(clips[0]);
    clips.forEach(id => done.add(id)); page = nextPage(clips.at(-1)!, guide.entries, id => done.has(id));
  }
  const shown = guide.entries.filter(e => !e.id.startsWith('card/') || (DEFAULT_DEAL as readonly string[]).includes(e.id.slice(5))); // the Guide shows the cards of the deal
  expect(shown.flatMap(e => clipsOf(e).map(([id]) => id)).filter(id => id in TURNS && !done.has(id))).toEqual([]);
});

describe.each(Object.keys(TURNS))('your turn: %s', id => {
  const turn = TURNS[id], fresh = () => new Attempt(id), clip = CLIPS.find(c => c.id === id)!;

  it('the good taps do it, in the picture of the clip', () => {
    const a = fresh();
    for (const spot of turn.taps) { expect(a.next, 'what glows').toBe(spot); a.tap(spot, a.free + 100); }
    expect(a.done).toBe(true); expect(() => a.end(), 'the reply is legal, and the shield alone stops the attack').not.toThrow(); expect(heightOf(a.script)).toBe(heightOf(compile(clip)));
  });
  it('the words for a screen reader name every figure', () => {
    const a = fresh(); for (const spot of turn.taps) a.tap(spot, a.free + 100);
    const words = a.told.map(p => sentence(p.before, p.move)).join(' '); expect(words).toMatch(/^(Your?|The) .*\.$/); expect(words).not.toMatch(/ {2}|\bthe  ?on\b|undefined/);
    if (id === 'beast') expect(words).toBe('Your Beast captures the Pawn on e2, then the Pawn on d3, then the Knight on c4 and ends on c4.');
  });
  it('one turn alone does what is wished', () => {
    const a = fresh(), good = linesThatDo(a.script.rules, turn.goal, a.script.end);
    expect(good.map(l => l.name), 'turns that do it').toHaveLength(1);
    for (const spot of turn.taps) a.tap(spot, a.free + 100);
    expect(String(good[0].after.board)).toBe(String(a.script.end.board));
  });
  it('a wrong tap changes nothing, and another move is not taken for the good one', () => {
    const a = fresh(), board = () => String(a.script.end.board), before = board();
    const empty = [...a.script.end.board].findIndex((c, sq) => !c && !turn.taps.includes(sqName(sq)));
    expect(a.tap(sqName(empty), a.free + 100)).toBe('none'); expect(board()).toBe(before);
    // The first other move that a player can reach with two taps, or with the power or the card and two taps.
    const squares = Array.from({ length: 64 }, (_, i) => sqName(i)), lead = turn.taps[0].length > 2 ? [turn.taps[0]] : [];
    const other = () => {
      for (const start of [[], lead]) for (const one of squares) {
        const b = fresh(); for (const s of start) b.tap(s, b.free + 100);
        const first = b.tap(one, b.free + 100); if (first === 'off') return b; if (first !== 'chosen') continue;
        for (const two of squares) { const c = fresh(); for (const s of [...start, one]) c.tap(s, c.free + 100); if (c.tap(two, c.free + 100) === 'off') return c; }
      }
    };
    if (turn.goal !== 'only') expect(other()?.done, 'the game allows another move, and it is not the good one').toBe(false);
  }, 60_000);
  it('has few words, and shows every piece that matters', () => {
    expect(`Your turn. ${turn.say}`.split(' ').length).toBeLessThanOrEqual(5);
    const { script } = fresh(), file = script.origin & 7, rank = script.origin >> 3;
    script.start.board.forEach((c, sq) => {
      if (!c || (sq & 7) >= file && (sq & 7) < file + 5 && (sq >> 3) >= rank && (sq >> 3) < rank + script.ranks) return;
      expect(typeOf(c), `${sqName(sq)} is outside the picture`).toBe(K); // a king far away plays no part
      if (colorOf(c)) expect(turn.goal, 'his king must be in the picture').not.toMatch(/mate|check/);
    });
    if (turn.next !== 'match') expect(entries).toContain(turn.next);
  });
  it('starts as a real game can: his king is not in check in the turn of the player', () => {
    const { script } = fresh(); expect(script.rules.inCheck({ ...script.end, turn: 1 })).toBe(false);
  });
  it('the strike at the end is in the picture', () => {
    const a = fresh(); for (const spot of turn.taps) a.tap(spot, a.free + 100); a.end(); const last = a.script.plays.at(-1)!; if (last.mine) return;
    for (const sq of [last.move.from, last.move.to]) { const { origin, ranks } = a.script, x = (sq & 7) - (origin & 7), y = (sq >> 3) - (origin >> 3); expect(x >= 0 && x < 5 && y >= 0 && y < ranks, sqName(sq)).toBe(true); }
    expect(String(last.after.board), 'and nothing moves').toBe(String(last.before.board));
  });
  if (turn.taps[0].length > 2) it('a tap on the piece first arms the power or the card, and plays nothing', () => {
    const a = fresh(), before = a.script.plays.length; if (a.tap(turn.taps[1], a.free + 100) !== 'none') return;
    expect(a.pick(turn.taps[1], a.free + 100)).toBe('chosen'); expect(a.script.plays).toHaveLength(before);
    for (const spot of turn.taps.slice(a.holds(turn.taps[1]) ? 2 : 1)) a.tap(spot, a.free + 200);
    expect(a.done).toBe(true);
  });
  if (turn.taps[0].length > 2) it('the same squares without the power or the card never wait for a second move that the game does not allow', () => {
    const a = fresh(); let answer = ''; for (const spot of turn.taps.slice(1)) { answer = a.tap(spot, a.free + 100); if (answer === 'off') break; expect(answer, spot).not.toBe('moved'); }
    if (id.startsWith('haste')) expect(answer, 'the start comes back').toBe('off');
  });
});
