import { expect, it } from 'vitest';
import { Game } from '../../../game';
import { parseSq } from '../../../rules/engine';
import type { DramaMove } from '../drama';
import { sentence } from '../texts';
import { arc, castFlight, defend, release, signal, source } from './element';
import { costume } from './gaze';

const freeze: DramaMove = { yours: false, by: 0, from: 34, to: 34, piece: 'queen',
  captured: [], cast: { kind: 'power', name: 'Freeze', via: null }, check: null };

it('gives Earth his own hand for cards and Frost a shard, in the colours of the opposing side', () => {
  for (const you of [0, 1] as const) {
    const team = you ? '-w' : '-b';
    expect(costume({ kings: ['Mud', 'Mud'], you }))
      .toMatchObject({ body: 'earth' + team, head: 'mud' + team, release: 'hammer' + team,
        guard: 'brace' + team, charge: null, deal: 'deal-earth' + team });
    expect(costume({ kings: ['Frost', 'Frost'], you }))
      .toMatchObject({ body: 'glacier' + team, head: 'frost' + team, release: 'bind' + team,
        guard: 'salute' + team, charge: 'shard' });
  }
});

it('braces for a visible spell and leaves a capture to the impact reaction', () => {
  expect(defend(freeze)).toBe(0);
  const mine = { ...freeze, yours: true };
  expect(defend(mine)).toBe(850);
  expect(defend({ ...mine, cast: { ...freeze.cast!, name: 'Strike' } })).toBe(1250);
  expect(defend({ ...mine, cast: null })).toBe(0);
  expect(defend({ ...mine, captured: [{ square: 42, side: 1, piece: 'pawn' }] })).toBe(0);
});

it('keeps the Flame King’s fire for his power and sends both fire powers to the king', () => {
  for (const you of [0, 1] as const) {
    const team = you ? '-w' : '-b';
    expect(costume({ kings: ['Flame', 'Flame'], you }))
      .toMatchObject({ body: 'embers' + team, head: 'flame' + team, release: 'flare' + team, guard: 'parry' + team, charge: 'fire' });
    for (const name of ['Strike', 'Haste'] as const) {
      const cast = { ...freeze, by: you ? 0 as const : 1 as const, cast: { ...freeze.cast!, name } };
      expect(source(cast)).toContain(you ? ' White King"' : ' Black King"');
      expect(signal(cast, false)).toBe('cast');
      expect(signal({ ...cast, cast: null }, false)).toBeNull();
    }
  }
});

it('carries both Flight and Sacrifice to the Sky King who casts them on the board', () => {
  for (const you of [0, 1] as const) {
    const team = you ? '-w' : '-b';
    expect(costume({ kings: ['Stratus', 'Stratus'], you }))
      .toMatchObject({ body: 'horizon' + team, head: 'stratus' + team, release: 'soar' + team,
        guard: 'shelter' + team, charge: 'wings' });
    const from = you ? 9 : 49;
    for (const name of ['Flight', 'Sacrifice'] as const) {
      const move: DramaMove = { ...freeze, by: you ? 0 : 1, piece: 'pawn', from, to: name === 'Flight' ? 34 : from,
        cast: { kind: 'power', name, via: null } };
      expect(source(move)).toBe(`.play-square[aria-label$=" ${you ? 'White' : 'Black'} King"]`);
      expect(signal(move, false)).toBe('cast');
    }
  }
});

it('keeps the Sacrifice card on the Pawn without a second order from the king', () => {
  for (const by of [0, 1] as const) {
    const from = by ? 49 : 9;
    const move: DramaMove = { ...freeze, by, piece: 'pawn', from, to: from,
      cast: { kind: 'card', name: 'Sacrifice', via: null } };
    expect(source(move)).toBe(`.play-square[data-square="${from}"]`);
    expect(signal(move, false)).toBeNull();
  }
});

it('makes a distinct gesture for each public action without echoing a card or the player', () => {
  expect(signal(freeze, false)).toBe('cast');
  expect(signal({ ...freeze, yours: true }, false)).toBeNull();
  expect(signal({ ...freeze, cast: { ...freeze.cast!, kind: 'card' } }, true)).toBeNull();
  const step = { ...freeze, cast: null, to: 42 };
  expect(signal(step, false)).toBeNull();
  expect(signal(step, true)).toBe('advance');
  expect(signal({ ...step, piece: null }, true)).toBeNull();
  expect(signal({ ...step, captured: [{ square: 42, side: 1, piece: 'pawn' }] }, false)).toBe('attack');
});

it('holds an open hand through a long cast at both speeds, without holding ordinary moves', () => {
  for (const rate of [.5, 1]) {
    expect(release('cast', rate)).toEqual({ duration: 900 * rate, fill: 'forwards' });
    expect(release('attack', rate).fill).toBe('none');
    expect(release('advance', rate).fill).toBe('none');
  }
});

it('hands Leap and Freeze to their on-board kings and a plain order to the piece', () => {
  const leap = { ...freeze, by: 1 as const, from: 56, to: 32, cast: { ...freeze.cast!, name: 'Leap' as const } };
  expect(source(leap)).toContain(' Black King"');
  expect(source(freeze)).toContain(' White King"');
  expect(source({ ...leap, cast: null })).toContain('data-square="56"');
});

it('takes the shard above the name on desk and stays in bounds on the phone', () => {
  for (const wide of [false, true]) for (const x of [32, 174, 330]) for (const y of [135, 359, 603]) {
    const from = { x: wide ? 999 : 189, y: wide ? 170 : 59 };
    const rail = wide ? { x: 824, y: 156 } : undefined;
    const { travel, trail } = castFlight(from, { x, y }, rail);
    expect(travel[0].transform).toContain(`translate(${from.x}px,${from.y}px)`);
    expect(travel.at(-1)?.transform).toContain(`translate(${x}px,${y}px)`);
    expect(travel.at(-1)?.opacity).toBe(0);
    expect(trail[0].transform).toContain('scaleX(0)');
    for (const p of arc(from, { x, y }, rail)) {
      expect(p.y).toBeGreaterThan(0);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(wide ? 1280 : 390);
      if (wide && p.x > 810 && p.x < 920) expect(p.y).toBeLessThan(120);
    }
  }
});

it('keeps a low order below the power label and lands on the attacker', () => {
  const rail = { x: 824, y: 220 };
  for (const x of [130, 403, 660]) for (const y of [122, 346, 599]) {
    const path = arc({ x: 926, y: 218 }, { x, y }, rail, true);
    expect(path.at(-1)).toMatchObject({ x, y });
    expect(path.filter(p => p.x >= rail.x).every(p => p.y > 210)).toBe(true);
  }
});

it('names the Frost King and keeps the frozen piece, square and status in the reading', () => {
  const g = new Game('RNBQKBNR');
  g.load(g.context.fromFen('r5k1/pp3ppp/8/2q5/8/2N5/PP3PPP/2R1K3 w - - 0 14'));
  const action = { from: parseSq('c5'), to: parseSq('c5'), captures: [], power: 'freeze' as const };
  expect(sentence(g.pos, action, true, false, true, 'Frost King')).toBe('Frost King uses Freeze. Your Queen on c5 cannot move on your next turn; it still attacks.');
});
