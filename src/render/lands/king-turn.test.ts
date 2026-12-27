import { expect, test } from 'vitest';
import { KingTurn, lightSide } from './king-turn';
import { stand } from './turn-light';

test('a staged move, a second action and Undo leave the light with the player', () => {
  for (const tray of ['hand', 'seal', 'hand', 'seal', 'hand']) expect(lightSide({ tray })).toBe('own');
  expect(lightSide({ tray: 'wait' })).toBe('rival');
  expect(lightSide({ tray: 'hand', liveReply: '' })).toBe('rival');
  expect(lightSide({ tray: 'hand', replaying: 'true' })).toBe('own');
  expect(lightSide({ tray: 'wait', state: 'result' })).toBe('off');
  expect(lightSide({ tray: 'hand', moment: 'loss' })).toBe('off');
  expect(lightSide({ tray: 'hand', lookPast: '' })).toBe('off');
});

test('both lights cross together even with repeated clock updates and a two-action reply', () => {
  const turn = new KingTurn(false);
  turn.set(true, 1000);
  let last = 0;
  for (let t = 1016; t <= 4000; t += 16) {
    turn.set(true, t);
    const { rival, tick, level } = turn.at(t);
    expect(rival).toBeGreaterThanOrEqual(last);
    expect(rival).toBeGreaterThan(0);
    expect(level).toBeLessThan(1);
    if (t >= 1400) { expect(rival).toBe(1); expect(level).toBe(0); expect(stand(tick).head).toBe(14); }
    last = rival;
  }
  turn.set(false, 4000);
  for (let t = 4016; t <= 4600; t += 16) {
    const { rival, tick, level } = turn.at(t);
    expect(rival).toBeLessThanOrEqual(last);
    expect(rival).toBeLessThan(1);
    expect(level).toBeGreaterThan(0);
    if (t >= 4400) { expect(rival).toBe(0); expect(level).toBe(1); expect(stand(tick).head).toBe(0); }
    last = rival;
  }
});

test('a fast reply reverses from the current frame and a stalled page catches up', () => {
  const turn = new KingTurn(false);
  turn.set(true, 100);
  const halfway = turn.at(260);
  expect(halfway.rival).toBeGreaterThan(.35);
  turn.set(false, 260);
  expect(turn.at(260).rival).toBe(halfway.rival);
  expect(turn.at(275).rival).toBeLessThan(halfway.rival);
  expect(turn.at(10000)).toMatchObject({ rival: 0, level: 1 });
});

test('reload in his turn and reduced motion always show the right endpoint', () => {
  const turn = new KingTurn(true);
  expect(turn.at(0)).toMatchObject({ rival: 1, level: 0 });
  turn.set(false, 10, true);
  expect(turn.at(10)).toMatchObject({ rival: 0, level: 1 });
  turn.set(true, 12, true);
  expect(turn.at(12)).toMatchObject({ rival: 1, level: 0 });
});

test('a tap that skips a quick reply cannot double the crossing time', () => {
  for (let skip = 1; skip < 360; skip++) {
    const turn = new KingTurn(false);
    turn.set(true, 0);
    const before = turn.at(skip);
    turn.set(false, skip);
    expect(turn.at(skip).rival).toBe(before.rival);
    expect(turn.at(400)).toMatchObject({ rival: 0, level: 1, moving: false });
  }
});

test('the lift keeps the original start even after the light has reached full strength', () => {
  const turn = new KingTurn(false);
  turn.set(true, 100);
  for (const t of [101, 380, 460, 650, 2200]) {
    turn.set(true, t);
    expect(turn.at(t)).toMatchObject({ elapsed: t - 100, duration: 360, shortened: false });
  }
  expect(turn.at(650)).toMatchObject({ moving: false, rival: 1, level: 0 });
  turn.set(false, 2300);
  turn.set(true, 2540);
  expect(turn.at(2540)).toMatchObject({ elapsed: 0, duration: 160, shortened: true });
  expect(turn.at(2700)).toMatchObject({ moving: false, rival: 1, level: 0 });
  turn.set(false, 2800, true);
  expect(turn.at(2800)).toMatchObject({ moving: false, duration: 0, rival: 0, level: 1 });
});
