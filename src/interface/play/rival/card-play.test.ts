import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../../game';
import { parseSq } from '../../../rules/engine';
import { sentence } from '../texts';
import { displayBox, face, present, timing } from './card-play';

it('shows the card that left the hand and names a borrowed effect', () => {
  expect(face({ name: 'Burn', via: null })).toEqual({ title: 'Burn', art: 'ui/cards/burn.webp' });
  expect(face({ name: 'Burn', via: 'MirrorB' })).toEqual({ title: 'Mirror · Burn', art: 'ui/cards/mirrorb.webp' });
  expect(face({ name: 'Growth', via: null })).toBeUndefined();
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('6k1/pp3ppp/6n1/3q4/8/2P5/PP3PPP/3B2K1 w - - 0 14'));
  const move = { from: parseSq('d1'), to: parseSq('d5'), power: 'burn' as const, captures: [parseSq('d5')] };
  expect(sentence(game.pos, move, true, true, true, 'Spirit King')).toBe('Spirit King plays Burn. Bishop captures the Queen on d5.');
});

it('keeps the card above the board and to the left of his face, including on a short phone', () => {
  for (const [x, y, width, rail, edge] of [[929, 20, 211, 824, 764], [148, 9, 95, 12, 0], [139, 8, 43, 12, 0]]) {
    const king = { x, y, width, height: width };
    const box = displayBox(king, { ...king, x: rail }, !!edge);
    expect(box.x).toBeGreaterThan(edge);
    expect(box.y).toBeGreaterThanOrEqual(4);
    expect(box.width).toBeGreaterThanOrEqual(130);
    expect(box.x + box.width).toBeLessThan(x + width * .3);
    expect(box.y + box.height).toBeCloseTo(y + width * .77);
  }
});

function deal() {
  vi.useFakeTimers();
  const state = { current: true, normal: true };
  const interrupt = vi.fn(), setMotion = vi.fn(), land = vi.fn(), clear = vi.fn(), point = vi.fn();
  let stand = () => {};
  const play = vi.fn(() => new Promise<void>(resolve => { stand = resolve; }));
  const flight = present(timing(true, false).boardAt, () => state.normal, clear, () => {}, point, interrupt)(
    { setMotion }, () => state.current, () => {}, play, land);
  return { ...flight, interrupt, setMotion, clear, play, point, state, land, finish: () => stand() };
}
afterEach(() => vi.useRealTimers());

it('a tap during the reveal lands immediately and cannot start a second playback later', async () => {
  const f = deal();
  await vi.advanceTimersByTimeAsync(170);
  f.skip(); f.skip();
  expect(f.interrupt).toHaveBeenCalledOnce();
  expect(f.land).toHaveBeenCalledOnce();
  await vi.runAllTimersAsync(); await f.done;
  expect(f.play).not.toHaveBeenCalled();
  expect(f.point).not.toHaveBeenCalled();
  expect(f.clear).toHaveBeenCalledOnce();
  expect(f.setMotion).not.toHaveBeenCalled();
});

it('points as the card lands and holds through the full strike until the board finishes', async () => {
  const f = deal();
  const { boardAt, duration } = timing(true, false);
  await vi.advanceTimersByTimeAsync(boardAt - 1);
  expect(f.point).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(f.point).toHaveBeenCalledOnce();
  expect(f.play).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(duration + 510);
  expect(f.clear).not.toHaveBeenCalled();
  f.finish(); await f.done;
  expect(f.clear).toHaveBeenCalledOnce();
  expect(f.setMotion.mock.calls).toEqual([['fast'], ['normal']]);
});

it('the card turns into one board effect and a second tap cannot change the next move’s pace', async () => {
  const f = deal();
  await vi.advanceTimersByTimeAsync(511);
  expect(f.play).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(f.play).toHaveBeenCalledOnce();
  f.skip();
  expect(f.land).not.toHaveBeenCalled();
  expect(f.setMotion.mock.calls).toEqual([['fast'], ['normal']]);
  f.finish(); await f.done; f.skip();
  expect(f.setMotion).toHaveBeenCalledTimes(2);
  expect(f.clear).toHaveBeenCalledOnce();
});

it('does not touch a replacement game or overwrite a change in motion settings', async () => {
  const f = deal();
  f.state.current = false;
  await vi.runAllTimersAsync(); await f.done;
  expect(f.play).not.toHaveBeenCalled();
  expect(f.land).not.toHaveBeenCalled();
  const g = deal();
  await vi.runAllTimersAsync();
  g.state.normal = false;
  g.finish(); await g.done;
  expect(g.setMotion.mock.calls).toEqual([['fast']]);
});
