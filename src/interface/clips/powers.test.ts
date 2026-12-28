import { describe, expect, it } from 'vitest';
import type { CardName, PowerName } from '../../rules/engine';
import { RELEASED_CARDS } from '../../content/cards';
import { POWER_NAME, usesAllowed } from '../../powers-ui';
import { CLIPS } from './clips';
import { CLIPS_OF_POWER, CLIP_OF_POWER_CARD, deathTouchClip, POWER_CLIPS } from './powers';
import { ME, compile, tagOf, type Clip } from './script';

const powers = Object.keys(POWER_NAME) as PowerName[], byId = (id: string) => CLIPS.find(c => c.id === id);
const twice = powers.filter(p => RELEASED_CARDS.some(c => c.id === p)) as (PowerName & CardName)[];
/** The clip shows the power at work: it is used in it, or it is always on for one of the two kings. */
const shows = (clip: Clip | undefined, power: PowerName) => !!clip?.kings?.some(k => k?.power === power);

describe('every king power has a clip', () => {
  it('names the powers that have none', () => {
    expect(powers.filter(p => !CLIPS_OF_POWER[p]?.length || !CLIPS_OF_POWER[p].every(id => shows(byId(id), p)))).toEqual([]);
  });
  it('names the cards of the same name that have none', () => {
    expect(twice.filter(card => { const clip = byId(CLIP_OF_POWER_CARD[card] ?? ''); return !clip?.hand?.includes(card) || !clip.beats.some(b => b[1] === card); })).toEqual([]);
  });
  it('has each id once, and each new clip on the page of a power or a card', () => {
    const ids = CLIPS.map(c => c.id); expect(ids).toEqual([...new Set(ids)]);
    const placed = [...Object.values(CLIPS_OF_POWER).flat(), ...Object.values(CLIP_OF_POWER_CARD)]; expect(POWER_CLIPS.map(c => c.id).filter(id => !placed.includes(id))).toEqual([]);
  });
});

describe('the medal and the card start the same script', () => {
  it.each(twice.filter(p => p !== 'March').map(p => [p] as const))('%s', power => {
    const medal = compile(byId(CLIPS_OF_POWER[power][0])!), card = compile(byId(CLIP_OF_POWER_CARD[power]!)!);
    const moves = (s: typeof medal) => s.plays.map(p => [p.at, p.move.power, p.move.from, p.move.to]);
    expect(moves(card)).toEqual(moves(medal)); expect(medal.tray).toBe('power'); expect(card.tray).toBe('cards');
    // One use of each: the medal then shows what is left.
    expect(medal.plays.filter(p => p.move.power === tagOf(power))).toHaveLength(1); expect(usesAllowed(power, medal.rules.rules)).toBeGreaterThan(0);
  });
  it('March is always on as a power; as a card it is one step, once, of a pawn that has left its first row', () => {
    const medal = compile(byId('march')!), card = compile(byId('march-card')!), steps = (s: typeof medal) => s.plays.filter(p => p.mine).map(p => Math.abs(p.move.to - p.move.from) / 8);
    expect(steps(medal)).toEqual([2, 2]); expect(medal.taps.map(t => t.spot)).not.toContain('power');
    expect(steps(card)).toEqual([2, 1]); expect(card.marks.find(m => m.sources.length)!.sources.every(sq => sq >> 3 > 1)).toBe(true);
    expect(card.start.board.filter((code, sq) => sq >> 3 === 1 && code)).toHaveLength(3);
    expect(card.marks.at(-1)!.moves).toHaveLength(1);
  });
});

describe('what the clips of the powers say', () => {
  it('Haste moves one piece twice, and neither move captures', () => {
    const { plays, end } = compile(byId('haste')!); expect(plays.map(p => p.before.board[p.move.from])).toEqual([plays[0].before.board[plays[0].move.from], plays[0].before.board[plays[0].move.from]]);
    expect(plays[1].move.from).toBe(plays[0].move.to); expect(plays.every(p => !p.move.captures.length)).toBe(true); expect(end.turn).not.toBe(ME);
    const second = compile(byId('haste')!).marks.at(-1)!; expect(second.captures).toEqual([]); expect(second.moves).toContain(20); expect(plays[1].before.board[21]).toBeTruthy(); expect(second.moves).not.toContain(21); // the pawn on f3 is next in line
  });
  it('Flight shows a king that cannot fly', () => {
    const { start, marks } = compile(byId('flight')!); expect(start.board[13]).toBeTruthy(); expect(marks[0].sources).not.toContain(13);
  });
  it('Leap passes two pawns, to an empty square or a capture; Hop cannot do that', () => {
    const { start, plays: [leap], marks } = compile(byId('leap')!), { from, to } = leap.move;
    expect([from + 8, from + 16].every(sq => start.board[sq])).toBe(true); expect(to).toBe(from + 32);
    expect(marks.at(-1)).toMatchObject({ moves: [from + 24], captures: [to] });
    expect(() => compile({ ...byId('leap-card')!, hand: ['Vault', 'Freeze'], beats: [[900, 'Vault'], [2000, 'c1'], [4600, 'c5']] })).toThrow('does nothing');
  });
  it('Sacrifice returns the piece that the opponent captured in the clip', () => {
    const { plays: [loss, back] } = compile(byId('sacrifice')!);
    expect(loss.mine).toBe(false); expect(back.after.board[back.move.to]).toBe(loss.before.board[loss.move.captures[0]]);
  });
  it.each([[false, [1, 1]], [true, [2, 1]]] as const)('Death Touch captures on the squares next to the king, and two away in a match from before (%s); the king stays', (reach, far) => {
    const own = compile(deathTouchClip(reach)).plays.filter(p => p.mine); expect(own).toHaveLength(2);
    for (const p of own) expect(p.move.to).toBe(p.move.from);
    expect(own.map(p => Math.max(Math.abs((p.move.captures[0] & 7) - (p.move.from & 7)), Math.abs((p.move.captures[0] >> 3) - (p.move.from >> 3))))).toEqual(far);
  });
  it('Holy Light stops the queen and the pawn, and a piece diagonal to the king is captured', () => {
    const { plays } = compile(byId('holylight')!), blow = plays.at(-1)!, king = plays[0].move.to;
    expect(blow.striker).toBeDefined(); expect(blow.also).toBeDefined();
    expect([Math.abs((blow.move.captures[0] & 7) - (king & 7)), Math.abs((blow.move.captures[0] >> 3) - (king >> 3))]).toEqual([1, 1]);
  });
  it('stops at a second attacker that nothing stops', () => {
    expect(() => compile({ ...byId('holylight')!, beats: [[900, 'f1'], [1800, 'e2'], [3500, 'end'], [4000, 'foe', 'Qb3xd1', 'd1', 'b3 d4']] })).toThrow('nothing stops it');
  });
});
