import { describe, expect, it, vi } from 'vitest';
import { Vector2 } from 'three';
import type { RuntimeBank } from '../../painted/character-runtime.mjs';
import { StrikePoses, drawBow } from './Aim';
import { arrowPath } from './Arrow';
import { facingScale } from './Duel';
import { biteCarry } from './Tear';

describe('a bite from the other side', () => {
  it('turns the standing card and preserves a painted turn or strike', () => {
    const beast = { character:'beast', kind:'still' };
    expect(facingScale(beast,-1)).toBe(-1);
    expect(facingScale(beast, 1)).toBe(1);
    expect(facingScale({ ...beast,kind:'attack' },-1)).toBe(1);
    expect(facingScale({ ...beast,character:'rook' },1)).toBe(-1);
    expect(facingScale({ ...beast,character:'archer' },-1)).toBe(1);
    expect(biteCarry(150,0)).toBe(1);
    expect(biteCarry(197,.5)).toBeCloseTo(.5);
    expect(biteCarry(225,1)).toBe(0);
    expect(biteCarry(370,0)).toBe(0);
  });

  it('closes the jaws at impact using only one more image than the selection', () => {
    const seen = new Set(['/character-runtime/open']);
    const poses = new StrikePoses({ has: url => seen.has(url), load: async url => { seen.add(url); } });
    poses.remember([{ ...attack('white','E'), character: 'beast', contactMs:330,
      frames:[{ url:'open',timeMs:240 }, { url:'shut',timeMs:330 }] }]);
    poses.prepare('white', [], 'beast');
    expect(poses.bite('white')).toBeNull();
    poses.prepare('white', ['NE','SE'], 'beast');
    expect(seen.size).toBe(2);
    expect(poses.bite('white')?.frames.map(f=>f.url)).toEqual(['shut','open']);
    expect(poses.bite('black')).toBeNull();
  });
});

function attack(army: string, facing: string): RuntimeBank {
  const id = army === 'white' ? 'arrow' : 'arrowhead-smoke';
  return {
    army, character: 'archer', id: army+facing, kind: 'attack', facing, from: facing, to: facing,
    contactMs: 420, durationMs: 850, canvasSize: [576,448], pivot: [288,382], bodyHeightPx: 320, registrationHeightPx: 320,
    effectAnchors: [255,365,420].map(timeMs => ({ id, timeMs, point: [255,timeMs] })),
    frames: [255,365,442].map(timeMs => ({ timeMs, url: army+facing+timeMs })),
  };
}

describe('the painted bow', () => {
  it.each(['white','black'])('keeps the %s hand and socket together and never waits for a missing decode', army => {
    const bank = attack(army,'N'), shot = drawBow(bank)!;
    expect(shot.frames.map(f=>f.url)).toEqual([army+'N255', army+'N365', army+'N255']);
    expect(shot.effectAnchors!.map(a=>a.timeMs)).toEqual(shot.frames.slice(0,2).map(f=>f.timeMs));
    expect(drawBow({ ...bank, effectAnchors: [] })).toBeNull();
    const cache = { has: vi.fn(() => false), load: vi.fn() };
    const aim = new StrikePoses(cache);
    aim.remember([bank]);
    expect(aim.ready(army,'N')).toBeNull();
    expect(cache.load).not.toHaveBeenCalled();
    cache.has.mockReturnValue(true);
    expect(aim.ready(army,'N')).toEqual(shot);
    expect(aim.ready(army,'S')).toBeNull();
  });

  it('prepares all six possible shots within the mobile upload budget', () => {
    const directions = ['N','S','W','E','NE','NW'], loaded = new Set<string>();
    const aim = new StrikePoses({ has: url => loaded.has(url), load: async url => { loaded.add(url); } });
    aim.remember(directions.map(f=>attack('black', f)));
    aim.prepare('black', directions, 'archer');
    expect(loaded.size).toBe(6);
    for (const dir of directions) expect(aim.ready('black',dir)?.frames[0].url).toBe('black'+dir+'365');
  });

  it('points through the chest back to the hand on every line, even as the victim recoils', () => {
    const hand = new Vector2(-.3,-1.6);
    for (const tip of [new Vector2(0,0), new Vector2(-2,-1), new Vector2(.4,.75), new Vector2(1,-2.5)]) {
      const p = arrowPath(hand,tip,1,1);
      expect(p.x).toBeCloseTo(tip.x);
      expect(p.y).toBeCloseTo(tip.y);
      expect(p.angle).toBeCloseTo(Math.atan2(tip.y-hand.y,tip.x-hand.x));
    }
    const straight = arrowPath(hand,new Vector2(-.3,.4),.5,1);
    expect(straight.x).toBe(hand.x);
    expect(straight.angle).toBeCloseTo(Math.PI/2);
  });
});
